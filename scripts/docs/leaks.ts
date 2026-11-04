// docs:leaks (R5): scan docs/site (or named paths) for secrets, personal data, home paths and hidden characters.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Cannot, finish, guarded, isObj, parseArgs, readJson, rootOf, strArray } from './lib.ts';
import { hitLine, scanPaths, type Allow } from './leaksLib.ts';

export function loadAllow(file: string, required: boolean): Allow {
  if (!existsSync(file)) {
    if (required) throw new Cannot('R5', 'allowlist not found');
    return { names: [], allow: [] };
  }
  const j = readJson(file, 'R5');
  if (!isObj(j)) throw new Cannot('R5', 'malformed allowlist');
  const allow = Array.isArray(j.allow) ? j.allow : [];
  return {
    names: strArray(j.names ?? [], 'R5', 'names'),
    allow: allow.map((a) => {
      if (
        !isObj(a) ||
        typeof a.path !== 'string' ||
        typeof a.kind !== 'string' ||
        typeof a.sha256 !== 'string'
      )
        throw new Cannot('R5', 'malformed allowlist entry');
      return { path: a.path, kind: a.kind, sha256: a.sha256 };
    }),
  };
}

function main(): void {
  guarded('leaks', 'R5', () => {
    const a = parseArgs(process.argv.slice(2), 'R5', ['--root', '--allowlist', '--names']);
    const root = rootOf(a);
    const allowFile = a.values.get('--allowlist');
    const allow = loadAllow(
      resolve(root, allowFile ?? 'scripts/docs/leaks-allow.json'),
      allowFile !== undefined,
    );
    const names = (a.values.get('--names') ?? '').split(',').filter(Boolean);
    const { hits } = scanPaths(root, a.positional, allow, names);
    const shown = hits.slice(0, 1000).map(hitLine);
    if (hits.length > 1000) shown.push(`R5 ... ${hits.length - 1000} more hits`);
    finish('leaks', shown);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
