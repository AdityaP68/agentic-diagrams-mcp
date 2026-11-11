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
  // kinds of the other analyzers (the kinds each one emits are listed in test/helpers/analyzer-kinds.ts and checked by
  // running it): kinds of one analyzer's set get different slots, and a set of more than 6 kinds uses all six slots.
  ['external', 2],
  ['asset', 3],
  ['package', 4],
  ['participant', 5],
  // calls: class 3, constructor 4 (see fixedSlot), external 2, function 5, method
  ['method', 6],
  // types: abstract, class 3, enum, external 2, interface 4
  ['abstract', 1],
  ['enum', 6],
  // schema, openapi
  ['table', 4],
  ['unparsed', 6],
  ['operation', 5],
  ['schema', 3],
  // git history
  ['commit', 1],
  ['branch', 2],
  ['tag', 3],
  ['head', 4],
  ['remote-branch', 5],
  // infra: compose (service, network, volume, secret, config), CI (workflow, job, pipeline, template), helm (chart),
  // terraform (resource, data, module 2, variable, local, output, provider), Kubernetes workloads and the rest
  ['service', 4],
  ['network', 2],
  ['volume', 5],
  ['secret', 3],
  ['config', 6],
  ['workflow', 1],
  ['job', 2],
  ['pipeline', 3],
  ['template', 4],
  ['chart', 1],
  ['resource', 3],
  ['data', 6],
  ['variable', 5],
  ['local', 1],
  ['output', 4],
  ['provider', 6],
  ['deployment', 3],
  ['statefulset', 5],
  ['daemonset', 6],
  ['cronjob', 1],
  ['ingress', 1],
  ['configmap', 4],
  ['selector', 6],
  ['persistentvolumeclaim', 2],
  // bpmn: events 1 to 4, tasks, gateways, sub-processes
  ['startEvent', 1],
  ['endEvent', 2],
  ['intermediateCatchEvent', 3],
  ['intermediateThrowEvent', 3],
  ['boundaryEvent', 3],
  ['task', 4],
  ['userTask', 4],
  ['serviceTask', 4],
  ['scriptTask', 4],
  ['sendTask', 4],
  ['receiveTask', 4],
  ['manualTask', 4],
  ['businessRuleTask', 4],
  ['exclusiveGateway', 6],
  ['inclusiveGateway', 6],
  ['parallelGateway', 6],
  ['eventBasedGateway', 6],
  ['complexGateway', 6],
  ['subProcess', 1],
  ['callActivity', 1],
  // graph transforms (folder collapse)
  ['folder', 1],
  ['mixed', 6],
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
 * The fixed slot of a kind, when it has one. `constructor` (the calls analyzer's kind for constructors) is a prototype
 * name, which the map is kept free of on purpose, so it is answered here.
 */
export function fixedSlot(kind: string): number | undefined {
  return kind === 'constructor' ? 4 : KIND_FILL_SLOT.get(kind);
}

/** The slot of `fills.kind` (of `count` entries) a kind has: 0 for no kind, a fixed slot, or one from its FNV-1a hash. */
export function kindSlot(count: number, kind?: string): number {
  if (kind === undefined || kind === '') return 0;
  const slot = fixedSlot(kind);
  if (slot !== undefined) return slot;
  return 1 + (fnv1a32(kind) % (count - 1));
}

/**
 * The fill of a kind in a style and variant: the same kind always gets the same fill, whatever else is drawn. No kind
 * (or an empty one) is the neutral slot 0; a named kind has a fixed slot or one from its FNV-1a hash.
 */
export function stableFill(id: string, variant: Variant, kind?: string): string {
  const fills = resolveTokens(id, variant).fills.kind;
  return fills[kindSlot(fills.length, kind)]!;
}
