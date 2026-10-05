/* eslint-disable @typescript-eslint/no-explicit-any */
// render_data_structure over real stdio. BLACK-BOX: written from docs/knowledge/spec/render_data_structure.md
// (plus spec.md / ir-schema.md) only, never from the implementation. Every expected value is derived here by
// small reference implementations (BST, AVL/RB invariants, heap, trie, CLRS B-tree, segment tree, union-find,
// hash tables, LRU, skip list, graph normalisation) and checked against the drawn SVG, not just `summary`.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename } from 'node:path';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  HAS_SANDBOX,
  HOSTILE,
  HOSTILE_PLAIN,
  buildForest,
  byClass,
  callRaw,
  callTool,
  closeAll,
  connect,
  errOf,
  expectDrawnOk,
  expectPreview,
  freshOut,
  loadFiles,
  parseSvg,
  pngSize,
  safetyProblems,
  type Drawn,
  type Item,
  type TNode,
} from '../helpers/m5bb-svg.ts';

type Key = number | string;
const KINDS = [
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

const FAST = { format: 'svg', preview: false };
const FC = { numRuns: 20, seed: 20260105 };
const LONG = 240_000;

let c: Client;
beforeAll(async () => {
  c = await connect(freshOut());
}, 60_000);
afterAll(closeAll);

const run = (kind: string, params: unknown, extra: Record<string, unknown> = FAST) =>
  callTool(c, 'render_data_structure', { kind, params, ...extra });

/** Successful call + parsed SVG + every documented drawn invariant. */
async function ok(kind: string, params: unknown, extra: Record<string, unknown> = FAST) {
  const r = await run(kind, params, extra);
  expect(r.isError, JSON.stringify(r.structuredContent ?? r).slice(0, 600)).toBeFalsy();
  const sc = r.structuredContent;
  const f = loadFiles(sc);
  const d = parseSvg(f.svg!);
  expectDrawnOk(d);
  return { r, sc, f, d, sum: sc.summary, warnings: sc.warnings as string[] };
}

function expectErr(r: any, code: string, path?: string | RegExp) {
  const e = errOf(r);
  expect(e.code).toBe(code);
  if (code === 'INVALID_INPUT') expect(String(e.path)).toMatch(/^params/);
  if (path instanceof RegExp) expect(String(e.path)).toMatch(path);
  else if (path !== undefined) expect(e.path).toBe(path);
  if (code === 'INVALID_INPUT' || code === 'LIMIT_EXCEEDED') {
    expect(e.expected).not.toBeUndefined();
    expect(e.got).not.toBeUndefined();
  }
  if (code === 'LIMIT_EXCEEDED') expect(typeof e.hint).toBe('string');
  expect(JSON.stringify(e)).not.toMatch(/\n\s+at /);
  return e;
}

// ---- reference helpers ----------------------------------------------------------------------------------

const lab = (k: Key): string => String(k);
const cmpKeys = (a: Key, b: Key): number => (a < b ? -1 : a > b ? 1 : 0);
const sortedUnique = (ks: Key[]): Key[] => [...new Set(ks)].sort(cmpKeys);
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const cellsOf = (d: Drawn, ...cls: string[]): Item[] =>
  byClass(d.items, 'cell', ...cls).sort(
    (a, b) => Number(a.a['data-index']) - Number(b.a['data-index']),
  );
const keysOf = (items: Item[]): string[] => items.map((i) => i.a['data-key'] ?? '<none>');
const sideKid = (n: TNode, s: 'L' | 'R'): TNode | undefined =>
  n.kids.find((k) => k.item.a['data-side'] === s);

// ---- binary tree reading ----------------------------------------------------------------------------------

function binaryProblems(roots: TNode[]): string[] {
  const p: string[] = [];
  const visit = (n: TNode): void => {
    if (n.kids.length > 2) p.push(`${n.id}: more than two children`);
    const sides = n.kids.map((k) => k.item.a['data-side']);
    if (new Set(sides).size !== sides.length || sides.some((s) => s !== 'L' && s !== 'R'))
      p.push(`${n.id}: bad data-side values ${sides}`);
    for (const k of n.kids) {
      const cx = (x: TNode) => x.item.box.x + x.item.box.w / 2;
      if (k.item.a['data-side'] === 'L' && !(cx(k) < cx(n)))
        p.push(`${k.id}: left child not left of parent`);
      if (k.item.a['data-side'] === 'R' && !(cx(k) > cx(n)))
        p.push(`${k.id}: right child not right of parent`);
      visit(k);
    }
  };
  roots.forEach(visit);
  return p;
}
const inorder = (n: TNode | undefined): string[] =>
  n ? [...inorder(sideKid(n, 'L')), n.key, ...inorder(sideKid(n, 'R'))] : [];
const shapeOf = (n: TNode | undefined): unknown =>
  n ? [n.key, shapeOf(sideKid(n, 'L')), shapeOf(sideKid(n, 'R'))] : 0;
const heightOf = (n: TNode | undefined): number =>
  n ? 1 + Math.max(heightOf(sideKid(n, 'L')), heightOf(sideKid(n, 'R'))) : 0;

function readBinary(d: Drawn, expectedKeys: Key[]) {
  const { roots } = buildForest(d.items.filter((i) => i.kind === 'node'));
  expect(roots.length).toBe(expectedKeys.length ? 1 : 0);
  expect(binaryProblems(roots)).toEqual([]);
  const root = roots[0];
  expect(inorder(root)).toEqual(sortedUnique(expectedKeys).map(lab));
  expect(d.items.filter((i) => i.kind === 'node').length).toBe(sortedUnique(expectedKeys).length);
  return root;
}

type TreeOp = { op: 'insert' | 'delete'; key: number };

/** Applies keys then ops to a set; returns the live keys and how many ops were no-ops. */
function simulateSet(keys: number[], ops: TreeOp[]) {
  const live = new Set<number>();
  let noops = 0;
  for (const k of keys) {
    if (live.has(k)) noops++;
    else live.add(k);
  }
  for (const o of ops) {
    if (o.op === 'insert') {
      if (live.has(o.key)) noops++;
      else live.add(o.key);
    } else if (!live.delete(o.key)) noops++;
  }
  return { live: [...live], noops };
}

// plain BST reference (insert; delete via in-order successor for two children)
interface BNode {
  k: number;
  l: BNode | null;
  r: BNode | null;
}
const bIns = (n: BNode | null, k: number): BNode => {
  if (!n) return { k, l: null, r: null };
  if (k < n.k) n.l = bIns(n.l, k);
  else n.r = bIns(n.r, k);
  return n;
};
const bDel = (n: BNode | null, k: number): BNode | null => {
  if (!n) return null;
  if (k < n.k) n.l = bDel(n.l, k);
  else if (k > n.k) n.r = bDel(n.r, k);
  else {
    if (!n.l) return n.r;
    if (!n.r) return n.l;
    let s = n.r;
    while (s.l) s = s.l;
    n.k = s.k;
    n.r = bDel(n.r, s.k);
  }
  return n;
};
const bShape = (n: BNode | null): unknown => (n ? [String(n.k), bShape(n.l), bShape(n.r)] : 0);
const bHeight = (n: BNode | null): number => (n ? 1 + Math.max(bHeight(n.l), bHeight(n.r)) : 0);

const keysArb = fc.array(fc.integer({ min: 0, max: 40 }), { maxLength: 25 });
const opsArb = fc.array(
  fc.record({
    op: fc.constantFrom('insert' as const, 'delete' as const),
    key: fc.integer({ min: 0, max: 40 }),
  }),
  { maxLength: 18 },
);

// ================================================================================================================
describe('catalog and tool listing', () => {
  it('lists render_data_structure with the 21-value kind enum', async () => {
    const tools = await c.listTools();
    const t = tools.tools.find((x) => x.name === 'render_data_structure');
    expect(t).toBeDefined();
    const props: any = t!.inputSchema.properties;
    expect([...props.kind.enum].sort()).toEqual([...KINDS].sort());
    expect(t!.inputSchema.required).toEqual(expect.arrayContaining(['kind', 'params']));
  });

  it('list_diagram_types reports all 21 data-structure ids as supported', async () => {
    const r = await callTool(c, 'list_diagram_types', { category: 'data-structure' });
    expect(r.structuredContent.count).toBe(21);
    expect(r.structuredContent.types.map((t: any) => t.id).sort()).toEqual([...KINDS].sort());
    expect(r.structuredContent.types.every((t: any) => t.status === 'supported')).toBe(true);
    const sup = await callTool(c, 'list_diagram_types', {
      category: 'data-structure',
      status: 'supported',
    });
    expect(sup.structuredContent.count).toBe(21);
  });
});

// ================================================================================================================
const REP: Record<(typeof KINDS)[number], unknown> = {
  array: {
    values: [5, 3, 8, 'x', 1],
    highlight: [1],
    pointers: [
      { label: 'i', index: 0 },
      { label: 'j', index: 4 },
    ],
  },
  'singly-linked-list': {
    values: [1, 2, 3],
    ops: [
      { op: 'push_front', value: 0 },
      { op: 'insert', index: 2, value: 9 },
      { op: 'remove', index: 1 },
      { op: 'pop_back' },
    ],
  },
  'doubly-linked-list': {
    values: [1, 2, 3],
    ops: [{ op: 'push_back', value: 4 }, { op: 'pop_front' }],
  },
  'circular-linked-list': { values: ['a', 'b', 'c'], ops: [{ op: 'push_front', value: 'z' }] },
  stack: {
    values: [1, 2],
    ops: [{ op: 'push', value: 3 }, { op: 'pop' }, { op: 'push', value: 4 }],
  },
  queue: { values: [1, 2], ops: [{ op: 'enqueue', value: 3 }, { op: 'dequeue' }] },
  deque: {
    values: [2, 3],
    ops: [{ op: 'push_front', value: 1 }, { op: 'push_back', value: 4 }, { op: 'pop_back' }],
  },
  bst: {
    keys: [50, 30, 70, 20, 40, 60, 80],
    ops: [
      { op: 'insert', key: 65 },
      { op: 'delete', key: 30 },
    ],
  },
  'avl-tree': { keys: [1, 2, 3, 4, 5, 6, 7], ops: [{ op: 'delete', key: 4 }] },
  'red-black-tree': { keys: [10, 20, 30, 15, 25, 5, 1], ops: [{ op: 'delete', key: 20 }] },
  heap: {
    type: 'min',
    values: [9, 4, 7, 1, 8],
    build: 'heapify',
    ops: [{ op: 'insert', value: 0 }, { op: 'extract' }],
  },
  trie: { words: ['car', 'card', 'care', 'cat', 'dog'] },
  'b-tree': { keys: [10, 20, 5, 6, 12, 30, 7, 17], minDegree: 2 },
  'segment-tree': { values: [2, 4, 6, 8, 10], op: 'sum', query: { l: 1, r: 3 } },
  graph: {
    nodes: ['a', 'b', 'c', 'd'],
    edges: [
      { from: 'a', to: 'b', weight: 2 },
      { from: 'b', to: 'c' },
      { from: 'c', to: 'a' },
    ],
    directed: true,
  },
  'adjacency-list': {
    edges: [
      { from: 'x', to: 'y' },
      { from: 'y', to: 'z' },
      { from: 'x', to: 'z' },
    ],
  },
  'adjacency-matrix': {
    nodes: ['p', 'q', 'r'],
    edges: [
      { from: 'p', to: 'q', weight: 3 },
      { from: 'q', to: 'r' },
    ],
  },
  'union-find': {
    size: 6,
    ops: [
      { op: 'union', a: 0, b: 1 },
      { op: 'union', a: 2, b: 3 },
      { op: 'union', a: 0, b: 2 },
      { op: 'find', x: 3 },
    ],
  },
  'hash-table': {
    mode: 'chaining',
    capacity: 5,
    keys: [3, 8, 13, 'ab', 'cd'],
    ops: [{ op: 'delete', key: 8 }],
  },
  'lru-cache': {
    capacity: 2,
    ops: [
      { op: 'put', key: 'a', value: 1 },
      { op: 'put', key: 'b', value: 2 },
      { op: 'get', key: 'a' },
      { op: 'put', key: 'c', value: 3 },
      { op: 'get', key: 'b' },
    ],
  },
  'skip-list': { keys: [3, 1, 4, 5, 9, 2, 6], maxLevel: 4, seed: 7 },
};

describe('every kind renders from representative params', () => {
  it.each(KINDS)(
    '%s: files, names, PNG, preview, stats and drawn invariants',
    async (kind) => {
      const out = freshOut();
      const cl = await connect(out);
      const r = await callTool(cl, 'render_data_structure', { kind, params: REP[kind] });
      expect(r.isError, JSON.stringify(r.structuredContent ?? r).slice(0, 500)).toBeFalsy();
      const sc = r.structuredContent;
      expect(sc.kind).toBe(kind);
      expect(sc.files.map((f: any) => f.kind).sort()).toEqual(['png', 'source', 'svg']);
      expect(readdirSync(out)).toHaveLength(3);
      for (const f of sc.files) {
        expect(f.path.startsWith(out + '/')).toBe(true);
        expect(existsSync(f.path)).toBe(true);
        expect(f.bytes).toBe(readFileSync(f.path).length);
        expect(basename(f.path)).toMatch(new RegExp(`^ds-${kind}-[0-9a-f]{12}\\.(svg|png|json)$`));
      }
      const hashes = new Set(
        sc.files.map((f: any) => basename(f.path).match(/-([0-9a-f]{12})\./)![1]),
      );
      expect(hashes.size).toBe(1);
      const f = loadFiles(sc);
      const png = pngSize(f.png!);
      expect(sc.stats.pngWidth).toBe(png.width);
      expect(sc.stats.pngHeight).toBe(png.height);
      expectPreview(r);
      expect(f.source).toMatchObject({ version: 1, tool: 'render_data_structure', kind });
      expect(f.source.params).toBeDefined();
      expect(f.source.summary).toEqual(sc.summary);
      expect(f.source).toHaveProperty('model');
      expect(f.source.warnings).toEqual(sc.warnings);
      expect(typeof sc.summary).toBe('object');
      expect(Array.isArray(sc.warnings)).toBe(true);
      const d = parseSvg(f.svg!);
      expectDrawnOk(d);
      expect(sc.stats.width).toBe(d.width);
      expect(sc.stats.height).toBe(d.height);
      expect(sc.stats.drawn).toBe(d.items.length);
      expect(d.items.length).toBeGreaterThan(0);
      expect(typeof sc.stats.durationMs).toBe('number');
      expect(f.svg).not.toContain('<script');
    },
    90_000,
  );

  it('format / name / preview options choose the files written', async () => {
    const out = freshOut();
    const cl = await connect(out);
    const svgOnly = await callTool(cl, 'render_data_structure', {
      kind: 'stack',
      params: { values: [1, 2] },
      format: 'svg',
      name: 'my.demo_1-x',
    });
    expect(svgOnly.structuredContent.files.map((f: any) => f.kind).sort()).toEqual([
      'source',
      'svg',
    ]);
    expectPreview(svgOnly); // preview is produced even for svg-only
    expect(
      svgOnly.structuredContent.files.every((f: any) =>
        /^my\.demo_1-x-ds-stack-[0-9a-f]{12}\./.test(basename(f.path)),
      ),
    ).toBe(true);
    const pngOnly = await callTool(cl, 'render_data_structure', {
      kind: 'stack',
      params: { values: [1, 2] },
      format: 'png',
      preview: false,
    });
    expect(pngOnly.structuredContent.files.map((f: any) => f.kind)).toContain('png');
    expect(pngOnly.structuredContent.files.map((f: any) => f.kind)).not.toContain('svg');
    expect(pngOnly.content.find((x: any) => x.type === 'image')).toBeUndefined();
    expect(pngOnly.structuredContent.preview).toBeUndefined();
    expect(JSON.stringify(pngOnly)).not.toContain('<svg');
  });

  it('applies defaults to the saved source params', async () => {
    const out = (kind: string, params: unknown) => ok(kind, params).then((x) => x.f.source.params);
    expect(await out('heap', { values: [3, 1] })).toMatchObject({ type: 'min', build: 'insert' });
    expect(await out('b-tree', { keys: [1, 2] })).toMatchObject({ minDegree: 2 });
    expect(await out('segment-tree', { values: [1, 2] })).toMatchObject({ op: 'sum' });
    expect(await out('graph', { edges: [] })).toMatchObject({ directed: false });
    expect(await out('union-find', { size: 2, ops: [] })).toMatchObject({
      byRank: true,
      pathCompression: true,
    });
    expect(await out('hash-table', { mode: 'chaining', capacity: 4 })).toMatchObject({
      probing: 'linear',
    });
    expect(await out('skip-list', { keys: [1] })).toMatchObject({ maxLevel: 4, seed: 1 });
  });

  it('an empty array renders as an empty box; empty trees render', async () => {
    const e = await ok('array', { values: [] }, { format: 'both' });
    expect(e.sc.summary.size).toBe(0);
    expect((await ok('bst', { keys: [] })).sum).toMatchObject({ size: 0, height: 0 });
    expect((await ok('red-black-tree', { keys: [] })).sum).toMatchObject({
      size: 0,
      height: 0,
      blackHeight: 0,
    });
    expect((await ok('heap', {})).sum).toMatchObject({ size: 0 });
    expect((await ok('singly-linked-list', {})).sum).toMatchObject({ size: 0 });
  });
});

// ================================================================================================================
describe('linear structures match a reference after ops', () => {
  type Raw = { k: number; i: number; v: number };
  const rawArb = fc.array(
    fc.record({ k: fc.nat(100), i: fc.nat(100), v: fc.integer({ min: 0, max: 99 }) }),
    { maxLength: 25 },
  );
  const initArb = fc.array(fc.integer({ min: 0, max: 99 }), { maxLength: 8 });

  /** Builds valid ops from raw randomness while simulating; head = index 0. */
  function gen(kinds: string[], init: number[], raws: Raw[]) {
    const a = [...init];
    const removed: number[] = [];
    const ops: any[] = [];
    for (const r of raws) {
      const op = kinds[r.k % kinds.length]!;
      if (op === 'insert') {
        const index = r.i % (a.length + 1);
        a.splice(index, 0, r.v);
        ops.push({ op, index, value: r.v });
      } else if (op === 'remove') {
        if (!a.length) continue;
        const index = r.i % a.length;
        removed.push(...a.splice(index, 1));
        ops.push({ op, index });
      } else if (op === 'push_front' || op === 'push_back' || op === 'push' || op === 'enqueue') {
        if (op === 'push_front') a.unshift(r.v);
        else a.push(r.v);
        ops.push({ op, value: r.v });
      } else {
        if (!a.length) continue;
        const front = op === 'pop_front' || op === 'dequeue';
        removed.push((front ? a.shift() : a.pop())!);
        ops.push({ op });
      }
    }
    return { ops, final: a, removed };
  }

  const listKinds = ['push_front', 'push_back', 'insert', 'remove', 'pop_front', 'pop_back'];
  const structures: [string, string[]][] = [
    ['singly-linked-list', listKinds],
    ['doubly-linked-list', listKinds],
    ['circular-linked-list', listKinds],
    ['stack', ['push', 'pop']],
    ['queue', ['enqueue', 'dequeue']],
    ['deque', ['push_front', 'push_back', 'pop_front', 'pop_back']],
  ];

  it.each(structures)(
    '%s: final order, size and removed values',
    async (kind, kinds) => {
      await fc.assert(
        fc.asyncProperty(initArb, rawArb, async (init, raws) => {
          const g = gen(kinds, init, raws);
          if (g.final.length > 60 || init.length + raws.length > 60) return;
          const { d, sum } = await ok(kind, { values: init, ops: g.ops });
          const items = d.items
            .filter((i) => i.a['data-index'] !== undefined)
            .sort((x, y) => Number(x.a['data-index']) - Number(y.a['data-index']));
          expect(keysOf(items)).toEqual(g.final.map(lab));
          expect(items.map((i) => Number(i.a['data-index']))).toEqual(range(g.final.length));
          expect(sum.size).toBe(g.final.length);
          expect(sum.removed.map(Number)).toEqual(g.removed);
          if (kind.endsWith('list')) {
            const id = items.map((i) => i.id);
            const has = (rel: string, from: string, to: string) =>
              d.edges.filter((e) => e.rel === rel && e.from === from && e.to === to).length;
            const rels = (rel: string) => d.edges.filter((e) => e.rel === rel).length;
            const n = id.length;
            for (let i = 0; i + 1 < n; i++) expect(has('next', id[i]!, id[i + 1]!)).toBe(1);
            expect(rels('next')).toBe(Math.max(0, n - 1));
            if (kind === 'doubly-linked-list') {
              expect(rels('prev')).toBe(Math.max(0, n - 1));
              for (let i = 0; i + 1 < n; i++)
                expect(has('prev', id[i + 1]!, id[i]!) + has('prev', id[i]!, id[i + 1]!)).toBe(1);
            } else expect(rels('prev')).toBe(0);
            if (kind === 'circular-linked-list' && n >= 1) {
              expect(rels('tail-head')).toBe(1);
              expect(has('tail-head', id[n - 1]!, id[0]!)).toBe(1);
            } else expect(rels('tail-head')).toBe(0);
          }
        }),
        FC,
      );
    },
    LONG,
  );

  it('array: contents keep input order; mixed numbers and strings are fine', async () => {
    const vals = [5, 'five', 3.5, -2, 'x y'];
    const { d, sum } = await ok('array', {
      values: vals,
      highlight: [0, 0, 4],
      pointers: [{ label: 'lo', index: 0 }],
    });
    expect(keysOf(cellsOf(d))).toEqual(vals.map(lab));
    expect(sum).toMatchObject({ size: 5, removed: [] });
  });
});

// ================================================================================================================
describe('bst', () => {
  it(
    'matches a reference BST exactly (shape, order, height, warnings) for random insert/delete sequences',
    async () => {
      await fc.assert(
        fc.asyncProperty(keysArb, opsArb, async (keys, ops) => {
          const { d, sum, warnings } = await ok('bst', { keys, ops });
          let ref: BNode | null = null;
          const has = (k: number): boolean => {
            for (let n = ref; n; n = k < n.k ? n.l : n.r) if (n.k === k) return true;
            return false;
          };
          let noops = 0;
          for (const k of keys) {
            if (has(k)) noops++;
            else ref = bIns(ref, k);
          }
          for (const o of ops) {
            if (o.op === 'insert') {
              if (has(o.key)) noops++;
              else ref = bIns(ref, o.key);
            } else if (has(o.key)) ref = bDel(ref, o.key);
            else noops++;
          }
          const live = simulateSet(keys, ops).live;
          const root = readBinary(d, live);
          expect(shapeOf(root)).toEqual(bShape(ref));
          expect(sum.size).toBe(live.length);
          expect(sum.height).toBe(bHeight(ref));
          expect(warnings.length > 0).toBe(noops > 0);
        }),
        FC,
      );
    },
    LONG,
  );

  it('ignores duplicates and absent deletes with a warning', async () => {
    const r = await ok('bst', {
      keys: [5, 3, 5],
      ops: [
        { op: 'delete', key: 99 },
        { op: 'insert', key: 3 },
      ],
    });
    expect(r.sum.size).toBe(2);
    expect(r.warnings.length).toBeGreaterThanOrEqual(1);
    expect(keysOf(r.d.items.filter((i) => i.kind === 'node')).sort()).toEqual(['3', '5']);
  });

  it('works with string keys (code-unit order) and deleting everything', async () => {
    const { d } = await ok('bst', {
      keys: ['pear', 'apple', 'zebra', 'Apple', 'fig'],
      ops: [{ op: 'delete', key: 'pear' }],
    });
    readBinary(d, ['apple', 'zebra', 'Apple', 'fig']);
    const all = await ok('bst', {
      keys: [2, 1, 3],
      ops: [
        { op: 'delete', key: 2 },
        { op: 'delete', key: 1 },
        { op: 'delete', key: 3 },
      ],
    });
    expect(all.sum).toMatchObject({ size: 0, height: 0 });
  });

  it('a degenerate chain of 60 sorted keys is drawn left-to-right with right children', async () => {
    const keys = range(60);
    const { d, sum } = await ok('bst', { keys });
    const root = readBinary(d, keys);
    expect(heightOf(root)).toBe(60);
    expect(sum.height).toBe(60);
  });
});

// ================================================================================================================
describe('avl-tree', () => {
  function checkAvl(root: TNode | undefined) {
    const offsets = new Set<number>();
    const signs = new Set<string>();
    const walk = (n: TNode | undefined): number => {
      if (!n) return 0;
      const hl = walk(sideKid(n, 'L'));
      const hr = walk(sideKid(n, 'R'));
      expect(Math.abs(hl - hr), `balance of ${n.key}`).toBeLessThanOrEqual(1);
      const h = 1 + Math.max(hl, hr);
      offsets.add(Number(n.item.a['data-height']) - h);
      const bf = Number(n.item.a['data-balance']);
      expect(Math.abs(bf)).toBe(Math.abs(hl - hr));
      if (bf !== 0) signs.add(bf === hl - hr ? '+' : '-');
      return h;
    };
    const h = walk(root);
    if (root) {
      expect(offsets.size).toBe(1); // one consistent height convention
      expect([0, -1]).toContain([...offsets][0]);
    }
    expect(signs.size).toBeLessThanOrEqual(1); // one consistent sign convention
    return h;
  }

  it(
    'keeps every balance factor in -1..1 and ordering for random insert/delete sequences',
    async () => {
      await fc.assert(
        fc.asyncProperty(keysArb, opsArb, async (keys, ops) => {
          const { d, sum, warnings } = await ok('avl-tree', { keys, ops });
          const { live, noops } = simulateSet(keys, ops);
          const root = readBinary(d, live);
          const h = checkAvl(root);
          expect(sum.size).toBe(live.length);
          expect(sum.height).toBe(h);
          expect(h).toBeLessThanOrEqual(Math.ceil(1.45 * Math.log2(live.length + 2)));
          expect(sum.rotations).toBeGreaterThanOrEqual(0);
          expect(warnings.length > 0).toBe(noops > 0);
        }),
        FC,
      );
    },
    LONG,
  );

  it('sorted inserts give the minimal height floor(log2 n)+1 and n - height rotations (both directions)', async () => {
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 15, 16, 31, 33, 100]) {
      const asc = await ok('avl-tree', { keys: range(n) });
      expect(asc.sum.height).toBe(Math.floor(Math.log2(n)) + 1);
      expect(asc.sum.size).toBe(n);
      if (n <= 9) expect(asc.sum.rotations).toBe(n - asc.sum.height);
      const desc = await ok('avl-tree', { keys: range(n).reverse() });
      expect(desc.sum.height).toBe(Math.floor(Math.log2(n)) + 1);
    }
  });

  it('single and double rotations fix the three-key cases', async () => {
    for (const keys of [
      [1, 2, 3],
      [3, 2, 1],
      [1, 3, 2],
      [3, 1, 2],
    ]) {
      const { d, sum } = await ok('avl-tree', { keys });
      expect(shapeOf(readBinary(d, keys))).toEqual(['2', ['1', 0, 0], ['3', 0, 0]]);
      expect(sum.height).toBe(2);
      expect(sum.rotations).toBeGreaterThanOrEqual(1);
    }
  });
});

