// docs:stale (R2): pages whose cited files changed since they were recorded.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  Cannot,
  clean,
  codeUnit,
  finish,
  guarded,
  isObj,
  normRel,
  parseArgs,
  readBounded,
  readJson,
  rootOf,
  sha256,
} from './lib.ts';
import { parseClaims, readPage } from './claimsLib.ts';

export interface Manifest {
  version: 1;
  pages: { page: string; cited: { path: string; sha256: string }[] }[];
}

export function readManifest(root: string, rel: string): Manifest {
  const j = readJson(resolve(root, rel), 'R2');
  if (!isObj(j) || j.version !== 1 || !Array.isArray(j.pages))
    throw new Cannot('R2', 'malformed manifest');
  for (const p of j.pages) {
    if (!isObj(p) || typeof p.page !== 'string' || !Array.isArray(p.cited))
      throw new Cannot('R2', 'malformed manifest entry');
    if (normRel(p.page, root) === null) throw new Cannot('R2', 'manifest page outside the root');
    for (const c of p.cited) {
      if (
        !isObj(c) ||
        typeof c.path !== 'string' ||
        typeof c.sha256 !== 'string' ||
        !/^[0-9a-f]{64}$/.test(c.sha256)
      )
        throw new Cannot('R2', 'malformed cited entry');
      if (normRel(c.path, root) === null) throw new Cannot('R2', 'manifest path outside the root');
    }
  }
  return j as unknown as Manifest;
}

const hashOf = (root: string, rel: string): string | null => {
  try {
    return sha256(readBounded(resolve(root, rel), 10_000_000, 'R2'));
  } catch {
    return null;
  }
};

/** Pages that are stale, with the reason. */
export function staleLines(root: string, m: Manifest): string[] {
  const out: string[] = [];
  for (const p of m.pages) {
    if (!existsSync(resolve(root, p.page))) {
      out.push(`R2 ${clean(p.page)} page missing`);
      continue;
    }
    for (const c of p.cited) {
      const h = hashOf(root, c.path);
      if (h === null) out.push(`R2 ${clean(p.page)} cited file missing: ${clean(c.path)}`);
      else if (h !== c.sha256) out.push(`R2 ${clean(p.page)} cited file changed: ${clean(c.path)}`);
    }
  }
  return out;
}

function record(root: string, manifestRel: string, pages: string[]): void {
  if (pages.length === 0) throw new Cannot('R2', 'no page to record');
  let current: Manifest = { version: 1, pages: [] };
  if (existsSync(resolve(root, manifestRel))) current = readManifest(root, manifestRel);
  const byPage = new Map(current.pages.map((p) => [p.page, p]));
  for (const page of pages) {
    const { rel, text } = readPage(root, page);
    const claims = parseClaims(text);
    if (!claims.table || claims.rows.length === 0)
      throw new Cannot('R2', `no valid claim table: ${clean(rel)}`);
    const paths = new Set<string>();
    for (const r of claims.rows) {
      const n = r.path === null ? null : normRel(r.path, root);
      if (n === null) throw new Cannot('R2', `bad cited path on ${clean(rel)}`);
      paths.add(n);
    }
    const cited = [...paths].sort(codeUnit).map((path) => {
      const h = hashOf(root, path);
      if (h === null) throw new Cannot('R2', `cited file missing: ${clean(path)}`);
      return { path, sha256: h };
    });
    byPage.set(rel, { page: rel, cited });
  }
  const next: Manifest = {
    version: 1,
    pages: [...byPage.values()].sort((a, b) => codeUnit(a.page, b.page)),
  };
  const dest = resolve(root, manifestRel);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, JSON.stringify(next, null, 2) + '\n');
}

function main(): void {
  guarded('stale', 'R2', () => {
    const a = parseArgs(process.argv.slice(2), 'R2', ['--root', '--manifest'], ['--record']);
    const root = rootOf(a);
    const manifestRel = normRel(a.values.get('--manifest') ?? 'docs/site/manifest.json', root);
    if (manifestRel === null) throw new Cannot('R2', 'manifest path outside the root');
    if (a.flags.has('--record')) {
      record(root, manifestRel, a.positional);
      finish('stale', []);
    }
    if (a.positional.length) throw new Cannot('R2', 'unexpected argument');
    finish('stale', staleLines(root, readManifest(root, manifestRel)));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
