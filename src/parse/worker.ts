// Parse worker entry: parses batches of files and posts the extracted imports. The network guard is installed
// first (workers do not inherit a launcher-installed guard). Runs under Node type stripping in tests: no enums,
// no parameter properties, no value imports of errors.ts or sandbox.ts. It never touches the analyzed repo:
// the main thread reads files through the Sandbox and sends bytes.
import { createRequire } from 'node:module';
import { parentPort } from 'node:worker_threads';

createRequire(import.meta.url)('../../scripts/no-network.cjs');
const { parserFor } = await import('./loader.ts');
const { parseFile } = await import('./extract.ts');
import type { ParseItem, ParseOutcome } from './types.ts';

interface BatchMessage {
  id: number;
  items: ParseItem[];
}

parentPort!.on('message', async (m: BatchMessage) => {
  try {
    const outcomes: ParseOutcome[] = [];
    for (const item of m.items) {
      const parser = await parserFor(item.grammar);
      outcomes.push({
        index: item.index,
        parse: parseFile(parser, item.grammar, item.bytes, item.mode),
      });
    }
    parentPort!.postMessage({ id: m.id, outcomes });
  } catch (e) {
    parentPort!.postMessage({ id: m.id, fatal: e instanceof Error ? e.message : String(e) });
  }
});
parentPort!.postMessage({ ready: true });
