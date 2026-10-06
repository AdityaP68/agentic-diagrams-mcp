// Guards the scripts that run dist/: evidence from a stale build would prove nothing about the current source.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

function newest(dir) {
  let t = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    t = Math.max(t, e.isDirectory() ? newest(p) : statSync(p).mtimeMs);
  }
  return t;
}

export function ensureBuilt(root) {
  const entry = join(root, 'dist', 'index.js');
  if (!existsSync(entry) || statSync(entry).mtimeMs < newest(join(root, 'src'))) {
    process.stderr.write('dist/ is missing or older than src/: run `npm run build` first\n');
    process.exit(2);
  }
}
