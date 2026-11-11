// The render cases shared by the style parity test and the token flip test: every showcase kind (charts and specs, data
// structures, traces, folder pictures) and the graphs through both engines plus one `draw` graph. A case draws one
// picture for a theme name. Fixtures are fixed data; nothing here depends on a style.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { drawDiagram } from '../../src/diagrams/index.ts';
import { buildStructure } from '../../src/ds/build/index.ts';
import { DS_KINDS, TRACE_KINDS, parseDsParams, parseTraceParams } from '../../src/ds/schema.ts';
import { buildTrace, selectFrames } from '../../src/ds/trace/index.ts';
import { renderFs } from '../../src/fs/render/index.ts';
import type { FsNode } from '../../src/fs/walk.ts';
import { GraphSchema } from '../../src/ir/schema.ts';
import { runJob } from '../../src/render/jobs.ts';
import { drawStructure, drawTraceSheet } from '../../src/render/m5/index.ts';
import type { ThemeName } from '../../src/render/theme.ts';
import { SPECS as CHARTS } from '../fixtures/m11/specs.ts';
import { SPECS as KIT } from '../fixtures/m6/specs.ts';

export interface RenderCase {
  /** The group of the case (the describe block of the parity test). */
  group: string;
  kind: string;
  engine: string;
  draw: (theme: ThemeName) => string | Promise<string>;
}

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures/graphs', name), 'utf8'));
const FLAT = fixture('flat.json');
const MODULES = fixture('modules.json');