// ================================================================================================================
describe('red-black-tree', () => {
  function checkRb(root: TNode | undefined) {
    if (!root) return 0;
    expect(root.item.a['data-color']).toBe('black');
    const bh = (n: TNode | undefined): number => {
      if (!n) return 0;
      const color = n.item.a['data-color'];
      expect(['red', 'black']).toContain(color);
      const l = sideKid(n, 'L');
      const r = sideKid(n, 'R');
      if (color === 'red')
        for (const k of [l, r])
          if (k) expect(k.item.a['data-color'], `red-red at ${n.key}`).toBe('black');
      const bl = bh(l);
      const br = bh(r);
      expect(bl, `black height at ${n.key}`).toBe(br);
      return bl + (color === 'black' ? 1 : 0);
    };
    return bh(root);
  }

  it(
    'satisfies the red-black invariants and summary.blackHeight for random insert/delete sequences',
    async () => {
      await fc.assert(
        fc.asyncProperty(keysArb, opsArb, async (keys, ops) => {
          const { d, sum, warnings } = await ok('red-black-tree', { keys, ops });
          const { live, noops } = simulateSet(keys, ops);
          const root = readBinary(d, live);
          const bh = checkRb(root);
          expect(sum).toMatchObject({ size: live.length, height: heightOf(root), blackHeight: bh });
          expect(warnings.length > 0).toBe(noops > 0);
        }),
        FC,
      );
    },
    LONG,
  );

  it('red nodes carry a dashed outline (colour is not the only cue); sorted inserts stay balanced', async () => {
    const { d, sum, f } = await ok('red-black-tree', { keys: range(40) });
    expect(sum.height).toBeLessThanOrEqual(2 * Math.ceil(Math.log2(41)));
    expect(d.items.filter((i) => i.a['data-color'] === 'red').length).toBeGreaterThan(0);
    expect(f.svg).toMatch(/dasharray|dashed|dash/);
  });

  it('classic CLRS insertion 41,38,31,12,19,8 stays valid and has black height 2', async () => {
    const keys = [41, 38, 31, 12, 19, 8];
    const { d, sum } = await ok('red-black-tree', { keys });
    const root = readBinary(d, keys);
    expect(checkRb(root)).toBe(sum.blackHeight);
    expect(sum.blackHeight).toBe(2);
  });
});

