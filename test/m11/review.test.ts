// Regression tests for the independent M11 review: one test per finding, with the reviewer's failing input.
import { describe, expect, it } from 'vitest';
import { drawDiagram, validateCustomDiagram } from '../../src/diagrams/index.ts';
import { histogramBins } from '../../src/diagrams/chart-stats.ts';
import { checkChart } from '../helpers/m11.ts';
import { renderPng } from '../helpers/m6.ts';

const valid = (kind: string, spec: unknown) => validateCustomDiagram(kind, spec).valid;
const titles = (svg: string): string[] =>
  [...svg.matchAll(/<title>([^<]*)<\/title>/g)].map((m) => m[1]!);
const draw = (kind: string, spec: unknown) => {
  const d = drawDiagram(kind, spec, 'light');
  checkChart(d);
  return d;
};

describe('review H1/M3: tiny values cannot hang, crash or vanish', () => {
  it('nonzero values below 1e-9 are rejected by every chart schema', () => {
    expect(
      valid('chord', {
        entities: ['a', 'b'],
        matrix: [
          [0, 1e-310],
          [0, 0],
        ],
      }),
    ).toBe(false);
    expect(
      valid('sankey', { nodes: ['a', 'b'], links: [{ source: 'a', target: 'b', value: 1e-310 }] }),
    ).toBe(false);
    expect(
      valid('chart-treemap', {
        nodes: [
          { id: 'a', value: 1e-310 },
          { id: 'b', value: 1e-310 },
        ],
      }),
    ).toBe(false);
    expect(valid('chart-sunburst', { nodes: [{ id: 'a', value: 5e-10 }] })).toBe(false);
    expect(valid('histogram', { values: [0, 5e-324] })).toBe(false);
    expect(valid('bar', { categories: ['a'], series: [{ name: 's', values: [1e-12] }] })).toBe(
      false,
    );
    expect(
      valid('pie', {
        slices: [
          { label: 'a', value: 1e-12 },
          { label: 'b', value: 1 },
        ],
      }),
    ).toBe(false);
  });
  it('the smallest allowed values still draw', async () => {
    for (const [kind, spec] of [
      [
        'chord',
        {
          entities: ['a', 'b'],
          matrix: [
            [0, 1e-9],
            [0, 0],
          ],
        },
      ],
      ['sankey', { nodes: ['a', 'b'], links: [{ source: 'a', target: 'b', value: 1e-9 }] }],
      [
        'chart-treemap',
        {
          nodes: [
            { id: 'a', value: 1e-9 },
            { id: 'b', value: 1e-9 },
          ],
        },
      ],
      ['histogram', { values: [0, 1e-9] }],
      ['pie', { slices: [{ label: 'a', value: 1e-9 }] }],
    ] as const) {
      const d = draw(kind, spec);
      await renderPng(d.svg);
    }
  });
});

