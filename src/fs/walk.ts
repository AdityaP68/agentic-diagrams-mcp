// Read-only filesystem walker. All access goes through the Sandbox; limits truncate and say so (never silent).
import ignore, { type Ignore } from 'ignore';
import { posix, join } from 'node:path';
import type { Sandbox } from '../sandbox.ts';
import { languageOf } from './langs.ts';

export interface FsNode {
  name: string;
  kind: 'dir' | 'file';
  /** Bytes (directories: sum of descendants). */
  size: number;
  /** Lines of text (only when requested); directories: sum. */
  loc?: number;
  lang?: string;
  /** Files below (directories) or 1 (files). */
  files: number;
  children?: FsNode[];
  /** Directory deeper than maxDepth: listed but not entered. */
  unexplored?: boolean;
  /** Listing stopped early (file/time cap): some children are missing. */
  partial?: boolean;
  /** Folded by collapseBelow. */
  collapsed?: boolean;
}

export interface Skipped {
  ignored: number;
  secret: number;
  symlink: number;
  special: number;
  binary: number;
  tooLarge: number;
  unreadable: number;
  hostileName: number;
}

export interface WalkOptions {
  maxDepth: number;
  maxFiles: number;
  maxFileBytes: number;
  respectGitignore: boolean;
  loc: boolean;
  timeoutMs: number;
}

export interface WalkResult {
  root: FsNode;
  counts: { files: number; dirs: number; bytes: number; loc: number };
  skipped: Skipped;
  truncated: string[];
}

interface Level {
  /** Path of the directory holding this .gitignore, relative to the walk root ('' for the root). */
  base: string;
  ig: Ignore;
}

const YIELD_EVERY = 200;
const MAX_GITIGNORE_BYTES = 256 * 1024;
const MAX_GITIGNORE_LINES = 5_000;
const SNIFF = 8192;

function countNewlines(buf: Buffer): number {
  let n = 0;
  for (let i = 0; i < buf.length; i++) if (buf[i] === 10) n++;
  return n;
}

function countLines(buf: Buffer): { loc: number; binary: boolean } {
  const n = Math.min(buf.length, SNIFF);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return { loc: 0, binary: true };
  if (buf.length === 0) return { loc: 0, binary: false };
  let lines = 0;
  for (let i = 0; i < buf.length; i++) if (buf[i] === 10) lines++;
  if (buf[buf.length - 1] !== 10) lines++;
  return { loc: lines, binary: false };
}

/**
 * Git semantics: patterns from deeper .gitignore files override shallower ones. `ignore` also tests a path's
 * ancestors; since we only enter directories that are not ignored overall, a match caused only by an ancestor
 * (same rule as the parent directory's) was already overridden by a deeper file and must not count here.
 */
function isIgnored(stack: Level[], rel: string, isDir: boolean): boolean {
  let result = false;
  for (const level of stack) {
    const sub = level.base === '' ? rel : rel.slice(level.base.length + 1);
    const t = level.ig.test(isDir ? `${sub}/` : sub);
    if (t.ignored) {
      const slash = sub.lastIndexOf('/');
      if (slash > 0) {
        const pt = level.ig.test(`${sub.slice(0, slash)}/`);
        if (pt.ignored && pt.rule?.pattern === t.rule?.pattern) continue; // caused by an ancestor only
      }
      result = true;
    } else if (t.unignored) result = false;
  }
  return result;
}

function markUnexplored(n: FsNode): void {
  n.unexplored = true;
  delete n.children;
}