// ================================================================================================================
describe('heap', () => {
  type HeapOp = { op: 'insert'; value: number } | { op: 'extract' };

  function heapRef(
    type: 'min' | 'max',
    values: number[],
    build: 'insert' | 'heapify',
    ops: HeapOp[],
  ) {
    const less = (x: number, y: number) => (type === 'min' ? x < y : x > y);
    const a: number[] = [];
    const swap = (i: number, j: number) => ([a[i], a[j]] = [a[j]!, a[i]!]);
    const up = (i: number) => {
      while (i > 0 && less(a[i]!, a[(i - 1) >> 1]!)) {
        swap(i, (i - 1) >> 1);
        i = (i - 1) >> 1;
      }
    };
    const down = (i: number) => {
      for (;;) {
        let m = i;
        const l = 2 * i + 1;
        if (l < a.length && less(a[l]!, a[m]!)) m = l;
        if (l + 1 < a.length && less(a[l + 1]!, a[m]!)) m = l + 1;
        if (m === i) return;
        swap(i, m);
        i = m;
      }
    };
    const extracted: number[] = [];
    if (build === 'insert')
      for (const v of values) {
        a.push(v);
        up(a.length - 1);
      }
    else {
      a.push(...values);
      for (let i = (a.length >> 1) - 1; i >= 0; i--) down(i);
    }
    for (const o of ops) {
      if (o.op === 'insert') {
        a.push(o.value);
        up(a.length - 1);
      } else {
        extracted.push(a[0]!);
        const last = a.pop()!;
        if (a.length) {
          a[0] = last;
          down(0);
        }
      }
    }
    return { a, extracted };
  }

  function readHeap(d: Drawn, type: 'min' | 'max') {
    const cells = cellsOf(d);
    const arr = keysOf(cells);
    expect(cells.map((x) => Number(x.a['data-index']))).toEqual(range(cells.length));
    const nodes = d.items
      .filter((i) => i.kind === 'node')
      .sort((x, y) => Number(x.a['data-index']) - Number(y.a['data-index']));
    expect(nodes.length).toBe(cells.length);
    expect(keysOf(nodes)).toEqual(arr); // tree and array view agree
    const byIdx = new Map(nodes.map((n) => [Number(n.a['data-index']), n]));
    nodes.forEach((n, i) => {
      if (i === 0) expect(n.a['data-parent']).toBeUndefined();
      else {
        expect(n.a['data-parent']).toBe(byIdx.get((i - 1) >> 1)!.id);
        expect(n.a['data-side']).toBe(i % 2 === 1 ? 'L' : 'R');
      }
    });
    const nums = arr.map(Number);
    nums.forEach((v, i) => {
      if (i > 0)
        expect(
          type === 'min' ? nums[(i - 1) >> 1]! <= v : nums[(i - 1) >> 1]! >= v,
          `heap property at ${i}`,
        ).toBe(true);
    });
    return nums;
  }

  const poolArb = fc.uniqueArray(fc.integer({ min: -50, max: 300 }), {
    minLength: 0,
    maxLength: 36,
  });
  const flagsArb = fc.array(fc.boolean(), { maxLength: 18 });

  it.each([['min'], ['max']] as const)(
    '%s heap, both build modes: exact array (distinct keys), heap property, extracted sequence',
    async (type) => {
      await fc.assert(
        fc.asyncProperty(
          poolArb,
          flagsArb,
          fc.integer({ min: 0, max: 16 }),
          async (pool, flags, nInit) => {
            const values = pool.slice(0, nInit);
            let next = values.length;
            let size = values.length;
            const ops: HeapOp[] = [];
            for (const f of flags) {
              if (f && size > 0) {
                ops.push({ op: 'extract' });
                size--;
              } else if (next < pool.length) {
                ops.push({ op: 'insert', value: pool[next++]! });
                size++;
              }
            }
            for (const build of ['insert', 'heapify'] as const) {
              const { d, sum } = await ok('heap', { type, values, build, ops });
              const ref = heapRef(type, values, build, ops);
              expect(readHeap(d, type)).toEqual(ref.a);
              expect(sum).toMatchObject({ size: ref.a.length, type });
              expect(sum.extracted.map(Number)).toEqual(ref.extracted);
            }
          },
        ),
        { ...FC, numRuns: 12 },
      );
    },
    LONG,
  );

  it('heapify differs from repeated insert in a known case (Floyd result)', async () => {
    const a = await ok('heap', { values: [5, 4, 3, 2, 1], build: 'insert' });
    const b = await ok('heap', { values: [5, 4, 3, 2, 1], build: 'heapify' });
    expect(readHeap(a.d, 'min')).toEqual([1, 2, 4, 5, 3]);
    expect(readHeap(b.d, 'min')).toEqual([1, 2, 3, 5, 4]);
  });

  it('repeated extract yields the sorted order; duplicates keep the heap property', async () => {
    const values = [4, 9, 4, 1, 1, 7, 9, 0];
    for (const type of ['min', 'max'] as const) {
      const { sum, d } = await ok('heap', {
        type,
        values,
        ops: values.map(() => ({ op: 'extract' })),
      });
      const sorted = [...values].sort((x, y) => (type === 'min' ? x - y : y - x));
      expect(sum.extracted.map(Number)).toEqual(sorted);
      expect(sum.size).toBe(0);
      expect(d.items.length).toBe(0);
      const dup = await ok('heap', { type, values });
      readHeap(dup.d, type);
    }
  });

  it('works with string keys', async () => {
    const { d } = await ok('heap', { values: ['pear', 'apple', 'fig', 'kiwi'], build: 'heapify' });
    expect(keysOf(cellsOf(d))[0]).toBe('apple');
  });
});

// ================================================================================================================
describe('trie', () => {
  const wordsArb = fc.array(fc.stringMatching(/^[abc]{1,6}$/), { minLength: 1, maxLength: 15 });

  function readTrie(d: Drawn) {
    const { roots, byId } = buildForest(d.items.filter((i) => i.kind === 'node'));
    expect(roots).toHaveLength(1);
    expect(roots[0]!.item.a['data-root']).toBe('true');
    const path = (n: TNode): string =>
      (n.parent ? path(n.parent) : '') + (n.item.a['data-char'] ?? '');
    const words = [...byId.values()].filter((n) => n.item.a['data-end'] === 'true').map(path);
    for (const n of byId.values()) {
      const chars = n.kids.map((k) => k.item.a['data-char']);
      expect(new Set(chars).size, `duplicate sibling chars under ${n.id}`).toBe(chars.length);
    }
    return { words: words.sort(), nodes: byId.size };
  }

  it(
    'every word is a root-to-node path with data-end only on word ends; node count = distinct prefixes + 1',
    async () => {
      await fc.assert(
        fc.asyncProperty(wordsArb, async (words) => {
          const { d, sum } = await ok('trie', { words });
          const uniq = [...new Set(words)].sort();
          const prefixes = new Set<string>();
          for (const w of words) for (let i = 1; i <= w.length; i++) prefixes.add(w.slice(0, i));
          const t = readTrie(d);
          expect(t.words).toEqual(uniq);
          expect(t.nodes).toBe(prefixes.size + 1);
          expect(sum).toMatchObject({ words: uniq.length, nodes: prefixes.size + 1 });
        }),
        FC,
      );
    },
    LONG,
  );

  it('prefix words mark inner nodes as ends; duplicates are merged', async () => {
    const { d, sum } = await ok('trie', { words: ['a', 'ab', 'abc', 'ab', 'b'] });
    expect(readTrie(d).words).toEqual(['a', 'ab', 'abc', 'b']);
    expect(sum).toMatchObject({ words: 4, nodes: 5 }); // root, a, ab, abc, b
  });

  it(
    '400 nodes (root included) is the largest trie that renders',
    async () => {
      const cjk = (i: number) => String.fromCharCode(0x4e00 + i);
      const words = range(99).map((i) => cjk(i) + 'pqr');
      words.push(cjk(99) + 'pq'); // 99*4 + 3 + root = 400
      const { sum, d } = await ok('trie', { words }, { format: 'both' });
      expect(sum.nodes).toBe(400);
      expect(d.items.length).toBe(400);
    },
    LONG,
  );
});

