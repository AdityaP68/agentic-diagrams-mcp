// Runs a render job in a throwaway worker thread with a hard timeout and a memory ceiling.
import { Worker } from 'node:worker_threads';
import { DiagramError } from '../errors.ts';
import type { Job, PngResult, SvgResult } from './jobs.ts';

const WORKER_URL = new URL(
  import.meta.url.endsWith('.ts') ? './worker.ts' : './worker.js',
  import.meta.url,
);

const MAX_WORKERS = 2;
let active = 0;
const waiting: (() => void)[] = [];

/** Bound concurrent workers: each can use up to ~1 GB (JS heap) plus WASM memory. Extra calls queue. */
async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_WORKERS) await new Promise<void>((r) => waiting.push(r));
  else active++;
  try {
    return await fn();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

export function runInWorker(job: Job & { kind: 'png' }, timeoutMs: number): Promise<PngResult[]>;
export function runInWorker(
  job: Job & { kind: 'graphviz' | 'elk' | 'fs' | 'custom' },
  timeoutMs: number,
): Promise<SvgResult>;
export function runInWorker(job: Job, timeoutMs: number): Promise<SvgResult | PngResult[]> {
  return withSlot(() => spawn(job, timeoutMs));
}

function spawn(job: Job, timeoutMs: number): Promise<SvgResult | PngResult[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_URL, {
      workerData: job,
      resourceLimits: { maxOldGenerationSizeMb: 1024, maxYoungGenerationSizeMb: 64 },
    });
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      fn();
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
      timeoutMs,
    );
    worker.once('message', (m: { ok: boolean; result?: SvgResult | PngResult[]; error?: string }) =>
      done(() => {
        if (m.ok) return resolve(m.result!);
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
