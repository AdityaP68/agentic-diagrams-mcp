// File discovery for the import analyzer: the shared walker (gitignore, secrets, symlinks, caps, deadline)
// through a Sandbox wrapper that hides vendored directories, flattened into a virtual file system view.
// Everything is read through the Sandbox.
import { join } from 'node:path';
import type { Sandbox } from '../sandbox.ts';
import { walk, type FsNode, type Skipped, type WalkResult } from '../fs/walk.ts';
import { cmp, dirOf } from './paths.ts';

const VENDORED = new Set([
  'node_modules',
  'bower_components',
  '__pycache__',
  'site-packages',
  '.venv',
  'venv',
  '.tox',
  '.mypy_cache',
  '.pytest_cache',
  '.ruff_cache',
  '.gradle',
]);

export interface DiscoveredFile {
  rel: string;
  size: number;
}

export interface FsView {
  hasFile(rel: string): boolean;
  hasDir(rel: string): boolean;
  /** Read a (small) text file below the root through the Sandbox; undefined when unreadable or too large. */
  readText(rel: string, maxBytes?: number): string | undefined;
}

export interface Discovery extends FsView {
  rootName: string;
  files: DiscoveredFile[];
  counts: WalkResult['counts'];
  skipped: Skipped & { vendored: number };
  truncated: string[];
}

export interface DiscoverOptions {
  maxDepth: number;
  maxFiles: number;
  maxFileBytes: number;
  respectGitignore: boolean;
  timeoutMs: number;
}

/** A Sandbox that hides vendored directories from directory listings (counting them) and delegates the rest. */
function withoutVendored(sandbox: Sandbox, counter: { n: number }): Sandbox {
  const view = Object.create(sandbox) as Sandbox;
  view.listDirDetailed = (input, endMs) => {
    const l = sandbox.listDirDetailed(input, endMs);
    const entries = l.entries.filter((e) => {
      const drop = e.kind === 'dir' && VENDORED.has(e.name);
      if (drop) counter.n++;
      return !drop;
    });
    return { ...l, entries };
  };
  return view;
}

export async function discover(
  sandbox: Sandbox,
  rootAbs: string,
  o: DiscoverOptions,
): Promise<Discovery> {
  const vendored = { n: 0 };
  const walked = await walk(withoutVendored(sandbox, vendored), rootAbs, {
    maxDepth: o.maxDepth,
    maxFiles: o.maxFiles,
    maxFileBytes: o.maxFileBytes,
    respectGitignore: o.respectGitignore,
    loc: false,
    timeoutMs: o.timeoutMs,
  });

  const files: DiscoveredFile[] = [];
  const dirs = new Set<string>(['']);
  const stack: { node: FsNode; rel: string }[] = [{ node: walked.root, rel: '' }];
  while (stack.length) {
    const { node, rel } = stack.pop()!;
    for (const c of node.children ?? []) {
      const childRel = rel === '' ? c.name : `${rel}/${c.name}`;
      if (c.kind === 'dir') {
        dirs.add(childRel);
        stack.push({ node: c, rel: childRel });
      } else files.push({ rel: childRel, size: c.size });
    }
  }
  files.sort((a, b) => cmp(a.rel, b.rel));
  const fileSet = new Map<string, number>(files.map((f) => [f.rel, f.size]));

  return {
    rootName: walked.root.name,
    files,
    counts: walked.counts,
    skipped: { ...walked.skipped, vendored: vendored.n },
    truncated: walked.truncated,
    hasFile: (rel) => fileSet.has(rel),
    hasDir: (rel) => dirs.has(rel),
    readText(rel, maxBytes = 512 * 1024) {
      const size = fileSet.get(rel);
      if (size === undefined || size > maxBytes) return undefined;
      try {
        return sandbox.readFile(join(rootAbs, ...rel.split('/'))).toString('utf8');
      } catch {
        return undefined;
      }
    },
  };
}

/** Every ancestor directory of every file in `files` (used for namespace-package checks). */
export function dirsWithFiles(files: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const f of files) {
    let d = dirOf(f);
    while (d !== '' && !out.has(d)) {
      out.add(d);
      d = dirOf(d);
    }
    out.add('');
  }
  return out;
}