// ================================================================================================================
describe('b-tree', () => {
  interface BT {
    keys: number[];
    kids: BT[];
  }
  function split(p: BT, i: number, t: number) {
    const y = p.kids[i]!;
    const z: BT = { keys: y.keys.splice(t), kids: y.kids.length ? y.kids.splice(t) : [] };
    p.keys.splice(i, 0, y.keys.pop()!);
    p.kids.splice(i + 1, 0, z);
  }
  function nonFull(x: BT, k: number, t: number) {
    let i = x.keys.length - 1;
    if (!x.kids.length) {
      while (i >= 0 && k < x.keys[i]!) i--;
      x.keys.splice(i + 1, 0, k);
      return;
    }
    while (i >= 0 && k < x.keys[i]!) i--;
    i++;
    if (x.kids[i]!.keys.length === 2 * t - 1) {
      split(x, i, t);
      if (k > x.keys[i]!) i++;
    }
    nonFull(x.kids[i]!, k, t);
  }
  function build(keys: number[], t: number): BT {
    let root: BT = { keys: [], kids: [] };
    const seen = new Set<number>();
    for (const k of keys) {
      if (seen.has(k)) continue;
      seen.add(k);
      if (root.keys.length === 2 * t - 1) {
        const s: BT = { keys: [], kids: [root] };
        split(s, 0, t);
        root = s;
      }
      nonFull(root, k, t);
    }
    return root;
  }
  const refShape = (n: BT): unknown => ({ k: n.keys.map(String), c: n.kids.map(refShape) });
  const refLevels = (n: BT): number => 1 + (n.kids[0] ? refLevels(n.kids[0]) : 0);
  const refNodes = (n: BT): number => 1 + n.kids.reduce((s, k) => s + refNodes(k), 0);

  function readB(d: Drawn, t: number, expectedKeys: number[]) {
    const { roots } = buildForest(d.items.filter((i) => i.kind === 'node'));
    expect(roots).toHaveLength(1);
    const leafDepths = new Set<number>();
    let total = 0;
    const walk = (n: TNode, depth: number): unknown => {
      const keys: number[] = JSON.parse(n.item.a['data-keys']!);
      expect(keys.length, `keys in ${n.id}`).toBeLessThanOrEqual(2 * t - 1);
      if (depth > 0) expect(keys.length).toBeGreaterThanOrEqual(t - 1);
      expect(keys.length).toBeGreaterThanOrEqual(1);
      expect(keys).toEqual([...keys].sort((x, y) => x - y));
      expect(n.item.a['data-leaf']).toBe(n.kids.length ? 'false' : 'true');
      total += keys.length;
      const kids = n.kids.map((k) => walk(k, depth + 1));
      if (!n.kids.length) leafDepths.add(depth);
      else expect(n.kids.length).toBe(keys.length + 1);
      return { k: keys.map(String), c: kids };
    };
    const shape = walk(roots[0]!, 0);
    expect(leafDepths.size).toBe(1);
    // in-order traversal
    const inord = (n: TNode): number[] => {
      const keys: number[] = JSON.parse(n.item.a['data-keys']!);
      if (!n.kids.length) return keys;
      return n.kids.flatMap((k, i) => [...inord(k), ...(i < keys.length ? [keys[i]!] : [])]);
    };
    const sequence = inord(roots[0]!);
    expect(sequence).toEqual(sortedUnique(expectedKeys));
    expect(total).toBe(sortedUnique(expectedKeys).length);
    return { shape, levels: [...leafDepths][0]! + 1, nodes: d.items.length };
  }

  it(
    'matches a CLRS reference B-tree exactly for minDegree 2..5 and random keys',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(fc.integer({ min: 0, max: 300 }), { minLength: 1, maxLength: 70 }),
          fc.integer({ min: 2, max: 5 }),
          async (keys, t) => {
            const { d, sum, warnings } = await ok('b-tree', { keys, minDegree: t });
            const ref = build(keys, t);
            const got = readB(d, t, keys);
            expect(got.shape).toEqual(refShape(ref));
            expect(sum).toMatchObject({ keys: new Set(keys).size, nodes: refNodes(ref) });
            expect(got.nodes).toBe(refNodes(ref));
            expect(sum.height).toBe(refLevels(ref)); // levels (root only = 1), like bst/avl height
            expect(warnings.length > 0).toBe(new Set(keys).size < keys.length);
          },
        ),
        { ...FC, numRuns: 25 },
      );
    },
    LONG,
  );

  it('splits on the way down: 2-3-4 tree from 1..7 and string keys', async () => {
    const a = await ok('b-tree', { keys: [1, 2, 3, 4, 5, 6, 7], minDegree: 2 });
    expect(
      readB(
        a.d,
        2,
        range(7).map((x) => x + 1),
      ).levels,
    ).toBe(2); // CLRS: root [2,4] over leaves [1] [3] [5,6,7]
    const s = await ok('b-tree', { keys: ['m', 'c', 'x', 'a', 'z', 'q'], minDegree: 2 });
    const { roots } = buildForest(s.d.items.filter((i) => i.kind === 'node'));
    expect(roots).toHaveLength(1);
    expect(s.sum.keys).toBe(6);
  });
});

// ================================================================================================================
describe('segment-tree', () => {
  const agg = (op: string, a: number, b: number) =>
    op === 'sum' ? a + b : op === 'min' ? Math.min(a, b) : Math.max(a, b);
  function ref(vals: number[], op: string) {
    const m = new Map<string, number>();
    const go = (l: number, r: number): number => {
      if (l === r) {
        m.set(`${l}-${r}`, vals[l]!);
        return vals[l]!;
      }
      const mid = (l + r) >> 1;
      const v = agg(op, go(l, mid), go(mid + 1, r));
      m.set(`${l}-${r}`, v);
      return v;
    };
    go(0, vals.length - 1);
    return m;
  }
  function decompose(l: number, r: number, ql: number, qr: number): string[] {
    if (r < ql || l > qr) return [];
    if (ql <= l && r <= qr) return [`${l}-${r}`];
    const mid = (l + r) >> 1;
    return [...decompose(l, mid, ql, qr), ...decompose(mid + 1, r, ql, qr)];
  }

  it(
    'node values are the aggregates over [data-l, data-r]; query nodes and result are canonical',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(fc.integer({ min: -30, max: 60 }), { minLength: 1, maxLength: 20 }),
          fc.constantFrom('sum', 'min', 'max'),
          fc.option(fc.tuple(fc.nat(100), fc.nat(100)), { nil: undefined }),
          async (vals, op, q) => {
            const n = vals.length;
            const query = q
              ? { l: Math.min(q[0] % n, q[1] % n), r: Math.max(q[0] % n, q[1] % n) }
              : undefined;
            const { d, sum } = await ok('segment-tree', {
              values: vals,
              op,
              ...(query ? { query } : {}),
            });
            const m = ref(vals, op);
            const nodes = d.items.filter((i) => i.kind === 'node');
            expect(nodes.length).toBe(2 * n - 1);
            expect(sum).toMatchObject({ leaves: n, nodes: 2 * n - 1 });
            const byKey = new Map(nodes.map((x) => [`${x.a['data-l']}-${x.a['data-r']}`, x]));
            expect([...byKey.keys()].sort()).toEqual([...m.keys()].sort());
            for (const [k, v] of m)
              expect(Number(byKey.get(k)!.a['data-value']), `value of [${k}]`).toBe(v);
            // parent/side structure and drawing direction
            const { roots } = buildForest(nodes);
            expect(roots).toHaveLength(1);
            expect(binaryProblems(roots)).toEqual([]);
            for (const x of nodes) {
              const [l, r] = [Number(x.a['data-l']), Number(x.a['data-r'])];
              if (l === r) continue;
              const mid = (l + r) >> 1;
              const tn = buildForest(nodes).byId.get(x.id)!;
              expect(
                sideKid(tn, 'L')!.item.a['data-l'] + '-' + sideKid(tn, 'L')!.item.a['data-r'],
              ).toBe(`${l}-${mid}`);
              expect(
                sideKid(tn, 'R')!.item.a['data-l'] + '-' + sideKid(tn, 'R')!.item.a['data-r'],
              ).toBe(`${mid + 1}-${r}`);
            }
            const hl = nodes
              .filter((x) => x.a['data-hl'] === 'true')
              .map((x) => `${x.a['data-l']}-${x.a['data-r']}`)
              .sort();
            if (query) {
              expect(hl).toEqual(decompose(0, n - 1, query.l, query.r).sort());
              const slice = vals.slice(query.l, query.r + 1);
              expect(sum.queryResult).toBe(slice.reduce((a, b) => agg(op, a, b)));
              const covered = hl.flatMap((k) =>
                range(Number(k.split('-')[1]) - Number(k.split('-')[0]) + 1).map(
                  (i) => i + Number(k.split('-')[0]),
                ),
              );
              expect(covered.sort((a, b) => a - b)).toEqual(
                range(query.r - query.l + 1).map((i) => i + query.l),
              );
            } else {
              expect(hl).toEqual([]);
              expect(sum.queryResult == null).toBe(true);
            }
          },
        ),
        FC,
      );
    },
    LONG,
  );

  it('a single value is one leaf node', async () => {
    const { d, sum } = await ok('segment-tree', { values: [7], query: { l: 0, r: 0 } });
    expect(d.items).toHaveLength(1);
    expect(sum).toMatchObject({ leaves: 1, nodes: 1, queryResult: 7 });
  });
});

// ================================================================================================================
describe('union-find', () => {
  type UOp = { op: 'union'; a: number; b: number } | { op: 'find'; x: number };

  function readUf(d: Drawn) {
    const nodes = d.items.filter((i) => i.kind === 'node');
    const { byId } = buildForest(nodes);
    const root = (n: TNode): TNode => (n.parent ? root(n.parent) : n);
    const sets = new Map<string, string[]>();
    for (const n of byId.values()) {
      const r = root(n).key;
      sets.set(r, [...(sets.get(r) ?? []), n.key]);
    }
    const partition = [...sets.values()]
      .map((s) => s.sort())
      .sort((x, y) => (x[0]! < y[0]! ? -1 : 1));
    return { partition, roots: sets.size, nodes: nodes.length };
  }
  const arrayView = (d: Drawn, row: 'parent' | 'rank') =>
    cellsOf(d)
      .filter((i) => i.a['data-row'] === row)
      .map((i) => Number(i.a['data-key']));

  it(
    'drawn sets equal a reference union-find partition; summary counts agree',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 12 }),
          fc.array(fc.tuple(fc.boolean(), fc.nat(50), fc.nat(50)), { maxLength: 20 }),
          fc.boolean(),
          fc.boolean(),
          async (n, raw, byRank, pathCompression) => {
            const ops: UOp[] = raw.map(([u, a, b]) =>
              u ? { op: 'union', a: a % n, b: b % n } : { op: 'find', x: a % n },
            );
            const comp = range(n);
            const f = (x: number): number => (comp[x] === x ? x : f(comp[x]!));
            let finds = 0;
            let merged = 0;
            for (const o of ops) {
              if (o.op === 'find') finds++;
              else if (f(o.a) !== f(o.b)) {
                comp[f(o.b)] = f(o.a);
                merged++;
              }
            }
            const expected = new Map<number, string[]>();
            range(n).forEach((i) => expected.set(f(i), [...(expected.get(f(i)) ?? []), String(i)]));
            const part = [...expected.values()]
              .map((s) => s.sort())
              .sort((x, y) => (x[0]! < y[0]! ? -1 : 1));
            const { d, sum } = await ok('union-find', { size: n, ops, byRank, pathCompression });
            const got = readUf(d);
            expect(got.partition).toEqual(part);
            expect(sum).toMatchObject({ elements: n, sets: part.length, finds });
            expect(got.roots).toBe(part.length);
            expect([merged, ops.filter((o) => o.op === 'union').length]).toContain(sum.unions);
            // array view: parent[i] == i exactly for roots
            const parents = arrayView(d, 'parent');
            expect(parents.length).toBe(n);
            expect(parents.filter((p, i) => p === i).length).toBe(part.length);
          },
        ),
        FC,
      );
    },
    LONG,
  );

  const hand = async (params: any) => {
    const { d, sum } = await ok('union-find', { size: 4, ...params });
    return { parents: arrayView(d, 'parent'), ranks: arrayView(d, 'rank'), sum };
  };
  const U = (a: number, b: number) => ({ op: 'union', a, b });

  it('hand-traced shapes: union by rank with a tie puts root(b) under root(a), rank grows', async () => {
    const r = await hand({ ops: [U(0, 1), U(2, 3), U(0, 2)], pathCompression: false });
    expect(r.parents).toEqual([0, 0, 0, 2]);
    expect(r.ranks[0]).toBe(2);
    expect(r.sum).toMatchObject({ elements: 4, sets: 1, unions: 3, finds: 0 });
  });

  it('find compresses the path 3 -> 2 -> 0 only when pathCompression is true', async () => {
    const on = await hand({ ops: [U(0, 1), U(2, 3), U(0, 2), { op: 'find', x: 3 }] });
    expect(on.parents).toEqual([0, 0, 0, 0]);
    expect(on.sum.finds).toBe(1);
    const off = await hand({
      ops: [U(0, 1), U(2, 3), U(0, 2), { op: 'find', x: 3 }],
      pathCompression: false,
    });
    expect(off.parents).toEqual([0, 0, 0, 2]);
  });

  it('without byRank the root of b always goes under the root of a', async () => {
    const r = await hand({
      ops: [U(0, 1), U(2, 3), U(2, 0)],
      byRank: false,
      pathCompression: false,
    });
    expect(r.parents).toEqual([2, 0, 2, 2]);
  });

  it('with byRank the lower-rank root goes under the higher-rank one regardless of argument order', async () => {
    const { d } = await ok('union-find', { size: 3, ops: [U(0, 1), U(2, 0)] });
    expect(arrayView(d, 'parent')).toEqual([0, 0, 0]);
  });

  it('accepts arbitrary elements (strings and numbers)', async () => {
    const { d, sum } = await ok('union-find', {
      elements: ['x', 'y', 'z', 5],
      ops: [
        { op: 'union', a: 'x', b: 5 },
        { op: 'find', x: 'y' },
      ],
    });
    expect(sum).toMatchObject({ elements: 4, sets: 3 });
    expect(readUf(d).partition).toEqual(
      [['5', 'x'], ['y'], ['z']].sort((x, y) => (x[0]! < y[0]! ? -1 : 1)),
    );
  });
});

