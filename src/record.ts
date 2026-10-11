// The daily record (M13): one bounded JSON line per tool call that wrote files, so a diagram can be linked to the
// development work around it (time, tool, inputs, the repository's branch and commit, the files with their hashes,
// the call's own counters). Built by the server; never returned to the agent. No file contents and no labels:
// only short scalar arguments, hashes and numbers.
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import type { RecordedFile } from './request-context.ts';

const MAX_LINE = 3_800;
const MAX_FILES = 20;
const MAX_INPUT_KEYS = 20;
const MAX_STAT_KEYS = 30;
const MAX_STRING = 200;
/** Arguments that carry whole documents: never copied. */
const BULKY = new Set(['graph', 'spec', 'source', 'params', 'items', 'operations', 'query']);
/** Result fields worth keeping beside `stats` (all scalars). */
const RESULT_SCALARS = [
  'kind',
  'engine',
  'type',
  'status',
  'format',
  'theme',
  'mode',
  'nodes',
  'edges',
  'unresolved',
  'truncated',
  'count',
  'total',
] as const;
/** Control, zero-width and bidi characters (built from code points: the write hook rewrites escapes in regexes). */
export const hasControl = (s: string): boolean => {
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (
      c < 0x20 ||
      c === 0x7f ||
      (c >= 0x200b && c <= 0x200f) ||
      (c >= 0x2028 && c <= 0x202e) ||
      (c >= 0x2066 && c <= 0x2069) ||
      c === 0xfeff
    )
      return true;
  }
  return false;
};

const isScalar = (v: unknown): v is string | number | boolean =>
  typeof v === 'boolean' ||
  (typeof v === 'number' && Number.isFinite(v)) ||
  (typeof v === 'string' && v.length <= MAX_STRING && !hasControl(v));

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');

