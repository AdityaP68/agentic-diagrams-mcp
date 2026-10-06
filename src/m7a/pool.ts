// Runs an analysis job in a throwaway worker thread with a hard timeout and a memory ceiling
// (same pattern as src/render/pool.ts, own worker entry).
import { Worker } from 'node:worker_threads';
import { DiagramError } from '../errors.ts';
import type { AnalysisResult } from './ir.ts';
import type { AnalysisJob } from './jobs.ts';

const WORKER_URL = new URL(
  import.meta.url.endsWith('.ts') ? './worker.ts' : './worker.js',
  import.meta.url,
);

const MAX_WORKERS = 2;
let active = 0;
const waiting: (() => void)[] = [];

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

export function runAnalysis(job: AnalysisJob, timeoutMs: number): Promise<AnalysisResult> {
  return withSlot(() => spawn(job, timeoutMs));
}

function spawn(job: AnalysisJob, timeoutMs: number): Promise<AnalysisResult> {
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
            new DiagramError('TIMEOUT', `analysis exceeded ${timeoutMs} ms`, {
              expected: `<= ${timeoutMs} ms`,
              hint: 'analyze a smaller directory or raise limits.timeoutMs',
            }),
          ),
        ),
      timeoutMs,
    );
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