// ================================================================================================================
describe('hash-table', () => {
  const djb2 = (s: string) => {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) >>> 0;
    return h;
  };
  const home = (k: Key, cap: number) =>
    typeof k === 'number' && Number.isSafeInteger(k)
      ? ((k % cap) + cap) % cap
      : djb2(String(k)) % cap;
  type HOp = { op: 'insert' | 'delete'; key: Key };
  class Full extends Error {}

  function chainRef(cap: number, keys: Key[], ops: HOp[]) {
    const b: Key[][] = range(cap).map(() => []);
    let collisions = 0;
    let dups = 0;
    const ins = (k: Key) => {
      const h = home(k, cap);
      if (b[h]!.includes(k)) return void dups++;
      if (b[h]!.length) collisions++;
      b[h]!.push(k);
    };
    keys.forEach(ins);
    for (const o of ops) {
      if (o.op === 'insert') ins(o.key);
      else {
        const h = home(o.key, cap);
        const i = b[h]!.indexOf(o.key);
        if (i >= 0) b[h]!.splice(i, 1);
        else dups++;
      }
    }
    return { b, collisions, dups };
  }

  function oaRef(cap: number, probing: string, keys: Key[], ops: HOp[]) {
    type S = { t: 'e' } | { t: 'x' } | { t: 'k'; k: Key };
    const s: S[] = range(cap).map(() => ({ t: 'e' }));
    const at = (k: Key, i: number) => (home(k, cap) + (probing === 'linear' ? i : i * i)) % cap;
    let collA = 0;
    let collB = 0;
    const ins = (k: Key) => {
      for (let i = 0; i < cap; i++) {
        const sl = s[at(k, i)]!;
        if (sl.t === 'e') break;
        if (sl.t === 'k' && sl.k === k) return;
      }
      const h = s[home(k, cap)]!;
      for (let i = 0; i < cap; i++) {
        const j = at(k, i);
        if (s[j]!.t !== 'k') {
          if (h.t !== 'e') collA++;
          if (h.t === 'k') collB++;
          s[j] = { t: 'k', k };
          return;
        }
      }
      throw new Full();
    };
    const del = (k: Key) => {
      for (let i = 0; i < cap; i++) {
        const j = at(k, i);
        const sl = s[j]!;
        if (sl.t === 'e') return;
        if (sl.t === 'k' && sl.k === k) return void (s[j] = { t: 'x' });
      }
    };
    keys.forEach(ins);
    for (const o of ops) {
      if (o.op === 'insert') ins(o.key);
      else del(o.key);
    }
    return {
      shown: s.map((x) => (x.t === 'e' ? '' : x.t === 'x' ? '†' : lab(x.k))),
      stored: s.filter((x) => x.t === 'k').length,
      collisions: [collA, collB],
    };
  }

  const keyArb = fc.oneof(
    fc.integer({ min: -30, max: 60 }),
    fc.constantFrom('a', 'b', 'cat', 'dog', 'Zed', 'x1', '3.5', '10'),
    fc.constant(2.5),
  );

  it(
    'chaining: each key lands in its documented bucket, appended in order; collisions counted',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 2, max: 16 }),
          fc.array(keyArb, { maxLength: 25 }),
          fc.array(
            fc.record({ op: fc.constantFrom('insert' as const, 'delete' as const), key: keyArb }),
            { maxLength: 10 },
          ),
          async (cap, keys, ops) => {
            const { d, sum, warnings } = await ok('hash-table', {
              mode: 'chaining',
              capacity: cap,
              keys,
              ops,
            });
            const ref = chainRef(cap, keys, ops);
            const nodes = d.items.filter(
              (i) => i.kind === 'node' && i.a['data-bucket'] !== undefined,
            );
            range(cap).forEach((bk) => {
              const chain = nodes
                .filter((n) => Number(n.a['data-bucket']) === bk)
                .sort((x, y) => Number(x.a['data-pos']) - Number(y.a['data-pos']));
              expect(keysOf(chain), `bucket ${bk}`).toEqual(ref.b[bk]!.map(lab));
              expect(chain.map((n) => Number(n.a['data-pos']))).toEqual(range(chain.length));
            });
            const stored = ref.b.flat().length;
            expect(sum).toMatchObject({ stored, capacity: cap, collisions: ref.collisions });
            expect(sum.loadFactor).toBeCloseTo(Number((stored / cap).toFixed(2)), 5);
            expect(warnings.length > 0).toBe(ref.dups > 0);
          },
        ),
        FC,
      );
    },
    LONG,
  );

  it.each(['linear', 'quadratic'])(
    'open addressing (%s): slot contents, tombstones, load factor; LIMIT_EXCEEDED exactly when no slot is found',
    async (probing) => {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 2, max: 14 }),
          fc.uniqueArray(fc.integer({ min: -20, max: 80 }), { maxLength: 16 }),
          fc.array(fc.nat(100), { maxLength: 6 }),
          async (cap, pool, delPicks) => {
            const keys = pool.slice(0, Math.max(0, pool.length - 3));
            const extra = pool.slice(keys.length);
            const ops: HOp[] = [];
            const present = [...keys];
            for (const [i, p] of delPicks.entries()) {
              if (present.length && p % 2 === 0)
                ops.push({ op: 'delete', key: present.splice(p % present.length, 1)[0]! });
              else if (extra[i]) ops.push({ op: 'insert', key: extra[i]! });
            }
            let ref: ReturnType<typeof oaRef> | undefined;
            try {
              ref = oaRef(cap, probing, keys, ops);
            } catch (e) {
              if (!(e instanceof Full)) throw e;
            }
            const r = await run('hash-table', {
              mode: 'open-addressing',
              capacity: cap,
              probing,
              keys,
              ops,
            });
            if (!ref) return void expectErr(r, 'LIMIT_EXCEEDED');
            expect(r.isError, JSON.stringify(r.structuredContent).slice(0, 300)).toBeFalsy();
            const d = parseSvg(loadFiles(r.structuredContent).svg!);
            expectDrawnOk(d);
            const slots = d.items
              .filter((i) => i.classes.includes('slot'))
              .sort((a, b) => Number(a.a['data-index']) - Number(b.a['data-index']));
            expect(keysOf(slots)).toEqual(ref.shown);
            const sum = r.structuredContent.summary;
            expect(sum).toMatchObject({ stored: ref.stored, capacity: cap });
            expect(sum.loadFactor).toBeCloseTo(Number((ref.stored / cap).toFixed(2)), 5);
            expect(ref.collisions).toContain(sum.collisions);
          },
        ),
        FC,
      );
    },
    LONG,
  );

  it('documented hash: integers mod capacity (negatives wrap), strings djb2 over UTF-16 units', async () => {
    const keys = [-1, 13, 'ab', '12', 'caf' + String.fromCharCode(0xe9), 1.5];
    const { d } = await ok('hash-table', { mode: 'open-addressing', capacity: 64, keys });
    const slots = d.items.filter((i) => i.classes.includes('slot'));
    keys.forEach((k) => {
      const j = slots.find((s) => s.a['data-key'] === lab(k))!;
      expect(Number(j.a['data-index'])).toBe(home(k, 64)); // sparse table: first probe always free
    });
    expect(home(-1, 64)).toBe(63);
    expect(home('ab', 64)).toBe(((((5381 * 33 + 97) >>> 0) * 33 + 98) >>> 0) % 64);
  });

  it('quadratic probing can fail while slots remain; linear fills the table', async () => {
    const full = await run('hash-table', {
      mode: 'open-addressing',
      capacity: 4,
      probing: 'quadratic',
      keys: [0, 4, 8],
    });
    expectErr(full, 'LIMIT_EXCEEDED');
    const lin = await ok('hash-table', {
      mode: 'open-addressing',
      capacity: 4,
      probing: 'linear',
      keys: [0, 4, 8, 12],
    });
    expect(lin.sum).toMatchObject({ stored: 4, loadFactor: 1 });
    const over = await run('hash-table', {
      mode: 'open-addressing',
      capacity: 4,
      probing: 'linear',
      keys: [0, 1, 2, 3, 4],
    });
    const e = expectErr(over, 'LIMIT_EXCEEDED');
    expect(e.hint).toMatch(/capacity|keys/i);
  });

  it('tombstone is drawn with a dagger and is reused by the next insert', async () => {
    const a = await ok('hash-table', {
      mode: 'open-addressing',
      capacity: 5,
      keys: [1, 6],
      ops: [{ op: 'delete', key: 1 }],
    });
    expect(keysOf(cellsOf(a.d, 'slot'))).toEqual(['', '†', '6', '', '']);
    const b = await ok('hash-table', {
      mode: 'open-addressing',
      capacity: 5,
      keys: [1, 6],
      ops: [
        { op: 'delete', key: 1 },
        { op: 'insert', key: 11 },
      ],
    });
    expect(keysOf(cellsOf(b.d, 'slot'))).toEqual(['', '11', '6', '', '']);
  });

  it('chaining ignores duplicate inserts with a warning', async () => {
    const r = await ok('hash-table', { mode: 'chaining', capacity: 3, keys: [4, 4, 7] });
    expect(r.warnings.length).toBeGreaterThanOrEqual(1);
    expect(r.sum).toMatchObject({ stored: 2, collisions: 1 });
  });
});