const edges = [
  { from: 'A', to: 'B', weight: 3 },
  { from: 'B', to: 'C' },
  { from: 'C', to: 'A' },
  { from: 'C', to: 'D' },
  { from: 'D', to: 'D' },
];
const DS_CASES: Record<(typeof DS_KINDS)[number], Record<string, unknown>> = {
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
const TRACE_CASES: Record<(typeof TRACE_KINDS)[number], Record<string, unknown>> = {
  'bfs-dfs-trace': { traversal: 'bfs', edges: path, start: 'A' },
  'recursion-tree': { fn: 'fibonacci', n: 4 },
  'dp-table': { problem: 'lcs', a: 'ABCB', b: 'BDCB' },
  'sorting-frames': { algorithm: 'quick', values: [5, 2, 9, 1, 7, 3] },
  'call-stack-snapshot': { fn: 'factorial', n: 3 },
};

const file = (name: string, size: number): FsNode => ({
  name,
  kind: 'file',
  size,
  files: 1,
  lang: 'other',
});
const dir = (name: string, children: FsNode[]): FsNode => ({
  name,
  kind: 'dir',
  children,
  size: children.reduce((a, c) => a + c.size, 0),
  files: children.reduce((a, c) => a + c.files, 0),
});
const tree = dir('demo', [
  dir('src', [dir('core', [file('a.ts', 8000), file('b.ts', 12000)]), file('index.ts', 800)]),
  dir('docs', [file('README.md', 4000), file('guide.md', 2500)]),
]);

const domain = {
  version: 1,
  directed: true,
  nodes: [
    { id: 'client', label: 'Client' },
    { id: 'api', label: 'API gateway', attrs: { highlight: true } },
    { id: 'orders', label: 'Orders', group: 'domain' },
    { id: 'payments', label: 'Payments', group: 'domain' },
    { id: 'inventory', label: 'Inventory', group: 'domain' },
    { id: 'db', label: 'Database' },
    { id: 'ext', label: 'Card network (not analyzed)', unresolved: true, reason: 'external' },
  ],
  edges: [
    { source: 'client', target: 'api', label: 'HTTPS' },
    { source: 'api', target: 'orders' },
    { source: 'api', target: 'payments', label: 'charge' },
    { source: 'orders', target: 'inventory' },
    { source: 'orders', target: 'db' },
    { source: 'payments', target: 'db' },
    { source: 'payments', target: 'ext', unresolved: true, reason: 'external', label: 'authorize' },
  ],
  groups: [{ id: 'domain', label: 'Order domain' }],
  meta: {},
};
const drawGraph = {
  version: 1,
  directed: true,
  nodes: [
    { id: 'web', label: 'Web app', kind: 'service', draw: { subtitle: 'React', badge: 'UI' } },
    {
      id: 'api',
      label: 'API',
      kind: 'service',
      draw: {
        subtitle: 'Node',
        description: 'Validates and routes every request',
        emphasis: 'highlight',
      },
    },
    { id: 'cache', label: 'Cache', kind: 'store', group: 'data', draw: { emphasis: 'muted' } },
    { id: 'db', label: 'Database', kind: 'store', group: 'data' },
    {
      id: 'ext',
      label: 'Billing provider',
      kind: 'external',
      unresolved: true,
      reason: 'not analyzed',
    },
  ],
  edges: [
    { id: 'e1', source: 'web', target: 'api', kind: 'http', draw: { step: 1 } },
    { id: 'e2', source: 'api', target: 'cache', kind: 'read', draw: { style: 'dashed', step: 2 } },
    {
      id: 'e3',
      source: 'api',
      target: 'db',
      kind: 'write',
      draw: { style: 'thick', step: 3, emphasis: 'highlight' },
    },
    {
      id: 'e4',
      source: 'api',
      target: 'ext',
      kind: 'http',
      unresolved: true,
      reason: 'external',
      draw: { style: 'dotted' },
    },
  ],
  groups: [{ id: 'data', label: 'Data tier' }],
  meta: {},
  draw: {
    title: 'Checkout request path',
    takeaway: 'Every write goes through the API; the cache is read-only.',
    legend: 'auto',
    notes: [
      { text: 'The billing provider is outside this repository.', on: 'ext' },
      { text: 'Writes are synchronous.', edge: 'e3' },
    ],
  },
};

export const PARITY_CASES: RenderCase[] = [];
for (const [name, spec] of Object.entries({ ...KIT, ...CHARTS }))
  PARITY_CASES.push({
    group: 'custom kinds',
    kind: name,
    engine: '-',
    draw: (theme) =>
      drawDiagram(name.replace(/-(grouped|stacked|nested|large|small)$/, ''), spec, theme).svg,
  });
for (const kind of DS_KINDS)
  PARITY_CASES.push({
    group: 'data structures',
    kind,
    engine: '-',
    draw: (theme) =>
      drawStructure(buildStructure(kind, parseDsParams(kind, DS_CASES[kind])).model, theme).svg,
  });
for (const kind of TRACE_KINDS)
  PARITY_CASES.push({
    group: 'algorithm traces',
    kind,
    engine: '-',
    draw: (theme) => {
      const b = buildTrace(kind, parseTraceParams(kind, TRACE_CASES[kind]));
      const all = b.model.frames;
      const idx = selectFrames(all.length, 6, 'spread');
      return drawTraceSheet(
        { ...b.model, frames: idx.map((i) => all[i]!) } as typeof b.model,
        all.length,
        theme,
      ).svg;
    },
  });
for (const kind of ['treemap', 'sunburst'] as const)
  PARITY_CASES.push({
    group: 'folder pictures',
    kind: `folder-${kind}`,
    engine: '-',
    draw: (theme) => renderFs(tree, kind, { theme, metric: 'size', annotate: false }).svg,
  });
for (const [name, raw] of [
  ['graph-flat', FLAT],
  ['graph-modules', MODULES],
  ['graph-domain', domain],
  ['draw', drawGraph],
] as [string, unknown][])
  for (const engine of ['graphviz', 'elk'] as const) {
    const graph = GraphSchema.parse(raw);
    PARITY_CASES.push({
      group: 'graphs',
      kind: name,
      engine,
      draw: async (theme) => {
        const r = (await runJob({
          kind: engine,
          graph,
          opts: { theme, rankdir: 'LR' },
        } as never)) as {
          svg: string;
        };
        return r.svg;
      },
    });
  }
