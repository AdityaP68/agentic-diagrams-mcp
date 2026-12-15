// Golden files change only through this script, with a stated reason (logged to docs/snapshot-changes.md).
//   npm run snapshots:update -- --reason <text...>                      every test file, as before
//   npm run snapshots:update -- --reason <text...> --files <test file>...   only the listed test files, under the
//                                                                           network guard (scripts/run-guarded.mjs)
// A flag takes the tokens up to the other flag. A scoped run writes goldens from those tests only; the one full gate run
// that follows finds any golden an unlisted test would also have moved.
// The body runs only when this file is the program; importing it (a test does) runs nothing.
import { spawnSync } from 'node:child_process';
import { appendFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TEST_FILE = /^test\/[A-Za-z0-9._/-]+\.test\.ts$/;

/** The reason is missing or blank: the old script exited 1 here (other usage errors exit 2). */
export class MissingReason extends Error {}

/** Reads the call; throws an Error with a message for the person at the keyboard. `exists` decides what exists. */
export function parseArgs(
  argv: readonly string[],
  exists: (p: string) => boolean,
): { reason: string; files: string[] | null } {
  const groups = new Map<string, string[]>();
  let current: string[] | null = null;
  for (const token of argv) {
    if (token === '--reason' || token === '--files') {
      if (groups.has(token)) throw new Error(`${token} given twice`);
      current = [];
      groups.set(token, current);
    } else if (current === null) {
      continue; // anything before the first flag is ignored, as the old script did
    } else if (token.startsWith('--')) {
      throw new Error(`unknown flag ${JSON.stringify(token.slice(0, 40))}`);
    } else {
      current.push(token);
    }
  }
  const reason = (groups.get('--reason') ?? []).join(' ').trim();
  if (reason === '') throw new MissingReason('requires --reason "why the goldens change"');
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(reason)) throw new Error('--reason holds a control character');
  const files = groups.get('--files') ?? null;
  if (files !== null) {
    if (files.length === 0) throw new Error('--files needs at least one test file');
    for (const p of files) {
      const plain =
        TEST_FILE.test(p) && p.split('/').every((s) => s !== '' && s !== '.' && s !== '..');
      if (!plain || p.endsWith('/.test.ts'))
        throw new Error(`--files: ${JSON.stringify(p)} is not a relative test/**/*.test.ts path`);
      if (!exists(p)) throw new Error(`--files: ${p} does not exist`);
    }
  }
  return { reason, files };
}

/** The command that rewrites goldens: every test file, or only these through the network guard. */
export function buildCommand(files: string[] | null): { cmd: string; args: string[] } {
  if (files === null) return { cmd: 'npx', args: ['vitest', 'run', '-u'] };
  return { cmd: 'node', args: ['scripts/run-guarded.mjs', 'vitest', 'run', '-u', ...files] };
}

/** One line of docs/snapshot-changes.md. */
export function logLine(reason: string, files: string[] | null, now: Date): string {
  const scope = files === null ? '' : ` (files: ${files.join(' ')})`;
  return `- ${now.toISOString()} ${reason}${scope}\n`;
}

function main(): void {
  process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
  let call: { reason: string; files: string[] | null };
  try {
    call = parseArgs(process.argv.slice(2), (p) => {
      try {
        return statSync(p).isFile();
      } catch {
        return false;
      }
    });
  } catch (e) {
    console.error(`snapshots:update: ${(e as Error).message}`);
    process.exit(e instanceof MissingReason ? 1 : 2);
  }
  appendFileSync('docs/snapshot-changes.md', logLine(call.reason, call.files, new Date()));
  const { cmd, args } = buildCommand(call.files);
  const r = spawnSync(cmd, args, {
    stdio: 'inherit',
    env: { ...process.env, SNAPSHOT_REASON: call.reason },
  });
  process.exit(r.status ?? 1);
}

/** True only when this file is the program (not imported): `argv[1]` may be missing or not a file. */
function isMain(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

if (isMain()) main();
