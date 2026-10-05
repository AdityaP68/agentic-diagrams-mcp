/* eslint-disable @typescript-eslint/no-explicit-any */
// render_algorithm_trace over real stdio. BLACK-BOX: written from docs/knowledge/spec/render_algorithm_trace.md
// (plus spec.md / render_data_structure.md for shared conventions) only, never from the implementation.
// Frame counts, visit orders, DP tables, sort snapshots, call trees and stacks come from small reference
// simulations in this file and are checked against the drawn SVG frames and the saved JSON, not only `summary`.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename } from 'node:path';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  HAS_SANDBOX,
  HOSTILE,
  HOSTILE_PLAIN,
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
  type FrameEl,
  type Item,
} from '../helpers/m5bb-svg.ts';

const KINDS = [
  'bfs-dfs-trace',
  'recursion-tree',
  'dp-table',
  'sorting-frames',
  'call-stack-snapshot',
] as const;
const FAST = { format: 'svg', preview: false };
const FC = { numRuns: 15, seed: 20260106 };
const LONG = 240_000;

let c: Client;
beforeAll(async () => {
  c = await connect(freshOut());
}, 60_000);
afterAll(closeAll);

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const run = (kind: string, params: unknown, extra: Record<string, unknown> = FAST) =>
  callTool(c, 'render_algorithm_trace', { kind, params, ...extra });

/** Documented frame selection; ties at x.5 may round either way (returns the allowed pair). */
function selection(total: number, maxFrames: number, mode: 'first' | 'spread'): number[][] {
  if (total <= maxFrames) return range(total).map((i) => [i]);
  if (mode === 'first') return range(maxFrames).map((i) => [i]);
  if (maxFrames === 1) return [[0, total - 1]];
  return range(maxFrames).map((i) => {
    const num = i * (total - 1);
    const den = maxFrames - 1;
    const lo = Math.floor(num / den);
    const rem = num % den;
    if (rem === 0) return [lo];
    if (2 * rem === den) return [lo, lo + 1];
    return [2 * rem > den ? lo + 1 : lo];
  });
}

interface Ok {
  r: any;
  sc: any;
  f: ReturnType<typeof loadFiles>;
  d: Drawn;
  sum: any;
  warnings: string[];
  frames: FrameEl[];
}

/** Successful call + frame bookkeeping checks that hold for every trace + documented drawn invariants. */
async function ok(
  kind: string,
  params: unknown,
  extra: Record<string, unknown> = FAST,
): Promise<Ok> {
  const r = await run(kind, params, extra);
  expect(r.isError, JSON.stringify(r.structuredContent ?? r).slice(0, 600)).toBeFalsy();
  const sc = r.structuredContent;
  const f = loadFiles(sc);
  const d = parseSvg(f.svg!);
  expectDrawnOk(d);
  const fr = sc.frames;
  const max = (extra.maxFrames as number | undefined) ?? 12;
  const mode = ((extra.frames as string | undefined) ?? 'spread') as 'first' | 'spread';
  expect(fr.drawn).toBe(Math.min(fr.total, max));
  expect(fr.truncated).toBe(fr.drawn < fr.total);
  expect(fr.indices).toHaveLength(fr.drawn);
  selection(fr.total, max, mode).forEach((allowed, i) => {
    expect(
      allowed,
      `frames.indices[${i}]=${fr.indices[i]} (total ${fr.total}, max ${max}, ${mode})`,
    ).toContain(fr.indices[i]);
  });
  for (let i = 1; i < fr.indices.length; i++)
    expect(fr.indices[i]).toBeGreaterThan(fr.indices[i - 1]);
  if (max >= 2 || fr.total <= max) {
    expect(fr.indices[0]).toBe(0);
    if (mode === 'spread') expect(fr.indices[fr.indices.length - 1]).toBe(fr.total - 1);
  }
  // sheet
  expect(d.frames).toHaveLength(fr.drawn);
  expect(d.frames.map((x) => x.index)).toEqual(fr.indices);
  const src = f.source;
  expect(src).toMatchObject({ version: 1, tool: 'render_algorithm_trace', kind });
  expect(src.frames).toHaveLength(fr.total);
  expect(src.frames.map((x: any) => x.index)).toEqual(range(fr.total));
  for (const x of src.frames) expect(typeof x.caption).toBe('string');
  expect(src.selection).toMatchObject({ mode, maxFrames: max });
  expect(src.selection.indices).toEqual(fr.indices);
  expect(src.summary).toEqual(sc.summary);
  expect(src.params).toBeDefined();
  expect(sc.stats.width).toBe(d.width);
  expect(sc.stats.height).toBe(d.height);
  for (const x of d.frames) {
    expect(x.step).toBe(x.index + 1);
    const prefix = `Step ${x.index + 1} of ${fr.total}:`;
    const caption: string = src.frames[x.index].caption;
    const full = `${prefix} ${caption}`;
    expect(
      x.title === full || x.texts.some((t) => t.text === full || t.text.startsWith(prefix)),
      `caption of frame ${x.index}: title ${JSON.stringify(x.title)} texts ${JSON.stringify(x.texts.map((t) => t.text))}`,
    ).toBe(true);
    if (x.title) expect(x.title.startsWith(prefix)).toBe(true);
    const ids = x.items.map((i) => i.id);
    if (ids.length) expect(ids.every((id) => /^f\d+-/.test(id))).toBe(true);
    expect(new Set(ids.map((id) => id.split('-')[0])).size).toBeLessThanOrEqual(1);
  }
  const header = d.allTexts.map((t) => t.text).join('\n');
  if (fr.truncated)
    expect(header).toMatch(new RegExp(`showing ${fr.drawn} of ${fr.total} frames`, 'i'));
  return { r, sc, f, d, sum: sc.summary, warnings: sc.warnings, frames: d.frames };
}

