// Worker thread entry for the M7a analyzers: runs one job and posts the result. The network guard is
// installed first (workers do not inherit a launcher-installed guard).
import { createRequire } from 'node:module';
import { parentPort, workerData } from 'node:worker_threads';

createRequire(import.meta.url)('../../scripts/no-network.cjs');
const { runJob } = await import('./jobs.ts');

try {
  const result = await runJob(workerData);
  parentPort!.postMessage({ ok: true, result });
} catch (e) {
  // only the error class goes back: parser messages may quote file contents
  parentPort!.postMessage({
    ok: false,
    error: e instanceof RangeError ? 'RangeError' : e instanceof Error ? e.name : 'error',
  });
}
