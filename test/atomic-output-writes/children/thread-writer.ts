// Rule 2.1 (threadId in the temp name), run as `node --experimental-transform-types --no-warnings thread-writer.ts
// <outDir>`. The main thread starts one worker; the worker loads its own src/sandbox.ts (counter 0), plants entries
// at the names the main thread (threadId 0) would use and at its own names, writes, and reports the codes. The main
// thread prints one JSON line { threadId, mainNames, ownNames } and exits 0.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Worker, isMainThread, parentPort, threadId, workerData } from 'node:worker_threads';
import { fixedNow } from './payloads.ts';

const codeOf = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    const c = (e as { code?: unknown }).code;
    return typeof c === 'string' ? c : `other:${String(e)}`;
  }
  return 'ok';
};

if (isMainThread) {
  const outDir = process.argv[2];
  if (!outDir) {
    process.stderr.write('usage: thread-writer.ts <outDir>\n');
    process.exit(2);
  }
  const w = new Worker(new URL(import.meta.url), { workerData: { outDir } });
  w.once('message', (m: unknown) => {
    process.stdout.write(`${JSON.stringify(m)}\n`, () => process.exit(0));
  });
  w.once('error', (e) => {
    process.stderr.write(`worker error: ${String(e)}\n`);
    process.exit(1);
  });
} else {
  const { outDir } = workerData as { outDir: string };
  const { Sandbox } = await import('../../../src/sandbox.ts');
  const sb = new Sandbox({ readRoots: [outDir], outDir, outLayout: 'flat', now: fixedNow });
  const plant = (name: string, tid: number, from: number, to: number) => {
    for (let seq = from; seq <= to; seq++)
      writeFileSync(join(outDir, `.${name}.${process.pid}.${tid}.${seq}.tmp`), 'planted');
  };
  // names of the main thread (threadId 0) are not this thread's names: the write must not collide with them
  plant('m.svg', 0, 0, 63);
  const mainNames = codeOf(() => sb.writeOutFile('m.svg', '<svg>m</svg>')); // uses seq 0
  // this thread's own names for seq 1-64: 64 failed attempts
  plant('o.svg', threadId, 1, 64);
  const ownNames = codeOf(() => sb.writeOutFile('o.svg', '<svg>o</svg>'));
  parentPort?.postMessage({ threadId, mainNames, ownNames });
}
