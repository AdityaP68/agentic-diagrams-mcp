/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec routing-and-labels.md B5: every <marker> whose id starts with `end-crow-` is at least 14.4 x 12 (markerWidth x
// markerHeight) in graph SVGs (ELK and Graphviz) and canvas SVGs; every other marker keeps today's size (for example
// `end-open-e` 7 x 7); legend samples of crow ends scale the same way. "Today's" is read from the goldens of base 6b331ef.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { base, edit, openCanvas, type Canvas } from '../helpers/canvas.ts';
import { renderIn } from '../helpers/draw.ts';
import { markers } from '../helpers/shapes.ts';
import {
  baseExists,
  baseFile,
  crowMarkerProblems,
  ledger,
  legendScales,
  memberRowsSheet,
  otherMarkerChanges,
} from '../helpers/routing-and-labels.ts';
import { endsSheet } from '../helpers/shapes.ts';

let cv: Canvas;
beforeAll(async () => {
  cv = await openCanvas();
}, 60_000);
afterAll(async () => cv?.close());

const ENGINES = ['elk', 'graphviz'] as const;
const crowIds = (svg: string): string[] =>
  markers(svg)
    .map((m) => m.id)
    .filter((id) => id.startsWith('end-crow-'));

describe('B5: crow markers are at least 14.4 x 12', () => {
  for (const engine of ENGINES) {
    it(`ends-sheet on ${engine}: every end-crow-* marker (all four crow ends, tail and head) is big enough`, async () => {
      const d = await renderIn(endsSheet(), { engine, format: 'svg' });
      expect(crowIds(d.svg).length, 'the sheet draws crow ends').toBeGreaterThanOrEqual(4);
      expect(crowMarkerProblems(d.svg)).toEqual([]);
    });

    it(`member-rows-sheet on ${engine}: every end-crow-* marker is big enough`, async () => {
      const d = await renderIn(memberRowsSheet(), { engine, format: 'svg' });
      expect(crowIds(d.svg).length).toBeGreaterThanOrEqual(2);
      expect(crowMarkerProblems(d.svg)).toEqual([]);
    });
  }

  it('LEDGER on ELK: every end-crow-* marker is big enough', async () => {
    const d = await renderIn(ledger(), { engine: 'elk', format: 'svg' });
    expect(crowIds(d.svg).length).toBeGreaterThanOrEqual(2);
    expect(crowMarkerProblems(d.svg)).toEqual([]);
  }, 120_000);

  it('the check itself: today’s 8.4 x 7 crow marker is found, a 14.4 x 12 one is not', () => {
    const m = (w: string, h: string) =>
      `<marker id="end-crow-one-e" viewBox="0 0 12 10" markerWidth="${w}" markerHeight="${h}"><path d="M0 0"/></marker>`;
    expect(crowMarkerProblems(m('8.4', '7')).length).toBe(1);
    expect(crowMarkerProblems(m('14.4', '12'))).toEqual([]);
    expect(crowMarkerProblems(m('14.4', '7')).length).toBe(1);
  });

  it('canvas SVG (C2): crow glyphs are scaled to at least 1.2 x the stroke width, 12/7 of 6b331ef; other glyphs and arrowheads keep their size', async () => {
    // canvas ends are inline glyphs (<g transform="translate(..) scale(s)">), not markers. On 6b331ef, measured from the
    // same spec: stroke width 1.8 gives s = 1.26 (0.7 x the stroke width) for every glyph.
    const STROKE = 1.8;
    const S_BEFORE = 1.26;
    const spec = edit(base(), (s) => {
      s.edges[0].head = 'crow-many'; // the canvas End list has no crow-one-many or crow-zero-one: crow-one, crow-many, crow-zero-many
      s.edges[1].tail = 'crow-zero-many';
      s.edges[2].head = 'diamond';
    });
    const d = await cv.drawn(spec, { format: 'svg' });
    // one chunk per edge: from its polyline up to the next one
    const chunks = d.svg.split('<polyline ').slice(1);
    const glyphScales = (c: string): number[] =>
      [...c.matchAll(/<g transform="translate\([^)]*\) scale\(([\d.]+)\)">/g)].map((m) =>
        Number(m[1]),
      );
    const strokeOf = (c: string): number => Number(/stroke-width="([\d.]+)"/.exec(c)![1]);
    for (const k of [0, 1]) {
      const scales = glyphScales(chunks[k]!);
      expect(scales.length, `edge ${k} has a crow glyph`).toBeGreaterThanOrEqual(1);
      for (const sc of scales) {
        expect(sc, `edge ${k}`).toBeGreaterThanOrEqual(1.2 * strokeOf(chunks[k]!) - 1e-9);
        expect(sc, `edge ${k} is 12/7 of 6b331ef`).toBeCloseTo(
          (12 / 7) * S_BEFORE * (strokeOf(chunks[k]!) / STROKE),
          2,
        );
      }
    }
    const diamond = glyphScales(chunks[2]!);
    expect(diamond.length).toBeGreaterThanOrEqual(1);
    for (const sc of diamond)
      expect(sc, 'non-crow glyph keeps 6b331ef scale').toBeCloseTo(
        S_BEFORE * (strokeOf(chunks[2]!) / STROKE),
        5,
      );
    // the default arrowhead (a polygon, not a glyph) is still 10 px long and 10 px wide
    const poly = /<polygon[^>]*points="([^"]+)"/.exec(chunks[1]!)?.[1];
    expect(poly, 'edge 1 keeps its default arrowhead').toBeDefined();
    const pts = poly!.split(' ').map((p) => p.split(',').map(Number) as [number, number]);
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    expect([Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)].sort()).toEqual(
      [10, 10].sort(),
    );
  });
});

