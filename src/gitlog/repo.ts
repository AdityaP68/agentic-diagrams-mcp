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
  const objs = sandbox.listDirDetailed(objectsDir);
  for (const e of objs.entries)
    if (e.kind === 'symlink' || e.kind === 'other')
      throw bad('objects directory contains a symlink or special file');
  for (const sub of ['pack', 'info']) {
    const e = objs.entries.find((x) => x.name === sub);
    if (!e || e.kind !== 'dir') continue;
    const l = sandbox.listDirDetailed(join(objectsDir, sub));
    for (const x of l.entries) {
      if (x.kind === 'symlink' || x.kind === 'other')
        throw bad('objects directory contains a symlink or special file');
      if (sub === 'info' && (x.name === 'alternates' || x.name === 'http-alternates'))
        throw bad(
          'repositories with alternate object stores are not supported',
          'run git repack -a -d first',
        );
    }
  }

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
      if (++visited > MAX_REFS * 4) break;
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

  const shallowText = readSmall(join(gitDir, 'shallow'));
  const shallow = (shallowText ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => HEX40.test(l));

  return {
    gitDir,
    objectsDir,
    head,
    refs: [...refs]
      .map(([name, hash]) => ({ name, hash }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
    shallow,
    skipped,
  };
}
