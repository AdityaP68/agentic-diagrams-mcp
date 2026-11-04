// docs:lock (R7): lock a file by hash so a changed question bank is detected.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  Cannot,
  finish,
  guarded,
  isInside,
  parseArgs,
  readBounded,
  rootOf,
  sha256,
} from './lib.ts';

export type LockState = 'ok' | 'missing' | 'changed' | 'malformed';

export function lockState(file: string): LockState {
  const hash = sha256(readBounded(file, 10 * 1024 * 1024, 'R7'));
  const lock = file + '.sha256';
  if (!existsSync(lock)) return 'missing';
  const m = /^([0-9a-f]{64}) {2}[^\n]+\n?$/.exec(readFileSync(lock, 'utf8'));
  if (!m) return 'malformed';
  return m[1] === hash ? 'ok' : 'changed';
}

function main(): void {
  guarded('lock', 'R7', () => {
    const a = parseArgs(process.argv.slice(2), 'R7', ['--root'], ['--check', '--force']);
    if (a.positional.length !== 1) throw new Cannot('R7', 'exactly one file expected');
    const root = rootOf(a);
    const file = resolve(root, a.positional[0]!);
    if (!isInside(root, file)) throw new Cannot('R7', 'file outside the root');
    const state = lockState(file);
    if (a.flags.has('--check')) {
      if (state === 'ok') finish('lock', []);
      if (state === 'malformed') throw new Cannot('R7', 'malformed lock file');
      finish('lock', [state === 'missing' ? 'R7 no lock file' : 'R7 locked bank changed']);
    }
    if (state === 'malformed') throw new Cannot('R7', 'malformed lock file');
    if (state === 'changed' && !a.flags.has('--force')) finish('lock', ['R7 locked bank changed']);
    if (state !== 'ok')
      writeFileSync(file + '.sha256', `${sha256(readFileSync(file))}  ${basename(file)}\n`);
    finish('lock', []);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