function expectErr(r: any, code: string, path?: string | RegExp) {
  const e = errOf(r);
  expect(e.code, JSON.stringify(e)).toBe(code);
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

const nodesOf = (f: FrameEl): Item[] => f.items.filter((i) => i.kind === 'node');
const cellsOf = (f: FrameEl): Item[] => f.items.filter((i) => i.kind === 'cell');
const frameAt = (d: Drawn, idx: number): FrameEl => d.frames.find((f) => f.index === idx)!;

// ================================================================================================================
describe('catalog and tool listing', () => {
  it('lists render_algorithm_trace with the 5-value kind enum and the frame options', async () => {
    const t = (await c.listTools()).tools.find((x) => x.name === 'render_algorithm_trace');
    expect(t).toBeDefined();
    const props: any = t!.inputSchema.properties;
    expect([...props.kind.enum].sort()).toEqual([...KINDS].sort());
    expect(t!.inputSchema.required).toEqual(expect.arrayContaining(['kind', 'params']));
    expect(props.maxFrames).toBeDefined();
    expect(props.frames).toBeDefined();
  });

  it('list_diagram_types reports all 5 algorithm-trace ids as supported', async () => {
    const r = await callTool(c, 'list_diagram_types', { category: 'algorithm-trace' });
    expect(r.structuredContent.count).toBe(5);
    expect(r.structuredContent.types.map((t: any) => t.id).sort()).toEqual([...KINDS].sort());
    expect(r.structuredContent.types.every((t: any) => t.status === 'supported')).toBe(true);
  });
});

// ================================================================================================================
// reference simulations
interface Graph {
  nodes: string[];
  adj: Map<string, string[]>;
}
function graphRef(
  nodesIn: string[] | undefined,
  edges: { from: string; to: string }[],
  directed: boolean,
): Graph {
  const nodes = nodesIn ?? [...new Set(edges.flatMap((e) => [e.from, e.to]))];
  const adj = new Map<string, Set<string>>(nodes.map((n) => [n, new Set<string>()]));
  for (const e of edges) {
    adj.get(e.from)!.add(e.to);
    if (!directed) adj.get(e.to)!.add(e.from);
  }
  return {
    nodes,
    adj: new Map(
      [...adj].map(([k, v]) => [k, [...v].sort((a, b) => nodes.indexOf(a) - nodes.indexOf(b))]),
    ),
  };
}
function bfsRef(g: Graph, start: string) {
  const order: string[] = [];
  const queues: string[][] = [[start]]; // queue content after each frame
  const seen = new Set([start]);
  const q = [start];
  while (q.length) {
    const v = q.shift()!;
    order.push(v);
    for (const u of g.adj.get(v)!)
      if (!seen.has(u)) {
        seen.add(u);
        q.push(u);
      }
    queues.push([...q]);
  }
  return { order, queues };
}
function dfsRef(g: Graph, start: string) {
  const order: string[] = [];
  const seen = new Set<string>();
  const go = (v: string) => {
    seen.add(v);
    order.push(v);
    for (const u of g.adj.get(v)!) if (!seen.has(u)) go(u);
  };
  go(start);
  return order;
}

interface Call {
  idx: number;
  parent: number;
  level: number;
  last: number; // preorder index of the last descendant (itself for leaves)
  hit: boolean;
}
type RecParams =
  | { fn: 'fibonacci'; n: number; memo?: boolean }
  | { fn: 'factorial'; n: number }
  | { fn: 'gcd'; a: number; b: number }
  | { fn: 'hanoi'; n: number }
  | { fn: 'merge-sort'; values: number[] };

function recRef(p: RecParams): { calls: Call[]; result: string; resultNums?: number[] } {
  const calls: Call[] = [];
  const enter = (parent: number): Call => {
    const call: Call = {
      idx: calls.length,
      parent,
      level: parent < 0 ? 1 : calls[parent]!.level + 1,
      last: calls.length,
      hit: false,
    };
    calls.push(call);
    return call;
  };
  const fin = (call: Call) => void (call.last = calls.length - 1);
  let result: unknown;
  let resultNums: number[] | undefined;
  if (p.fn === 'fibonacci') {
    const cache = new Map<number, number>();
    const go = (n: number, parent: number): number => {
      const call = enter(parent);
      if (n < 2) return n;
      if (p.memo && cache.has(n)) {
        call.hit = true;
        return cache.get(n)!;
      }
      const v = go(n - 1, call.idx) + go(n - 2, call.idx);
      if (p.memo) cache.set(n, v);
      fin(call);
      return v;
    };
    result = go(p.n, -1);
  } else if (p.fn === 'factorial') {
    const go = (n: number, parent: number): number => {
      const call = enter(parent);
      if (n <= 1) return 1;
      const v = n * go(n - 1, call.idx);
      fin(call);
      return v;
    };
    result = go(p.n, -1);
  } else if (p.fn === 'gcd') {
    const go = (a: number, b: number, parent: number): number => {
      const call = enter(parent);
      if (b === 0) return a;
      const v = go(b, a % b, call.idx);
      fin(call);
      return v;
    };
    result = go(p.a, p.b, -1);
  } else if (p.fn === 'hanoi') {
    const go = (n: number, parent: number): number => {
      const call = enter(parent);
      if (n === 0) return 0;
      const v = go(n - 1, call.idx) + 1 + go(n - 1, call.idx);
      fin(call);
      return v;
    };
    result = go(p.n, -1);
  } else {
    const go = (lo: number, hi: number, parent: number): number[] => {
      const call = enter(parent);
      if (hi - lo === 1) return [p.values[lo]!];
      const mid = lo + Math.floor((hi - lo) / 2);
      const l = go(lo, mid, call.idx);
      const r = go(mid, hi, call.idx);
      fin(call);
      const out: number[] = [];
      let i = 0;
      let j = 0;
      while (i < l.length && j < r.length) out.push(l[i]! <= r[j]! ? l[i++]! : r[j++]!);
      return [...out, ...l.slice(i), ...r.slice(j)];
    };
    resultNums = go(0, p.values.length, -1);
    result = resultNums;
  }
  return { calls, result: String(result), resultNums };
}

/** Stack events of the built-in program: call at entry, return when the call finishes. */
function builtinEvents(calls: Call[]): { op: 'call' | 'return'; depthAfter: number }[] {
  const ev: { op: 'call' | 'return'; depthAfter: number }[] = [];
  const stack: Call[] = [];
  const popDone = (upTo: number) => {
    while (stack.length && stack[stack.length - 1]!.last < upTo) {
      stack.pop();
      ev.push({ op: 'return', depthAfter: stack.length });
    }
  };
  for (const call of calls) {
    popDone(call.idx);
    stack.push(call);
    ev.push({ op: 'call', depthAfter: stack.length });
  }
  popDone(Infinity);
  return ev;
}

const recCases: [string, RecParams][] = [
  ['fibonacci 0', { fn: 'fibonacci', n: 0 }],
  ['fibonacci 1', { fn: 'fibonacci', n: 1 }],
  ['fibonacci 5', { fn: 'fibonacci', n: 5 }],
  ['fibonacci 9 (109 calls)', { fn: 'fibonacci', n: 9 }],
  ['fibonacci 6 memo', { fn: 'fibonacci', n: 6, memo: true }],
  ['fibonacci 20 memo', { fn: 'fibonacci', n: 20, memo: true }],
  ['factorial 0', { fn: 'factorial', n: 0 }],
  ['factorial 1', { fn: 'factorial', n: 1 }],
  ['factorial 6', { fn: 'factorial', n: 6 }],
  ['factorial 18', { fn: 'factorial', n: 18 }],
  ['factorial 30', { fn: 'factorial', n: 30 }],
  ['gcd 48 18', { fn: 'gcd', a: 48, b: 18 }],
  ['gcd 7 0', { fn: 'gcd', a: 7, b: 0 }],
  ['gcd 0 0', { fn: 'gcd', a: 0, b: 0 }],
  ['gcd 1e9 and a neighbour', { fn: 'gcd', a: 1000000000, b: 999999937 }],
  ['hanoi 0', { fn: 'hanoi', n: 0 }],
  ['hanoi 3', { fn: 'hanoi', n: 3 }],
  ['hanoi 6 (127 calls)', { fn: 'hanoi', n: 6 }],
  ['merge-sort 1', { fn: 'merge-sort', values: [4] }],
  ['merge-sort 7', { fn: 'merge-sort', values: [5, 2, 9, 1, 5, 6, 0] }],
  ['merge-sort 64 (127 calls)', { fn: 'merge-sort', values: range(64).map((i) => (i * 37) % 64) }],
];

// ================================================================================================================
describe('bfs-dfs-trace', () => {
  const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const caseArb = fc.record({
    traversal: fc.constantFrom('bfs', 'dfs'),
    edges: fc.array(fc.record({ from: fc.constantFrom(...names), to: fc.constantFrom(...names) }), {
      maxLength: 14,
    }),
    directed: fc.boolean(),
    explicit: fc.boolean(),
    startPick: fc.nat(100),
  });

  function checkBfsDfs(
    a: Ok,
    g: Graph,
    traversal: string,
    start: string,
    edges: { from: string; to: string }[],
    directed: boolean,
  ) {
    const ref =
      traversal === 'bfs'
        ? bfsRef(g, start)
        : { order: dfsRef(g, start), queues: [] as string[][] };
    const R = ref.order.length;
    expect(a.sc.frames.total).toBe(1 + R);
    expect(a.sum.order).toEqual(ref.order);
    expect(a.sum.reachable).toBe(R);
    const allowed = new Set(
      edges.map((e) => JSON.stringify(directed ? [e.from, e.to] : [e.from, e.to].sort())),
    );
    for (const fr of a.frames) {
      const k = fr.index;
      const nodes = nodesOf(fr);
      expect(nodes.map((n) => n.a['data-key']).sort(), `vertices in frame ${k}`).toEqual(
        [...g.nodes].sort(),
      );
      const byKey = new Map(nodes.map((n) => [n.a['data-key']!, n]));
      const ordered = nodes.filter((n) => (n.a['data-order'] ?? '') !== '');
      expect(
        ordered
          .map((n) => [n.a['data-key'], Number(n.a['data-order'])])
          .sort((x, y) => (x[1] as number) - (y[1] as number)),
        `data-order in frame ${k}`,
      ).toEqual(ref.order.slice(0, k).map((v, i) => [v, i + 1]));
      const cur = nodes.filter((n) => n.a['data-state'] === 'current');
      expect(cur.length).toBe(k === 0 ? cur.length : 1);
      if (k > 0) expect(cur[0]!.a['data-key']).toBe(ref.order[k - 1]);
      for (const n of nodes)
        expect(['unvisited', 'frontier', 'current', 'visited']).toContain(n.a['data-state']);
      if (k === 0) {
        expect(byKey.get(start)!.a['data-state']).not.toBe('unvisited');
        for (const n of nodes)
          if (n.a['data-key'] !== start) expect(n.a['data-state']).toBe('unvisited');
      }
      if (traversal === 'bfs') {
        for (const n of nodes) {
          const rank = ref.order.indexOf(n.a['data-key']!);
          const visited = rank >= 0 && rank < k;
          expect(
            visited ? ['visited', 'current'] : ['unvisited', 'frontier'],
            `${n.a['data-key']} in frame ${k}`,
          ).toContain(n.a['data-state']);
        }
        const frontier = nodes
          .filter((n) => n.a['data-state'] === 'frontier')
          .map((n) => n.a['data-key']);
        expect(frontier.sort(), `BFS frontier (queue) in frame ${k}`).toEqual(
          [...ref.queues[k]!].sort(),
        );
      }
      for (const e of fr.edges) {
        const from = nodes.find((n) => n.id === e.from)!.a['data-key']!;
        const to = nodes.find((n) => n.id === e.to)!.a['data-key']!;
        expect(
          allowed.has(JSON.stringify(directed ? [from, to] : [from, to].sort())),
          `edge ${from}-${to}`,
        ).toBe(true);
      }
    }
    // the last frame has every reachable vertex ordered
    const last = frameAt(a.d, R);
    if (last) expect(nodesOf(last).filter((n) => (n.a['data-order'] ?? '') !== '').length).toBe(R);
  }

  it(
    'frame count = 1 + reachable; visit order, data-order, states and BFS frontier match references (random graphs)',
    async () => {
      await fc.assert(
        fc.asyncProperty(caseArb, async (cs) => {
          const nodesIn = cs.explicit
            ? names.slice(0, 1 + (cs.startPick % names.length) + 2).filter(Boolean)
            : undefined;
          const used = nodesIn ?? [...new Set(cs.edges.flatMap((e) => [e.from, e.to]))];
          const edges = nodesIn
            ? cs.edges.filter((e) => nodesIn.includes(e.from) && nodesIn.includes(e.to))
            : cs.edges;
          if (!used.length) return;
          const start = used[cs.startPick % used.length]!;
          const g = graphRef(nodesIn, edges, cs.directed);
          const a = await ok(
            'bfs-dfs-trace',
            {
              traversal: cs.traversal,
              ...(nodesIn ? { nodes: nodesIn } : {}),
              edges,
              directed: cs.directed,
              start,
            },
            { ...FAST, maxFrames: 48 },
          );
          checkBfsDfs(a, g, cs.traversal, start, edges, cs.directed);
        }),
        FC,
      );
    },
    LONG,
  );

  const classic = {
    nodes: ['A', 'B', 'C', 'D', 'E', 'F', 'X', 'Y'],
    edges: [
      { from: 'A', to: 'C' },
      { from: 'A', to: 'B' },
      { from: 'B', to: 'D' },
      { from: 'C', to: 'D' },
      { from: 'C', to: 'E' },
      { from: 'D', to: 'F' },
      { from: 'X', to: 'Y' },
    ],
  };

  it('neighbours are explored in vertex order, not edge order; disconnected parts are not visited', async () => {
    const bfs = await ok(
      'bfs-dfs-trace',
      { traversal: 'bfs', ...classic, start: 'A' },
      { ...FAST, maxFrames: 48 },
    );
    expect(bfs.sum.order).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    expect(bfs.sc.frames.total).toBe(7);
    const dfs = await ok(
      'bfs-dfs-trace',
      { traversal: 'dfs', ...classic, start: 'A' },
      { ...FAST, maxFrames: 48 },
    );
    expect(dfs.sum.order).toEqual(['A', 'B', 'D', 'C', 'E', 'F']);
    expect(dfs.sum).toMatchObject({ reachable: 6 });
    const other = await ok('bfs-dfs-trace', { traversal: 'bfs', ...classic, start: 'X' });
    expect(other.sum.order).toEqual(['X', 'Y']);
    expect(other.sc.frames.total).toBe(3);
  });

  it('directed edges are followed one way only', async () => {
    const p = {
      nodes: ['a', 'b', 'c'],
      edges: [
        { from: 'b', to: 'a' },
        { from: 'b', to: 'c' },
      ],
      directed: true,
    };
    expect(
      (await ok('bfs-dfs-trace', { traversal: 'bfs', ...p, start: 'a' })).sc.frames.total,
    ).toBe(2);
    expect((await ok('bfs-dfs-trace', { traversal: 'dfs', ...p, start: 'b' })).sum.order).toEqual([
      'b',
      'a',
      'c',
    ]);
    const und = await ok('bfs-dfs-trace', { traversal: 'dfs', ...p, directed: false, start: 'a' });
    expect(und.sum.order).toEqual(['a', 'b', 'c']);
  });

  it('a single isolated vertex gives one frame; self-loops and parallel edges are harmless', async () => {
    const one = await ok('bfs-dfs-trace', {
      traversal: 'dfs',
      nodes: ['only'],
      edges: [],
      start: 'only',
    });
    expect(one.sc.frames).toMatchObject({ total: 2, drawn: 2 });
    const loops = await ok('bfs-dfs-trace', {
      traversal: 'bfs',
      edges: [
        { from: 'p', to: 'p' },
        { from: 'p', to: 'q' },
        { from: 'p', to: 'q' },
      ],
      start: 'p',
    });
    expect(loops.sum.order).toEqual(['p', 'q']);
  });

  it('a 60-vertex path graph traces 61 frames, of which 12 are drawn by default', async () => {
    const nodes = range(60).map((i) => `n${i}`);
    const edges = nodes.slice(1).map((n, i) => ({ from: nodes[i]!, to: n }));
    const a = await ok(
      'bfs-dfs-trace',
      { traversal: 'dfs', nodes, edges, start: 'n0' },
      { format: 'both' },
    );
    expect(a.sc.frames).toMatchObject({ total: 61, drawn: 12, truncated: true });
    expect(a.sum.order).toEqual(nodes);
  });
});

// ================================================================================================================
describe('recursion-tree', () => {
  function checkRec(a: Ok, calls: Call[]) {
    const C = calls.length;
    expect(a.sc.frames.total).toBe(C);
    let base: number | undefined;
    for (const fr of a.frames) {
      const k = fr.index + 1; // calls entered so far
      const nodes = nodesOf(fr);
      expect(nodes, `nodes in frame ${fr.index}`).toHaveLength(k);
      const byCall = new Map(nodes.map((n) => [Number(n.a['data-call']), n]));
      if (base === undefined) {
        const rootNode = nodes.find((n) => n.a['data-parent'] === undefined)!;
        base = Number(rootNode.a['data-call']);
        expect([0, 1]).toContain(base);
      }
      for (const call of calls.slice(0, k)) {
        const n = byCall.get(call.idx + base)!;
        expect(n, `call ${call.idx} in frame ${fr.index}`).toBeDefined();
        if (call.parent < 0) expect(n.a['data-parent']).toBeUndefined();
        else expect(n.a['data-parent']).toBe(byCall.get(call.parent + base)!.id);
        expect(n.a['data-hit'] === 'true', `hit flag of call ${call.idx}`).toBe(call.hit);
        const state = n.a['data-state'];
        if (call.idx === k - 1) {
          if (k === C) expect(['current', 'done']).toContain(state);
          else expect(state).toBe('current');
        } else
          expect(state, `call ${call.idx} in frame ${fr.index}`).toBe(
            call.last <= k - 1 ? 'done' : 'waiting',
          );
      }
      for (const e of fr.edges)
        expect(nodes.some((n) => n.id === e.from) && nodes.some((n) => n.id === e.to)).toBe(true);
    }
  }

  it.each(recCases)(
    '%s: frames = calls, structure and states per frame, summary',
    async (_name, p) => {
      const ref = recRef(p);
      const a = await ok('recursion-tree', p, { ...FAST, maxFrames: 48 });
      checkRec(a, ref.calls);
      expect(a.sum.calls).toBe(ref.calls.length);
      expect(a.sum.depth).toBe(Math.max(...ref.calls.map((x) => x.level)));
      if (p.fn === 'merge-sort') {
        expect(
          String(a.sum.result)
            .match(/-?\d+(\.\d+)?/g)!
            .map(Number),
        ).toEqual(ref.resultNums);
      } else if (p.fn !== 'factorial' || p.n <= 18) expect(String(a.sum.result)).toBe(ref.result);
      expect(a.frames.length).toBe(Math.min(ref.calls.length, 48));
    },
    LONG,
  );

  it('known call counts: fib(n) = 2*F(n+1)-1 without memo, 2n-1 with memo; factorial n; hanoi 2^(n+1)-1', async () => {
    expect((await ok('recursion-tree', { fn: 'fibonacci', n: 7 })).sc.frames.total).toBe(41);
    expect(
      (await ok('recursion-tree', { fn: 'fibonacci', n: 20, memo: true })).sc.frames.total,
    ).toBe(39);
    expect((await ok('recursion-tree', { fn: 'factorial', n: 12 })).sc.frames.total).toBe(12);
    expect((await ok('recursion-tree', { fn: 'hanoi', n: 4 })).sum).toMatchObject({
      calls: 31,
      result: '15',
    });
    expect((await ok('recursion-tree', { fn: 'gcd', a: 48, b: 18 })).sum).toMatchObject({
      calls: 4,
      result: '6',
    });
  });

  it('memoisation marks cache hits as leaves in the last frame', async () => {
    const a = await ok(
      'recursion-tree',
      { fn: 'fibonacci', n: 6, memo: true },
      { ...FAST, maxFrames: 48 },
    );
    const last = a.frames[a.frames.length - 1]!;
    const hits = nodesOf(last).filter((n) => n.a['data-hit'] === 'true');
    expect(hits.length).toBe(
      recRef({ fn: 'fibonacci', n: 6, memo: true }).calls.filter((x) => x.hit).length,
    );
    expect(hits.length).toBeGreaterThan(0);
    const plain = await ok('recursion-tree', { fn: 'fibonacci', n: 6 }, { ...FAST, maxFrames: 48 });
    expect(
      nodesOf(plain.frames[plain.frames.length - 1]!).some((n) => n.a['data-hit'] === 'true'),
    ).toBe(false);
  });
});

// ================================================================================================================
describe('dp-table', () => {
  interface Dp {
    R: number;
    C: number;
    t: number[][];
    required: (i: number, j: number) => [number, number][];
    superset: (i: number, j: number) => [number, number][];
    result: number;
  }
  const near = (i: number, j: number): [number, number][] => [
    [i - 1, j - 1],
    [i - 1, j],
    [i, j - 1],
  ];
  function lcs(a: string, b: string): Dp {
    const t = Array.from({ length: a.length + 1 }, () => Array<number>(b.length + 1).fill(0));
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++)
        t[i]![j] =
          a[i - 1] === b[j - 1] ? t[i - 1]![j - 1]! + 1 : Math.max(t[i - 1]![j]!, t[i]![j - 1]!);
    const req = (i: number, j: number): [number, number][] =>
      a[i - 1] === b[j - 1]
        ? [[i - 1, j - 1]]
        : [
            [i - 1, j],
            [i, j - 1],
          ];
    return {
      R: a.length,
      C: b.length,
      t,
      required: req,
      superset: near,
      result: t[a.length]![b.length]!,
    };
  }
  function edit(a: string, b: string): Dp {
    const t = Array.from({ length: a.length + 1 }, (_, i) =>
      Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
    );
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++)
        t[i]![j] =
          a[i - 1] === b[j - 1]
            ? t[i - 1]![j - 1]!
            : 1 + Math.min(t[i - 1]![j - 1]!, t[i - 1]![j]!, t[i]![j - 1]!);
    const req = (i: number, j: number): [number, number][] =>
      a[i - 1] === b[j - 1] ? [[i - 1, j - 1]] : near(i, j);
    return {
      R: a.length,
      C: b.length,
      t,
      required: req,
      superset: near,
      result: t[a.length]![b.length]!,
    };
  }
  type Item2 = { weight: number; value: number };
  function knap(items: Item2[], cap: number): Dp {
    const t = Array.from({ length: items.length + 1 }, () => Array<number>(cap + 1).fill(0));
    for (let i = 1; i <= items.length; i++)
      for (let w = 1; w <= cap; w++) {
        const it = items[i - 1]!;
        t[i]![w] = Math.max(
          t[i - 1]![w]!,
          it.weight <= w ? t[i - 1]![w - it.weight]! + it.value : -Infinity,
        );
      }
    const req = (i: number, w: number): [number, number][] => {
      const it = items[i - 1]!;
      return it.weight <= w
        ? [
            [i - 1, w],
            [i - 1, w - it.weight],
          ]
        : [[i - 1, w]];
    };
    return {
      R: items.length,
      C: cap,
      t,
      required: req,
      superset: req,
      result: t[items.length]![cap]!,
    };
  }

  function checkDp(a: Ok, dp: Dp) {
    const cells = dp.R * dp.C;
    expect(a.sc.frames.total).toBe(1 + cells);
    expect(a.sum.result).toBe(dp.result);
    expect(a.sum.cells).toBe(cells);
    const key = (i: number, j: number) => `${i},${j}`;
    for (const fr of a.frames) {
      const k = fr.index; // interior cells filled so far (row-major)
      const grid = new Map<string, Item>();
      for (const it of cellsOf(fr)) {
        const [i, j] = [Number(it.a['data-row']), Number(it.a['data-col'])];
        if (
          Number.isInteger(i) &&
          Number.isInteger(j) &&
          i >= 0 &&
          j >= 0 &&
          i <= dp.R &&
          j <= dp.C
        )
          grid.set(key(i, j), it);
      }
      expect(grid.size, `cells of frame ${k}`).toBe((dp.R + 1) * (dp.C + 1));
      const isLast = k === cells;
      const curI = k === 0 ? -1 : Math.floor((k - 1) / dp.C) + 1;
      const curJ = k === 0 ? -1 : ((k - 1) % dp.C) + 1;
      const req = new Set(k === 0 ? [] : dp.required(curI, curJ).map(([i, j]) => key(i, j)));
      const sup = new Set(k === 0 ? [] : dp.superset(curI, curJ).map(([i, j]) => key(i, j)));
      let paths = 0;
      for (let i = 0; i <= dp.R; i++)
        for (let j = 0; j <= dp.C; j++) {
          const it = grid.get(key(i, j))!;
          const boundary = i === 0 || j === 0;
          const idx = boundary ? 0 : (i - 1) * dp.C + j;
          const filled = boundary || idx <= k;
          const state = it.a['data-state'];
          expect(it.a['data-key'], `value at (${i},${j}) in frame ${k}`).toBe(
            filled ? String(dp.t[i]![j]) : '',
          );
          const normal = boundary ? 'boundary' : filled ? 'done' : 'empty';
          if (state === 'path') {
            paths++;
            expect(isLast, 'path state outside the last frame').toBe(true);
            continue;
          }
          if (k > 0 && i === curI && j === curJ) {
            if (!isLast) expect(state).toBe('current');
            else expect(['current', 'dep', normal]).toContain(state);
          } else if (req.has(key(i, j)))
            // interior dependencies must be marked; a boundary dependency may keep its boundary state
            expect(
              ['dep', ...(isLast || boundary ? [normal] : [])],
              `required dependency (${i},${j}) in frame ${k}`,
            ).toContain(state);
          else if (sup.has(key(i, j))) expect(['dep', normal]).toContain(state);
          else expect(state, `state at (${i},${j}) in frame ${k}`).toBe(normal);
        }
      // (a 1x1 interior is entirely covered by current/dep marks, so a path is only required above that)
      if (isLast && cells >= 2)
        expect(paths, 'traceback path cells in the last frame').toBeGreaterThan(0);
    }
  }

  const lcsCases: [string, string][] = [
    ['ABCBDAB', 'BDCABA'],
    ['a', 'a'],
    ['abc', 'xyz'],
    ['same', 'same'],
    ['abcdefghijklmnop', 'ponmlkjihgfedcba'],
    ['aaaa', 'aa'],
  ];
  it.each(lcsCases)(
    'lcs %s / %s: 1 + |a||b| frames, cell values, states, answer is a common subsequence',
    async (a, b) => {
      const dp = lcs(a, b);
      const r = await ok('dp-table', { problem: 'lcs', a, b }, { ...FAST, maxFrames: 48 });
      checkDp(r, dp);
      const ans: string = r.sum.answer;
      expect(ans.length).toBe(dp.result);
      const sub = (s: string, t: string) => {
        let j = 0;
        for (const ch of t) if (ch === s[j]) j++;
        return j === s.length;
      };
      expect(sub(ans, a) && sub(ans, b)).toBe(true);
    },
    LONG,
  );

  const editCases: [string, string][] = [
    ['kitten', 'sitting'],
    ['a', 'b'],
    ['intention', 'execution'],
    ['same', 'same'],
    ['abcdefghijkl', 'lkjihgfedcba'],
  ];
  it.each(editCases)(
    'edit-distance %s / %s: boundary base cases and interior cells',
    async (a, b) => {
      const dp = edit(a, b);
      const r = await ok(
        'dp-table',
        { problem: 'edit-distance', a, b },
        { ...FAST, maxFrames: 48 },
      );
      checkDp(r, dp);
    },
    LONG,
  );

  const knapCases: [Item2[], number][] = [
    [
      [
        { weight: 1, value: 15 },
        { weight: 3, value: 20 },
        { weight: 4, value: 30 },
      ],
      4,
    ],
    [
      [
        { weight: 2, value: 3 },
        { weight: 3, value: 4 },
        { weight: 4, value: 5 },
        { weight: 5, value: 6 },
      ],
      5,
    ],
    [[{ weight: 20, value: 999 }], 1],
    [
      [
        { weight: 1, value: 0 },
        { weight: 1, value: 0 },
      ],
      3,
    ],
    [range(10).map((i) => ({ weight: 1 + ((i * 7) % 11), value: 10 + ((i * 13) % 50) })), 30],
  ];
  it.each(knapCases)(
    'knapsack %j capacity %i: frames = 1 + items*capacity; chosen items fit and are optimal',
    async (items, capacity) => {
      const dp = knap(items, capacity);
      const r = await ok(
        'dp-table',
        { problem: 'knapsack', items, capacity },
        { ...FAST, maxFrames: 48 },
      );
      checkDp(r, dp);
      const chosen: number[] = r.sum.answer
        ? String(r.sum.answer).split(',').filter(Boolean).map(Number)
        : [];
      expect(new Set(chosen).size).toBe(chosen.length);
      expect(chosen.every((i) => i >= 0 && i < items.length)).toBe(true);
      expect(chosen.reduce((s, i) => s + items[i]!.weight, 0)).toBeLessThanOrEqual(capacity);
      expect(chosen.reduce((s, i) => s + items[i]!.value, 0)).toBe(dp.result);
    },
    LONG,
  );

  it(
    'interior-cell caps: the largest legal tables of each problem still render',
    async () => {
      const big = await ok(
        'dp-table',
        { problem: 'lcs', a: 'abcdefghijklmnop', b: 'ponmlkjihgfedcba' },
        { format: 'both' },
      );
      expect(big.sc.frames).toMatchObject({ total: 257, drawn: 12, truncated: true });
      expect(big.sum.cells).toBe(256);
      const k = await ok('dp-table', {
        problem: 'knapsack',
        items: range(10).map((i) => ({ weight: 1 + i, value: i * 5 })),
        capacity: 30,
      });
      expect(k.sc.frames.total).toBe(301);
      const e = await ok('dp-table', {
        problem: 'edit-distance',
        a: 'abcdefghijkl',
        b: 'abcdefghijkl',
      });
      expect(e.sc.frames.total).toBe(145);
    },
    LONG,
  );
});