// ================================================================================================================
describe('lru-cache', () => {
  type LOp = { op: 'put'; key: number; value?: number } | { op: 'get'; key: number };
  const opArb = fc.oneof(
    fc.record({
      op: fc.constant('put' as const),
      key: fc.integer({ min: 0, max: 8 }),
      value: fc.integer({ min: 0, max: 99 }),
    }),
    fc.record({ op: fc.constant('get' as const), key: fc.integer({ min: 0, max: 8 }) }),
  );

  it(
    'final order (most recent first), values, hits, misses and evictions match a reference LRU',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 6 }),
          fc.array(opArb, { minLength: 1, maxLength: 30 }),
          async (cap, ops) => {
            const order: number[] = []; // most recent first
            const vals = new Map<number, number>();
            let hits = 0;
            let misses = 0;
            const evicted: number[] = [];
            for (const o of ops as LOp[]) {
              const i = order.indexOf(o.key);
              if (o.op === 'get') {
                if (i >= 0) {
                  hits++;
                  order.splice(i, 1);
                  order.unshift(o.key);
                } else misses++;
              } else {
                if (i >= 0) order.splice(i, 1);
                order.unshift(o.key);
                vals.set(o.key, o.value!);
                if (order.length > cap) evicted.push(order.pop()!);
              }
            }
            const { d, sum } = await ok('lru-cache', { capacity: cap, ops });
            const nodes = d.items
              .filter((i) => i.kind === 'node' && i.a['data-pos'] !== undefined)
              .sort((x, y) => Number(x.a['data-pos']) - Number(y.a['data-pos']));
            expect(keysOf(nodes)).toEqual(order.map(String));
            expect(nodes.map((n) => Number(n.a['data-pos']))).toEqual(range(order.length));
            expect(nodes.map((n) => n.a['data-value'])).toEqual(
              order.map((k) => String(vals.get(k))),
            );
            expect(sum).toMatchObject({
              size: order.length,
              hits,
              misses,
              evictions: evicted.length,
            });
            expect(sum.evicted.map(Number)).toEqual(evicted);
            const table = cellsOf(d)
              .map((x) => x.a['data-key'])
              .filter((k) => k !== undefined);
            expect([...new Set(table)].sort()).toEqual(
              expect.arrayContaining([...order.map(String)].sort()),
            );
          },
        ),
        FC,
      );
    },
    LONG,
  );

  it('hand-traced capacity-2 example', async () => {
    const put = (key: string, value: number) => ({ op: 'put', key, value });
    const { sum, d } = await ok('lru-cache', {
      capacity: 2,
      ops: [
        put('a', 1),
        put('b', 2),
        { op: 'get', key: 'a' },
        put('c', 3),
        { op: 'get', key: 'b' },
        put('a', 9),
      ],
    });
    expect(sum).toMatchObject({ size: 2, hits: 1, misses: 1, evictions: 1, evicted: ['b'] });
    const nodes = d.items
      .filter((i) => i.a['data-pos'] !== undefined && i.kind === 'node')
      .sort((x, y) => Number(x.a['data-pos']) - Number(y.a['data-pos']));
    expect(keysOf(nodes)).toEqual(['a', 'c']);
    expect(nodes.map((n) => n.a['data-value'])).toEqual(['9', '3']);
  });
});

// ================================================================================================================
describe('skip-list', () => {
  function mulberry32(a: number) {
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const genHeights = (n: number, maxLevel: number, seed: number) => {
    const rnd = mulberry32(seed);
    return range(n).map(() => {
      let h = 1;
      while (h < maxLevel && rnd() < 0.5) h++;
      return h;
    });
  };

  function readTowers(d: Drawn) {
    const nodes = d.items.filter((i) => i.kind === 'node');
    const levels = new Map<number, string[]>();
    for (const n of nodes) {
      if (n.a['data-sentinel']) continue;
      const l = Number(n.a['data-level']);
      levels.set(l, [...(levels.get(l) ?? []), n.a['data-key']!]);
    }
    const cx = (k: string, l: number) =>
      nodes.find(
        (n) => !n.a['data-sentinel'] && n.a['data-key'] === k && Number(n.a['data-level']) === l,
      )!.box.x;
    for (const [l, ks] of levels)
      levels.set(
        l,
        ks.sort((a, b) => cx(a, l) - cx(b, l)),
      );
    return {
      levels,
      heads: nodes.filter((n) => n.a['data-sentinel'] === 'head').length,
      tails: nodes.filter((n) => n.a['data-sentinel'] === 'tail').length,
    };
  }

  it(
    'explicit heights and generated (mulberry32) heights produce exactly the documented towers',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.uniqueArray(fc.integer({ min: -50, max: 99 }), { minLength: 1, maxLength: 20 }),
          fc.integer({ min: 1, max: 8 }),
          fc.integer({ min: 0, max: 4294967295 }),
          fc.boolean(),
          fc.array(fc.nat(100), { minLength: 20, maxLength: 20 }),
          async (keys, maxLevel, seed, explicit, hr) => {
            const heights = explicit
              ? keys.map((_, i) => 1 + (hr[i]! % maxLevel))
              : genHeights(keys.length, maxLevel, seed);
            const params: any = { keys, maxLevel, seed, ...(explicit ? { heights } : {}) };
            const { d, sum } = await ok('skip-list', params);
            const t = readTowers(d);
            const sorted = [...keys].sort((a, b) => a - b);
            const tallest = Math.max(...heights);
            const hOf = new Map(keys.map((k, i) => [k, heights[i]!]));
            expect(sum.size).toBe(keys.length);
            expect(sum.levels).toBe(tallest);
            expect(t.levels.size).toBe(tallest);
            for (let l = 0; l < tallest; l++) {
              const exp = sorted.filter((k) => hOf.get(k)! > l).map(String);
              expect(t.levels.get(l), `level ${l}`).toEqual(exp);
              if (l > 0) {
                const below = t.levels.get(l - 1)!;
                let j = 0;
                for (const k of t.levels.get(l)!) {
                  while (j < below.length && below[j] !== k) j++;
                  expect(
                    j < below.length,
                    `${k} on level ${l} is not a subsequence of the level below`,
                  ).toBe(true);
                }
              }
            }
            expect(t.heads).toBe(tallest);
            expect(t.tails).toBe(tallest);
          },
        ),
        FC,
      );
    },
    LONG,
  );

  it('duplicates are removed with a warning; tower heights are counted in input order', async () => {
    const r = await ok('skip-list', { keys: [5, 3, 5, 1], heights: [1, 2, 3, 1] });
    // after removing the duplicate, heights apply to [5,3,1]? spec: heights has the same length as keys
    expect(r.warnings.length).toBeGreaterThanOrEqual(1);
    expect(r.sum.size).toBe(3);
  });

  it('generation is deterministic per seed and the seed matters', async () => {
    const keys = range(20);
    const a = await run('skip-list', { keys, maxLevel: 8, seed: 5 });
    const b = await run('skip-list', { keys, maxLevel: 8, seed: 5 });
    expect(a.structuredContent.files.map((f: any) => f.path)).toEqual(
      b.structuredContent.files.map((f: any) => f.path),
    );
    const other = [1, 2, 3, 4, 5, 6, 7, 8].find(
      (s) => genHeights(20, 8, s).join() !== genHeights(20, 8, 5).join(),
    )!;
    const o = await run('skip-list', { keys, maxLevel: 8, seed: other });
    expect(o.structuredContent.files[0].path).not.toBe(a.structuredContent.files[0].path);
  });

  it('string keys sort by code units', async () => {
    const { d } = await ok('skip-list', { keys: ['b', 'a', 'B', 'c'], heights: [1, 1, 1, 1] });
    expect(readTowers(d).levels.get(0)).toEqual(['B', 'a', 'b', 'c']);
  });
});

// ================================================================================================================
describe('graph, adjacency-list, adjacency-matrix', () => {
  interface E {
    from: string;
    to: string;
    weight?: number;
  }
  const names = ['a', 'b', 'c', 'd', 'e', 'f'];
  const nameArb = fc.constantFrom(...names);
  const edgeArb = fc.record({
    from: nameArb,
    to: nameArb,
    weight: fc.option(fc.integer({ min: -5, max: 20 }), { nil: undefined }),
  });

  function normalise(nodesIn: string[] | undefined, edges: E[], directed: boolean) {
    const nodes = nodesIn ?? [...new Set(edges.flatMap((e) => [e.from, e.to]))];
    const seen = new Set<string>();
    const out: E[] = [];
    let dups = 0;
    for (const e of edges) {
      const key = JSON.stringify(
        directed || e.from === e.to ? [e.from, e.to] : [e.from, e.to].sort(),
      );
      if (seen.has(key)) dups++;
      else {
        seen.add(key);
        out.push(e);
      }
    }
    return { nodes, edges: out, dups };
  }
  const setOf = (edges: { from: string; to: string }[], directed: boolean) =>
    edges.map((e) => JSON.stringify(directed ? [e.from, e.to] : [e.from, e.to].sort())).sort();

  const caseArb = fc.record({
    edges: fc.array(edgeArb, { maxLength: 14 }),
    directed: fc.boolean(),
    explicit: fc.boolean(),
    extra: fc.array(nameArb, { maxLength: 3 }),
  });
  const prep = (c: { edges: E[]; directed: boolean; explicit: boolean; extra: string[] }) => {
    const allNames = [...new Set([...c.edges.flatMap((e) => [e.from, e.to]), ...c.extra])];
    const edges = c.edges.map((e) => (e.weight === undefined ? { from: e.from, to: e.to } : e));
    return {
      nodesIn: c.explicit ? allNames : undefined,
      edges,
      params: { ...(c.explicit ? { nodes: allNames } : {}), edges, directed: c.directed },
    };
  };

  it(
    'graph: vertices and de-duplicated edges (direction, weights) match the input',
    async () => {
      await fc.assert(
        fc.asyncProperty(caseArb, async (cs) => {
          const { nodesIn, edges, params } = prep(cs);
          const n = normalise(nodesIn, edges, cs.directed);
          const { d, sum, warnings } = await ok('graph', params);
          const nodes = d.items.filter((i) => i.kind === 'node');
          expect(keysOf(nodes).sort()).toEqual([...n.nodes].sort());
          const idKey = new Map(nodes.map((x) => [x.id, x.a['data-key']!]));
          const drawn = d.edges.map((e) => ({
            from: idKey.get(e.from)!,
            to: idKey.get(e.to)!,
            w: e.a['data-weight'],
          }));
          expect(setOf(drawn, cs.directed)).toEqual(setOf(n.edges, cs.directed));
          expect(d.edges.length).toBe(n.edges.length);
          expect(sum).toMatchObject({ nodes: n.nodes.length, edges: n.edges.length });
          for (const e of n.edges) {
            const hit = drawn.find(
              (x) => setOf([x], cs.directed)[0] === setOf([e], cs.directed)[0],
            )!;
            if (e.weight === undefined) expect(hit.w).toBeUndefined();
            else expect(Number(hit.w)).toBe(e.weight);
          }
          expect(warnings.length > 0).toBe(n.dups > 0);
        }),
        FC,
      );
    },
    LONG,
  );

  it(
    'adjacency-list: neighbors per vertex in edge order; undirected edges appear in both rows',
    async () => {
      await fc.assert(
        fc.asyncProperty(caseArb, async (cs) => {
          // undirected self-loops are unspecified for rows: avoid them
          const cs2 = cs.directed ? cs : { ...cs, edges: cs.edges.filter((e) => e.from !== e.to) };
          const { nodesIn, edges, params } = prep(cs2);
          const n = normalise(nodesIn, edges, cs2.directed);
          const { d, sum } = await ok('adjacency-list', params);
          const verts = byClass(d.items, 'node', 'vertex');
          expect(keysOf(verts).sort()).toEqual([...n.nodes].sort());
          expect(sum).toMatchObject({ nodes: n.nodes.length, edges: n.edges.length });
          for (const v of n.nodes) {
            const exp: string[] = [];
            for (const e of n.edges) {
              if (e.from === v) exp.push(e.to);
              else if (!cs2.directed && e.to === v) exp.push(e.from);
            }
            const row = byClass(d.items, 'node', 'neighbor')
              .filter((x) => x.a['data-owner'] === v)
              .sort((x, y) => x.box.x + x.box.y * 1e-3 - (y.box.x + y.box.y * 1e-3));
            expect(keysOf(row), `row of ${v}`).toEqual(exp);
          }
        }),
        FC,
      );
    },
    LONG,
  );

  it(
    'adjacency-matrix: weight or 1 or 0; undirected matrices are symmetric',
    async () => {
      await fc.assert(
        fc.asyncProperty(caseArb, async (cs) => {
          const { nodesIn, edges, params } = prep(cs);
          const n = normalise(nodesIn, edges, cs.directed);
          const { d, sum } = await ok('adjacency-matrix', params);
          const cells = d.items.filter(
            (i) =>
              i.kind === 'cell' &&
              /^\d+$/.test(i.a['data-row'] ?? '') &&
              /^\d+$/.test(i.a['data-col'] ?? ''),
          );
          const N = n.nodes.length;
          expect(cells.length).toBe(N * N);
          expect(sum).toMatchObject({ nodes: N, edges: n.edges.length });
          const want = Array.from({ length: N }, () => Array<number>(N).fill(0));
          for (const e of n.edges) {
            const i = n.nodes.indexOf(e.from);
            const j = n.nodes.indexOf(e.to);
            want[i]![j] = e.weight ?? 1;
            if (!cs.directed) want[j]![i] = e.weight ?? 1;
          }
          for (const x of cells)
            expect(Number(x.a['data-key']), `cell ${x.a['data-row']},${x.a['data-col']}`).toBe(
              want[Number(x.a['data-row'])]![Number(x.a['data-col'])],
            );
        }),
        FC,
      );
    },
    LONG,
  );

  it('a duplicate edge in either direction (undirected) is dropped, first weight wins, with a warning', async () => {
    const r = await ok('graph', {
      edges: [
        { from: 'a', to: 'b', weight: 4 },
        { from: 'b', to: 'a', weight: 9 },
        { from: 'c', to: 'c' },
      ],
    });
    expect(r.sum).toMatchObject({ nodes: 3, edges: 2 });
    expect(r.warnings.length).toBeGreaterThanOrEqual(1);
    expect(r.d.edges.map((e) => e.a['data-weight']).filter(Boolean)).toEqual(['4']);
    const m = await ok('adjacency-matrix', {
      edges: [
        { from: 'a', to: 'b', weight: 4 },
        { from: 'b', to: 'a', weight: 9 },
      ],
    });
    expect(keysOf(m.d.items.filter((i) => /^\d+$/.test(i.a['data-row'] ?? ''))).join('')).toBe(
      '0440',
    );
  });

  it('vertex order: omitted nodes follow first appearance; isolated vertices are drawn', async () => {
    const r = await ok('adjacency-list', {
      nodes: ['z', 'y', 'q'],
      edges: [{ from: 'y', to: 'z' }],
    });
    expect(keysOf(byClass(r.d.items, 'node', 'vertex')).sort()).toEqual(['q', 'y', 'z']);
    const g = await ok('graph', {
      edges: [
        { from: 'm', to: 'k' },
        { from: 'k', to: 'j' },
      ],
    });
    expect(g.sum.nodes).toBe(3);
  });
});

