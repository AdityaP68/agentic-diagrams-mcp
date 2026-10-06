// Repository metadata read through the Sandbox only: HEAD, refs, packed-refs, shallow. The repository's
// config, hooks and attributes are never read (`.git/config` is a secret path in the sandbox policy and git is
// never pointed at it: see exec.ts). Unsupported layouts are refused with a structured error.
import { join } from 'node:path';
import { DiagramError } from '../errors.ts';
import type { Sandbox } from '../sandbox.ts';

export interface RefEntry {
  name: string; // full name: refs/heads/main
  hash: string; // 40 hex
}
export interface RepoMeta {
  /** Real path of the git directory (inside a read root). */
  gitDir: string;
  /** Real path of the objects directory. */
  objectsDir: string;
  /** `.promisor` packs present: a partial clone, blobs (and so file stats) are missing. */
  partialClone: boolean;
  head: { ref?: string; hash?: string };
  refs: RefEntry[];
  shallow: string[];
  skipped: {
    symbolicRefs: number;
    hostileRefs: number;
    unreadableRefs: number;
    tooManyRefs: number;
  };
}

const HEX40 = /^[0-9a-f]{40}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const MAX_REFS = 5_000;
const MAX_REF_DEPTH = 16;
/** Branch/tag/remote names: letters, digits and a few punctuation marks; git's own rules (no `..`, no `.lock`) are enforced below. */
const REF_NAME = /^refs\/(heads|tags|remotes)\/[\p{L}\p{N}._/+@#=,-]{1,200}$/u;

export function validRefName(n: string): boolean {
  if (!REF_NAME.test(n)) return false;
  if (
    n.includes('..') ||
    n.includes('//') ||
    n.endsWith('/') ||
    n.endsWith('.') ||
    n.endsWith('.lock')
  )
    return false;
  return !n.split('/').some((p) => p === '' || p.startsWith('.') || p.endsWith('.lock'));
}

const bad = (message: string, hint?: string) =>
  new DiagramError('INVALID_INPUT', message, { hint });

const LOOSE_DIR = /^[0-9a-f]{2}$/;
const LOOSE_FILE = /^[0-9a-f]{38}$/;
const PACK_FILE = /^pack-[0-9a-f]{40}\.(pack|idx|rev|keep|promisor|mtimes|bitmap)$/;
const CG_FILE = /^(commit-graph-chain|graph-[0-9a-f]{40}\.graph)$/;
const MAX_STORE_ENTRIES = 2_000_000;

/**
 * Strict allowlist of the object store layout: only 2-hex loose-object directories holding 38-hex plain files,
 * `pack/` with pack-<40 hex> files, and `info/` with packs, commit-graph(s). Anything else (a symlink, a
 * case-variant like `INFO/Alternates` that a case-insensitive filesystem would hand to git, alternates files,
 * unknown files) is refused, because git follows symlinks and alternates to objects OUTSIDE the read roots.
 * Returns true when the store belongs to a partial clone (.promisor packs: blobs are missing).
 */
function checkObjectStore(sandbox: Sandbox, objectsDir: string): boolean {
  const refuse = (what: string) =>
    bad(`unsupported object store layout (${what})`, 'run git repack -a -d in a plain clone first');
  let partial = false;
  let seen = 0;
  const top = sandbox.listKinds(objectsDir);
  for (const e of top) {
    seen++;
    if (e.name === 'pack' || e.name === 'info') {
      if (e.kind !== 'dir') throw refuse(`${e.name} is not a plain directory`);
    } else if (LOOSE_DIR.test(e.name)) {
      if (e.kind !== 'dir') throw refuse('loose-object directory is not a plain directory');
    } else throw refuse('unexpected entry in objects/');
  }
  for (const e of top) {
    const dir = join(objectsDir, e.name);
    const entries = sandbox.listKinds(dir);
    seen += entries.length;
    if (seen > MAX_STORE_ENTRIES) throw refuse('too many objects to validate');
    if (e.name === 'pack') {
      for (const x of entries) {
        if (x.kind !== 'file' || !PACK_FILE.test(x.name))
          throw refuse('unexpected entry in objects/pack');
        if (x.name.endsWith('.promisor')) partial = true;
      }
    } else if (e.name === 'info') {
      for (const x of entries) {
        if (x.name === 'packs' || x.name === 'commit-graph') {
          if (x.kind !== 'file') throw refuse(`info/${x.name} is not a plain file`);
        } else if (x.name === 'commit-graphs') {
          if (x.kind !== 'dir') throw refuse('info/commit-graphs is not a plain directory');
          for (const g of sandbox.listKinds(join(dir, x.name)))
            if (g.kind !== 'file' || !CG_FILE.test(g.name))
              throw refuse('unexpected entry in info/commit-graphs');
        } else
          throw refuse(
            x.name.toLowerCase().includes('alternates')
              ? 'alternate object stores are not supported'
              : 'unexpected entry in objects/info',
          );
      }
    } else {
      for (const x of entries)
        if (x.kind !== 'file' || !LOOSE_FILE.test(x.name))
          throw refuse('unexpected entry in a loose-object directory');
    }
  }
  return partial;
}

export function readRepo(sandbox: Sandbox, rootInput: string): RepoMeta {
  const root = sandbox.resolveReadPath(rootInput);
  if (!sandbox.isDirectory(root))
    throw new DiagramError('INVALID_INPUT', 'path is not a directory', { path: 'path' });
  const top = sandbox.listDirDetailed(root);
  const dotgit = top.entries.find((e) => e.name === '.git');
  let gitInput: string;
  if (dotgit) {
    if (dotgit.kind !== 'dir')
      throw bad(
        '.git is not a plain directory (worktree, submodule or symlink)',
        'point path at a normal clone, or a bare repository directory',
      );
    gitInput = join(root, '.git');
  } else if (['HEAD', 'objects', 'refs'].every((n) => top.entries.some((e) => e.name === n))) {
    gitInput = root;
  } else throw bad('no git repository found at path', 'path must contain a .git directory');
  const gitDir = sandbox.resolveReadPath(gitInput);
  const g = sandbox.listDirDetailed(gitDir);
  const entry = (n: string) => g.entries.find((e) => e.name === n);
  if (
    entry('HEAD')?.kind !== 'file' ||
    entry('objects')?.kind !== 'dir' ||
    entry('refs')?.kind !== 'dir'
  )
    throw bad('not a regular git directory (HEAD, objects/ and refs/ must be plain)');
  for (const unsupported of ['commondir', 'reftable'])
    if (entry(unsupported)) throw bad(`unsupported repository layout (${unsupported})`);

  const objectsDir = sandbox.resolveReadPath(join(gitDir, 'objects'));
  const partialClone = checkObjectStore(sandbox, objectsDir);

  const skipped = { symbolicRefs: 0, hostileRefs: 0, unreadableRefs: 0, tooManyRefs: 0 };
  const refs = new Map<string, string>();
  const readSmall = (p: string): string | undefined => {
    try {
      const b = sandbox.readFile(p);
      return b.length > 4096 ? undefined : b.toString('utf8');
    } catch {
      return undefined;
    }
  };

  // packed-refs first, loose refs override
  try {
    const packed = sandbox.readFile(join(gitDir, 'packed-refs')).toString('utf8');
    for (const line of packed.split('\n')) {
      if (line === '' || line[0] === '#' || line[0] === '^') continue;
      const sp = line.indexOf(' ');
      if (sp < 0) continue;
      const hash = line.slice(0, sp);
      const name = line.slice(sp + 1).trim();
      if (HEX64.test(hash)) throw bad('SHA-256 repositories are not supported');
      if (!HEX40.test(hash) || !validRefName(name)) {
        if (
          name.startsWith('refs/heads/') ||
          name.startsWith('refs/tags/') ||
          name.startsWith('refs/remotes/')
        )
          skipped.hostileRefs++;
        continue;
      }
      if (refs.size >= MAX_REFS) {
        skipped.tooManyRefs++;
        continue;
      }
      refs.set(name, hash);
    }
  } catch (e) {
    if (e instanceof DiagramError && e.code === 'INVALID_INPUT') throw e;
    if (e instanceof DiagramError && e.code !== 'NOT_FOUND') skipped.unreadableRefs++;
  }

  const stack: { dir: string; name: string; depth: number }[] = ['heads', 'tags', 'remotes'].map(
    (n) => ({
      dir: join(gitDir, 'refs', n),
      name: `refs/${n}`,
      depth: 0,
    }),
  );
  let visited = 0;
  while (stack.length) {
    const cur = stack.pop()!;
    let list;
    try {
      list = sandbox.listDirDetailed(cur.dir);
    } catch {
      continue; // missing directory (e.g. no tags)
    }
    skipped.hostileRefs += list.hiddenName;
    for (const e of list.entries) {
      const name = `${cur.name}/${e.name}`;
      if (++visited > MAX_REFS * 4) {
        skipped.tooManyRefs++; // the rest of this listing (and later directories) is not read: counted, not silent
        break;
      }
      if (e.kind === 'symlink' || e.kind === 'other') {
        skipped.hostileRefs++;
        continue;
      }
      if (e.kind === 'dir') {
        if (cur.depth < MAX_REF_DEPTH)
          stack.push({ dir: join(cur.dir, e.name), name, depth: cur.depth + 1 });
        else skipped.tooManyRefs++;
        continue;
      }
      if (!validRefName(name)) {
        skipped.hostileRefs++;
        continue;
      }
      const text = readSmall(join(cur.dir, e.name));
      if (text === undefined) {
        skipped.unreadableRefs++;
        continue;
      }
      const v = text.trim();
      if (v.startsWith('ref:')) {
        skipped.symbolicRefs++;
        refs.delete(name);
        continue;
      }
      if (HEX64.test(v)) throw bad('SHA-256 repositories are not supported');
      if (!HEX40.test(v)) {
        skipped.hostileRefs++;
        continue;
      }
      if (refs.size >= MAX_REFS && !refs.has(name)) {
        skipped.tooManyRefs++;
        continue;
      }
      refs.set(name, v);
    }
  }

  const headText = readSmall(join(gitDir, 'HEAD'))?.trim() ?? '';
  const head: RepoMeta['head'] = {};
  if (headText.startsWith('ref:')) {
    const r = headText.slice(4).trim();
    if (validRefName(r)) head.ref = r;
  } else if (HEX40.test(headText)) head.hash = headText;

  let shallowText: string | undefined;
  try {
    // up to one 41-byte line per ref-tip is plausible; more than 1 MiB is refused as unreadable
    const b = sandbox.readFile(join(gitDir, 'shallow'));
    shallowText = b.length > 1_048_576 ? undefined : b.toString('utf8');
    if (b.length > 1_048_576) skipped.unreadableRefs++;
  } catch {
    shallowText = undefined;
  }
  const shallow = (shallowText ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => HEX40.test(l));

  return {
    gitDir,
    objectsDir,
    partialClone,
    head,
    refs: [...refs]
      .map(([name, hash]) => ({ name, hash }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
    shallow,
    skipped,
  };
}
