// Text sanitizers shared by the M7a analyzers. Pure and worker-safe (no enums, no parameter properties).
// Untrusted names from analyzed files must never reach ids, labels or attrs raw: hidden characters are
// escaped as \u{hex} (injective, visible) and everything is length-capped.
import { createHash } from 'node:crypto';

/** C0/C1 controls, DEL, line/paragraph separators, zero-width, bidi controls, BOM and lone surrogates. */
export function isHidden(cp: number): boolean {
  return (
    cp < 0x20 ||
    (cp >= 0x7f && cp <= 0x9f) ||
    (cp >= 0x200b && cp <= 0x200f) ||
    (cp >= 0x2028 && cp <= 0x202e) ||
    (cp >= 0x2060 && cp <= 0x2069) ||
    cp === 0xfeff ||
    (cp >= 0xd800 && cp <= 0xdfff) ||
    cp === 0xfffe ||
    cp === 0xffff
  );
}

/** Escape hidden characters as `\u{hex}`. */
export function esc(s: string): string {
  let out = '';
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    out += isHidden(cp) ? `\\u{${cp.toString(16)}}` : ch;
  }
  return out;
}

/** Slice to at most `max` code points, marking the cut with an ellipsis. */
export function cap(s: string, max: number): string {
  if (s.length <= max) return s; // fast path (code units >= code points)
  const cps = Array.from(s);
  return cps.length <= max ? s : `${cps.slice(0, Math.max(0, max - 1)).join('')}…`;
}

/** Display text: escaped and capped. */
export function clean(v: unknown, max = 200): string {
  return cap(esc(typeof v === 'string' ? v : String(v ?? '')), max);
}

export function sha(s: string, n = 8): string {
  return createHash('sha256').update(s).digest('hex').slice(0, n);
}

/** Code-unit order comparison (never locale). */
export function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const ID_PART_MAX = 200;
/** Join id parts; hostile characters escaped; over-long ids are shortened with a hash of the full text. */
export function mkId(scheme: string, ...parts: string[]): string {
  const full = [scheme, ...parts.map((p) => esc(p))].join(':');
  return full.length <= ID_PART_MAX ? full : `${full.slice(0, ID_PART_MAX - 10)}~${sha(full)}`;
}

const QUERY_KEYS = new Set([
  'ref',
  'version',
  'v',
  'rev',
  'tag',
  'branch',
  'depth',
  'subdir',
  'format',
]);
const QUERY_VALUE = /^[A-Za-z0-9._/-]{1,64}$/;
const POINTER = /^\/[A-Za-z0-9._~/{}%-]*$/;
const OPAQUE = /^[A-Za-z0-9_-]{24,}$/;

/** A long run of letters and digits (signed URL id, API token, one part of a JWT). */
const opaque = (p: string): boolean =>
  (OPAQUE.test(p) && /\d/.test(p) && /[a-z]/.test(p) && /[A-Z]/.test(p)) || // random base62 / base64url
  /^[0-9a-f]{32,}$/.test(p) || // long hex id or hash
  /^eyJ[A-Za-z0-9_-]{8,}$/.test(p); // JWT parts start with eyJ
/** Mask opaque parts of one path segment; a segment is judged part by part so `<jwt>.zip` and `a.b.c` are covered. */
const maskSegment = (seg: string): string =>
  seg
    .split('.')
    .map((p) => (opaque(p) ? '…' : p))
    .join('.');

/** A query string reduced to allowlisted keys with short plain values; anything else becomes a single "…". */
function safeQuery(q: string): string {
  const kept: string[] = [];
  let dropped = false;
  for (const pair of q.split('&')) {
    const eq = pair.indexOf('=');
    let key: string;
    try {
      key = eq < 0 ? '' : decodeURIComponent(pair.slice(0, eq)).toLowerCase();
    } catch {
      key = '';
    }
    const value = eq < 0 ? '' : pair.slice(eq + 1);
    if (QUERY_KEYS.has(key) && QUERY_VALUE.test(value)) kept.push(`${key}=${value}`);
    else dropped = true; // includes the marker itself, so the result is stable when redacted again
  }
  return dropped ? [...kept, '…'].join('&') : kept.join('&');
}

/**
 * Remove secrets from URL-like text: userinfo (everything up to the last "@" before the first "/", "\\", "?" or
 * "#"), the fragment (kept only as a plain JSON pointer, with opaque segments masked; a dropped one leaves "#…"),
 * path parameters (`;jsessionid=...`) and `&key=value` runs inside a path, opaque signed-URL path segments, and
 * every query pair except allowlisted keys with short plain values. Dropped query parts show as "…".
 */
export function redactUrl(s: string): string {
  let out = s.replace(/(:\/\/|:\\\\|^\/\/)[^/\\?#]*@/g, '$1');
  const hash = out.indexOf('#');
  let frag = '';
  if (hash >= 0) {
    const f = out.slice(hash + 1);
    out = out.slice(0, hash);
    frag = POINTER.test(f) ? `#${f.split('/').map(maskSegment).join('/')}` : '#…';
  }
  const q = out.indexOf('?');
  let query = '';
  if (q >= 0) {
    query = safeQuery(out.slice(q + 1));
    out = out.slice(0, q);
  }
  const url = out.includes('://');
  out = out
    .split('/')
    .map((seg) => {
      const part = seg.split(';')[0]!.split('&')[0]!; // ";params" and "&k=v" are never part of a name we keep
      return url ? maskSegment(part) : part;
    })
    .join('/');
  return `${out}${q >= 0 && query ? `?${query}` : ''}${frag}`;
}

const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
/** Attribute key: escaped, capped, never a reserved name. */
export function attrKey(k: string): string {
  const c = cap(esc(k), 120);
  return FORBIDDEN.has(c) ? `_${c}` : c;
}

export type Scalar = string | number | boolean | null;

export function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
/** Own-property read (data-derived keys can be "__proto__" or "constructor"). */
export function get(o: unknown, k: string): unknown {
  return isObj(o) && Object.hasOwn(o, k) ? o[k] : undefined;
}
export function str(v: unknown): string | undefined {
  return typeof v === 'string'
    ? v
    : typeof v === 'number' || typeof v === 'boolean'
      ? String(v)
      : undefined;
}
export function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}
/** Own enumerable string keys in insertion order. */
export function keys(o: unknown): string[] {
  return isObj(o) ? Object.keys(o) : [];
}

/** Max nesting depth of a JSON-like value, computed iteratively (no recursion on hostile input). */
export function depthOf(root: unknown, stopAt = 10_000): number {
  let max = 0;
  const stack: [unknown, number][] = [[root, 1]];
  let visited = 0;
  while (stack.length) {
    const [v, d] = stack.pop()!;
    if (typeof v !== 'object' || v === null) continue;
    if (d > max) max = d;
    if (max > stopAt || ++visited > 5_000_000) return max;
    for (const c of Array.isArray(v) ? v : Object.values(v)) stack.push([c, d + 1]);
  }
  return max;
}
