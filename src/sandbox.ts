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
  opendirSync,
  openSync,
  readSync,
  readdirSync,
  realpathSync,
  statSync,
  writeSync,
  ftruncateSync,
  unlinkSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { Config } from './config.ts';
import { DiagramError, safeGot } from './errors.ts';
import { createHash } from 'node:crypto';
import { requestStore, throwIfCancelled, type RecordedFile } from './request-context.ts';

const MAX_PATH = 4096;
// Unicode look-alikes for "." "/" "\" that could smuggle traversal past naive checks.
const LOOKALIKES = /[․‥∕∖⧸⧵．／＼。]/;
// C0/DEL plus zero-width, bidi override/isolate and BOM characters (they can disguise names)
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/;
const ENCODED = /%(2e|2f|5c|00)/i;

// Name rules judge FILES. A directory is judged by SECRET_DIRS, SECRET_PATHS and the dot-prefixed rules below only:
// a plain directory named `env` (axios `lib/env`) is source code, not a secret; its files are judged on their own names.
const FILE_ONLY_NAME = /(^|\.)env$/i; // .env, prod.env
const SECRET_NAME = [
  /^\.env/i, // .env.local, .envrc, and a `.env` directory (virtualenv style)
  /\.(pem|key|p12|pfx|jks|keystore|asc|gpg|kdbx|tfstate|tfvars)(\..*)?$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)/i, // id_rsa, id_rsa.bak, id_ed25519_sk
  /^\.(npmrc|yarnrc(\.yml)?|pypirc|netrc|pgpass|git-credentials|htpasswd|bash_history|zsh_history)/i,
  /^(credentials|secrets?)(\..*)?$/i,
  /^service[-_]?account.*\.json$/i,
];
const SECRET_DIRS = new Set(['.ssh', '.gnupg', '.aws', '.kube', '.docker', '.azure', '.gcloud']);
const SECRET_PATHS = [
  /(^|\/)\.config\/(gh|gcloud)(\/|$)/i,
  /(^|\/)\.git\/(modules\/.+\/)?(config|config\.worktree|credentials)$/i,
];

const OUT_EXT = new Set(['.svg', '.png', '.pdf', '.dot', '.mmd', '.d2', '.json', '.md']);
const OUT_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;

const denied = (message: string, hint?: string) =>
  new DiagramError('PATH_DENIED', message, { hint });