// ================================================================================================================
describe('sorting-frames', () => {
  interface Sim {
    frames: number[][];
    comparisons: number;
    moves: number;
  }
  const bubble = (vals: number[]): Sim => {
    const a = [...vals];
    const s: Sim = { frames: [[...a]], comparisons: 0, moves: 0 };
    for (let p = 0; p <= a.length - 2; p++) {
      let swapped = false;
      for (let j = 0; j <= a.length - 2 - p; j++) {
        s.comparisons++;
        if (a[j]! > a[j + 1]!) {
          [a[j], a[j + 1]] = [a[j + 1]!, a[j]!];
          s.moves++;
          swapped = true;
        }
      }
      s.frames.push([...a]);
      if (!swapped) break;
    }
    return s;
  };
  const insertion = (vals: number[]): Sim => {
    const a = [...vals];
    const s: Sim = { frames: [[...a]], comparisons: 0, moves: 0 };
    for (let i = 1; i < a.length; i++) {
      const key = a[i]!;
      let j = i - 1;
      while (j >= 0) {
        s.comparisons++;
        if (a[j]! > key) {
          a[j + 1] = a[j]!;
          s.moves++;
          j--;
        } else break;
      }
      a[j + 1] = key;
      s.frames.push([...a]);
    }
    return s;
  };
  const merge = (vals: number[]): Sim => {
    const a = [...vals];
    const s: Sim = { frames: [[...a]], comparisons: 0, moves: 0 };
    const go = (lo: number, hi: number) => {
      if (hi - lo < 2) return;
      const mid = lo + Math.floor((hi - lo) / 2);
      go(lo, mid);
      go(mid, hi);
      const out: number[] = [];
      let i = lo;
      let j = mid;
      while (i < mid && j < hi) {
        s.comparisons++;
        out.push(a[i]! <= a[j]! ? a[i++]! : a[j++]!);
        s.moves++;
      }
      while (i < mid) {
        out.push(a[i++]!);
        s.moves++;
      }
      while (j < hi) {
        out.push(a[j++]!);
        s.moves++;
      }
      out.forEach((v, x) => (a[lo + x] = v));
      s.frames.push([...a]);
    };
    go(0, a.length);
    return s;
  };
  const quick = (vals: number[]): Sim => {
    const a = [...vals];
    const s: Sim = { frames: [[...a]], comparisons: 0, moves: 0 };
    const swap = (i: number, j: number) => {
      if (i === j) return;
      [a[i], a[j]] = [a[j]!, a[i]!];
      s.moves++;
    };
    const go = (lo: number, hi: number) => {
      if (lo >= hi) return;
      const pivot = a[hi]!;
      let i = lo - 1;
      for (let j = lo; j < hi; j++) {
        s.comparisons++;
        if (a[j]! < pivot) swap(++i, j);
      }
      swap(i + 1, hi);
      s.frames.push([...a]);
      go(lo, i);
      go(i + 2, hi);
    };
    go(0, a.length - 1);
    return s;
  };
  const algos: Record<string, (v: number[]) => Sim> = { bubble, insertion, merge, quick };
  const sortedOf = (v: number[]) => [...v].sort((x, y) => x - y);

  function readFrame(fr: FrameEl) {
    const cells = cellsOf(fr).sort((x, y) => Number(x.a['data-index']) - Number(y.a['data-index']));
    expect(cells.map((x) => Number(x.a['data-index']))).toEqual(range(cells.length));
    return cells;
  }
  function checkSort(a: Ok, algorithm: string, vals: number[], exact: boolean) {
    const sorted = sortedOf(vals);
    expect(a.sum.sorted).toEqual(sorted);
    const sim = algos[algorithm]!(vals);
    if (exact) {
      expect(a.sc.frames.total).toBe(sim.frames.length);
      expect(a.sum).toMatchObject({ comparisons: sim.comparisons, moves: sim.moves });
    }
    for (const fr of a.frames) {
      const cells = readFrame(fr);
      const got = cells.map((x) => Number(x.a['data-key']));
      expect(
        [...got].sort((x, y) => x - y),
        `multiset in frame ${fr.index}`,
      ).toEqual(sorted);
      for (const x of cells) {
        expect(['normal', 'swap', 'pivot', 'sorted', 'range']).toContain(x.a['data-state']);
        const isLastFrame = fr.index === a.sc.frames.total - 1;
        if (isLastFrame)
          expect(x.a['data-state'], 'every cell of the last frame is sorted').toBe('sorted');
        else if (algorithm === 'insertion' || algorithm === 'merge')
          expect(x.a['data-state'], `${algorithm} marks sorted only on the last frame`).not.toBe(
            'sorted',
          );
        if (x.a['data-state'] === 'sorted')
          expect(
            Number(x.a['data-key']),
            `sorted cell ${x.a['data-index']} in frame ${fr.index}`,
          ).toBe(sorted[Number(x.a['data-index'])]);
      }
      if (exact) expect(got, `array in frame ${fr.index}`).toEqual(sim.frames[fr.index]);
      if (fr.index === 0) expect(got).toEqual(vals);
    }
    const last = a.frames[a.frames.length - 1]!;
    expect(readFrame(last).map((x) => Number(x.a['data-key']))).toEqual(sorted);
  }

  it.each(Object.keys(algos))(
    '%s: frames, snapshots, comparisons, moves and sorted-state cells match a reference simulation',
    async (algorithm) => {
      const valsArb =
        algorithm === 'quick'
          ? fc.uniqueArray(fc.integer({ min: -40, max: 90 }), { minLength: 1, maxLength: 18 })
          : fc.array(fc.integer({ min: -9, max: 30 }), { minLength: 1, maxLength: 18 });
      await fc.assert(
        fc.asyncProperty(valsArb, async (vals) => {
          // top-down merge splits are only specified up to "two halves": exact snapshots for powers of two
          const exact = algorithm !== 'merge' || (vals.length & (vals.length - 1)) === 0;
          const a = await ok(
            'sorting-frames',
            { algorithm, values: vals },
            { ...FAST, maxFrames: 48 },
          );
          checkSort(a, algorithm, vals, exact);
          if (algorithm === 'merge') expect(a.sc.frames.total).toBe(vals.length);
          if (algorithm === 'insertion') expect(a.sc.frames.total).toBe(vals.length);
        }),
        FC,
      );
    },
    LONG,
  );

  it('documented frame counts: bubble stops after the first swap-free pass; insertion/merge n; quick 1 + partitions', async () => {
    const t = async (algorithm: string, values: number[]) =>
      (await ok('sorting-frames', { algorithm, values }, { ...FAST, maxFrames: 48 })).sc.frames
        .total;
    expect(await t('bubble', [1, 2, 3, 4])).toBe(2); // one pass, no swap
    expect(await t('bubble', [4, 3, 2, 1])).toBe(4); // passes 0..2 swap; pass 3 does not exist (n-1 = 3 passes)
    expect(await t('bubble', [2, 1, 3, 4])).toBe(3);
    expect(await t('bubble', [7])).toBe(1);
    expect(await t('insertion', [5, 4, 3, 2, 1, 0])).toBe(6);
    expect(await t('merge', [3, 1, 2, 9, 8, 7, 6, 5])).toBe(8);
    expect(await t('quick', [4, 3, 2, 1])).toBe(1 + 3);
    expect(await t('quick', [2, 1, 3])).toBe(1 + 2); // pivot 3 stays last; then [2,1] is partitioned
  });

  it('counts comparisons and moves exactly as defined (hand-checked small cases)', async () => {
    const r = async (algorithm: string, values: number[]) =>
      (await ok('sorting-frames', { algorithm, values })).sum;
    expect(await r('bubble', [3, 1, 2])).toMatchObject({
      comparisons: 3,
      moves: 2,
      sorted: [1, 2, 3],
    });
    expect(await r('insertion', [3, 1, 2])).toMatchObject({
      comparisons: 3,
      moves: 2,
      sorted: [1, 2, 3],
    });
    expect(await r('merge', [4, 3, 2, 1])).toMatchObject({
      comparisons: 4,
      moves: 8,
      sorted: [1, 2, 3, 4],
    });
    expect(await r('quick', [3, 1, 2])).toMatchObject({ sorted: [1, 2, 3] });
  });

  it('duplicates: sorted output, stable merge, final frame sorted for every algorithm', async () => {
    for (const algorithm of Object.keys(algos)) {
      const vals = [3, 1, 3, 2, 1, 3, 2, 2];
      const a = await ok('sorting-frames', { algorithm, values: vals }, { ...FAST, maxFrames: 48 });
      checkSort(
        a,
        algorithm,
        vals,
        algorithm === 'bubble' || algorithm === 'insertion' || algorithm === 'merge',
      );
    }
  });

  it('negative and fractional values keep their labels', async () => {
    const a = await ok('sorting-frames', { algorithm: 'insertion', values: [2.5, -1, 0, -3.25] });
    expect(a.sum.sorted).toEqual([-3.25, -1, 0, 2.5]);
    expect(readFrame(a.frames[0]!).map((x) => x.a['data-key'])).toEqual([
      '2.5',
      '-1',
      '0',
      '-3.25',
    ]);
  });

  it(
    '32 values is the cap; every algorithm renders its frames',
    async () => {
      const vals = range(32).map((i) => (i * 11) % 32);
      for (const algorithm of Object.keys(algos)) {
        const a = await ok('sorting-frames', { algorithm, values: vals }, { format: 'both' });
        expect(a.sum.sorted).toEqual(range(32));
        expect(a.sc.frames.drawn).toBe(Math.min(12, a.sc.frames.total));
      }
    },
    LONG,
  );
});

