// zod schemas for render_data_structure / render_algorithm_trace params (main thread only: imports zod and errors).
// Size caps on arrays surface as LIMIT_EXCEEDED (with a hint); everything else as INVALID_INPUT with params.<path>.
import { z } from 'zod';
import { noteFixup } from '../request-context.ts';
import { DiagramError, issuesFromZod, safeGot, type ErrorDetail } from '../errors.ts';
import { CAPS, ModelError } from './common.ts';

export const DS_KINDS = [
  'array',
  'singly-linked-list',
  'doubly-linked-list',
  'circular-linked-list',
  'stack',
  'queue',
  'deque',
  'bst',
  'avl-tree',
  'red-black-tree',
  'heap',
  'trie',
  'b-tree',
  'segment-tree',
  'graph',
  'adjacency-list',
  'adjacency-matrix',
  'union-find',
  'hash-table',
  'lru-cache',
  'skip-list',
] as const;
export type DsKind = (typeof DS_KINDS)[number];

export const TRACE_KINDS = [
  'bfs-dfs-trace',
  'recursion-tree',
  'dp-table',
  'sorting-frames',
  'call-stack-snapshot',
] as const;
export type TraceKind = (typeof TRACE_KINDS)[number];

const cpLen = (s: string): number => {
  let n = 0;
  for (const ch of s) {
    void ch;
    n++;
  }
  return n;
};
const text = (max: number, min = 1) =>
  z
    .string()
    .min(min)
    .max(max * 4)
    .refine((s) => cpLen(s) <= max, { message: `at most ${max} characters` });
const Key = z.union([z.number(), text(64)]);
const int = z.number().int();
const idx = int.min(0);

/** Operation object: only the listed fields may appear; which ones are required is checked by the builder. */
const ops = (names: [string, ...string[]], fields: string[], max: number) => {
  const shape: Record<string, z.ZodType> = { op: z.enum(names) };
  for (const f of fields) shape[f] = f === 'index' ? idx.optional() : Key.optional();
  return z.array(z.strictObject(shape)).max(max).default([]);
};
const keysArr = (max: number) => z.array(Key).max(max).default([]);

const treeParams = z.strictObject({
  keys: keysArr(CAPS.treeKeys),
  ops: ops(['insert', 'delete'], ['key'], CAPS.treeOps),
});
const listParams = z.strictObject({
  values: keysArr(CAPS.list),
  ops: ops(
    ['push_front', 'push_back', 'insert', 'remove', 'pop_front', 'pop_back'],
    ['value', 'index'],
    CAPS.linearOps,
  ),
});
const graphParams = (maxNodes: number) =>
  z.strictObject({
    nodes: z.array(text(64)).max(maxNodes).optional(),
    edges: z
      .array(
        z.strictObject({
          from: text(64),
          to: text(64),
          weight: z.number().optional(),
        }),
      )
      .max(CAPS.graphEdges),
    directed: z.boolean().default(false),
  });

const DS_SCHEMAS: Record<DsKind, z.ZodType> = {
  array: z.strictObject({
    values: keysArr(CAPS.array),
    highlight: z.array(idx).max(CAPS.array).default([]),
    pointers: z
      .array(z.strictObject({ label: text(16), index: idx }))
      .max(16)
      .default([]),
  }),
  'singly-linked-list': listParams,
  'doubly-linked-list': listParams,
  'circular-linked-list': listParams,
  stack: z.strictObject({
    values: keysArr(CAPS.linear),
    ops: ops(['push', 'pop'], ['value'], CAPS.linearOps),
  }),
  queue: z.strictObject({
    values: keysArr(CAPS.linear),
    ops: ops(['enqueue', 'dequeue'], ['value'], CAPS.linearOps),
  }),
  deque: z.strictObject({
    values: keysArr(CAPS.linear),
    ops: ops(['push_front', 'push_back', 'pop_front', 'pop_back'], ['value'], CAPS.linearOps),
  }),
  bst: treeParams,
  'avl-tree': treeParams,
  'red-black-tree': treeParams,
  heap: z.strictObject({
    type: z.enum(['min', 'max']).default('min'),
    values: keysArr(CAPS.heap),
    build: z.enum(['insert', 'heapify']).default('insert'),
    ops: ops(['insert', 'extract'], ['value'], CAPS.linearOps),
  }),
  trie: z.strictObject({ words: z.array(text(32)).min(1).max(CAPS.trieWords) }),
  'b-tree': z.strictObject({
    keys: keysArr(CAPS.btreeKeys),
    minDegree: int.min(2).max(5).default(2),
  }),
  'segment-tree': z.strictObject({
    values: z.array(z.number()).min(1).max(CAPS.segLeaves),
    op: z.enum(['sum', 'min', 'max']).default('sum'),
    query: z.strictObject({ l: idx, r: idx }).optional(),
  }),
  graph: graphParams(CAPS.graphNodes),
  'adjacency-list': graphParams(CAPS.graphNodes),
  'adjacency-matrix': graphParams(CAPS.matrixNodes),
  'union-find': z.strictObject({
    size: int.min(1).max(CAPS.ufElements).optional(),
    elements: z.array(Key).min(1).max(CAPS.ufElements).optional(),
    ops: ops(['union', 'find'], ['a', 'b', 'x'], CAPS.ufOps),
    byRank: z.boolean().default(true),
    pathCompression: z.boolean().default(true),
  }),
  'hash-table': z.strictObject({
    mode: z.enum(['chaining', 'open-addressing']),
    capacity: int.min(2).max(CAPS.hashCapacity),
    keys: keysArr(CAPS.hashKeys),
    ops: ops(['insert', 'delete'], ['key'], CAPS.hashKeys * 2),
    probing: z.enum(['linear', 'quadratic']).default('linear'),
  }),
  'lru-cache': z.strictObject({
    capacity: int.min(1).max(CAPS.lruCapacity),
    ops: ops(['put', 'get'], ['key', 'value'], CAPS.lruOps).refine((o) => o.length >= 1, {
      message: 'at least one op',
    }),
  }),
  'skip-list': z.strictObject({
    keys: keysArr(CAPS.skipKeys),
    maxLevel: int.min(1).max(8).default(4),
    seed: int.min(0).max(4294967295).default(1),
    heights: z.array(int.min(1).max(8)).max(CAPS.skipKeys).optional(),
  }),
};

