// The style registry: one table of named styles, each with a light and a dark variant of complete tokens. Painters ask
// for tokens, never for a style name (the fork scan in test/styles/no-style-fork.test.ts). Static data built once at
// module load (also inside render workers); lookups go through a Map so prototype names find nothing.
// Contract: docs/knowledge/spec/style-registry.md. Pure and worker-safe: no enums, no parameter properties, no zod
// (the schema lives in spec.ts), no fs.
import { createHash } from 'node:crypto';
import { CLASSIC } from './classic.ts';
import { LINE } from './line.ts';
import type { StyleSpec, Tokens, Variant } from './spec.ts';

const MAX_DEPTH = 12;

/** Freezes a (small, static) value and everything under it. */
function deepFreeze<T>(v: T, depth = 0): T {
  if (v !== null && typeof v === 'object' && depth <= MAX_DEPTH && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze((v as Record<string, unknown>)[k], depth + 1);
  }
  return v;
}

const BUILT_IN: readonly StyleSpec[] = [CLASSIC, LINE];
const byId = new Map<string, StyleSpec>(BUILT_IN.map((s) => [s.id, deepFreeze(s)]));
const IDS: readonly string[] = Object.freeze(
  [...byId.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
);

/** The style used when none is chosen; its output keeps the engine fingerprint unchanged. */
export const DEFAULT_STYLE_ID = 'classic';

/** The ids of every style, sorted by code units (the values `style` accepts in the config). */
export const styleIds = (): string[] => [...IDS];
export const getStyle = (id: string): StyleSpec | undefined => byId.get(id);
/** Built-in styles are pinned by spec hash; their output file names carry no hash of their own. */
export const isBuiltIn = (id: string): boolean => byId.has(id);

/** The tokens of a style variant; throws for an unknown id. */
export function resolveTokens(id: string, variant: Variant): Tokens {
  const s = byId.get(id);
  if (!s) throw new Error(`unknown style: ${JSON.stringify(id.slice(0, 40))}`);
  return s.variants[variant];
}

// ---- spec hash ----------------------------------------------------------------------------------------------------

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** Compact JSON with object keys sorted by code units (keys with an undefined value are left out, as JSON does). */
function canonical(v: unknown, depth = 0): string {
  if (depth > MAX_DEPTH) throw new Error('style spec too deep');
  if (Array.isArray(v)) return `[${v.map((x) => canonical(x, depth + 1)).join(',')}]`;
  if (v !== null && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort(cmp)
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k], depth + 1)}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}
/** sha256 (64 lowercase hex) of the canonical JSON of a spec: any token change changes it, key order does not. */
export const specHash = (spec: StyleSpec): string =>
  createHash('sha256').update(canonical(spec)).digest('hex');

// ---- stable fill (data only: no painter calls it yet) -----------------------------------------------------------------

/** Kinds with a fixed slot of `fills.kind` (1..n-1; slot 0 is the neutral fill). Every style has at least 7 slots. */
export const KIND_FILL_SLOT: ReadonlyMap<string, number> = new Map([
  ['file', 1],
  ['module', 2],
  ['class', 3],
  ['interface', 4],
  ['function', 5],
  ['type', 6],
]);

/** FNV-1a, 32 bit, over the UTF-16 code units. */
function fnv1a32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * The fill of a kind in a style and variant: the same kind always gets the same fill, whatever else is drawn. No kind
 * (or an empty one) is the neutral slot 0; a named kind has a fixed slot or one from its FNV-1a hash.
 */
export function stableFill(id: string, variant: Variant, kind?: string): string {
  const fills = resolveTokens(id, variant).fills.kind;
  if (kind === undefined || kind === '') return fills[0]!;
  const slot = KIND_FILL_SLOT.get(kind);
  if (slot !== undefined) return fills[slot]!;
  return fills[1 + (fnv1a32(kind) % (fills.length - 1))]!;
}
