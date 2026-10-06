// The only subprocess in the project: a hardened `git` run over a private SHADOW gitdir. See
// docs/knowledge/spec/analyze_git.md (threat model).
//  - The analyzed repository's config, hooks, attributes, aliases and includes are never read by git: git is
//    pointed (GIT_DIR) at a fresh temp directory holding a clean config and refs WE validated, and only the
//    object store is borrowed (GIT_OBJECT_DIRECTORY, after symlink/alternates checks in repo.ts).
//  - Absolute git path (never from the repository or a relative PATH entry), cleared environment, `-c`
//    neutralizers, no external diff/textconv, fixed argv (no user text), cwd = the shadow dir, output byte and
//    time caps, SIGKILL.
import { spawn } from 'node:child_process';
import {
  accessSync,
  constants,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { DiagramError } from '../errors.ts';
import { inside } from '../sandbox.ts';
import type { RepoMeta } from './repo.ts';

export const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
const FIXED_DIRS = ['/usr/bin', '/usr/local/bin', '/opt/homebrew/bin', '/bin'];

/** Absolute path of a trusted git binary, or undefined. Directories inside read roots or the cwd are skipped. */
export function findGit(
  readRoots: string[],
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const override = env.DIAGRAM_MCP_GIT;
  const cand: string[] = [];
  if (override && isAbsolute(override)) cand.push(override);
  const cwd = process.cwd();
  for (const d of (env.PATH ?? '').split(delimiter)) {
    if (!d || !isAbsolute(d)) continue;
    if (inside(cwd, d) || readRoots.some((r) => inside(r, d))) continue;
    cand.push(join(d, 'git'));
  }
  for (const d of FIXED_DIRS) cand.push(join(d, 'git'));
  for (const c of cand) {
    try {
      if (!statSync(c).isFile()) continue;
      accessSync(c, constants.X_OK);
      return c;
    } catch {
      /* next */
    }
  }
  return undefined;
}

export interface ShadowGit {
  dir: string;
  cleanup: () => void;
}

/** Create the private gitdir: clean config, validated refs, optional shallow list. */
export function makeShadow(meta: RepoMeta): ShadowGit {
  const dir = mkdtempSync(join(tmpdir(), 'diagram-mcp-git-'));
  try {
    mkdirSync(join(dir, 'objects'));
    mkdirSync(join(dir, 'refs'));
    writeFileSync(join(dir, 'config'), '[core]\n\trepositoryformatversion = 0\n\tbare = true\n');
    const headRef =
      meta.head.ref && meta.refs.some((r) => r.name === meta.head.ref) ? meta.head.ref : undefined;
    writeFileSync(
      join(dir, 'HEAD'),
      headRef
        ? `ref: ${headRef}\n`
        : meta.head.hash
          ? `${meta.head.hash}\n`
          : 'ref: refs/heads/unborn-placeholder\n',
    );
    // no "peeled" trait: git then peels annotated tags itself
    const lines = ['# pack-refs with: sorted', ...meta.refs.map((r) => `${r.hash} ${r.name}`)];
    writeFileSync(join(dir, 'packed-refs'), `${lines.join('\n')}\n`);
    if (meta.shallow.length) writeFileSync(join(dir, 'shallow'), `${meta.shallow.join('\n')}\n`);
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

const NEUTRAL = [
  'core.fsmonitor=false',
  'core.hooksPath=/dev/null',
  'core.pager=cat',
  'core.askPass=',
  'core.sshCommand=false',
  'core.attributesFile=/dev/null',
  'core.excludesFile=/dev/null',
  'core.commitGraph=false',
  'core.multiPackIndex=false',
  'protocol.allow=never',
  'diff.external=',
  'credential.helper=',
  'log.showSignature=false',
  'gc.auto=0',
  'maintenance.auto=false',
  'safe.directory=*',
];

export function gitEnv(shadow: string, objectsDir: string): Record<string, string> {
  return {
    PATH: '/usr/bin:/bin',
    HOME: shadow,
    XDG_CONFIG_HOME: shadow,
    GIT_DIR: shadow,
    GIT_OBJECT_DIRECTORY: objectsDir,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_ATTR_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    GIT_PAGER: 'cat',
    PAGER: 'cat',
    GIT_OPTIONAL_LOCKS: '0',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_ALLOW_PROTOCOL: '',
    LC_ALL: 'C',
    TZ: 'UTC',
  };
}

export interface GitRun {
  stdout: Buffer;
  /** Output stopped at the byte cap. */
  truncatedBytes: boolean;
  timedOut: boolean;
  code: number | null;
}

/** Run git with a fixed argument list. `args` must contain no untrusted text. */
export function runGit(
  gitBin: string,
  shadow: string,
  objectsDir: string,
  args: string[],
  timeoutMs: number,
  maxBytes = MAX_OUTPUT_BYTES,
): Promise<GitRun> {
  const argv = [...NEUTRAL.flatMap((c) => ['-c', c]), '--no-pager', ...args];
  return new Promise((resolve, reject) => {
    const child = spawn(gitBin, argv, {
      cwd: shadow,
      env: gitEnv(shadow, objectsDir),
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
      windowsHide: true,
    });
    const chunks: Buffer[] = [];
    let bytes = 0;
    let truncatedBytes = false;
    let timedOut = false;
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(
      () => {
        timedOut = true;
        child.kill('SIGKILL');
      },
      Math.max(1, timeoutMs),
    );
    child.stdout.on('data', (d: Buffer) => {
      if (truncatedBytes) return;
      if (bytes + d.length > maxBytes) {
        chunks.push(d.subarray(0, maxBytes - bytes));
        bytes = maxBytes;
        truncatedBytes = true;
        child.kill('SIGKILL');
        return;
      }
      chunks.push(d);
      bytes += d.length;
    });
    child.stderr.on('data', () => {
      /* drained and discarded: git messages can quote paths and content */
    });
    child.once('error', () =>
      finish(() => reject(new DiagramError('INTERNAL', 'git could not be started'))),
    );
    child.once('close', (code) =>
      finish(() => resolve({ stdout: Buffer.concat(chunks), truncatedBytes, timedOut, code })),
    );
  });
}
