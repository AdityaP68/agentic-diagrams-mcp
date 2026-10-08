// Goldens of the line style (both variants) for a representative set: graph through ELK and through Graphviz, a
// sequence diagram, a chart, a data structure and a folder tree. Names start with `line-style.`.
import { describe, expect, it } from 'vitest';
import { buildStructure } from '../../src/ds/build/index.ts';
import { parseDsParams, parseTraceParams } from '../../src/ds/schema.ts';
import { buildTrace } from '../../src/ds/trace/index.ts';
import { renderFs } from '../../src/fs/render/index.ts';
import type { FsNode } from '../../src/fs/walk.ts';
import { GraphSchema } from '../../src/ir/schema.ts';
import { drawStructure, drawTraceSheet } from '../../src/render/m5/index.ts';
import { drawDiagram } from '../../src/diagrams/index.ts';
import { runJob } from '../../src/render/jobs.ts';
import type { ThemeName } from '../../src/render/theme.ts';
import { SPECS as CHARTS } from '../fixtures/m11/specs.ts';
import { SPECS as KIT } from '../fixtures/m6/specs.ts';
import { expectGolden } from '../helpers/golden.ts';
import { renderPng } from '../helpers/m6.ts';

const graph = GraphSchema.parse({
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
});

const variants: ThemeName[] = ['line-light', 'line-dark'];

describe('line style goldens', () => {
  for (const theme of variants) {
    for (const kind of ['elk', 'graphviz'] as const)
      it(`graph through ${kind} (${theme})`, async () => {
        const r = (await runJob({ kind, graph, opts: { theme, rankdir: 'LR' } } as never)) as {
          svg: string;
        };
        await renderPng(r.svg);
        expectGolden(`line-style.graph.${kind}.${theme}.svg`, r.svg);
      });
    const kit: [string, string, unknown][] = [
      ['sequence', 'sequence', KIT.sequence],
      ['swot', 'swot', KIT.swot],
      ['bar-grouped', 'bar', CHARTS['bar-grouped']],
      ['donut', 'donut', CHARTS.donut],
    ];
    for (const [name, k, spec] of kit)
      it(`${name} (${theme})`, async () => {
        const d = drawDiagram(k, spec, theme);
        await renderPng(d.svg);
        expectGolden(`line-style.${name}.${theme}.svg`, d.svg);
      });
  }
  it('the two variants differ only in colors (same size)', () => {
    const a = drawDiagram('sequence', KIT.sequence, 'line-light');
    const b = drawDiagram('sequence', KIT.sequence, 'line-dark');
    expect([a.width, a.height]).toEqual([b.width, b.height]);
    expect(a.svg).not.toBe(b.svg);
  });
});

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

describe('line style goldens: folder views, structures and traces', () => {
  for (const theme of variants) {
    for (const kind of ['treemap', 'sunburst'] as const)
      it(`folder ${kind} (${theme})`, async () => {
        const r = renderFs(tree, kind, { theme, metric: 'size', annotate: false });
        await renderPng(r.svg);
        expectGolden(`line-style.folder-${kind}.${theme}.svg`, r.svg);
      });
    it(`binary search tree (${theme})`, async () => {
      const svg = drawStructure(
        buildStructure('bst', parseDsParams('bst', { keys: [50, 30, 70, 20, 40, 60, 80] })).model,
        theme,
      ).svg;
      await renderPng(svg);
      expectGolden(`line-style.bst.${theme}.svg`, svg);
    });
    it(`sorting frames (${theme})`, async () => {
      const b = buildTrace(
        'sorting-frames',
        parseTraceParams('sorting-frames', { algorithm: 'insertion', values: [5, 2, 9, 1, 7] }),
      );
      const svg = drawTraceSheet(b.model, b.model.frames.length, theme).svg;
      await renderPng(svg);
      expectGolden(`line-style.sorting-frames.${theme}.svg`, svg);
    });
  }
});