const recursion = z.discriminatedUnion('fn', [
  z.strictObject({
    fn: z.literal('fibonacci'),
    n: int.min(0).max(20),
    memo: z.boolean().default(false),
  }),
  z.strictObject({ fn: z.literal('factorial'), n: int.min(0).max(30) }),
  z.strictObject({
    fn: z.literal('gcd'),
    a: int.min(0).max(1_000_000_000),
    b: int.min(0).max(1_000_000_000),
  }),
  z.strictObject({ fn: z.literal('hanoi'), n: int.min(0).max(6) }),
  z.strictObject({
    fn: z.literal('merge-sort'),
    values: z.array(z.number()).min(1).max(64),
  }),
]);

const callEvents = z.strictObject({
  events: z
    .array(
      z.strictObject({
        op: z.enum(['call', 'return']),
        name: text(32).optional(),
        args: text(64, 0).optional(),
        value: text(64, 0).optional(),
      }),
    )
    .min(1)
    .max(CAPS.events),
});

const TRACE_SCHEMAS: Record<TraceKind, z.ZodType> = {
  'bfs-dfs-trace': z.strictObject({
    traversal: z.enum(['bfs', 'dfs']),
    nodes: z.array(text(64)).max(CAPS.traceNodes).optional(),
    edges: z.array(z.strictObject({ from: text(64), to: text(64) })).max(CAPS.traceEdges),
    directed: z.boolean().default(false),
    start: text(64),
  }),
  'recursion-tree': recursion,
  'dp-table': z.discriminatedUnion('problem', [
    z.strictObject({ problem: z.literal('lcs'), a: text(16), b: text(16) }),
    z.strictObject({ problem: z.literal('edit-distance'), a: text(12), b: text(12) }),
    z.strictObject({
      problem: z.literal('knapsack'),
      items: z
        .array(z.strictObject({ weight: int.min(1).max(20), value: int.min(0).max(999) }))
        .min(1)
        .max(10),
      capacity: int.min(1).max(30),
    }),
  ]),
  'sorting-frames': z.strictObject({
    algorithm: z.enum(['bubble', 'insertion', 'merge', 'quick']),
    values: z.array(z.number()).min(1).max(CAPS.sortValues),
  }),
  'call-stack-snapshot': recursion,
};

function valueAt(input: unknown, path: ReadonlyArray<PropertyKey>): unknown {
  let cur: unknown = input;
  for (const p of path) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<PropertyKey, unknown>)[p as string];
  }
  return cur;
}
const dotted = (path: ReadonlyArray<PropertyKey>): string => {
  let s = 'params';
  for (const p of path) s += typeof p === 'number' ? `[${p}]` : `.${String(p)}`;
  return s;
};

