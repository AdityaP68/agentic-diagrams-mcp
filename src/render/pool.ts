// Runs a render job in a throwaway worker thread with a hard timeout and a memory ceiling.
import { Worker } from 'node:worker_threads';
import { DiagramError } from '../errors.ts';
import { currentSignal } from '../request-context.ts';
import { workerSlots } from '../worker-slots.ts';
import { styleJob } from './style.ts';
import type { Job, PngResult, SvgResult } from './jobs.ts';

const WORKER_URL = new URL(
  import.meta.url.endsWith('.ts') ? './worker.ts' : './worker.js',
  import.meta.url,
);

/** Run `fn` (layout then PNG of one render) under one worker slot, within the call's deadline `endAt`. */
export const withRenderSlot = <T>(endAt: number, fn: () => Promise<T>): Promise<T> =>
  workerSlots.hold(endAt, currentSignal(), fn);

/**
 * Run a job in a worker. `endAt` (epoch ms, default now + timeoutMs) is the deadline of the whole call: waiting for a
 * slot and running both count against it. The current request's abort signal dequeues or terminates the work.
 */
export function runInWorker(
  job: Job & { kind: 'png' },
  timeoutMs: number,
  endAt?: number,
): Promise<PngResult[]>;
export function runInWorker(
  job: Job & { kind: 'graphviz' | 'elk' | 'fs' | 'custom' },
  timeoutMs: number,
  endAt?: number,
): Promise<SvgResult>;
export function runInWorker(
  job: Job,
  timeoutMs: number,
  endAt: number = Date.now() + timeoutMs,
): Promise<SvgResult | PngResult[]> {
  const signal = currentSignal();
  return workerSlots.hold(endAt, signal, () =>
    spawn(styleJob(job as never) as Job, timeoutMs, Math.max(1, endAt - Date.now()), signal),
  );
}

function spawn(
  job: Job,
  timeoutMs: number,
  remainingMs: number,
  signal: AbortSignal | undefined,
): Promise<SvgResult | PngResult[]> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DiagramError('CANCELLED', 'the request was cancelled'));
    const worker = new Worker(WORKER_URL, {
      workerData: job,
      resourceLimits: { maxOldGenerationSizeMb: 1024, maxYoungGenerationSizeMb: 64 },
    });
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      // the slot is released only after the worker is gone, so cancel-and-retry cannot stack isolates
      void worker.terminate().then(fn, fn);
    };
    const timer = setTimeout(
      () =>
        done(() =>
          reject(
            new DiagramError('TIMEOUT', `render exceeded ${timeoutMs} ms`, {
              expected: `<= ${timeoutMs} ms`,
              hint: 'reduce the graph (transform_graph) or raise limits.timeoutMs',
            }),
          ),
        ),
      remainingMs,
    );
    const onAbort = (): void =>
      done(() => reject(new DiagramError('CANCELLED', 'the request was cancelled')));
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
    worker.once(
      'message',
      (m: { ok: boolean; result?: SvgResult | PngResult[]; error?: string; timedOut?: boolean }) =>
        done(() => {
          if (m.ok) return resolve(m.result!);
          if (m.timedOut)
            return reject(
              new DiagramError('TIMEOUT', `render exceeded ${timeoutMs} ms`, {
                expected: `<= ${timeoutMs} ms`,
                hint: 'reduce the graph (transform_graph) or raise limits.timeoutMs',
              }),
            );
          process.stderr.write(`[diagram-mcp] render job failed: ${m.error}\n`);
          reject(new DiagramError('INTERNAL', 'render engine failed; see server stderr'));
        }),
    );
    worker.once('error', (e: Error & { code?: string }) =>
      done(() => {
        process.stderr.write(`[diagram-mcp] render worker error: ${e.stack ?? e.message}\n`);
        if (e.code === 'ERR_WORKER_OUT_OF_MEMORY')
          return reject(
            new DiagramError('LIMIT_EXCEEDED', 'render ran out of memory', {
              hint: 'reduce the graph size',
            }),
          );
        reject(new DiagramError('INTERNAL', 'render worker failed; see server stderr'));
      }),
    );
    worker.once('exit', (code) =>
      done(() =>
        reject(new DiagramError('INTERNAL', `render worker exited unexpectedly (code ${code})`)),
      ),
    );
  });
}