describe('B5: every other marker keeps today’s size (read from the goldens of 6b331ef)', () => {
  const GOLDENS: [string, () => any, (typeof ENGINES)[number]][] = [
    ['test/golden/ends-sheet.elk.classic-light.svg', endsSheet, 'elk'],
    ['test/golden/ends-sheet.graphviz.classic-light.svg', endsSheet, 'graphviz'],
    ['test/golden/member-rows-sheet.elk.classic-light.svg', memberRowsSheet, 'elk'],
  ];
  for (const [file, make, engine] of GOLDENS)
    it(`${file.split('/').pop()}`, async (ctx) => {
      if (!baseExists()) return ctx.skip();
      const golden = baseFile(file);
      expect(golden, `${file} exists at the base commit`).toBeDefined();
      const d = await renderIn(make(), { engine, format: 'svg' });
      const { changed, compared } = otherMarkerChanges(d.svg, golden!);
      expect(changed).toEqual([]);
      expect(compared, 'markers compared').toBeGreaterThan(0);
    });

  it('end-open-e stays 7 x 7 and the diamond, triangle and circle ends stay as they are', async () => {
    const d = await renderIn(endsSheet(), { engine: 'elk', format: 'svg' });
    const by = new Map(markers(d.svg).map((m) => [m.id, m] as const));
    expect([
      by.get('end-open-e')?.attrs.markerWidth,
      by.get('end-open-e')?.attrs.markerHeight,
    ]).toEqual(['7', '7']);
    expect([
      by.get('end-circle-e')?.attrs.markerWidth,
      by.get('end-circle-e')?.attrs.markerHeight,
    ]).toEqual(['7', '7']);
    expect([
      by.get('end-diamond-e')?.attrs.markerWidth,
      by.get('end-diamond-e')?.attrs.markerHeight,
    ]).toEqual(['8.4', '7']);
    expect([by.get('arrow-e')?.attrs.markerWidth, by.get('arrow-e')?.attrs.markerHeight]).toEqual([
      '7',
      '7',
    ]);
  });
});

describe('B5: legend samples of crow ends scale the same way', () => {
  it('ends-sheet legend: crow samples are 12 / 7 times today’s scale (0.84 becomes 1.44); other end samples keep today’s scale', async (ctx) => {
    if (!baseExists()) return ctx.skip();
    const golden = baseFile('test/golden/ends-sheet.elk.classic-light.svg');
    expect(golden).toBeDefined();
    const before = legendScales(golden!);
    const d = await renderIn(endsSheet(), { engine: 'elk', format: 'svg' });
    const now = legendScales(d.svg);
    const crow = [...before.keys()].filter((k) => k.startsWith('end:crow-'));
    expect(crow.length, 'crow legend entries in the base golden').toBeGreaterThanOrEqual(3);
    for (const k of crow) {
      expect(now.get(k), k).toBeDefined();
      expect(
        now.get(k)! / before.get(k)!,
        `${k}: ${before.get(k)} became ${now.get(k)}`,
      ).toBeCloseTo(12 / 7, 1);
    }
    for (const [k, v] of before) if (!k.startsWith('end:crow-')) expect(now.get(k), k).toBe(v);
  });
});
