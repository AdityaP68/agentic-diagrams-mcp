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
    else if (ext === null || e.name.endsWith(ext)) out.push(rel);
  }
  return out;
}
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Compiled paths (relative to dist) expected from every src/**\/*.ts (.mts to .mjs, .cts to .cjs, .d.ts none), sorted by code unit. */
export function expectedDist(root) {
  const out = [];
  for (const p of walk(join(root, 'src'), null)) {
    if (p.endsWith('.d.ts') || p.endsWith('.d.mts') || p.endsWith('.d.cts')) continue;
    if (p.endsWith('.mts')) out.push(p.slice(0, -4) + '.mjs');
    else if (p.endsWith('.cts')) out.push(p.slice(0, -4) + '.cjs');
    else if (p.endsWith('.ts')) out.push(p.slice(0, -3) + '.js');
  }
  return out.sort(cmp);
}

/** Files in `dir` that no source produces (stale) and expected files that are absent (missing). */
export function staleDist(root, dir) {
  const want = new Set(expectedDist(root));
  const have = walk(dir, null).sort(cmp); // every file: a stale .map or asset would be packed too
  const haveSet = new Set(have);
  return {
    stale: have.filter((f) => !want.has(f)),
    missing: [...want].filter((f) => !haveSet.has(f)).sort(cmp),
  };
}