/** `isDir`: the last component is a directory (the file-only name rule does not apply to it). */
export function isSecretPath(p: string, isDir = false): boolean {
  const parts = p.split(sep).filter(Boolean);
  const lower = parts.map((x) => x.toLowerCase());
  const name = basename(p);
  return (
    lower.some((part) => SECRET_DIRS.has(part)) ||
    (!isDir && FILE_ONLY_NAME.test(name)) ||
    SECRET_NAME.some((re) => re.test(name)) ||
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

export interface DirEntry {
  name: string;
  kind: 'file' | 'dir' | 'symlink' | 'other';
  size: number;
}
export interface DirListing {
  entries: DirEntry[];
  hiddenSecret: number;
  hiddenName: number;
  /** The deadline passed while listing: the entry list is incomplete. */
  timedOut: boolean;
}

export interface SandboxConfig extends Pick<Config, 'readRoots' | 'outDir' | 'secretAnchor'> {
  maxFileBytes?: number;
  /** The configured graph limits, for code that draws a graph it did not parse itself. */
  limits?: Pick<Config['limits'], 'maxNodes' | 'maxEdges'>;
  /** `daily`: output goes to a folder per local date inside outDir and a record is kept; default `flat` (v1). */
  outLayout?: 'daily' | 'flat';
  /** The clock (tests inject one). */
  now?: () => Date;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const RECENT_DAYS = 60;
/** Directory entries looked at when searching older day folders (a hostile output directory may hold millions). */
const MAX_SCAN = 5_000;
const INDEX_NAME = 'index.jsonl';
const FAILURES_NAME = 'failures.jsonl';
/** Failures stop being recorded for a day at this size: a loop of bad calls must not fill the disk. */
const MAX_FAILURES_BYTES = 1_000_000;
const validDay = (s: string): boolean => {
  const m = DAY.exec(s);
  return !!m && Number(m[2]) >= 1 && Number(m[2]) <= 12 && Number(m[3]) >= 1 && Number(m[3]) <= 31;
};

/** Remember a written file for the call's record (the latest write of a name replaces the earlier one). */
function noteFile(f: RecordedFile): void {
  const st = requestStore();
  if (!st) return;
  const i = st.files.findIndex((x) => x.name === f.name);
  if (i >= 0) st.files.splice(i, 1);
  st.files.push(f);
}

export class Sandbox {
  /**
   * The output directory as it resolved when the server started (symlinks in any ancestor followed once, here).
   * Every later use must still resolve to exactly this path: an ancestor replaced by a symlink afterwards is
   * refused, never followed (audit finding F1).
   */
  private readonly outCanon: string;

  constructor(private readonly cfg: SandboxConfig) {
    let canon = resolve(cfg.outDir);
    try {
      canon = realPrefix(canon);
    } catch {
      // unresolvable now: keep the lexical path; every use below still compares against it
    }
    this.outCanon = canon;
  }

  /** The output directory, after checking it still resolves to the path fixed at start. */
  private outRoot(): string {
    const root = this.cfg.outDir;
    try {
      if (lstatSync(root).isSymbolicLink()) throw denied('output directory is a symlink');
    } catch (e) {
      if (e instanceof DiagramError) throw e;
    }
    let now: string;
    try {
      now = realPrefix(this.outCanon);
    } catch {
      throw denied('output directory cannot be resolved');
    }
    if (now !== this.outCanon) throw denied('output directory changed since the server started');
    return this.outCanon;
  }

  /** The day folder of the current call ('' in the flat layout): fixed at the call's first use. */
  private day(): string {
    if (this.cfg.outLayout !== 'daily') return '';
    const st = requestStore();
    if (st?.day) return st.day;
    const d = (this.cfg.now ?? (() => new Date()))();
    const pad = (n: number): string => String(n).padStart(2, '0');
    const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    if (st) st.day = day;
    return day;
  }

  /** The directory output goes to: the output directory, or its folder for `day`. A symlink there is refused. */
  protected outBase(day: string): string {
    const root = this.outRoot();
    if (!day) return root;
    const dir = join(root, day);
    try {
      const st = lstatSync(dir);
      if (st.isSymbolicLink()) throw denied('output day folder is a symlink');
      if (!st.isDirectory()) throw denied('output day folder is not a directory');
    } catch (e) {
      if (e instanceof DiagramError) throw e;
    }
    return dir;
  }

  /** Whether this layout keeps a record of the calls. */
  get recording(): boolean {
    return this.cfg.outLayout === 'daily';
  }

  get limits(): SandboxConfig['limits'] {
    return this.cfg.limits;
  }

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
    // lenient first (a directory named `env` is fine); the strict file judgement follows once the kind is known
    if (this.isSecret(root, abs, true)) throw denied('secret files are never read');

    let real: string;
    try {
      real = realpathSync.native(abs);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        // a missing secret name stays PATH_DENIED (no existence oracle)
        if (this.isSecret(root, abs)) throw denied('secret files are never read');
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
    let realIsDir = false;
    try {
      realIsDir = statSync(real).isDirectory();
    } catch {
      /* judged as a file */
    }
    if (this.isSecret(realRoot, real, realIsDir)) throw denied('secret files are never read');
    // a link NAMED like a secret file stays denied when it leads to a file (as listings already hide it)
    if (!realIsDir && this.isSecret(root, abs)) throw denied('secret files are never read');
    return real;
  }

  /** Read a file inside the roots. Opens with O_NOFOLLOW and enforces the size cap on the open fd. */
  readFile(input: string): Buffer {
    const real = this.resolveReadPath(input);
    const max = this.cfg.maxFileBytes ?? 2_000_000;
    let fd: number;
    try {
      // O_NONBLOCK: opening a FIFO for reading would otherwise block the whole event loop until a writer appears
      fd = openSync(real, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    } catch {
      throw denied('file cannot be opened (symlink swapped or unreadable)');
    }
    try {
      const st = fstatSync(fd);
      if (!st.isFile()) throw denied('not a regular file');
      // the kind was judged in resolveReadPath; a directory swapped for a file since then is judged as a file now
      const realRoot = this.cfg.readRoots.find((r) => inside(r, real));
      if (!realRoot || this.isSecret(realRoot, real)) throw denied('secret files are never read');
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

  /**
   * Raw directory entry kinds (Dirent types, no lstat, nothing filtered or hidden): for validators that must see
   * EVERY entry, e.g. a git object store allowlist. Sorted by code unit.
   */
  listKinds(input: string): { name: string; kind: DirEntry['kind'] }[] {
    const real = this.resolveReadPath(input);
    let dirents;
    try {
      dirents = readdirSync(real, { withFileTypes: true });
    } catch {
      throw denied('directory cannot be read');
    }
    return dirents
      .map((e) => ({
        name: e.name,
        kind: (e.isSymbolicLink()
          ? 'symlink'
          : e.isDirectory()
            ? 'dir'
            : e.isFile()
              ? 'file'
              : 'other') as DirEntry['kind'],
      }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  /** Secret judged below the read root AND below the configured anchor, so narrowing a root cannot hide a segment. */
  private isSecret(root: string, abs: string, isDir = false): boolean {
    if (isSecretPath(relative(root, abs), isDir)) return true;
    const a = this.cfg.secretAnchor;
    return a !== undefined && inside(a, abs) && isSecretPath(relative(a, abs), isDir);
  }

  /** True when an already-resolved path (from resolveReadPath) is a directory. */
  isDirectory(resolved: string): boolean {
    return statSync(resolved).isDirectory();
  }

  /** List a directory inside the roots; secret entries are omitted (never exposed, not even by name). */
  listDir(input: string): { name: string; isDir: boolean }[] {
    const real = this.resolveReadPath(input);
    const root = this.cfg.readRoots.find((r) => inside(r, real)) ?? real;
    return readdirSync(real, { withFileTypes: true })
      .filter(
        (e) =>
          !this.isSecret(root, join(real, e.name), e.isDirectory()) &&
          !LOOKALIKES.test(e.name) &&
          !CONTROL.test(e.name),
      )
      .map((e) => ({ name: e.name, isDir: e.isDirectory() }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  /**
   * List a directory with entry types and file sizes (lstat; symlinks are reported, never followed).
   * Secret entries and names with control/look-alike characters are omitted and only counted, never named.
   */
  listDirDetailed(input: string, endMs?: number): DirListing {
    const real = this.resolveReadPath(input);
    const root = this.cfg.readRoots.find((r) => inside(r, real)) ?? real;
    let dirents;
    try {
      dirents = readdirSync(real, { withFileTypes: true });
    } catch {
      throw denied('directory cannot be read');
    }
    const entries: DirEntry[] = [];
    let hiddenSecret = 0;
    let hiddenName = 0;
    let timedOut = false;
    let n = 0;
    for (const e of dirents) {
      if (endMs !== undefined && ++n % 512 === 0 && Date.now() > endMs) {
        timedOut = true;
        break;
      }
      // judged by the path below the read root, so e.g. ".config/gh" is secret even when ".config" is the root's child
      if (this.isSecret(root, join(real, e.name), e.isDirectory())) {
        hiddenSecret++;
        continue;
      }
      // names that resolveReadPath would refuse could never be entered: treat them like other hostile names
      if (
        LOOKALIKES.test(e.name) ||
        CONTROL.test(e.name) ||
        ENCODED.test(e.name) ||
        e.name.includes('\\')
      ) {
        hiddenName++;
        continue;
      }
      if (e.isSymbolicLink()) entries.push({ name: e.name, kind: 'symlink', size: 0 });
      else if (e.isDirectory()) entries.push({ name: e.name, kind: 'dir', size: 0 });
      else if (e.isFile()) {
        let size = 0;
        try {
          size = lstatSync(join(real, e.name)).size;
        } catch {
          /* vanished between readdir and lstat: size 0 */
        }
        entries.push({ name: e.name, kind: 'file', size });
      } else entries.push({ name: e.name, kind: 'other', size: 0 });
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return { entries, hiddenSecret, hiddenName, timedOut };
  }

  /** A plain output filename, validated (no path, no traversal, a known extension). */
  private validOutName(name: unknown): string {
    if (typeof name !== 'string' || !OUT_NAME.test(name))
      throw denied('output name must be a plain filename ([A-Za-z0-9._-], max 200 chars)');
    if (name.includes('..')) throw denied('output name must not contain ".."');
    const ext = name.slice(name.lastIndexOf('.')).toLowerCase();
    if (!OUT_EXT.has(ext))
      throw denied(`output extension not allowed: ${ext}`, `allowed: ${[...OUT_EXT].join(' ')}`);
    return name;
  }

  /** Resolve an output filename (not a path) inside the output directory (today's folder in the daily layout). */
  resolveOutPath(name: unknown): string {
    const file = this.validOutName(name);
    const target = join(this.outBase(this.day()), file);
    try {
      if (lstatSync(target).isSymbolicLink()) throw denied('output target is a symlink');
    } catch (e) {
      if (e instanceof DiagramError) throw e;
    }
    return target;
  }

  /** Day folders before `today`, newest first: a bounded scan, and a folder dated in the future is never used. */
  private olderDays(today: string): string[] {
    const found: string[] = [];
    let dir;
    try {
      dir = opendirSync(this.outRoot());
    } catch {
      return found; // no output directory yet
    }
    try {
      for (let n = 0; n < MAX_SCAN; n++) {
        const e = dir.readSync();
        if (!e) break;
        if (e.isDirectory() && validDay(e.name) && e.name < today) found.push(e.name);
      }
    } finally {
      dir.closeSync();
    }
    return found.sort().reverse().slice(0, RECENT_DAYS);
  }

  /**
   * Where a name given to readOutFile may live, in search order: [day folder or '' for flat, file name, whether
   * the caller named the folder]. Lazy: today's folder is tried before anything is listed.
   */
  private *readCandidates(name: unknown): Generator<[string, string, boolean]> {
    if (typeof name === 'string' && name.includes('/')) {
      const [dayPart, file, ...rest] = name.split('/');
      if (rest.length || !dayPart || !validDay(dayPart))
        throw denied(
          'output name must be a plain filename, optionally prefixed with its day folder',
        );
      yield [dayPart, this.validOutName(file), true];
      return;
    }
    const file = this.validOutName(name);
    if (this.cfg.outLayout !== 'daily') {
      yield ['', file, false];
      return;
    }
    const today = this.day();
    yield [today, file, false];
    for (const d of this.olderDays(today)) yield [d, file, false];
    yield ['', file, false];
  }

  /**
   * Read back a file this server wrote into the output directory (e.g. a saved Graph IR `.json`): a plain
   * filename (looked up today, then in the newest day folders, then in the flat directory) or `<day>/<filename>`;
   * regular files only, O_NOFOLLOW, size-capped on the open fd. Never reaches outside outDir.
   */
  readOutFile(name: unknown, maxBytes = this.cfg.maxFileBytes ?? 2_000_000): Buffer {
    this.outRoot(); // a changed output directory is an error, not 'not found'
    let fd: number | undefined;
    for (const [day, file, explicit] of this.readCandidates(name)) {
      let target: string;
      try {
        target = join(this.outBase(day), file);
      } catch (e) {
        if (explicit) throw e; // a folder the caller named must be refused loudly
        continue; // a planted symlink or file where a day folder should be is simply not searched
      }
      try {
        fd = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        break;
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (code === 'ENOENT' || code === 'ENOTDIR') continue;
        throw denied('output file cannot be opened (not a regular file, or a symlink)');
      }
    }
    if (fd === undefined)
      throw new DiagramError('NOT_FOUND', 'no such file in the output directory', {
        path: String(safeGot(name)),
      });
    try {
      const st = fstatSync(fd);
      if (!st.isFile()) throw denied('not a regular file');
      if (st.size > maxBytes)
        throw new DiagramError('LIMIT_EXCEEDED', 'file too large', {
          expected: `<= ${maxBytes} bytes`,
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

  /** Write an output file: no symlink following, no hard-linked targets, atomic enough for deterministic content. */
  writeOutFile(
    name: string,
    data: string | Uint8Array,
    onCreate?: (id: { dev: number; ino: number }) => void,
  ): string {
    return this.writeOut(name, data, onCreate);
  }

  /** Remove `path` only if it is still the very file (device and inode) this call created: never a namesake elsewhere. */
  private unlinkIfSame(path: string, id: { dev: number; ino: number }): void {
    try {
      const now = lstatSync(path);
      if (now.dev === id.dev && now.ino === id.ino) unlinkSync(path);
    } catch {
      // gone already, or not ours
    }
  }

  private writeOut(
    name: string,
    data: string | Uint8Array,
    onCreate?: (id: { dev: number; ino: number }) => void,
  ): string {
    const target = this.resolveOutPath(name);
    let existed = true;
    try {
      lstatSync(target);
    } catch {
      existed = false;
    }
    mkdirSync(dirname(target), { recursive: true });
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
      const id = { dev: st.dev, ino: st.ino };
      if (!existed) onCreate?.(id);
      // O_NOFOLLOW covers the last component only: the folder must still be the real one it was checked to be
      if (realpathSync(dirname(target)) !== join(this.outCanon, this.day())) {
        if (!existed) this.unlinkIfSame(target, id);
        throw denied('output folder changed during the write');
      }
      ftruncateSync(fd, 0);
      const buf = typeof data === 'string' ? Buffer.from(data) : data;
      for (let off = 0; off < buf.length;) off += writeSync(fd, buf, off);
      noteFile({
        name: basename(target),
        bytes: buf.length,
        sha256: createHash('sha256').update(buf).digest('hex'),
      });
    } finally {
      closeSync(fd);
    }
    return target;
  }
  /**
   * Append one line to the day's index.jsonl (daily layout only). Best effort: a record that cannot be written is
   * dropped and never fails the call; the file is opened without following symlinks and must be a regular file.
   */
  appendRecord(line: string): void {
    this.appendLine(INDEX_NAME, line, Number.POSITIVE_INFINITY);
  }

  /** The same for a failed call: the day's failures.jsonl, which stops growing at 1 MB. */
  appendFailure(line: string): void {
    this.appendLine(FAILURES_NAME, line, MAX_FAILURES_BYTES);
  }

  private appendLine(file: string, line: string, maxBytes: number): void {
    if (this.cfg.outLayout !== 'daily') return;
    try {
      const dir = this.outBase(this.day());
      const path = join(dir, file);
      let existed = true;
      try {
        lstatSync(path);
      } catch {
        existed = false;
      }
      mkdirSync(dir, { recursive: true });
      const fd = openSync(
        path,
        constants.O_WRONLY |
          constants.O_CREAT |
          constants.O_APPEND |
          constants.O_NOFOLLOW |
          constants.O_NONBLOCK,
        0o644,
      );
      try {
        const st = fstatSync(fd);
        if (!st.isFile() || st.nlink > 1 || st.size >= maxBytes) return;
        if (realpathSync(dir) !== join(this.outCanon, this.day())) {
          if (!existed) this.unlinkIfSame(path, st); // same check as writeOutFile: the folder must be the real one
          return;
        }
        const buf = Buffer.from(`${line}\n`);
        for (let off = 0; off < buf.length;) off += writeSync(fd, buf, off);
      } finally {
        closeSync(fd);
      }
    } catch {
      // the record is a convenience, never a reason to fail a diagram
    }
  }

  /**
   * Write a set of output files as one unit: every name is validated before the first byte is written, and when a
   * write fails the files THIS call created are removed again (files that existed before are kept, even if they
   * were overwritten). All-or-nothing on error; it is not crash-atomic.
   */
  publishOut(files: { name: string; data: string | Uint8Array }[]): string[] {
    const targets = files.map((f) => this.resolveOutPath(f.name));
    // path -> identity of the file this call created (null until known)
    const created = new Map<string, { dev: number; ino: number } | null>();
    const paths: string[] = [];
    const noted = requestStore() ? [...requestStore()!.files] : undefined;
    try {
      files.forEach((f, i) => {
        let existed = true;
        try {
          lstatSync(targets[i]!);
        } catch {
          existed = false;
        }
        // registered before the write: a failure after the file was created (disk full) must remove it too
        if (!existed) created.set(targets[i]!, null);
        paths.push(
          this.writeOutFile(f.name, f.data, (id) => {
            if (!existed) created.set(targets[i]!, id);
          }),
        );
      });
    } catch (e) {
      const st = requestStore();
      if (st && noted) st.files.splice(0, st.files.length, ...noted);
      for (const [path, id] of created) {
        if (id) this.unlinkIfSame(path, id);
        else {
          // identity unknown (the write failed before it was taken): remove only while the output folder is intact
          try {
            this.outRoot();
            unlinkSync(path);
          } catch {
            // gone already, or the folder changed: leave it
          }
        }
      }
      throw e;
    }
    return paths;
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
    throwIfCancelled();
    if (Date.now() > end)
      throw new DiagramError('TIMEOUT', `${label} exceeded ${ms} ms`, { expected: `<= ${ms} ms` });
  };
}