// ================================================================================================================
describe('call-stack-snapshot', () => {
  function readStack(fr: FrameEl) {
    const rows = cellsOf(fr)
      .filter((x) => x.a['data-depth'] !== undefined)
      .sort((x, y) => Number(x.a['data-depth']) - Number(y.a['data-depth']));
    expect(rows.map((x) => Number(x.a['data-depth']))).toEqual(range(rows.length));
    return rows.map((x) => x.a['data-key']!);
  }

  it.each(recCases.filter(([n]) => !n.includes('127') && !n.includes('64') && !n.includes('30')))(
    'built-in %s: frames = 2 x calls; stack depth follows the call tree',
    async (_n, p) => {
      const ref = recRef(p);
      const ev = builtinEvents(ref.calls);
      const a = await ok('call-stack-snapshot', p, { ...FAST, maxFrames: 48 });
      expect(a.sc.frames.total).toBe(2 * ref.calls.length);
      expect(a.sum).toMatchObject({
        events: ev.length,
        calls: ref.calls.length,
        maxDepth: Math.max(...ev.map((e) => e.depthAfter)),
      });
      for (const fr of a.frames) {
        const stack = readStack(fr);
        expect(stack.length, `depth in frame ${fr.index}`).toBe(ev[fr.index]!.depthAfter);
        const cap: string = a.f.source.frames[fr.index].caption;
        expect(cap).toMatch(ev[fr.index]!.op === 'call' ? /call/i : /return/i);
      }
      expect(a.f.source.frames.at(-1).caption).toMatch(/return/i);
    },
    LONG,
  );

  it('built-in program sizes: fib(9) has 109 calls -> 218 frames; the call cap of 127 is enforced', async () => {
    const a = await ok('call-stack-snapshot', { fn: 'fibonacci', n: 9 });
    expect(a.sc.frames).toMatchObject({ total: 218, drawn: 12, truncated: true });
    expectErr(await run('call-stack-snapshot', { fn: 'fibonacci', n: 15 }), 'LIMIT_EXCEEDED');
  });

  const events = [
    { op: 'call', name: 'main', args: '' },
    { op: 'call', name: 'fib', args: '3' },
    { op: 'call', name: 'fib', args: '2' },
    { op: 'return', value: '1' },
    { op: 'call', name: 'fib', args: '1' },
    { op: 'return', value: '1' },
    { op: 'return', value: '2' },
    { op: 'call', name: 'print', args: 'x, y' },
  ];
  it('explicit events: one frame per event, exact stack rows `name(args)`, captions, summary', async () => {
    const a = await ok('call-stack-snapshot', { events }, { ...FAST, maxFrames: 48 });
    expect(a.sc.frames.total).toBe(events.length);
    const stack: string[] = [];
    let maxDepth = 0;
    const caps: string[] = [];
    for (const [i, e] of events.entries()) {
      if (e.op === 'call') {
        stack.push(`${e.name}(${e.args})`);
        caps.push(`call ${e.name}(${e.args})`);
      } else {
        const top = stack.pop()!;
        caps.push(`return ${e.value} from ${top}`);
      }
      maxDepth = Math.max(maxDepth, stack.length + (e.op === 'return' ? 1 : 0));
      expect(readStack(frameAt(a.d, i)), `stack after event ${i + 1}`).toEqual(stack);
      expect(a.f.source.frames[i].caption).toContain(caps[i]!);
    }
    expect(a.sum).toMatchObject({ events: events.length, maxDepth: 3, calls: 5 });
  });

  it('a run may end with calls open; omitted args draw as name() or name', async () => {
    const a = await ok('call-stack-snapshot', {
      events: [
        { op: 'call', name: 'a' },
        { op: 'call', name: 'b' },
      ],
    });
    expect(a.sum).toMatchObject({ events: 2, maxDepth: 2, calls: 2 });
    expect(['a()', 'a']).toContain(readStack(frameAt(a.d, 1))[0]);
    expect(['b()', 'b']).toContain(readStack(frameAt(a.d, 1))[1]);
  });

  it('a return on an empty stack is INVALID_INPUT at that event', async () => {
    expectErr(
      await run('call-stack-snapshot', {
        events: [{ op: 'call', name: 'f' }, { op: 'return' }, { op: 'return' }],
      }),
      'INVALID_INPUT',
      'params.events[2]',
    );
    expectErr(
      await run('call-stack-snapshot', { events: [{ op: 'return', value: '1' }] }),
      'INVALID_INPUT',
      'params.events[0]',
    );
  });

  it(
    'random event streams: depth per frame follows a reference stack',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(fc.tuple(fc.boolean(), fc.constantFrom('f', 'g', 'h'), fc.nat(9)), {
            minLength: 1,
            maxLength: 40,
          }),
          async (raw) => {
            let depth = 0;
            const evs: any[] = [];
            const depths: number[] = [];
            for (const [isCall, name, n] of raw) {
              if (isCall || depth === 0) {
                evs.push({ op: 'call', name, args: String(n) });
                depth++;
              } else {
                evs.push({ op: 'return', value: String(n) });
                depth--;
              }
              depths.push(depth);
            }
            const a = await ok('call-stack-snapshot', { events: evs }, { ...FAST, maxFrames: 48 });
            expect(a.sc.frames.total).toBe(evs.length);
            expect(a.sum.maxDepth).toBe(
              Math.max(...depths, ...evs.map((e, i) => (e.op === 'return' ? depths[i]! + 1 : 0))),
            );
            expect(a.sum.calls).toBe(evs.filter((e) => e.op === 'call').length);
            for (const fr of a.frames) expect(readStack(fr)).toHaveLength(depths[fr.index]!);
          },
        ),
        FC,
      );
    },
    LONG,
  );
});

