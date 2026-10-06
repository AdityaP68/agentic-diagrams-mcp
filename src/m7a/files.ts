// File discovery and reading for the M7a analyzers (main thread). All reads go through the Sandbox;
// the directory walk reuses the filesystem analyzer's walker (.gitignore, secrets, symlinks, caps).
import { posix } from 'node:path';
import type { Config } from '../config.ts';
import { DiagramError } from '../errors.ts';
import type { Sandbox } from '../sandbox.ts';
import { walk, type FsNode } from '../fs/walk.ts';
import type { InputFile } from './ir.ts';

export interface DiscoverOptions {
  path: string;
  respectGitignore: boolean;
  /** Cheap name filter (relative path); files failing it are not read. */
  match: (rel: string) => boolean;
  /** Content filter on the decoded text (first 4 KiB is enough for sniffing). Files failing it are `unclassified`. */
  sniff?: (rel: string, head: string) => boolean;
  /** Time budget for discovery and reads (ms from now). */
  budgetMs: number;
}

export interface Skipped {
  ignored: number;
  secret: number;
  symlink: number;
  special: number;
  hostileName: number;
  binary: number;
  tooLarge: number;
  unreadable: number;
  unclassified: number;
}

export interface Discovered {
  rootName: string;
  files: InputFile[];
  skipped: Skipped;
  truncated: string[];
}

const MAX_READS = 5_000;
export const MAX_TOTAL_BYTES = 64 * 1024 * 1024;

/** Decode file bytes: UTF-8 (BOM stripped) or UTF-16 (BOM). Returns undefined for binary data. */
export function decodeText(buf: Buffer): string | undefined {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe)
    return new TextDecoder('utf-16le').decode(buf.subarray(2));
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.subarray(2));
    swapped.swap16();
    return new TextDecoder('utf-16le').decode(swapped);
  }
  if (buf.subarray(0, 8192).includes(0)) return undefined;
  const start = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? 3 : 0;
  return buf.toString('utf8', start);
}

function flatten(root: FsNode): string[] {
  const out: string[] = [];
  const stack: { n: FsNode; rel: string }[] = [{ n: root, rel: '' }];
  while (stack.length) {
    const { n, rel } = stack.pop()!;
    for (const c of n.children ?? []) {
      const r = rel === '' ? c.name : `${rel}/${c.name}`;
      if (c.kind === 'file') out.push(r);
      else stack.push({ n: c, rel: r });
    }
  }
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export async function discover(
  sandbox: Sandbox,
  config: Config,
  o: DiscoverOptions,
): Promise<Discovered> {
  const end = Date.now() + o.budgetMs;
  const rootAbs = sandbox.resolveReadPath(o.path);
  const skipped: Skipped = {
    ignored: 0,
    secret: 0,
    symlink: 0,
    special: 0,
    hostileName: 0,
    binary: 0,
    tooLarge: 0,
    unreadable: 0,
    unclassified: 0,
  };
  const truncated = new Set<string>();
  const files: InputFile[] = [];

  if (!sandbox.isDirectory(rootAbs)) {
    // single file: errors are structured and fatal (the caller asked for exactly this file)
    const buf = sandbox.readFile(rootAbs);
    const text = decodeText(buf);
    if (text === undefined)
      throw new DiagramError('INVALID_INPUT', 'file is binary, not text', { path: 'path' });
    const name = posix.basename(rootAbs);
    files.push({ path: name, text });
    return { rootName: name, files, skipped, truncated: [] };
  }

  const walked = await walk(sandbox, rootAbs, {
    maxDepth: 64,
    maxFiles: config.limits.maxFiles,
    maxFileBytes: config.limits.maxFileBytes,
    respectGitignore: o.respectGitignore,
    loc: false,
    timeoutMs: Math.max(1, Math.floor(o.budgetMs * 0.5)),
  });
  for (const t of walked.truncated) truncated.add(t);
  const s = walked.skipped;
  skipped.ignored = s.ignored;
  skipped.secret = s.secret;
  skipped.symlink = s.symlink;
  skipped.special = s.special;
  skipped.hostileName = s.hostileName;
  skipped.unreadable = s.unreadable;

  let reads = 0;
  let total = 0;
  for (const rel of flatten(walked.root)) {
    if (!o.match(rel)) continue;
    if (Date.now() > end) {
      truncated.add('timeout');
      break;
    }
    if (++reads > MAX_READS) {
      truncated.add('maxFiles');
      break;
    }
    let buf: Buffer;
    try {
      buf = sandbox.readFile(posix.join(rootAbs, rel));
    } catch (e) {
      if (e instanceof DiagramError && e.code === 'LIMIT_EXCEEDED') skipped.tooLarge++;
      else skipped.unreadable++;
      continue;
    }
    total += buf.length;
    if (total > MAX_TOTAL_BYTES) {
      truncated.add('maxTotalBytes');
      break;
    }
    const text = decodeText(buf);
    if (text === undefined) {
      skipped.binary++;
      continue;
    }
    if (o.sniff && !o.sniff(rel, text.slice(0, 4096))) {
      skipped.unclassified++;
      continue;
    }
    files.push({ path: rel, text });
  }
  return { rootName: walked.root.name, files, skipped, truncated: [...truncated].sort() };
}
