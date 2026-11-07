// The exact set of compiled files a clean build of `src/` produces, and a comparison with a directory on disk.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

function walk(dir, ext, base = '') {
  const out = [];
  let entries;
  try {
    entries = readdirSync(join(dir, base), { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(dir, ext, rel));
    else if (e.name.endsWith(ext)) out.push(rel);
  }
  return out;
}
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Compiled paths (relative to dist) expected from every src/**\/*.ts, sorted by code unit. */
export function expectedDist(root) {
  return walk(join(root, 'src'), '.ts')
    .map((p) => p.slice(0, -3) + '.js')
    .sort(cmp);
}

/** Files in `dir` that no source produces (stale) and expected files that are absent (missing). */
export function staleDist(root, dir) {
  const want = new Set(expectedDist(root));
  const have = walk(dir, '.js').sort(cmp);
  const haveSet = new Set(have);
  return {
    stale: have.filter((f) => !want.has(f)),
    missing: [...want].filter((f) => !haveSet.has(f)).sort(cmp),
  };
}