/** Convert a failed parse into one structured error (array caps become LIMIT_EXCEEDED). */
function fromZod(
  err: z.ZodError,
  params: unknown,
  what: string,
  allowed: readonly string[] = [],
): DiagramError {
  const raw = err.issues as unknown as {
    code: string;
    origin?: string;
    maximum?: number | bigint;
    path: PropertyKey[];
    message: string;
    keys?: string[];
  }[];
  const big = raw.find((i) => i.code === 'too_big' && i.origin === 'array');
  if (big) {
    const got = valueAt(params, big.path);
    const n = Array.isArray(got) ? got.length : 0;
    return new DiagramError(
      'LIMIT_EXCEEDED',
      `${dotted(big.path)} has ${n} items; the limit is ${big.maximum}`,
      {
        path: dotted(big.path),
        expected: `<= ${big.maximum} items`,
        got: n,
        hint: `use at most ${big.maximum} items for ${what}`,
      },
    );
  }
  const issues: ErrorDetail[] = issuesFromZod(err, params).map((d, i) => {
    const r = raw[i]!;
    return {
      ...d,
      path: dotted(r.path),
      ...(r.code === 'unrecognized_keys'
        ? {
            expected: allowed.length
              ? `only these fields: ${allowed.join(', ')}`
              : 'only documented fields',
            got: r.keys?.join(', '),
          }
        : {}),
      ...(r.code === 'invalid_union'
        ? { expected: 'one of the documented variants (check fn / problem / op)' }
        : {}),
    };
  });
  const first = issues[0]!;
  return new DiagramError(
    'INVALID_INPUT',
    `Invalid params for ${what}: ${issues.length} issue(s); first at ${first.path}: ${first.hint}`,
    first,
    issues.slice(0, 50),
  );
}

const HARD_ARRAY = 5000;

/** Cheap checks on the raw params before zod walks them: an object, no `__proto__`, no absurd arrays. */
function precheck(params: unknown): void {
  if (params === null || typeof params !== 'object' || Array.isArray(params))
    throw new DiagramError('INVALID_INPUT', 'params must be an object', {
      path: 'params',
      expected: 'object',
      got: safeGot(params),
    });
  if (Object.hasOwn(params, '__proto__'))
    throw new DiagramError('INVALID_INPUT', 'params.__proto__ is not allowed', {
      path: 'params.__proto__',
      expected: 'only documented fields',
    });
  for (const [k, v] of Object.entries(params))
    if (Array.isArray(v) && v.length > HARD_ARRAY)
      throw new DiagramError('LIMIT_EXCEEDED', `params.${k} has ${v.length} items`, {
        path: `params.${k}`,
        expected: `<= ${HARD_ARRAY} items`,
        got: v.length,
        hint: 'every structure and trace has a much smaller cap; see the tool description',
      });
}

const shapeKeys = (schema: unknown): string[] =>
  Object.keys((schema as { shape?: Record<string, unknown> }).shape ?? {});

/**
 * A slip agents make: a tree given its keys as `values` or `insert`, a list given its values as `keys`. Read as
 * intended only when the structure has exactly one of the two fields; everything else stays strict. The correction is
 * noted on the request (it reaches the daily record).
 */
function aliasParams(kind: DsKind, params: unknown): unknown {
  if (params === null || typeof params !== 'object' || Array.isArray(params)) return params;
  const fields = shapeKeys(DS_SCHEMAS[kind]);
  const hasKeys = fields.includes('keys');
  const hasValues = fields.includes('values');
  if (hasKeys === hasValues) return params;
  const want = hasKeys ? 'keys' : 'values';
  if (Object.hasOwn(params, want)) return params;
  const found = (hasKeys ? ['values', 'insert', 'inserts'] : ['keys']).find(
    (a) => Object.hasOwn(params, a) && Array.isArray((params as Record<string, unknown>)[a]),
  );
  if (!found) return params;
  noteFixup(`ds-${found}-as-${want}`);
  // fromEntries defines own data properties: a hostile `__proto__` key stays a plain key
  return Object.fromEntries(Object.entries(params).map(([k, v]) => [k === found ? want : k, v]));
}

export function parseDsParams(kind: DsKind, params: unknown): Record<string, unknown> {
  precheck(params);
  const r = DS_SCHEMAS[kind].safeParse(aliasParams(kind, params));
  if (!r.success) throw fromZod(r.error, params, `"${kind}"`, shapeKeys(DS_SCHEMAS[kind]));
  return r.data as Record<string, unknown>;
}

export function parseTraceParams(kind: TraceKind, params: unknown): Record<string, unknown> {
  precheck(params);
  const schema =
    kind === 'call-stack-snapshot' &&
    params !== null &&
    typeof params === 'object' &&
    'events' in params
      ? callEvents
      : TRACE_SCHEMAS[kind];
  const r = schema.safeParse(params);
  if (!r.success) throw fromZod(r.error, params, `"${kind}"`);
  return r.data as Record<string, unknown>;
}

/** Map a builder's ModelError to the public structured error. */
export function fromModelError(e: ModelError): DiagramError {
  return new DiagramError(e.code, e.message, {
    ...(e.path ? { path: e.path } : {}),
    ...(e.expected ? { expected: e.expected } : {}),
    ...(e.got !== undefined ? { got: safeGot(e.got) } : {}),
    ...(e.hint ? { hint: e.hint } : {}),
  });
}
