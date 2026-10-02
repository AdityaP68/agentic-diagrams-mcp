// Sandbox: the only way analyzers/renderers touch the filesystem. Deny by default.
//  - reads: only inside configured roots, after symlink resolution; secret files are never readable.
//    Use readFile()/listDir(): they re-check every entry and open with O_NOFOLLOW (no path-string handoff).
//  - writes: a plain filename inside the single output dir (writeOutFile refuses symlinks and hard links)
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  readdirSync,
  realpathSync,
  writeSync,
  ftruncateSync,
} from 'node:fs';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { Config } from './config.ts';
import { DiagramError, safeGot } from './errors.ts';

const MAX_PATH = 4096;
// Unicode look-alikes for "." "/" "\" that could smuggle traversal past naive checks.
const LOOKALIKES = /[․‥∕∖⧸⧵．／＼。]/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
const ENCODED = /%(2e|2f|5c|00)/i;

const SECRET_NAME = [
  /(^|\.)env$/i, // .env, prod.env
  /^\.env/i, // .env.local, .envrc
  /\.(pem|key|p12|pfx|jks|keystore|asc|gpg|kdbx|tfstate|tfvars)(\..*)?$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)/i, // id_rsa, id_rsa.bak, id_ed25519_sk
  /^\.(npmrc|yarnrc(\.yml)?|pypirc|netrc|pgpass|git-credentials|htpasswd|bash_history|zsh_history)/i,
  /^(credentials|secrets?)(\..*)?$/i,
  /^service[-_]?account.*\.json$/i,
];
const SECRET_DIRS = new Set(['.ssh', '.gnupg', '.aws', '.kube', '.docker', '.azure', '.gcloud']);
const SECRET_PATHS = [/(^|\/)\.config\/(gh|gcloud)(\/|$)/i, /(^|\/)\.git\/(config|credentials)$/i];

const OUT_EXT = new Set(['.svg', '.png', '.pdf', '.dot', '.mmd', '.d2', '.json', '.md']);
const OUT_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;

const denied = (message: string, hint?: string) =>
  new DiagramError('PATH_DENIED', message, { hint });

export function isSecretPath(p: string): boolean {
  const parts = p.split(sep).filter(Boolean);
  const lower = parts.map((x) => x.toLowerCase());
  return (
    lower.some((part) => SECRET_DIRS.has(part)) ||
    SECRET_NAME.some((re) => re.test(basename(p))) ||
    SECRET_PATHS.some((re) => re.test(parts.join('/')))
  );
}