// ================================================================================================================
describe('frame selection, sheet and saved JSON', () => {
  const lcs10 = { problem: 'lcs', a: 'abcdefghij', b: 'jihgfedcba' }; // 101 frames
  const sortFrames = { algorithm: 'insertion', values: range(32).reverse() }; // 32 frames

  it.each([
    [{ maxFrames: 12 }],
    [{ maxFrames: 7, frames: 'spread' }],
    [{ maxFrames: 5, frames: 'first' }],
    [{ maxFrames: 48 }],
    [{ maxFrames: 2 }],
    [{ maxFrames: 3, frames: 'first' }],
    [{}],
  ])(
    'dp lcs (101 frames) with %j: exact index formula, g.frame count, ascending data-index, header',
    async (extra) => {
      const a = await ok('dp-table', lcs10, { ...FAST, ...extra });
      expect(a.sc.frames.total).toBe(101);
      expect(a.sc.frames.drawn).toBe(Math.min(101, (extra as any).maxFrames ?? 12));
      expect(a.sc.frames.truncated).toBe(true);
      expect(a.d.frames.map((f) => f.index)).toEqual(a.sc.frames.indices);
      expect(a.f.source.selection.mode).toBe((extra as any).frames ?? 'spread');
    },
    LONG,
  );

  it('spread indices are strictly increasing and include the first and last frame; first mode is a prefix', async () => {
    const s = await ok('dp-table', lcs10, { ...FAST, maxFrames: 12 });
    expect(s.sc.frames.indices[0]).toBe(0);
    expect(s.sc.frames.indices.at(-1)).toBe(100);
    expect(s.sc.frames.indices).toHaveLength(12);
    expect(s.sc.frames.indices[1]).toBe(Math.round(100 / 11));
    const f = await ok('dp-table', lcs10, { ...FAST, maxFrames: 4, frames: 'first' });
    expect(f.sc.frames.indices).toEqual([0, 1, 2, 3]);
    expect(f.f.source.selection).toMatchObject({
      mode: 'first',
      maxFrames: 4,
      indices: [0, 1, 2, 3],
    });
    expect(f.f.source.frames).toHaveLength(101);
  });

  it('when total <= maxFrames every frame is drawn, in order, and the sheet is not "showing N of M"', async () => {
    const a = await ok('sorting-frames', sortFrames, { ...FAST, maxFrames: 48 });
    expect(a.sc.frames).toMatchObject({ total: 32, drawn: 32, truncated: false });
    expect(a.sc.frames.indices).toEqual(range(32));
    const edge = await ok('sorting-frames', sortFrames, { ...FAST, maxFrames: 32 });
    expect(edge.sc.frames).toMatchObject({ drawn: 32, truncated: false });
    const one = await ok(
      'sorting-frames',
      { algorithm: 'bubble', values: [3] },
      { ...FAST, maxFrames: 1 },
    );
    expect(one.sc.frames).toMatchObject({ total: 1, drawn: 1, truncated: false, indices: [0] });
  });

  it('truncated sheets say "showing N of M frames"; maxFrames 1 draws a single frame', async () => {
    const t = await ok('sorting-frames', sortFrames, { ...FAST, maxFrames: 1 });
    expect(t.sc.frames).toMatchObject({ total: 32, drawn: 1, truncated: true });
    const t5 = await ok('sorting-frames', sortFrames, { ...FAST, maxFrames: 5 });
    expect(t5.d.allTexts.map((x) => x.text).join('\n')).toMatch(/showing 5 of 32 frames/i);
  });

  it('the saved JSON holds every frame with captions even when few are drawn', async () => {
    const a = await ok(
      'bfs-dfs-trace',
      {
        traversal: 'bfs',
        nodes: ['a', 'b', 'c', 'd'],
        edges: [
          { from: 'a', to: 'b' },
          { from: 'b', to: 'c' },
          { from: 'c', to: 'd' },
        ],
        start: 'a',
      },
      { ...FAST, maxFrames: 2 },
    );
    expect(a.f.source.frames).toHaveLength(5);
    expect(a.d.frames).toHaveLength(2);
    expect(
      a.f.source.frames.every((x: any) => typeof x.caption === 'string' && x.caption.length > 0),
    ).toBe(true);
    expect(a.f.source.selection).toEqual({ mode: 'spread', maxFrames: 2, indices: [0, 4] });
  });

  it('files, names and previews', async () => {
    const out = freshOut();
    const cl = await connect(out);
    for (const [kind, params] of [
      ['sorting-frames', { algorithm: 'merge', values: [3, 1, 2] }],
      ['recursion-tree', { fn: 'gcd', a: 9, b: 6 }],
    ] as const) {
      const r = await callTool(cl, 'render_algorithm_trace', { kind, params, name: 'my_run' });
      expect(r.isError, JSON.stringify(r.structuredContent ?? r).slice(0, 300)).toBeFalsy();
      const sc = r.structuredContent;
      expect(sc.kind).toBe(kind);
      expect(sc.files.map((x: any) => x.kind).sort()).toEqual(['png', 'source', 'svg']);
      for (const f of sc.files) {
        expect(f.path.startsWith(out + '/')).toBe(true);
        expect(basename(f.path)).toMatch(
          new RegExp(`^my_run-trace-${kind}-[0-9a-f]{12}\\.(svg|png|json)$`),
        );
        expect(f.bytes).toBe(readFileSync(f.path).length);
      }
      const png = pngSize(loadFiles(sc).png!);
      expect(sc.stats.pngWidth).toBe(png.width);
      expect(sc.stats.pngHeight).toBe(png.height);
      expectPreview(r);
    }
    expect(readdirSync(out)).toHaveLength(6);
    const svgOnly = await callTool(cl, 'render_algorithm_trace', {
      kind: 'sorting-frames',
      params: { algorithm: 'bubble', values: [2, 1] },
      format: 'svg',
    });
    expect(svgOnly.structuredContent.files.map((x: any) => x.kind).sort()).toEqual([
      'source',
      'svg',
    ]);
    expectPreview(svgOnly);
    const nothing = await callTool(cl, 'render_algorithm_trace', {
      kind: 'sorting-frames',
      params: { algorithm: 'bubble', values: [2, 1] },
      format: 'png',
      preview: false,
    });
    expect(nothing.content.find((x: any) => x.type === 'image')).toBeUndefined();
  });

  it(
    'a big sheet (48 frames) keeps every frame inside the 800px preview budget',
    async () => {
      const r = await callTool(c, 'render_algorithm_trace', {
        kind: 'sorting-frames',
        params: { algorithm: 'insertion', values: range(32).reverse() },
        maxFrames: 48,
      });
      expect(r.isError).toBeFalsy();
      expectPreview(r);
      expect(r.structuredContent.frames).toMatchObject({ total: 32, drawn: 32 });
    },
    LONG,
  );
});

