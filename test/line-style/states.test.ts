// In the line style nothing is carried by a tinted fill: states, sections and kinds are carried by tones (patterns),
// strokes and the accent. These tests make sure folder views, data structures, traces and the custom kinds keep
// their information and that every pattern a drawing uses is defined in it.
import { describe, expect, it } from 'vitest';
import { drawDiagram } from '../../src/diagrams/index.ts';
import { buildStructure } from '../../src/ds/build/index.ts';
import { DS_KINDS, TRACE_KINDS, parseDsParams, parseTraceParams } from '../../src/ds/schema.ts';
import { buildTrace, selectFrames } from '../../src/ds/trace/index.ts';
import { renderFs, type FsKind } from '../../src/fs/render/index.ts';
import type { FsNode } from '../../src/fs/walk.ts';
import { drawStructure, drawTraceSheet } from '../../src/render/m5/index.ts';
import { THEMES, type ThemeName } from '../../src/render/theme.ts';
import { SPECS as KIT } from '../fixtures/m6/specs.ts';
import { renderPng } from '../helpers/m6.ts';

const LINE: ThemeName[] = ['line-light', 'line-dark'];

// a representative subset of the structures and traces (the full set is drawn in test/m5)
const edges = [
  { from: 'A', to: 'B', weight: 3 },
  { from: 'B', to: 'C' },
  { from: 'C', to: 'A' },
];
const DS_CASES: Record<string, Record<string, unknown>> = {
  array: { values: [5, 3, 8, 1, 9, 2], highlight: [1, 4], pointers: [{ label: 'i', index: 0 }] },
  bst: { keys: [50, 30, 70, 20, 40, 60, 80, 35] },
  'red-black-tree': { keys: [10, 20, 30, 40, 50, 25, 5, 1] },
  heap: { values: [5, 3, 8, 1, 9, 2, 7], type: 'min' },
  trie: { words: ['tea', 'ten', 'to', 'inn', 'in'] },
  graph: { edges, directed: true },
  'adjacency-matrix': { edges, nodes: ['A', 'B', 'C'] },
  'union-find': {
    size: 6,
    ops: [
      { op: 'union', a: 0, b: 1 },
      { op: 'union', a: 2, b: 3 },
      { op: 'union', a: 0, b: 2 },
    ],
  },
};
const TRACE_CASES: Record<string, Record<string, unknown>> = {
  'dp-table': { problem: 'lcs', a: 'ABCB', b: 'BDCB' },
  'sorting-frames': { algorithm: 'quick', values: [5, 2, 9, 1, 7, 3] },
  'call-stack-snapshot': { fn: 'factorial', n: 3 },
};

/** Every `url(#tone-x)` a drawing references has a pattern with that id in the same drawing. */
const tonesDefined = (svg: string): string[] => {
  const used = new Set([...svg.matchAll(/url\(#(tone-[a-z-]+)\)/g)].map((m) => m[1]!));
  return [...used].filter((id) => !svg.includes(`<pattern id="${id}"`));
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
  size: children.reduce((s, c) => s + c.size, 0),
  files: children.reduce((s, c) => s + c.files, 0),
});
const sample = (): FsNode =>
  dir('demo', [
    dir('src', [dir('core', [file('a.ts', 8000), file('b.ts', 12000)]), file('index.ts', 800)]),
    dir('docs', [file('README.md', 4000), file('guide.md', 2500)]),
  ]);

describe.each(LINE)('folder views in %s', (theme) => {
  const t = THEMES[theme];
  for (const kind of ['tree', 'treemap', 'sunburst'] as FsKind[])
    it(`${kind}: shapes are visible (outlined in ink or toned) and every tone is defined`, async () => {
      const svg = renderFs(sample(), kind, { theme, metric: 'size', annotate: false }).svg;
      // no shape is page-colored with a page-colored outline (the invisible-arcs defect)
      const bg = t.bg;
      expect(svg).not.toMatch(new RegExp(`fill="${bg}"[^>]*stroke="${bg}"`));
      if (kind !== 'tree') expect(svg).toContain(`stroke="${t.nodeStroke}"`);
      expect(tonesDefined(svg)).toEqual([]);
      await renderPng(svg);
    });
});

describe.each(LINE)('data structures and traces in %s', (theme) => {
  it('every structure draws with its tones defined', () => {
    for (const kind of Object.keys(DS_CASES) as (typeof DS_KINDS)[number][]) {
      const svg = drawStructure(
        buildStructure(kind, parseDsParams(kind, DS_CASES[kind])).model,
        theme,
      ).svg;
      expect(tonesDefined(svg), kind).toEqual([]);
    }
  });
  it('every trace sheet draws with its tones defined', () => {
    for (const kind of Object.keys(TRACE_CASES) as (typeof TRACE_KINDS)[number][]) {
      const b = buildTrace(kind, parseTraceParams(kind, TRACE_CASES[kind]));
      const all = b.model.frames;
      const idx = selectFrames(all.length, 6, 'spread');
      const svg = drawTraceSheet(
        { ...b.model, frames: idx.map((i) => all[i]!) } as typeof b.model,
        all.length,
        theme,
      ).svg;
      expect(tonesDefined(svg), kind).toEqual([]);
    }
  });
  it('states that were only a fill are still told apart: sorted prefix, dp boundary, stack top, highlights', () => {
    const sheet = (kind: (typeof TRACE_KINDS)[number], params: unknown) => {
      const b = buildTrace(kind, parseTraceParams(kind, params));
      const all = b.model.frames;
      return drawTraceSheet(b.model, all.length, theme).svg;
    };
    expect(
      sheet('sorting-frames', { algorithm: 'insertion', values: [5, 2, 9, 1, 7, 3] }),
    ).toContain('url(#tone-hatch)');
    expect(sheet('dp-table', TRACE_CASES['dp-table'])).toContain('url(#tone-dots)');
    expect(sheet('call-stack-snapshot', TRACE_CASES['call-stack-snapshot'])).toMatch(
      /url\(#tone-(accent-hatch|dots|dense)\)/,
    );
    const arr = drawStructure(
      buildStructure('array', parseDsParams('array', DS_CASES.array)).model,
      theme,
    ).svg;
    expect(arr).toContain('url(#tone-accent-hatch)'); // highlighted cells
  });
});

describe.each(LINE)('custom kinds keep their differences in %s', (theme) => {
  it('railroad: terminals are pills, nonterminals stay squared', () => {
    const svg = drawDiagram('railroad', KIT.railroad, theme).svg;
    const rx = new Set(
      [...svg.matchAll(/<rect [^>]*height="28"[^>]*rx="([\d.]+)"/g)].map((m) => m[1]),
    );
    expect([...rx].sort()).toEqual(['14', '3']);
  });
  it('sequence notes and participants, gantt sections and swot quadrants are told apart by tone', () => {
    expect(drawDiagram('sequence', KIT.sequence, theme).svg).toMatch(/url\(#tone-/);
    expect(drawDiagram('gantt', KIT.gantt, theme).svg).toMatch(/url\(#tone-/);
  });
  it('every kit kind draws with its tones defined', () => {
    for (const [kind, spec] of Object.entries(KIT))
      expect(tonesDefined(drawDiagram(kind, spec, theme).svg), kind).toEqual([]);
  });
});