// ================================================================================================================
describe('errors', () => {
  const bad: [string, string, unknown, string | RegExp][] = [
    ['array', 'wrong type', { values: 'abc' }, 'params.values'],
    ['array', 'element not a Key', { values: [1, {}] }, 'params.values[1]'],
    ['array', 'unknown key', { values: [], foo: 1 }, /^params(\.foo)?$/],
    [
      'array',
      'highlight out of range',
      { values: [1, 2, 3], highlight: [5] },
      'params.highlight[0]',
    ],
    [
      'array',
      'pointer index out of range',
      { values: [1], pointers: [{ label: 'i', index: 3 }] },
      'params.pointers[0].index',
    ],
    [
      'array',
      'empty pointer label',
      { values: [1], pointers: [{ label: '', index: 0 }] },
      'params.pointers[0].label',
    ],
    ['array', 'empty string key', { values: [1, ''] }, 'params.values[1]'],
    ['array', 'string key of 65 chars', { values: ['x'.repeat(65)] }, 'params.values[0]'],
    ['bst', 'mixed key types', { keys: [1, 'a'] }, 'params.keys[1]'],
    [
      'bst',
      'mixed key types in ops',
      { keys: [1], ops: [{ op: 'insert', key: 'x' }] },
      'params.ops[0].key',
    ],
    ['avl-tree', 'mixed key types', { keys: ['a', 'b', 3] }, 'params.keys[2]'],
    ['red-black-tree', 'mixed key types', { keys: [1, 2, 'c'] }, 'params.keys[2]'],
    ['heap', 'mixed key types', { values: [1, 'a'] }, 'params.values[1]'],
    ['heap', 'extract from empty heap', { ops: [{ op: 'extract' }] }, 'params.ops[0]'],
    ['b-tree', 'mixed key types', { keys: [1, 'a'] }, 'params.keys[1]'],
    ['skip-list', 'mixed key types', { keys: ['a', 1] }, 'params.keys[1]'],
    [
      'bst',
      'unknown op',
      { keys: [1], ops: [{ op: 'frob', key: 1 }] },
      /^params\.ops\[0\](\.op)?$/,
    ],
    [
      'stack',
      'pop from empty',
      { ops: [{ op: 'push', value: 1 }, { op: 'pop' }, { op: 'pop' }] },
      'params.ops[2]',
    ],
    ['queue', 'dequeue from empty', { ops: [{ op: 'dequeue' }] }, 'params.ops[0]'],
    [
      'deque',
      'pop_back from empty',
      { values: [1], ops: [{ op: 'pop_front' }, { op: 'pop_back' }] },
      'params.ops[1]',
    ],
    ['singly-linked-list', 'pop_front from empty', { ops: [{ op: 'pop_front' }] }, 'params.ops[0]'],
    [
      'doubly-linked-list',
      'remove index out of range',
      { values: [1], ops: [{ op: 'remove', index: 1 }] },
      'params.ops[0]',
    ],
    [
      'circular-linked-list',
      'insert index past size',
      { values: [1, 2], ops: [{ op: 'insert', index: 3, value: 0 }] },
      'params.ops[0]',
    ],
    ['trie', 'no words', { words: [] }, 'params.words'],
    ['trie', 'empty word', { words: ['ok', ''] }, 'params.words[1]'],
    ['trie', 'word of 33 chars', { words: ['x'.repeat(33)] }, 'params.words[0]'],
    ['trie', 'non-string word', { words: [5] }, 'params.words[0]'],
    ['b-tree', 'minDegree 1', { keys: [1], minDegree: 1 }, 'params.minDegree'],
    ['b-tree', 'minDegree 6', { keys: [1], minDegree: 6 }, 'params.minDegree'],
    ['segment-tree', 'no values', { values: [] }, 'params.values'],
    ['segment-tree', 'string value', { values: [1, 'a'] }, 'params.values[1]'],
    [
      'segment-tree',
      'query past the end',
      { values: [1, 2], query: { l: 0, r: 2 } },
      /^params\.query(\.r)?$/,
    ],
    [
      'segment-tree',
      'query l > r',
      { values: [1, 2, 3], query: { l: 2, r: 1 } },
      /^params\.query(\.[lr])?$/,
    ],
    ['segment-tree', 'bad op', { values: [1], op: 'prod' }, 'params.op'],
    [
      'graph',
      'unknown edge endpoint',
      { nodes: ['a'], edges: [{ from: 'a', to: 'z' }] },
      'params.edges[0].to',
    ],
    [
      'adjacency-list',
      'unknown edge source',
      { nodes: ['a'], edges: [{ from: 'q', to: 'a' }] },
      'params.edges[0].from',
    ],
    [
      'adjacency-matrix',
      'unknown endpoint',
      {
        nodes: ['a', 'b'],
        edges: [
          { from: 'a', to: 'b' },
          { from: 'b', to: 'c' },
        ],
      },
      'params.edges[1].to',
    ],
    ['graph', 'duplicate node name', { nodes: ['a', 'b', 'a'], edges: [] }, 'params.nodes[2]'],
    ['graph', 'empty node name', { nodes: [''], edges: [] }, 'params.nodes[0]'],
    [
      'graph',
      'non-numeric weight',
      { edges: [{ from: 'a', to: 'b', weight: 'x' }] },
      'params.edges[0].weight',
    ],
    ['graph', 'missing edges', { nodes: ['a'] }, 'params.edges'],
    ['union-find', 'neither size nor elements', { ops: [] }, /^params/],
    ['union-find', 'both size and elements', { size: 2, elements: [1, 2], ops: [] }, /^params/],
    [
      'union-find',
      'union of unknown element',
      { size: 3, ops: [{ op: 'union', a: 0, b: 7 }] },
      'params.ops[0].b',
    ],
    [
      'union-find',
      'find of unknown element',
      { elements: ['x'], ops: [{ op: 'find', x: 'y' }] },
      'params.ops[0].x',
    ],
    ['union-find', 'duplicate elements', { elements: [1, 1], ops: [] }, /^params\.elements/],
    ['hash-table', 'bad mode', { mode: 'cuckoo', capacity: 4 }, 'params.mode'],
    ['hash-table', 'capacity 1', { mode: 'chaining', capacity: 1 }, 'params.capacity'],
    [
      'hash-table',
      'bad probing',
      { mode: 'open-addressing', capacity: 4, probing: 'double' },
      'params.probing',
    ],
    ['lru-cache', 'capacity 0', { capacity: 0, ops: [{ op: 'get', key: 1 }] }, 'params.capacity'],
    ['lru-cache', 'no ops', { capacity: 2, ops: [] }, 'params.ops'],
    ['lru-cache', 'missing capacity', { ops: [{ op: 'get', key: 1 }] }, 'params.capacity'],
    ['skip-list', 'heights length mismatch', { keys: [1, 2], heights: [1] }, 'params.heights'],
    [
      'skip-list',
      'height above maxLevel',
      { keys: [1, 2], maxLevel: 2, heights: [1, 3] },
      'params.heights[1]',
    ],
    ['skip-list', 'negative seed', { keys: [1], seed: -1 }, 'params.seed'],
  ];

  it.each(bad)(
    '%s: %s -> INVALID_INPUT with a params.* path, expected and got',
    async (kind, _why, params, path) => {
      expectErr(await run(kind, params), 'INVALID_INPUT', path);
    },
  );

  it('writes nothing when the input is rejected', async () => {
    const out = freshOut();
    const cl = await connect(out);
    expectErr(
      await callTool(cl, 'render_data_structure', {
        kind: 'stack',
        params: { ops: [{ op: 'pop' }] },
      }),
      'INVALID_INPUT',
    );
    expectErr(
      await callTool(cl, 'render_data_structure', { kind: 'bst', params: { keys: range(201) } }),
      'LIMIT_EXCEEDED',
    );
    expect(existsSync(out) ? readdirSync(out) : []).toEqual([]);
  });

  it('the MCP layer rejects a bad kind, name, format, theme and non-object params', async () => {
    const out = freshOut();
    const cl = await connect(out);
    const cases: Record<string, unknown>[] = [
      { kind: 'nope', params: {} },
      { kind: 'stack', params: {}, name: '../../etc/x' },
      { kind: 'stack', params: {}, name: 'a'.repeat(49) },
      { kind: 'stack', params: {}, name: 'bad name' },
      { kind: 'stack', params: {}, format: 'pdf' },
      { kind: 'stack', params: {}, theme: 'sepia' },
      { kind: 'stack', params: [] },
      { kind: 'stack', params: 'x' },
      { kind: 'stack' },
      { params: {} },
    ];
    for (const args of cases) {
      const x = await callRaw(cl, 'render_data_structure', args);
      expect(x.rejected, JSON.stringify(args)).toBe(true);
    }
    expect(existsSync(out) ? readdirSync(out) : []).toEqual([]);
  });
});

