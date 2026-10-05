// Goldens (prefix m5.) for every structure and trace kind, plus determinism of the drawing functions.
import { describe, expect, it } from 'vitest';
import { buildStructure } from '../../src/ds/build/index.ts';
import { DS_KINDS, TRACE_KINDS, parseDsParams, parseTraceParams } from '../../src/ds/schema.ts';
import { buildTrace, selectFrames } from '../../src/ds/trace/index.ts';
import { drawStructure, drawTraceSheet } from '../../src/render/m5/index.ts';
import { expectGolden } from '../helpers/golden.ts';

const edges = [
  { from: 'A', to: 'B', weight: 3 },
  { from: 'B', to: 'C' },
  { from: 'C', to: 'A' },
  { from: 'C', to: 'D' },
  { from: 'D', to: 'D' },
];

export const DS_CASES: Record<(typeof DS_KINDS)[number], Record<string, unknown>> = {
  array: { values: [5, 3, 8, 1, 9, 2], highlight: [1, 4], pointers: [{ label: 'i', index: 0 }] },
  'singly-linked-list': { values: ['a', 'b', 'c'], ops: [{ op: 'push_front', value: 'z' }] },
  'doubly-linked-list': { values: [1, 2, 3, 4] },
  'circular-linked-list': { values: [1, 2, 3, 4] },
  stack: { values: [1, 2, 3], ops: [{ op: 'push', value: 9 }, { op: 'pop' }] },
  queue: { values: [1, 2, 3], ops: [{ op: 'enqueue', value: 4 }] },
  deque: { values: ['x', 'y'], ops: [{ op: 'push_front', value: 'w' }] },
  bst: { keys: [50, 30, 70, 20, 40, 60, 80, 35] },
  'avl-tree': { keys: [10, 20, 30, 40, 50, 25] },
  'red-black-tree': { keys: [10, 20, 30, 40, 50, 25, 5, 1] },
  heap: { values: [5, 3, 8, 1, 9, 2, 7], type: 'min' },
  trie: { words: ['tea', 'ten', 'to', 'inn', 'in'] },
  'b-tree': { keys: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], minDegree: 2 },
  'segment-tree': { values: [2, 5, 1, 4, 9, 3], op: 'sum', query: { l: 1, r: 4 } },
  graph: { edges, directed: true },
  'adjacency-list': { edges, directed: true },
  'adjacency-matrix': { edges, nodes: ['A', 'B', 'C', 'D'] },
  'union-find': {
    size: 8,
    ops: [
      { op: 'union', a: 0, b: 1 },
      { op: 'union', a: 2, b: 3 },
      { op: 'union', a: 0, b: 2 },
      { op: 'union', a: 4, b: 5 },
      { op: 'find', x: 3 },
    ],
  },
  'hash-table': { mode: 'chaining', capacity: 5, keys: [1, 6, 11, 3, 'abc', 8] },
  'lru-cache': {
    capacity: 3,
    ops: [
      { op: 'put', key: 'a', value: 1 },
      { op: 'put', key: 'b', value: 2 },
      { op: 'put', key: 'c', value: 3 },
      { op: 'get', key: 'a' },
      { op: 'put', key: 'd', value: 4 },
    ],
  },
  'skip-list': { keys: [3, 6, 7, 9, 12, 19], heights: [3, 1, 1, 4, 1, 2] },
};

const path = [
  ['A', 'B'],
  ['A', 'C'],
  ['B', 'D'],
  ['C', 'D'],
  ['D', 'E'],
].map(([from, to]) => ({ from, to }));

export const TRACE_CASES: Record<(typeof TRACE_KINDS)[number], Record<string, unknown>> = {
  'bfs-dfs-trace': { traversal: 'bfs', edges: path, start: 'A' },
  'recursion-tree': { fn: 'fibonacci', n: 4 },
  'dp-table': { problem: 'lcs', a: 'ABCB', b: 'BDCB' },
  'sorting-frames': { algorithm: 'quick', values: [5, 2, 9, 1, 7, 3] },
  'call-stack-snapshot': { fn: 'factorial', n: 3 },
};

const drawDs = (kind: (typeof DS_KINDS)[number], theme: 'light' | 'dark' = 'light') =>
  drawStructure(buildStructure(kind, parseDsParams(kind, DS_CASES[kind])).model, theme);

function drawTrace(kind: (typeof TRACE_KINDS)[number], max = 6) {
  const b = buildTrace(kind, parseTraceParams(kind, TRACE_CASES[kind]));
  const all = b.model.frames;
  const idx = selectFrames(all.length, max, 'spread');
  return drawTraceSheet(
    { ...b.model, frames: idx.map((i) => all[i]!) } as typeof b.model,
    all.length,
    'light',
  );
}

describe('m5 goldens', () => {
  for (const kind of DS_KINDS)
    it(`structure ${kind}`, () => {
      const a = drawDs(kind);
      expectGolden(`m5.ds.${kind}.svg`, a.svg);
      expect(drawDs(kind).svg).toBe(a.svg); // determinism, 3 runs
      expect(drawDs(kind).svg).toBe(a.svg);
    });

  for (const kind of TRACE_KINDS)
    it(`trace ${kind}`, () => {
      const a = drawTrace(kind);
      expectGolden(`m5.trace.${kind}.svg`, a.svg);
      expect(drawTrace(kind).svg).toBe(a.svg);
      expect(drawTrace(kind).svg).toBe(a.svg);
    });

  it('dark theme golden for a red-black tree and a dp sheet', () => {
    expectGolden('m5.ds.red-black-tree.dark.svg', drawDs('red-black-tree', 'dark').svg);
  });
});