export async function walk(sandbox: Sandbox, rootAbs: string, o: WalkOptions): Promise<WalkResult> {
  const end = Date.now() + o.timeoutMs;
  const skipped: Skipped = {
    ignored: 0,
    secret: 0,
    symlink: 0,
    special: 0,
    binary: 0,
    tooLarge: 0,
    unreadable: 0,
    hostileName: 0,
  };
  const truncated = new Set<string>();
  const counts = { files: 0, dirs: 0, bytes: 0, loc: 0 };
  const rootNode: FsNode = {
    name: posix.basename(rootAbs) || rootAbs,
    kind: 'dir',
    size: 0,
    files: 0,
    children: [],
  };

  type Frame = { node: FsNode; abs: string; rel: string; depth: number; stack: Level[] };
  const frames: Frame[] = [{ node: rootNode, abs: rootAbs, rel: '', depth: 0, stack: [] }];
  let visited = 0;

  while (frames.length) {
    if (Date.now() > end) {
      truncated.add('timeout');
      break;
    }
    if (counts.dirs >= o.maxFiles) {
      truncated.add('maxDirs');
      break;
    }
    if (truncated.has('maxFiles')) break;
    if (++visited % YIELD_EVERY === 0) await new Promise<void>((r) => setImmediate(r));
    const f = frames.pop()!;
    let listing;
    try {
      listing = sandbox.listDirDetailed(f.abs, end);
    } catch (e) {
      if (f.node === rootNode) throw e;
      skipped.unreadable++;
      markUnexplored(f.node);
      continue;
    }
    counts.dirs++;
    skipped.secret += listing.hiddenSecret;
    skipped.hostileName += listing.hiddenName;
    if (listing.timedOut) {
      truncated.add('timeout');
      f.node.partial = true;
    }

    let stack = f.stack;
    if (
      o.respectGitignore &&
      listing.entries.some((e) => e.kind === 'file' && e.name === '.gitignore')
    ) {
      try {
        const buf = sandbox.readFile(join(f.abs, '.gitignore'));
        if (buf.length > MAX_GITIGNORE_BYTES || countNewlines(buf) > MAX_GITIGNORE_LINES) {
          // pathological pattern files make every match call slow: skip it, and say so (ignoring is incomplete)
          skipped.unreadable++;
          truncated.add('gitignore');
        } else stack = [...stack, { base: f.rel, ig: ignore().add(buf.toString('utf8')) }];
      } catch {
        skipped.unreadable++; // an unreadable .gitignore must not silently disable ignoring: counted
        truncated.add('gitignore');
      }
    }

    const childDirs: Frame[] = [];
    let seen = 0;
    for (const e of listing.entries) {
      if (++seen % 256 === 0 && Date.now() > end) {
        truncated.add('timeout');
        f.node.partial = true;
        break;
      }
      if (e.name.toLowerCase() === '.git') continue;
      const rel = f.rel === '' ? e.name : `${f.rel}/${e.name}`;
      if (e.kind === 'symlink') {
        skipped.symlink++;
        continue;
      }
      if (e.kind === 'other') {
        skipped.special++;
        continue;
      }
      if (o.respectGitignore && stack.length) {
        let ignored: boolean;
        try {
          ignored = isIgnored(stack, rel, e.kind === 'dir');
        } catch {
          skipped.hostileName++;
          continue;
        }
        if (ignored) {
          skipped.ignored++;
          continue;
        }
      }
      if (e.kind === 'dir') {
        const node: FsNode = { name: e.name, kind: 'dir', size: 0, files: 0, children: [] };
        f.node.children!.push(node);
        if (f.depth + 1 > o.maxDepth) {
          markUnexplored(node);
          truncated.add('maxDepth');
        } else {
          childDirs.push({ node, abs: join(f.abs, e.name), rel, depth: f.depth + 1, stack });
        }
        continue;
      }
      // file
      if (counts.files >= o.maxFiles) {
        truncated.add('maxFiles');
        f.node.partial = true;
        continue; // keep listing so later directories still appear (as unexplored)
      }
      const node: FsNode = {
        name: e.name,
        kind: 'file',
        size: e.size,
        files: 1,
        lang: languageOf(e.name),
      };
      if (o.loc) {
        if (e.size > o.maxFileBytes) skipped.tooLarge++;
        else {
          try {
            const r = countLines(sandbox.readFile(join(f.abs, e.name)));
            if (r.binary) skipped.binary++;
            node.loc = r.loc;
            counts.loc += r.loc;
          } catch {
            skipped.unreadable++;
            node.loc = 0;
          }
        }
        node.loc ??= 0;
      }
      counts.files++;
      counts.bytes += e.size;
      f.node.children!.push(node);
    }
    // depth-first in sorted order: push in reverse so the first directory is processed first
    for (let i = childDirs.length - 1; i >= 0; i--) frames.push(childDirs[i]!);
  }
  // directories that were queued but never listed must not look empty
  for (const f of frames) markUnexplored(f.node);

  // directories first, then files (entries are sorted by name; the stable partition keeps that order).
  // Recursion depth is bounded by maxDepth (<= 64).
  const finish = (n: FsNode): void => {
    if (!n.children) return;
    const dirs: FsNode[] = [];
    const files: FsNode[] = [];
    for (const c of n.children) (c.kind === 'dir' ? dirs : files).push(c);
    n.children = [...dirs, ...files];
    for (const c of dirs) {
      finish(c);
      n.size += c.size;
      n.files += c.files;
      if (c.loc !== undefined) n.loc = (n.loc ?? 0) + c.loc;
    }
    for (const c of files) {
      n.size += c.size;
      n.files += 1;
      if (c.loc !== undefined) n.loc = (n.loc ?? 0) + c.loc;
    }
    if (o.loc && n.loc === undefined) n.loc = 0;
  };
  finish(rootNode);
  return { root: rootNode, counts, skipped, truncated: [...truncated].sort() };
}
