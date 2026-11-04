// Shared helpers for the docs-site guards (plan: docs/plans/docs-guards.md). Dev scripts: no network, bounded reads.
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { isAbsolute, posix, relative, resolve, sep } from 'node:path';

/** Cannot decide / bad input: the guard exits 2 (fails closed). */
export class Cannot extends Error {
  rule: string;
  constructor(rule: string, message: string) {
    super(message);
    this.rule = rule;
  }
}

const cp = (...n: number[]): string => n.map((x) => String.fromCodePoint(x)).join('');
const range = (a: number, b?: number): string => (b === undefined ? cp(a) : `${cp(a)}-${cp(b)}`);
// Invisible or terminal-affecting characters (built from code points on purpose): C1 controls, soft hyphen,
// combining grapheme joiner, Arabic letter mark, Hangul and Mongolian fillers, zero-width and bidi controls,
// line/paragraph separators, variation selectors except U+FE0F (emoji), BOM, tag characters.
const INVISIBLE = [
  range(0x80, 0x9f),
  range(0xad),
  range(0x34f),
  range(0x61c),
  range(0x115f, 0x1160),
  range(0x180e),
  range(0x200b, 0x200f),
  range(0x2028, 0x202e),
  range(0x2060, 0x2069),
  range(0x3164),
  range(0xfe00, 0xfe0e),
  range(0xfeff),
  range(0xffa0),
  range(0xe0000, 0xe007f),
  range(0xe0100, 0xe01ef),
].join('');
/** Text check: C0 except tab and newline (a CR is hidden), DEL, and the invisible set. */
export const HIDDEN_CLASS = `\\u0000-\\u0008\\u000b-\\u001f\\u007f${INVISIBLE}`;
export const HIDDEN_ANY = new RegExp(`[${HIDDEN_CLASS}]`, 'u');
/** Single-line fields such as paths: every C0 character too. */
export const HIDDEN_FIELD = new RegExp(`[\\u0000-\\u001f\\u007f${INVISIBLE}]`, 'u');
const HIDDEN_ALL = new RegExp(HIDDEN_FIELD.source, 'gu');

/** Printable form of untrusted text: hidden characters become `?`, long text is cut on a code point boundary. */
export function clean(s: string, max = 120): string {
  const t = s.replace(HIDDEN_ALL, '?');
  const a = Array.from(t);
  return a.length > max ? a.slice(0, max).join('') + '...' : t;
}

export const sha256 = (data: string | Uint8Array): string =>
  createHash('sha256').update(data).digest('hex');
export const codeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function globToRegExp(glob: string, ci = false): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') {
          re += '(?:.*/)?';
          i += 2;
        } else {
          re += '.*';
          i += 1;
        }
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, ci ? 'iu' : 'u');
}

export function matcher(globs: string[], ci = false): (p: string) => boolean {
  const res = globs.map((g) => globToRegExp(g, ci));
  return (p) => res.some((r) => r.test(p));
}

/** A root-relative posix path, or null when the path is empty, has a hidden character, or leaves the root. */
export function normRel(p: string, root: string): string | null {
  if (typeof p !== 'string' || p === '' || HIDDEN_FIELD.test(p)) return null;
  let q = p;
  if (isAbsolute(p)) {
    const r = relative(root, p);
    if (r === '' || r === '..' || r.startsWith('..' + sep) || isAbsolute(r)) return null;
    q = r.split(sep).join('/');
  }
  const n = posix.normalize(q.replace(/\\/g, '/'));
  if (n === '.' || n === '..' || n.startsWith('../') || n.startsWith('/')) return null;
  return n.replace(/\/$/, '');
}

/** realpath of `p` when it exists, else null. */
export function realOrNull(p: string): string | null {
  try {
    return realpathSync(p);
  } catch {
    return null;
  }
}

export function isInside(root: string, p: string): boolean {
  const r = relative(root, p);
  return r === '' || !(r === '..' || r.startsWith('..' + sep) || isAbsolute(r));
}

/** Read a regular, non-symlink file up to `max` bytes (descriptor-based: size and bytes come from the same file). */
export function readBounded(file: string, max: number, rule: string): Buffer {
  let fd: number | null = null;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const st = fstatSync(fd);
    if (!st.isFile()) throw new Cannot(rule, `not a regular file: ${clean(file)}`);
    if (st.size > max) throw new Cannot(rule, `file over ${max} bytes: ${clean(file)}`);
    const buf = Buffer.alloc(Math.min(st.size, max) + 1);
    let n = 0;
    for (;;) {
      const r = readSync(fd, buf, n, buf.length - n, null);
      if (r === 0) break;
      n += r;
      if (n >= buf.length) throw new Cannot(rule, `file over ${max} bytes: ${clean(file)}`);
    }
    return buf.subarray(0, n);
  } catch (e) {
    if (e instanceof Cannot) throw e;
    throw new Cannot(rule, `cannot read ${clean(file)}`);
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

export function readJson(file: string, rule: string, max = 4_000_000): unknown {
  try {
    return JSON.parse(readBounded(file, max, rule).toString('utf8'));
  } catch (e) {
    if (e instanceof Cannot) throw e;
    throw new Cannot(rule, `invalid JSON: ${clean(file)}`);
  }
}

export interface Parsed {
  values: Map<string, string>;
  flags: Set<string>;
  positional: string[];
}

/** Strict option parser: unknown options, missing values and values that start with `-` are errors. */
export function parseArgs(
  argv: string[],
  rule: string,
  valueOpts: string[],
  flagOpts: string[] = [],
): Parsed {
  const values = new Map<string, string>();
  const flags = new Set<string>();
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith('--')) {
      if (valueOpts.includes(a)) {
        const v = argv[i + 1];
        if (v === undefined || v.startsWith('-'))
          throw new Cannot(rule, `option ${a} needs a value`);
        values.set(a, v);
        i++;
      } else if (flagOpts.includes(a)) flags.add(a);
      else throw new Cannot(rule, `unknown option ${clean(a, 40)}`);
    } else if (a.startsWith('-')) throw new Cannot(rule, `unknown option ${clean(a, 40)}`);
    else positional.push(a);
  }
  return { values, flags, positional };
}

export const rootOf = (p: Parsed): string => resolve(p.values.get('--root') ?? process.cwd());

export function finish(name: string, lines: string[]): never {
  const out = lines.length ? lines.join('\n') + '\n' : '';
  process.stdout.write(
    out + (lines.length ? `docs:${name} FAIL (${lines.length})\n` : `docs:${name} ok\n`),
  );
  process.exit(lines.length ? 1 : 0);
}

/** Run a guard body; any error is exit 2 with the rule id on stderr. */
export function guarded(name: string, rule: string, body: () => void): void {
  try {
    body();
  } catch (e) {
    const r = e instanceof Cannot ? e.rule : rule;
    const m = e instanceof Cannot ? e.message : 'internal error';
    process.stderr.write(`${r} cannot run: ${clean(m, 300)}\ndocs:${name} cannot run\n`);
    process.exit(2);
  }
}

export const NAME_RE = /^[a-z0-9][A-Za-z0-9._-]{0,63}$/;

/** True when `v` is a plain object (not an array or null). */
export const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export const strArray = (v: unknown, rule: string, what: string): string[] => {
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string'))
    throw new Cannot(rule, `${what} must be a string array`);
  return v as string[];
};
