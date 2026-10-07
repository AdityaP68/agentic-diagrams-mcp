// Runs an analysis job in a throwaway worker thread with a hard timeout and a memory ceiling
// (same pattern as src/render/pool.ts, own worker entry).
import { Worker } from 'node:worker_threads';
import { DiagramError } from '../errors.ts';
import { workerSlots } from '../worker-slots.ts';
import { currentSignal } from '../request-context.ts';
import type { AnalysisResult } from './ir.ts';
import type { AnalysisJob } from './jobs.ts';

const WORKER_URL = new URL(
  import.meta.url.endsWith('.ts') ? './worker.ts' : './worker.js',
  import.meta.url,
);

/**
 * The deadline covers the wait for a worker slot as well as the run (shared bounded pool, see worker-slots.ts), and
 * the current request's abort signal dequeues or stops the work.
 */
export function runAnalysis(
  job: AnalysisJob,
  timeoutMs: number,
  endAt: number = Date.now() + timeoutMs,
): Promise<AnalysisResult> {
  const signal = currentSignal();
  return workerSlots.hold(endAt, signal, () => spawn(job, Math.max(1, endAt - Date.now()), signal));
}

function spawn(
  job: AnalysisJob,
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<AnalysisResult> {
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
      void worker.terminate().then(fn, fn);
    };
    const timer = setTimeout(
      () =>
        done(() =>
          reject(
            new DiagramError('TIMEOUT', `analysis exceeded ${timeoutMs} ms`, {
              expected: `<= ${timeoutMs} ms`,
              hint: 'analyze a smaller directory or raise limits.timeoutMs',
            }),
          ),
        ),
      timeoutMs,
    );
    const onAbort = (): void =>
      done(() => reject(new DiagramError('CANCELLED', 'the request was cancelled')));
    signal?.addEventListener('abort', onAbort, { once: true });
    worker.once('message', (m: { ok: boolean; result?: AnalysisResult; error?: string }) =>
      done(() => {
        if (m.ok) return resolve(m.result!);
        process.stderr.write(`[diagram-mcp] analysis job failed: ${m.error}\n`);
        reject(new DiagramError('INTERNAL', 'analysis failed; see server stderr'));
      }),
    );
    worker.once('error', (e: Error & { code?: string }) =>
      done(() => {
        process.stderr.write(`[diagram-mcp] analysis worker error: ${e.name} ${e.code ?? ''}\n`);
        if (e.code === 'ERR_WORKER_OUT_OF_MEMORY')
          return reject(
            new DiagramError('LIMIT_EXCEEDED', 'analysis ran out of memory', {
              hint: 'analyze fewer or smaller files',
            }),
          );
        reject(new DiagramError('INTERNAL', 'analysis worker failed; see server stderr'));
      }),
    );
    worker.once('exit', (code) =>
      done(() =>
        reject(new DiagramError('INTERNAL', `analysis worker exited unexpectedly (code ${code})`)),
      ),
    );
  });
}
