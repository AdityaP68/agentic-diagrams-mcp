// Worker thread entry: run one job and post the result. The network guard is installed first, so even
// code reached through dependencies cannot open a socket from inside the worker.
import { createRequire } from 'node:module';
import { parentPort, workerData } from 'node:worker_threads';

createRequire(import.meta.url)('../../scripts/no-network.cjs');
const { runJob } = await import('./jobs.ts');

try {
  const result = await runJob(workerData);
  parentPort!.postMessage({ ok: true, result });
} catch (e) {
  parentPort!.postMessage({ ok: false, error: e instanceof Error ? e.message : String(e) });
}
