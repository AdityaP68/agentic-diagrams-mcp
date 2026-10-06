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

/** Remove credentials from URL-like text (`scheme://user:pass@host` and `user:pass@host/path` after `://`). */
export function redactUrl(s: string): string {
  return s.replace(/(:\/\/)[^/\s@]*@/g, '$1');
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