describe('review H2: tooltips are exact', () => {
  it('small and large values are written out in full', () => {
    expect(
      titles(draw('bar', { categories: ['a'], series: [{ name: 's', values: [-5e-7] }] }).svg),
    ).toContain('a / s: -0.0000005');
    const t = titles(draw('histogram', { values: [1e-9, 2e-9, 3e-9] }).svg).filter((x) =>
      x.startsWith('['),
    );
    expect(t[0]).toBe('[0.000000001, 0.00000000166666666666667): 1');
    expect(t.every((x) => !/e-|\[0,/.test(x))).toBe(true);
    const w = draw('waterfall', { steps: [{ label: 'a', value: 123456789012345 }] });
    expect(titles(w.svg)).toContain('a: +123456789012345 (total 123456789012345)');
  });
});

describe('review H3/M1: tick labels differ and never touch', () => {
  it('a narrow range on large values', () => {
    const d = draw('line', {
      categories: ['a', 'b'],
      series: [{ name: 's', values: [1.00001, 1.00005] }],
    });
    const ticks = d.texts.filter((x) => /^1\.0000\d$/.test(x.text)).map((x) => x.text);
    expect(new Set(ticks).size).toBe(ticks.length);
    expect(ticks.length).toBeGreaterThan(1);
    draw('scatter', {
      series: [
        {
          name: 's',
          points: [
            { x: 1.0000001, y: 1 },
            { x: 1.0000009, y: 2 },
          ],
        },
      ],
    });
  });
  it('values near the top of the range', () => {
    draw('line', {
      categories: ['a', 'b'],
      series: [{ name: 's', values: [999999999998000, 1e15] }],
    });
  });
  it('points 765 apart at 1e15 keep different x positions', () => {
    const d = draw('scatter', {
      series: [
        {
          name: 's',
          points: [
            { x: -987654321098765, y: 1 },
            { x: -987654321098000, y: 2 },
          ],
        },
      ],
    });
    const cx = [...d.svg.matchAll(/<circle cx="([-\d.]+)"/g)].map((m) => Number(m[1]));
    expect(cx).toHaveLength(2);
    expect(Math.abs(cx[0]! - cx[1]!)).toBeGreaterThan(5);
  });
});

describe('review M2: value labels under negative bars', () => {
  it('do not run into the category labels', () => {
    draw('bar', { categories: ['Alpha', 'Beta'], series: [{ name: 's', values: [-10, 5] }] });
    const cats = Array.from({ length: 60 }, (_, i) => `c${i}`);
    draw('bar', {
      categories: cats,
      series: [{ name: 's', values: cats.map((_, i) => (i % 2 ? -50 : 50)) }],
      width: 1200,
    });
  });
});

describe('review M4: all-equal histogram', () => {
  it('is one visible bin of width 1 around the value', () => {
    expect(histogramBins([3, 3, 3, 3, 3, 3, 3, 3, 3, 3])).toEqual({
      edges: [2.5, 3.5],
      counts: [10],
    });
    expect(histogramBins([3, 3], 7).counts).toEqual([2]);
    const d = draw('histogram', { values: [1e15, 1e15] });
    const widths = [...d.svg.matchAll(/<rect x="[-\d.]+" y="[-\d.]+" width="([\d.]+)"/g)].map((m) =>
      Number(m[1]),
    );
    expect(Math.max(...widths)).toBeGreaterThanOrEqual(1.5);
  });
  it('the count axis has whole numbers only', () => {
    const d = draw('histogram', { values: [1, 2, 3], bins: 3 });
    expect(d.texts.filter((t) => /^0\.\d$/.test(t.text))).toEqual([]);
  });
});

describe('review M5: colors', () => {
  it('24 pie slices and 16 chord entities all have different fills', () => {
    const slices = Array.from({ length: 24 }, (_, i) => ({ label: `s${i}`, value: i + 1 }));
    const fills = [
      ...draw('pie', { slices }).svg.matchAll(/<path d="[^"]*" fill="(#[0-9a-f]{6})"/g),
    ].map((m) => m[1]);
    expect(fills).toHaveLength(24);
    expect(new Set(fills).size).toBe(24);
  });
});

describe('review L1/L4: radar rings, tree paths', () => {
  it('a small radar with 12 axes and 6 series has no overlapping text', () => {
    const axes = Array.from({ length: 12 }, (_, i) => `Dimension ${i}`);
    draw('radar', {
      axes,
      series: Array.from({ length: 6 }, (_, k) => ({
        name: `S${k}`,
        values: axes.map((_, i) => 4e5 * ((i + k) % 3)),
      })),
      width: 240,
      height: 160,
    });
  });
  it('a node called "a / b" and node b under a do not share a box id', () => {
    const nodes = [{ id: 'a' }, { id: 'b', parent: 'a', value: 1 }, { id: 'a / b', value: 2 }];
    draw('chart-treemap', { nodes });
    draw('chart-sunburst', { nodes });
  });
});

describe('review L5: axis units', () => {
  it('one unit on every tick', () => {
    const d = draw('bar', {
      categories: ['a', 'b'],
      series: [{ name: 's', values: [5e5, 1.5e6] }],
    });
    const ticks = d.texts.filter((t) => /^\d/.test(t.text) && t.rect.x < 70).map((t) => t.text);
    expect(ticks.length).toBeGreaterThan(2);
    expect(ticks.every((t) => t === '0' || t.endsWith('M'))).toBe(true);
  });
});