// ================================================================================================================
describe('errors and limits', () => {
  const bad: [string, string, unknown, string | RegExp][] = [
    [
      'bfs-dfs-trace',
      'start is not a vertex',
      { traversal: 'bfs', edges: [{ from: 'a', to: 'b' }], start: 'zz' },
      'params.start',
    ],
    ['bfs-dfs-trace', 'start missing', { traversal: 'bfs', edges: [] }, 'params.start'],
    [
      'bfs-dfs-trace',
      'start not in explicit nodes',
      { traversal: 'dfs', nodes: ['a'], edges: [], start: 'b' },
      'params.start',
    ],
    [
      'bfs-dfs-trace',
      'bad traversal',
      { traversal: 'xfs', edges: [], nodes: ['a'], start: 'a' },
      'params.traversal',
    ],
    [
      'bfs-dfs-trace',
      'unknown key',
      { traversal: 'bfs', nodes: ['a'], edges: [], start: 'a', foo: 1 },
      /^params(\.foo)?$/,
    ],
    [
      'bfs-dfs-trace',
      'unknown edge endpoint',
      { traversal: 'bfs', nodes: ['a'], edges: [{ from: 'a', to: 'q' }], start: 'a' },
      'params.edges[0].to',
    ],
    [
      'bfs-dfs-trace',
      'duplicate nodes',
      { traversal: 'bfs', nodes: ['a', 'a'], edges: [], start: 'a' },
      'params.nodes[1]',
    ],
    [
      'bfs-dfs-trace',
      'empty node name',
      { traversal: 'bfs', nodes: [''], edges: [], start: '' },
      /^params\.(nodes\[0\]|start)$/,
    ],
    [
      'bfs-dfs-trace',
      'edges missing',
      { traversal: 'bfs', nodes: ['a'], start: 'a' },
      'params.edges',
    ],
    ['recursion-tree', 'unknown fn', { fn: 'ackermann', n: 2 }, 'params.fn'],
    ['recursion-tree', 'missing n', { fn: 'fibonacci' }, 'params.n'],
    ['recursion-tree', 'negative n', { fn: 'factorial', n: -1 }, 'params.n'],
    ['recursion-tree', 'fractional n', { fn: 'hanoi', n: 2.5 }, 'params.n'],
    ['recursion-tree', 'foreign key for the fn', { fn: 'fibonacci', n: 3, a: 1 }, /^params(\.a)?$/],
    ['recursion-tree', 'negative gcd operand', { fn: 'gcd', a: -4, b: 2 }, 'params.a'],
    ['recursion-tree', 'merge-sort of nothing', { fn: 'merge-sort', values: [] }, 'params.values'],
    [
      'recursion-tree',
      'merge-sort non-number',
      { fn: 'merge-sort', values: ['a'] },
      'params.values[0]',
    ],
    ['dp-table', 'unknown problem', { problem: 'tsp' }, 'params.problem'],
    ['dp-table', 'empty lcs string', { problem: 'lcs', a: '', b: 'x' }, 'params.a'],
    [
      'dp-table',
      'zero knapsack weight',
      { problem: 'knapsack', items: [{ weight: 0, value: 1 }], capacity: 3 },
      'params.items[0].weight',
    ],
    [
      'dp-table',
      'no knapsack items',
      { problem: 'knapsack', items: [], capacity: 3 },
      'params.items',
    ],
    [
      'dp-table',
      'fractional capacity',
      { problem: 'knapsack', items: [{ weight: 1, value: 1 }], capacity: 2.5 },
      'params.capacity',
    ],
    ['dp-table', 'unknown key', { problem: 'lcs', a: 'a', b: 'b', c: 1 }, /^params(\.c)?$/],
    ['sorting-frames', 'unknown algorithm', { algorithm: 'heap', values: [1] }, 'params.algorithm'],
    ['sorting-frames', 'no values', { algorithm: 'bubble', values: [] }, 'params.values'],
    [
      'sorting-frames',
      'string value',
      { algorithm: 'bubble', values: [1, 'a'] },
      'params.values[1]',
    ],
    ['call-stack-snapshot', 'no events', { events: [] }, 'params.events'],
    [
      'call-stack-snapshot',
      'empty call name',
      { events: [{ op: 'call', name: '' }] },
      'params.events[0].name',
    ],
    [
      'call-stack-snapshot',
      'call name of 33 chars',
      { events: [{ op: 'call', name: 'n'.repeat(33) }] },
      'params.events[0].name',
    ],
    [
      'call-stack-snapshot',
      'args of 65 chars',
      { events: [{ op: 'call', name: 'f', args: 'a'.repeat(65) }] },
      'params.events[0].args',
    ],
    [
      'call-stack-snapshot',
      'return value of 65 chars',
      {
        events: [
          { op: 'call', name: 'f' },
          { op: 'return', value: 'v'.repeat(65) },
        ],
      },
      'params.events[1].value',
    ],
    [
      'call-stack-snapshot',
      'unknown event op',
      { events: [{ op: 'jump', name: 'f' }] },
      /^params\.events\[0\](\.op)?$/,
    ],
    [
      'call-stack-snapshot',
      'events mixed with a built-in program',
      { fn: 'factorial', n: 2, events: [{ op: 'call', name: 'f' }] },
      /^params/,
    ],
  ];

  it.each(bad)(
    '%s: %s -> INVALID_INPUT with a params.* path, expected and got',
    async (kind, _why, params, path) => {
      expectErr(await run(kind, params), 'INVALID_INPUT', path);
    },
  );

  const nodes = (n: number) => range(n).map((i) => `v${i}`);
  const over: [string, string, unknown][] = [
    ['recursion-tree', 'fibonacci(15) without memo (1973 calls)', { fn: 'fibonacci', n: 15 }],
    ['recursion-tree', 'fibonacci(10) without memo (177 calls)', { fn: 'fibonacci', n: 10 }],
    ['recursion-tree', 'merge-sort of 65 values', { fn: 'merge-sort', values: range(65) }],
    ['call-stack-snapshot', 'built-in fibonacci(10) without memo', { fn: 'fibonacci', n: 10 }],
    ['bfs-dfs-trace', '61 nodes', { traversal: 'bfs', nodes: nodes(61), edges: [], start: 'v0' }],
    [
      'bfs-dfs-trace',
      '301 edges',
      {
        traversal: 'bfs',
        nodes: nodes(30),
        edges: range(301).map((i) => ({ from: `v${i % 30}`, to: `v${(i * 7) % 30}` })),
        start: 'v0',
      },
    ],
    ['sorting-frames', '33 values', { algorithm: 'merge', values: range(33) }],
    [
      'call-stack-snapshot',
      '401 events',
      { events: range(401).map(() => ({ op: 'call', name: 'f' })) },
    ],
  ];
  it.each(over)(
    '%s: %s -> LIMIT_EXCEEDED with a hint, nothing written',
    async (kind, _w, params) => {
      const out = freshOut();
      const cl = await connect(out);
      expectErr(await callTool(cl, 'render_algorithm_trace', { kind, params }), 'LIMIT_EXCEEDED');
      expect(existsSync(out) ? readdirSync(out) : []).toEqual([]);
    },
  );

  it.each([
    ['recursion-tree', { fn: 'fibonacci', n: 21, memo: true }],
    ['recursion-tree', { fn: 'hanoi', n: 7 }],
    ['recursion-tree', { fn: 'factorial', n: 31 }],
    ['dp-table', { problem: 'lcs', a: 'x'.repeat(17), b: 'y' }],
    ['dp-table', { problem: 'edit-distance', a: 'x'.repeat(13), b: 'y' }],
    ['dp-table', { problem: 'knapsack', items: [{ weight: 1, value: 1 }], capacity: 31 }],
    ['dp-table', { problem: 'knapsack', items: [{ weight: 21, value: 1 }], capacity: 3 }],
  ])(
    '%s: a scalar one above its range is rejected (INVALID_INPUT or LIMIT_EXCEEDED)',
    async (kind, params) => {
      const e = errOf(await run(kind, params));
      expect(['INVALID_INPUT', 'LIMIT_EXCEEDED']).toContain(e.code);
    },
  );

  it(
    'the largest legal call trees render: fibonacci 9 (109 calls), hanoi 6 and merge-sort of 64 (127 calls)',
    async () => {
      for (const p of [
        { fn: 'fibonacci', n: 9 },
        { fn: 'hanoi', n: 6 },
        { fn: 'merge-sort', values: range(64) },
      ] as RecParams[]) {
        const a = await ok('recursion-tree', p, { format: 'both', maxFrames: 20 });
        expect(a.sum.calls).toBe(recRef(p).calls.length);
      }
    },
    LONG,
  );

  it('the MCP layer rejects bad maxFrames, frames, kind, name, format, theme and params', async () => {
    const out = freshOut();
    const cl = await connect(out);
    const params = { algorithm: 'bubble', values: [2, 1] };
    const cases: Record<string, unknown>[] = [
      { kind: 'sorting-frames', params, maxFrames: 0 },
      { kind: 'sorting-frames', params, maxFrames: 49 },
      { kind: 'sorting-frames', params, maxFrames: -3 },
      { kind: 'sorting-frames', params, maxFrames: 2.5 },
      { kind: 'sorting-frames', params, maxFrames: '12' },
      { kind: 'sorting-frames', params, frames: 'middle' },
      { kind: 'quicksort', params },
      { kind: 'sorting-frames', params, name: '../x' },
      { kind: 'sorting-frames', params, name: 'x'.repeat(49) },
      { kind: 'sorting-frames', params, format: 'gif' },
      { kind: 'sorting-frames', params, theme: 'neon' },
      { kind: 'sorting-frames', params: 'bubble' },
      { kind: 'sorting-frames' },
      { params },
    ];
    for (const args of cases)
      expect(
        (await callRaw(cl, 'render_algorithm_trace', args)).rejected,
        JSON.stringify(args),
      ).toBe(true);
    expect(existsSync(out) ? readdirSync(out) : []).toEqual([]);
  });
});