/** Local time with its UTC offset, e.g. 2026-10-07T09:30:00+05:30. */
export function localIso(d: Date): string {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const a = Math.abs(off);
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`
  );
}

export interface RecordInput {
  tool: string;
  ok: boolean;
  ms: number;
  time: Date;
  client?: { name?: string; version?: string } | undefined;
  cwd: string;
  repo?: { branch?: string; commit?: string } | undefined;
  args: unknown;
  files: RecordedFile[];
  result?: unknown;
  error?: string | undefined;
  /** Input corrections the server applied (fixed codes). */
  fixups?: string[] | undefined;
}

const scalarEntries = (o: unknown, allow?: readonly string[], max = MAX_STAT_KEYS) => {
  const out: Record<string, string | number | boolean> = {};
  if (!o || typeof o !== 'object') return out;
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    if (Object.keys(out).length >= max) break;
    if (allow && !allow.includes(k)) continue;
    if (BULKY.has(k) || !isScalar(v)) continue;
    out[k] = v;
  }
  return out;
};

const cut = (s: string, max: number): string => Array.from(s).slice(0, max).join('');
const text = (s: string | undefined, max: number): string | undefined =>
  s && !hasControl(s) ? cut(s, max) : undefined;
const bytes = (o: unknown): number => Buffer.byteLength(JSON.stringify(o));

/** The record of one call, at most MAX_LINE bytes once serialized. */
export function buildRecord(i: RecordInput): Record<string, unknown> {
  const sc =
    (i.result as { structuredContent?: unknown } | undefined)?.structuredContent ?? i.result;
  const stats = {
    ...scalarEntries((sc as { stats?: unknown } | undefined)?.stats),
    ...scalarEntries(sc, RESULT_SCALARS),
  };
  let shown = i.files.slice(0, MAX_FILES);
  const file = (f: RecordedFile) => ({
    name: f.name,
    kind: f.name.includes('.') ? f.name.slice(f.name.lastIndexOf('.') + 1).toLowerCase() : '',
    bytes: f.bytes,
    sha256: f.sha256.slice(0, 12),
  });
  const clientName = text(i.client?.name, 100);
  const clientVersion = text(i.client?.version, 50);
  const cwd = text(i.cwd, 300);
  const make = (): Record<string, unknown> => ({
    v: 1,
    time: localIso(i.time),
    tool: i.tool,
    ok: i.ok,
    ...(i.error ? { error: i.error } : {}),
    ...(fixupList(i.fixups).length ? { fixups: fixupList(i.fixups) } : {}),
    ms: Math.round(i.ms),
    ...(clientName
      ? { client: { name: clientName, ...(clientVersion ? { version: clientVersion } : {}) } }
      : {}),
    ...(cwd ? { cwd } : {}),
    ...(i.repo ? { repo: i.repo } : {}),
    input: scalarEntries(i.args, undefined, MAX_INPUT_KEYS),
    files: shown.map(file),
    ...(i.files.length > shown.length ? { filesMore: i.files.length - shown.length } : {}),
    stats,
  });
  let rec = make();
  // a hard bound, in bytes: optional parts first, then fewer listed files
  for (const key of ['stats', 'input', 'client', 'cwd', 'fixups'] as const)
    if (bytes(rec) > MAX_LINE) delete rec[key];
  while (bytes(rec) > MAX_LINE && shown.length > 1) {
    shown = shown.slice(0, Math.ceil(shown.length / 2));
    const keep = { ...rec };
    rec = { ...make(), ...(keep.stats ? {} : { stats: undefined }) };
    for (const key of ['stats', 'input', 'client', 'cwd', 'fixups'] as const)
      if (!(key in keep)) delete rec[key];
  }
  return rec;
}

// ---- failures -----------------------------------------------------------------------------------------------------

const CODE = /^[A-Z][A-Z0-9_]{1,40}$/;
const FIXUP = /^[a-z][a-z0-9-]{1,40}$/;
const TOOL = /^[a-z][a-z0-9_]{1,60}$/;
const MAX_ISSUES = 5;
const MAX_PATTERN = 80;
const MAX_FIXUPS = 8;
const MAX_FAILURE_LINE = 1_000;

const fixupList = (f: readonly string[] | undefined): string[] =>
  (f ?? []).filter((x) => typeof x === 'string' && FIXUP.test(x)).slice(0, MAX_FIXUPS);

const KEY_NAME = /^[A-Za-z][A-Za-z0-9_]{0,19}$/;
/** Schema field names are camelCase words; anything else in a path is somebody's key and is masked. */
const FIELD = /^[a-z][A-Za-z0-9]{0,24}$/;
/** Free-form containers: every key below them is the agent's own text. */
const FREE_FORM = new Set(['attrs', 'meta', 'params', 'props', 'properties']);
/** The only words of a schema message that are kept: what type was expected. */
const TYPE_WORDS = new Set([
  'string',
  'number',
  'boolean',
  'object',
  'array',
  'null',
  'undefined',
  'integer',
  'int',
  'bigint',
  'date',
  'nan',
  'never',
  'unknown',
  'symbol',
  'function',
  'map',
  'set',
  'record',
  'tuple',
  'enum',
  'literal',
  'union',
]);

/**
 * What a schema message may keep. Messages can quote the agent's own ids and labels (for example "must be one of the
 * participant ids (...)"), so the text is not trusted: only a type word, or the names of unrecognized keys (the typos
 * to fix, each limited to a short identifier), survive; anything else becomes `invalid`, the path says where.
 */
function structural(expected: string): string {
  if (TYPE_WORDS.has(expected)) return expected;
  const keys = /^(Unrecognized keys?): ([\s\S]*)$/.exec(expected);
  if (keys) {
    const names = [...keys[2]!.matchAll(/"([^"]*)"/g)].map((m) =>
      KEY_NAME.test(m[1]!) ? `"${m[1]}"` : '"?"',
    );
    return `${keys[1]}: ${names.join(', ')}`;
  }
  return 'invalid';
}

/** The path with index numbers replaced by `[]` and every key that is not a schema field name replaced by `*`. */
function safePath(path: string): string {
  if (path === '(root)') return path;
  let free = false;
  const out: string[] = [];
  for (const tok of path.match(/\[\d+\]|[^.[\]]+/g) ?? []) {
    if (tok.startsWith('[')) {
      out.push('[]');
      continue;
    }
    const keep = !free && FIELD.test(tok);
    if (FREE_FORM.has(tok)) free = true;
    const name = keep ? tok : '*';
    if (name === '*' && out.at(-1) === '*') continue;
    out.push(name);
  }
  // `a`, `[]`, `b` -> a[].b
  return out.reduce((acc, p, i) => (p === '[]' ? `${acc}[]` : i === 0 ? p : `${acc}.${p}`), '');
}

/**
 * One validation issue as a pattern that can be counted: the safe path, a colon, and what was expected. Text longer
 * than 80 code points is cut; anything with a control, bidi or zero-width character is dropped. The offending value and
 * the hint never appear (they may echo the agent's labels).
 */
export function issuePattern(issue: unknown): string | undefined {
  if (!issue || typeof issue !== 'object') return undefined;
  const { path, expected } = issue as { path?: unknown; expected?: unknown };
  if (typeof path !== 'string' || typeof expected !== 'string') return undefined;
  if (hasControl(path) || hasControl(expected)) return undefined;
  return cut(`${safePath(path)}: ${structural(expected)}`, MAX_PATTERN);
}

export interface FailureInput {
  tool: string;
  error?: string | undefined;
  issues?: readonly unknown[] | undefined;
  fixups?: readonly string[] | undefined;
  ms: number;
  time: Date;
  client?: { name?: string; version?: string } | undefined;
}

/** The record of a failed call: tool, error code, a few issue patterns, fix-ups. No inputs, labels or values. */
export function buildFailure(i: FailureInput): Record<string, unknown> {
  const issues: string[] = [];
  for (const raw of i.issues ?? []) {
    const p = issuePattern(raw);
    if (p !== undefined && !issues.includes(p)) issues.push(p);
    if (issues.length >= MAX_ISSUES) break;
  }
  const fixups = fixupList(i.fixups);
  const clientName = text(i.client?.name, 100);
  const clientVersion = text(i.client?.version, 50);
  const rec: Record<string, unknown> = {
    v: 1,
    time: localIso(i.time),
    tool: TOOL.test(i.tool) ? i.tool : 'unknown',
    ...(i.error && CODE.test(i.error) ? { error: i.error } : {}),
    ms: Math.round(i.ms),
    ...(issues.length ? { issues } : {}),
    ...(fixups.length ? { fixups } : {}),
    ...(clientName
      ? { client: { name: clientName, ...(clientVersion ? { version: clientVersion } : {}) } }
      : {}),
  };
  // a hard bound, in bytes: optional parts first
  for (const key of ['client', 'fixups', 'issues'] as const)
    if (bytes(rec) > MAX_FAILURE_LINE) delete rec[key];
  return rec;
}

// ---- repository reference: branch and commit from .git files, no git process --------------------------------

const BRANCH = /^[A-Za-z0-9._/-]{1,100}$/;
const SHA = /^[0-9a-f]{40,64}$/;

/** Read a small regular file without following a symlink; undefined when missing, too big or unreadable. */
function readSmall(path: string, max: number): string | undefined {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    return undefined;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > max) return undefined;
    const buf = Buffer.alloc(st.size);
    let off = 0;
    while (off < buf.length) {
      const n = readSync(fd, buf, off, buf.length - off, off);
      if (n === 0) break;
      off += n;
    }
    return buf.subarray(0, off).toString('utf8');
  } catch {
    return undefined;
  } finally {
    closeSync(fd);
  }
}

/** A usable git directory has a HEAD and lives under a `.git` path segment (worktrees and submodules do). */
function plausibleGitDir(dir: string): boolean {
  return dir.split(/[\\/]/).includes('.git') && readSmall(join(dir, 'HEAD'), 1_000) !== undefined;
}

function findGitDir(start: string): string | undefined {
  let dir = resolve(start);
  for (let i = 0; i < 12; i++) {
    const g = join(dir, '.git');
    try {
      const st = lstatSync(g);
      if (st.isDirectory()) return g;
      if (st.isFile()) {
        const m = /^gitdir: ([^\n\r\0]{1,500})\s*$/.exec(readSmall(g, 1_000) ?? '');
        if (m && !hasControl(m[1]!)) {
          const target = isAbsolute(m[1]!) ? m[1]! : resolve(dir, m[1]!);
          return plausibleGitDir(target) ? target : undefined;
        }
        return undefined;
      }
    } catch {
      // no .git here
    }
    const up = dirname(dir);
    if (up === dir) return undefined;
    dir = up;
  }
  return undefined;
}

/**
 * The branch and commit the working directory is on, read from the repository's own files: validated against
 * strict patterns, so nothing from a hostile repository can reach the record except a branch name and a hash.
 */
const refCache = new Map<
  string,
  { key: string; value: { branch?: string; commit?: string } | undefined }
>();
const mtime = (p: string): number => {
  try {
    return lstatSync(p).mtimeMs;
  } catch {
    return 0;
  }
};

export function repoRef(cwd: string): { branch?: string; commit?: string } | undefined {
  const gitDir = findGitDir(cwd);
  if (!gitDir) return undefined;
  const head0 = readSmall(join(gitDir, 'HEAD'), 1_000)?.trim() ?? '';
  const ref0 = /^ref: (refs\/[A-Za-z0-9._/-]{1,200})$/.exec(head0)?.[1];
  const key = [
    head0,
    mtime(join(gitDir, 'HEAD')),
    ref0 && !ref0.includes('..') ? mtime(join(gitDir, ref0)) : 0,
    mtime(join(gitDir, 'packed-refs')),
  ].join('|');
  const hit = refCache.get(gitDir);
  if (hit && hit.key === key) return hit.value;
  const value = readRef(gitDir);
  if (refCache.size > 50) refCache.clear();
  refCache.set(gitDir, { key, value });
  return value;
}

function readRef(gitDir: string): { branch?: string; commit?: string } | undefined {
  const head = readSmall(join(gitDir, 'HEAD'), 1_000)?.trim();
  if (!head) return undefined;
  if (SHA.test(head)) return { commit: head };
  const m = /^ref: (refs\/[A-Za-z0-9._/-]{1,200})$/.exec(head);
  if (!m || m[1]!.includes('..')) return undefined;
  const ref = m[1]!;
  const branch = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : undefined;
  const common = readSmall(join(gitDir, 'commondir'), 300)?.trim();
  const commonDir = common && !hasControl(common) ? resolve(gitDir, common) : undefined;
  const dirs = [gitDir, ...(commonDir && plausibleGitDir(commonDir) ? [commonDir] : [])];
  let commit: string | undefined;
  for (const d of dirs) {
    const loose = readSmall(join(d, ref), 200)?.trim();
    if (loose && SHA.test(loose)) {
      commit = loose;
      break;
    }
    const packed = readSmall(join(d, 'packed-refs'), 8_000_000);
    if (packed)
      for (const line of packed.split('\n')) {
        const sp = line.indexOf(' ');
        if (sp > 0 && line.slice(sp + 1).trim() === ref && SHA.test(line.slice(0, sp))) {
          commit = line.slice(0, sp);
          break;
        }
      }
    if (commit) break;
  }
  const out = {
    ...(branch && BRANCH.test(branch) && !branch.includes('..') ? { branch } : {}),
    ...(commit ? { commit } : {}),
  };
  return Object.keys(out).length ? out : undefined;
}