/** True when `p` equals `root` or is inside it. Names that merely start with ".." (e.g. "..foo") are inside. */
export function inside(root: string, p: string): boolean {
  const rel = relative(root, p);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** Resolve the longest existing prefix of `abs` through symlinks, then re-append the missing tail. */
export function realPrefix(abs: string): string {
  let cur = abs;
  const tail: string[] = [];
  for (;;) {
    try {
      return join(realpathSync.native(cur), ...tail.reverse());
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      const parent = resolve(cur, '..');
      if ((code !== 'ENOENT' && code !== 'ENOTDIR') || parent === cur) throw e;
      tail.push(basename(cur));
      cur = parent;
    }
  }
}

export interface SandboxConfig extends Pick<Config, 'readRoots' | 'outDir'> {
  maxFileBytes?: number;
}

export class Sandbox {
  constructor(private readonly cfg: SandboxConfig) {}

  /**
   * Resolve a user-supplied path for reading. Order matters: lexical checks, lexical containment,
   * symlink-resolved containment (also for missing paths, so nothing outside the roots leaks existence),
   * secrets, then existence.
   */
  resolveReadPath(input: unknown): string {
    if (typeof input !== 'string' || input.length === 0)
      throw denied('path must be a non-empty string');
    if (input.length > MAX_PATH) throw denied('path too long');
    if (CONTROL.test(input)) throw denied('path contains control characters');
    if (LOOKALIKES.test(input)) throw denied('path contains look-alike dot or slash characters');
    if (ENCODED.test(input))
      throw denied('path contains percent-encoded separators or dots', 'pass the decoded path');
    if (input.includes('\\'))
      throw denied('backslashes are not allowed in paths', 'use forward slashes');
    if (input.split('/').includes('..'))
      throw denied('parent-directory segments ("..") are not allowed');

    const abs = resolve(this.cfg.readRoots[0] ?? '/', input.normalize('NFC'));
    const root = this.cfg.readRoots.find((r) => inside(r, abs));
    const hint = 'see the configured readRoots';
    if (!root) throw denied('path is outside the allowed read roots', hint);
    if (isSecretPath(relative(root, abs))) throw denied('secret files are never read');

    let real: string;
    try {
      real = realpathSync.native(abs);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ELOOP') throw denied('symlink loop');
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        // a missing path under an escaping symlink must not reveal existence outside the roots
        let probe: string;
        try {
          probe = realPrefix(abs);
        } catch {
          throw denied('path cannot be resolved');
        }
        if (!this.cfg.readRoots.some((r) => inside(r, probe)))
          throw denied('path resolves (via symlink) outside the allowed read roots', hint);
        throw new DiagramError('NOT_FOUND', 'path does not exist', {
          path: String(safeGot(input)),
        });
      }
      throw denied('path cannot be resolved');
    }
    const realRoot = this.cfg.readRoots.find((r) => inside(r, real));
    if (!realRoot) throw denied('path resolves (via symlink) outside the allowed read roots', hint);
    if (isSecretPath(relative(realRoot, real))) throw denied('secret files are never read');
    return real;
  }

  /** Read a file inside the roots. Opens with O_NOFOLLOW and enforces the size cap on the open fd. */
  readFile(input: string): Buffer {
    const real = this.resolveReadPath(input);
    const max = this.cfg.maxFileBytes ?? 2_000_000;
    let fd: number;
    try {
      fd = openSync(real, constants.O_RDONLY | constants.O_NOFOLLOW);
    } catch {
      throw denied('file cannot be opened (symlink swapped or unreadable)');
    }
    try {
      const st = fstatSync(fd);
      if (!st.isFile()) throw denied('not a regular file');
      if (st.size > max)
        throw new DiagramError('LIMIT_EXCEEDED', 'file too large', {
          expected: `<= ${max} bytes`,
          got: st.size,
        });
      const buf = Buffer.alloc(st.size);
      let off = 0;
      while (off < buf.length) {
        const n = readSync(fd, buf, off, buf.length - off, off);
        if (n === 0) break;
        off += n;
      }
      return buf.subarray(0, off);
    } finally {
      closeSync(fd);
    }
  }

  /** List a directory inside the roots; secret entries are omitted (never exposed, not even by name). */
  listDir(input: string): { name: string; isDir: boolean }[] {
    const real = this.resolveReadPath(input);
    return readdirSync(real, { withFileTypes: true })
      .filter((e) => !isSecretPath(e.name) && !LOOKALIKES.test(e.name) && !CONTROL.test(e.name))
      .map((e) => ({ name: e.name, isDir: e.isDirectory() }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  /** Resolve an output filename (not a path) inside the output directory. */
  resolveOutPath(name: unknown): string {
    if (typeof name !== 'string' || !OUT_NAME.test(name))
      throw denied('output name must be a plain filename ([A-Za-z0-9._-], max 200 chars)');
    if (name.includes('..')) throw denied('output name must not contain ".."');
    const ext = name.slice(name.lastIndexOf('.')).toLowerCase();
    if (!OUT_EXT.has(ext))
      throw denied(`output extension not allowed: ${ext}`, `allowed: ${[...OUT_EXT].join(' ')}`);
    let dirStat;
    try {
      dirStat = lstatSync(this.cfg.outDir);
    } catch {
      dirStat = undefined; // not created yet; created by the writer
    }
    if (dirStat?.isSymbolicLink()) throw denied('output directory is a symlink');
    const target = join(this.cfg.outDir, name);
    try {
      if (lstatSync(target).isSymbolicLink()) throw denied('output target is a symlink');
    } catch (e) {
      if (e instanceof DiagramError) throw e;
    }
    return target;
  }

  /** Write an output file: no symlink following, no hard-linked targets, atomic enough for deterministic content. */
  writeOutFile(name: string, data: string | Uint8Array): string {
    const target = this.resolveOutPath(name);
    mkdirSync(this.cfg.outDir, { recursive: true });
    let fd: number;
    try {
      // O_NONBLOCK: opening a FIFO for writing must fail fast instead of blocking the whole server
      fd = openSync(
        target,
        constants.O_WRONLY | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK,
        0o644,
      );
    } catch {
      throw denied('output target cannot be opened (not a regular file, or a symlink)');
    }
    try {
      const st = fstatSync(fd);
      if (!st.isFile()) throw denied('output target is not a regular file');
      if (st.nlink > 1) throw denied('output target is hard-linked elsewhere');
      ftruncateSync(fd, 0);
      const buf = typeof data === 'string' ? Buffer.from(data) : data;
      for (let off = 0; off < buf.length;) off += writeSync(fd, buf, off);
    } finally {
      closeSync(fd);
    }
    return target;
  }
}

export interface Limits {
  maxNodes: number;
  maxEdges: number;
  timeoutMs: number;
}

export function assertWithin(what: string, n: number, max: number): void {
  if (n > max)
    throw new DiagramError('LIMIT_EXCEEDED', `${what} ${n} exceeds limit ${max}`, {
      expected: `<= ${max}`,
      got: n,
      hint: 'collapse, filter or focus the graph first (transform_graph)',
    });
}

/** Reject if `work` does not settle in time. Cannot interrupt synchronous CPU work; analyzers must also check deadlines. */
export async function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, rej) => {
        timer = setTimeout(
          () =>
            rej(
              new DiagramError('TIMEOUT', `${label} exceeded ${ms} ms`, {
                expected: `<= ${ms} ms`,
              }),
            ),
          ms,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Cooperative deadline for long synchronous loops. */
export function deadline(ms: number, label: string): () => void {
  const end = Date.now() + ms;
  return () => {
    if (Date.now() > end)
      throw new DiagramError('TIMEOUT', `${label} exceeded ${ms} ms`, { expected: `<= ${ms} ms` });
  };
}