// ================================================================================================================
describe('hostile strings', () => {
  const ring = (ns: string[]) => ns.map((n, i) => ({ from: n, to: ns[(i + 1) % ns.length]! }));

  async function safe(kind: string, params: unknown) {
    const r = await run(kind, params, { format: 'both', maxFrames: 20 });
    expect(r.isError, JSON.stringify(r.structuredContent ?? r).slice(0, 400)).toBeFalsy();
    const f = loadFiles(r.structuredContent);
    expect(safetyProblems(f.svg!)).toEqual([]);
    expectDrawnOk(parseSvg(f.svg!));
    expect(pngSize(f.png!).width).toBeGreaterThan(0);
    return { r, f, d: parseSvg(f.svg!) };
  }

  it.each(['bfs', 'dfs'])(
    '%s: hostile vertex names are escaped and cleaned; saved JSON keeps the originals',
    async (traversal) => {
      const nodes = HOSTILE;
      const { f, d } = await safe('bfs-dfs-trace', {
        traversal,
        nodes,
        edges: ring(nodes),
        start: nodes[0],
      });
      for (const h of HOSTILE)
        expect(JSON.stringify(f.source.params)).toContain(JSON.stringify(h).slice(1, -1));
      const keys = new Set(d.items.map((i) => i.a['data-key']));
      for (const h of HOSTILE_PLAIN) expect(keys.has(h), JSON.stringify(h)).toBe(true);
      expect(f.source.frames).toHaveLength(1 + nodes.length);
    },
    LONG,
  );

  it(
    'call names, args and return values (call-stack-snapshot)',
    async () => {
      const events = [
        ...HOSTILE.map((h) => ({ op: 'call', name: h, args: h })),
        ...HOSTILE.map((h) => ({ op: 'return', value: h })),
      ];
      const { f, d } = await safe('call-stack-snapshot', { events });
      expect(f.source.frames).toHaveLength(events.length);
      const rows = new Set(d.items.map((i) => i.a['data-key']));
      for (const h of HOSTILE_PLAIN) expect(rows.has(`${h}(${h})`), JSON.stringify(h)).toBe(true);
      expect(JSON.stringify(f.source.params)).toContain(JSON.stringify(HOSTILE[0]).slice(1, -1));
    },
    LONG,
  );

  it(
    'dp strings (lcs and edit distance)',
    async () => {
      const a = HOSTILE_PLAIN[0]!.slice(0, 12);
      const b = HOSTILE_PLAIN[1]!.slice(0, 12);
      await safe('dp-table', { problem: 'lcs', a, b });
      await safe('dp-table', { problem: 'edit-distance', a: HOSTILE_PLAIN[2]!.slice(0, 12), b: a });
      for (const h of HOSTILE)
        await safe('dp-table', { problem: 'lcs', a: h.slice(0, 16), b: h.slice(0, 16) });
    },
    LONG,
  );
});