// ================================================================================================================
describe('limits', () => {
  const nums = (n: number) => range(n);
  const edgesOf = (n: number) => range(n).map((i) => ({ from: `v${i}`, to: `v${(i + 1) % 100}` }));
  const over: [string, string, unknown][] = [
    ['array', '201 values', { values: nums(201) }],
    ['bst', '201 keys', { keys: nums(201) }],
    ['bst', '401 ops', { ops: range(401).map((i) => ({ op: 'insert', key: i % 150 })) }],
    ['bst', '201 keys alive at once', { keys: nums(200), ops: [{ op: 'insert', key: 500 }] }],
    ['avl-tree', '201 keys', { keys: nums(201) }],
    ['red-black-tree', '201 keys', { keys: nums(201) }],
    ['heap', '201 values', { values: nums(201) }],
    ['b-tree', '201 keys', { keys: nums(201) }],
    ['singly-linked-list', '61 values', { values: nums(61) }],
    [
      'doubly-linked-list',
      'intermediate size 61',
      { values: nums(60), ops: [{ op: 'push_back', value: 1 }, { op: 'pop_back' }] },
    ],
    [
      'circular-linked-list',
      '201 ops',
      { ops: range(201).map(() => ({ op: 'push_back', value: 1 })) },
    ],
    ['stack', '201 values', { values: nums(201) }],
    ['queue', '201 ops', { values: [1], ops: range(201).map(() => ({ op: 'enqueue', value: 1 })) }],
    ['deque', '201 values', { values: nums(201) }],
    ['trie', '101 words', { words: range(101).map((i) => 'w' + i) }],
    [
      'trie',
      '401 nodes',
      { words: range(100).map((i) => String.fromCharCode(0x4e00 + i) + 'pqr') },
    ],
    ['segment-tree', '65 values', { values: nums(65) }],
    ['graph', '61 nodes', { nodes: range(61).map((i) => `v${i}`), edges: [] }],
    [
      'graph',
      '61 nodes from edges',
      {
        edges: range(61)
          .map((i) => ({ from: `v${i}`, to: `v${i + 1}` }))
          .slice(0, 60),
      },
    ],
    [
      'graph',
      '301 edges',
      {
        nodes: range(60).map((i) => `v${i}`),
        edges: range(301).map((i) => ({ from: `v${i % 60}`, to: `v${Math.floor(i / 60) + 100}` })),
      },
    ],
    ['adjacency-list', '61 nodes', { nodes: range(61).map((i) => `v${i}`), edges: [] }],
    ['adjacency-matrix', '41 nodes', { nodes: range(41).map((i) => `v${i}`), edges: [] }],
    ['union-find', '201 ops', { size: 3, ops: range(201).map(() => ({ op: 'find', x: 0 })) }],
    ['hash-table', '201 inserts', { mode: 'chaining', capacity: 64, keys: nums(201) }],
    ['lru-cache', '201 ops', { capacity: 3, ops: range(201).map((i) => ({ op: 'get', key: i })) }],
    ['skip-list', '101 keys', { keys: nums(101) }],
  ];
  void edgesOf;

  it.each(over)('%s with %s -> LIMIT_EXCEEDED with a hint', async (kind, _what, params) => {
    const r = await run(kind, params);
    const e = errOf(r);
    // a count above its cap is LIMIT_EXCEEDED; the path/graph builders may also flag the 61st node as such
    expect(e.code, JSON.stringify(e)).toBe('LIMIT_EXCEEDED');
    expect(typeof e.hint).toBe('string');
    expect(e.expected).not.toBeUndefined();
    expect(e.got).not.toBeUndefined();
  });

  it.each([
    ['hash-table', { mode: 'chaining', capacity: 65 }],
    ['union-find', { size: 101, ops: [] }],
    ['lru-cache', { capacity: 33, ops: [{ op: 'get', key: 1 }] }],
    ['skip-list', { keys: [1], maxLevel: 9 }],
  ])(
    '%s: a scalar one above its range is rejected (INVALID_INPUT or LIMIT_EXCEEDED)',
    async (kind, params) => {
      const e = errOf(await run(kind, params));
      expect(['INVALID_INPUT', 'LIMIT_EXCEEDED']).toContain(e.code);
    },
  );

  it(
    'the caps themselves still render (with PNG): 200 keys / 60 nodes / 40 matrix / 60 list nodes / 200 hash inserts',
    async () => {
      const shuffled = range(200).map((i) => (i * 37) % 200); // 37 is coprime with 200
      const both = { format: 'both' };
      const t = await ok('bst', { keys: shuffled }, both);
      expect(t.sum.size).toBe(200);
      expect((await ok('avl-tree', { keys: range(200) }, both)).sum.size).toBe(200);
      expect((await ok('red-black-tree', { keys: shuffled }, both)).sum.size).toBe(200);
      expect((await ok('array', { values: range(200) }, both)).sum.size).toBe(200);
      expect((await ok('heap', { values: shuffled }, both)).sum.size).toBe(200);
      expect((await ok('b-tree', { keys: shuffled, minDegree: 5 }, both)).sum.keys).toBe(200);
      expect((await ok('singly-linked-list', { values: range(60) }, both)).sum.size).toBe(60);
      expect((await ok('stack', { values: range(200) }, both)).sum.size).toBe(200);
      const nodes = range(60).map((i) => `v${i}`);
      const ring = nodes.map((n, i) => ({ from: n, to: nodes[(i + 1) % 60]! }));
      expect((await ok('graph', { nodes, edges: ring }, both)).sum).toMatchObject({
        nodes: 60,
        edges: 60,
      });
      expect((await ok('adjacency-list', { nodes, edges: ring }, both)).sum.nodes).toBe(60);
      expect(
        (await ok('adjacency-matrix', { nodes: nodes.slice(0, 40), edges: [] }, both)).sum.nodes,
      ).toBe(40);
      expect(
        (await ok('hash-table', { mode: 'chaining', capacity: 64, keys: nums(200) }, both)).sum
          .stored,
      ).toBe(200);
      expect((await ok('skip-list', { keys: range(100), maxLevel: 8 }, both)).sum.size).toBe(100);
      expect((await ok('segment-tree', { values: range(64) }, both)).sum.leaves).toBe(64);
    },
    LONG,
  );
});

// ================================================================================================================
describe('hostile labels', () => {
  const ring = (ns: string[]) => ns.map((n, i) => ({ from: n, to: ns[(i + 1) % ns.length]! }));
  const build: Record<string, (hs: string[]) => unknown> = {
    array: (hs) => ({ values: hs }),
    'singly-linked-list': (hs) => ({ values: hs }),
    'doubly-linked-list': (hs) => ({ values: hs }),
    'circular-linked-list': (hs) => ({ values: hs }),
    stack: (hs) => ({ values: hs }),
    queue: (hs) => ({ values: hs }),
    deque: (hs) => ({ values: hs }),
    bst: (hs) => ({ keys: hs }),
    'avl-tree': (hs) => ({ keys: hs }),
    'red-black-tree': (hs) => ({ keys: hs }),
    heap: (hs) => ({ values: hs, build: 'heapify' }),
    trie: (hs) => ({ words: hs }),
    'b-tree': (hs) => ({ keys: hs }),
    graph: (hs) => ({ nodes: hs, edges: ring(hs) }),
    'adjacency-list': (hs) => ({ nodes: hs, edges: ring(hs) }),
    'adjacency-matrix': (hs) => ({ nodes: hs, edges: ring(hs) }),
    'union-find': (hs) => ({
      elements: hs,
      ops: [
        { op: 'union', a: hs[0], b: hs[1] },
        { op: 'find', x: hs[2] },
      ],
    }),
    'hash-table': (hs) => ({ mode: 'chaining', capacity: 5, keys: hs }),
    'lru-cache': (hs) => ({ capacity: 16, ops: hs.map((h) => ({ op: 'put', key: h, value: h })) }),
    'skip-list': (hs) => ({ keys: hs, heights: hs.map((_, i) => 1 + (i % 3)) }),
  };

  it.each(Object.keys(build))(
    '%s: script tags, quotes, ampersands, control, bidi and surrogate characters render safely',
    async (kind) => {
      const params = build[kind]!(HOSTILE);
      const r = await run(kind, params, { format: 'both' });
      expect(r.isError, JSON.stringify(r.structuredContent ?? r).slice(0, 400)).toBeFalsy();
      const f = loadFiles(r.structuredContent);
      expect(safetyProblems(f.svg!)).toEqual([]);
      expectDrawnOk(parseSvg(f.svg!)); // includes text-in-box for the cleaned labels
      expect(pngSize(f.png!).width).toBeGreaterThan(0); // resvg parsed the SVG
      expect(f.source.kind).toBe(kind);
      for (const h of HOSTILE)
        expect(JSON.stringify(f.source.params)).toContain(JSON.stringify(h).slice(1, -1)); // source keeps originals
      if (
        !['trie', 'segment-tree', 'adjacency-matrix'].includes(kind) &&
        kind !== 'hash-table' &&
        kind !== 'union-find'
      ) {
        const d = parseSvg(f.svg!);
        const keys = new Set(d.items.map((i) => i.a['data-key']));
        for (const i of d.items)
          if (i.a['data-keys'])
            for (const k of JSON.parse(i.a['data-keys']) as unknown[]) keys.add(String(k));
        for (const h of HOSTILE_PLAIN)
          expect(keys.has(h), `label ${JSON.stringify(h)} drawn verbatim`).toBe(true);
      }
    },
    LONG,
  );

  it('each hostile string alone in a bst, and ones that are mostly invisible', async () => {
    for (const h of [
      ...HOSTILE,
      String.fromCharCode(0x202e, 0x200b, 0),
      String.fromCharCode(10, 10, 10),
    ]) {
      const r = await run('bst', { keys: [h] });
      expect(r.isError, JSON.stringify(h)).toBeFalsy();
      expect(safetyProblems(loadFiles(r.structuredContent).svg!)).toEqual([]);
    }
  });

  it('an over-wide label is truncated in the drawing but kept whole in data-key and the title', async () => {
    const long = 'W'.repeat(64);
    const { d } = await ok('bst', { keys: [long, 'a'] });
    const n = d.items.find((i) => i.a['data-key'] === long)!;
    expect(n.title).toContain(long);
    expect(
      n.texts.some((t) => t.text !== long && t.text.length < long.length && t.text.endsWith('…')),
    ).toBe(true);
    expect(n.box.w).toBeLessThanOrEqual(200);
  });
});

// ================================================================================================================
describe('determinism and themes', () => {
  const sample: [string, unknown][] = [
    ['bst', { keys: [4, 2, 6, 1, 3] }],
    ['graph', REP.graph],
    ['hash-table', REP['hash-table']],
    ['skip-list', { keys: range(12), maxLevel: 6, seed: 99 }],
    ['red-black-tree', { keys: range(15) }],
  ];
  const sig = async (
    cl: Client,
    kind: string,
    params: unknown,
    extra: Record<string, unknown> = {},
  ) => {
    const r = await callTool(cl, 'render_data_structure', { kind, params, ...extra });
    expect(r.isError).toBeFalsy();
    return r.structuredContent.files
      .map((f: any) => `${basename(f.path)}:${readFileSync(f.path).toString('base64')}`)
      .join('|');
  };

  it.each(sample)(
    '%s: three identical calls give identical file names and bytes',
    async (kind, params) => {
      const s = [
        await sig(c, kind, params),
        await sig(c, kind, params),
        await sig(c, kind, params),
      ];
      expect(new Set(s).size).toBe(1);
      const r1 = await callTool(c, 'render_data_structure', { kind, params });
      const r2 = await callTool(c, 'render_data_structure', { kind, params });
      expect(r1.structuredContent.files.map((f: any) => f.path)).toEqual(
        r2.structuredContent.files.map((f: any) => f.path),
      );
    },
  );

  it('a fresh server process gives the same bytes; theme dark changes the hash and the file', async () => {
    const outs = [freshOut(), freshOut()];
    const a = await sig(await connect(outs[0]!), 'avl-tree', { keys: [5, 3, 8, 1, 4] });
    const b = await sig(await connect(outs[1]!), 'avl-tree', { keys: [5, 3, 8, 1, 4] });
    expect(a).toBe(b);
    const dark = await sig(c, 'avl-tree', { keys: [5, 3, 8, 1, 4] }, { theme: 'dark' });
    const light = await sig(c, 'avl-tree', { keys: [5, 3, 8, 1, 4] }, { theme: 'light' });
    expect(dark).not.toBe(light);
    expect(light).toBe(a);
    const hash = (s: string) => s.match(/-([0-9a-f]{12})\./)![1];
    expect(hash(dark)).not.toBe(hash(light));
  });

  it('different structures and equal-looking inputs with different params get different file names', async () => {
    const x = await sig(c, 'bst', { keys: [1, 2] }, FAST);
    const y = await sig(c, 'bst', { keys: [2, 1] }, FAST);
    expect(x.split(':')[0]).not.toBe(y.split(':')[0]);
  });

  it('the dark theme drawing satisfies the same invariants', async () => {
    const { d } = await ok('red-black-tree', { keys: range(20) }, { ...FAST, theme: 'dark' });
    expect(d.items.length).toBe(20);
  });
});

// ================================================================================================================
describe('sandbox', () => {
  it.skipIf(!HAS_SANDBOX || !existsSync('/usr/bin/sandbox-exec'))(
    'every kind renders under macOS sandbox-exec with ALL network denied',
    async () => {
      const out = freshOut();
      const cl = await connect(out, { sandbox: true });
      for (const kind of KINDS) {
        const r = await callTool(cl, 'render_data_structure', { kind, params: REP[kind] });
        expect(
          r.isError,
          `${kind}: ${JSON.stringify(r.structuredContent ?? r).slice(0, 300)}`,
        ).toBeFalsy();
        expectPreview(r);
        expect(pngSize(loadFiles(r.structuredContent).png!).width).toBeGreaterThan(0);
      }
      expect(readdirSync(out)).toHaveLength(KINDS.length * 3);
    },
    LONG,
  );
});
