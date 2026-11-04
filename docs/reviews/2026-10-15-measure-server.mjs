// Review-only instrumentation: sample whole-server RSS without requiring permission to run ps.
// Usage: node this-file.mjs /absolute/path/to/built/repository
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { join, resolve } from 'node:path';
import { setInterval } from 'node:timers';

const root = resolve(process.argv[2]);
createRequire(import.meta.url)(join(root, 'scripts/no-network.cjs'));
setInterval(() => {
  process.stderr.write(`REVIEW_RSS ${process.memoryUsage.rss()}\n`);
}, 50).unref();
await import(pathToFileURL(join(root, 'dist/index.js')).href);