// ================================================================================================================
describe('determinism and themes', () => {
  const sample: [string, unknown][] = [
    [
      'bfs-dfs-trace',
      {
        traversal: 'dfs',
        edges: [
          { from: 'a', to: 'b' },
          { from: 'b', to: 'c' },
        ],
        start: 'a',
      },
    ],
    ['recursion-tree', { fn: 'fibonacci', n: 6, memo: true }],
    ['dp-table', { problem: 'lcs', a: 'abcde', b: 'badce' }],
    ['sorting-frames', { algorithm: 'quick', values: [5, 2, 8, 1, 9, 3] }],
    [
      'call-stack-snapshot',
      {
        events: [
          { op: 'call', name: 'f', args: '1' },
          { op: 'return', value: '2' },
        ],
      },
    ],
  ];
  const sig = async (
    cl: Client,
    kind: string,
    params: unknown,
    extra: Record<string, unknown> = {},
  ) => {
    const r = await callTool(cl, 'render_algorithm_trace', { kind, params, ...extra });
    expect(r.isError, JSON.stringify(r.structuredContent ?? r).slice(0, 300)).toBeFalsy();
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
      const a = await callTool(c, 'render_algorithm_trace', { kind, params });
      const b = await callTool(c, 'render_algorithm_trace', { kind, params });
      expect(a.structuredContent.files.map((f: any) => f.path)).toEqual(
        b.structuredContent.files.map((f: any) => f.path),
      );
    },
  );

  it('a fresh server process gives the same bytes; theme dark, maxFrames and frames mode change the file', async () => {
    const p = { algorithm: 'merge', values: [5, 2, 8, 1, 9, 3, 7, 4] };
    const a = await sig(await connect(freshOut()), 'sorting-frames', p);
    const b = await sig(await connect(freshOut()), 'sorting-frames', p);
    expect(a).toBe(b);
    const hash = (s: string) => s.match(/-([0-9a-f]{12})\./)![1];
    const dark = await sig(c, 'sorting-frames', p, { theme: 'dark' });
    expect(hash(dark)).not.toBe(hash(a));
    expect(hash(await sig(c, 'sorting-frames', p, { maxFrames: 3 }))).not.toBe(hash(a));
    expect(hash(await sig(c, 'sorting-frames', p, { maxFrames: 3, frames: 'first' }))).not.toBe(
      hash(await sig(c, 'sorting-frames', p, { maxFrames: 3 })),
    );
  });

  it('the dark theme drawing satisfies the same invariants', async () => {
    const a = await ok(
      'dp-table',
      { problem: 'edit-distance', a: 'ab', b: 'ba' },
      { ...FAST, theme: 'dark', maxFrames: 48 },
    );
    expect(a.sc.frames.total).toBe(5);
  });
});

// ================================================================================================================
describe('sandbox', () => {
  it.skipIf(!HAS_SANDBOX || !existsSync('/usr/bin/sandbox-exec'))(
    'every kind renders under macOS sandbox-exec with ALL network denied',
    async () => {
      const out = freshOut();
      const cl = await connect(out, { sandbox: true });
      const params: Record<string, unknown> = {
        'bfs-dfs-trace': {
          traversal: 'bfs',
          edges: [
            { from: 'a', to: 'b' },
            { from: 'a', to: 'c' },
          ],
          start: 'a',
        },
        'recursion-tree': { fn: 'fibonacci', n: 5 },
        'dp-table': { problem: 'lcs', a: 'abc', b: 'acb' },
        'sorting-frames': { algorithm: 'bubble', values: [3, 1, 2] },
        'call-stack-snapshot': { fn: 'factorial', n: 4 },
      };
      for (const kind of KINDS) {
        const r = await callTool(cl, 'render_algorithm_trace', { kind, params: params[kind] });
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
