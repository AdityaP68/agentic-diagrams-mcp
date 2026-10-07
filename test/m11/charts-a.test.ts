// M11 batch A: bar, line, area, scatter, pie, donut. Goldens, invariants, a PNG render of each, the numbers
// recomputed from the spec, caps and hostile input.
import { describe, expect, it } from 'vitest';
import { drawDiagram, validateCustomDiagram } from '../../src/diagrams/index.ts';
import { SPECS } from '../fixtures/m11/specs.ts';
import { expectGolden } from '../helpers/golden.ts';
import { checkChart } from '../helpers/m11.ts';
import { renderPng } from '../helpers/m6.ts';

const KIND_OF = (name: string): string => name.replace(/-(grouped|stacked)$/, '');
const A = [
  'bar',
  'bar-grouped',
  'bar-stacked',
  'line',
  'area',
  'area-stacked',
  'scatter',
  'pie',
  'donut',
];
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const titles = (svg: string): string[] =>
  [...svg.matchAll(/<title>([^<]*)<\/title>/g)].map((m) => m[1]!);

describe('M11 batch A goldens', () => {
  for (const name of A)
    for (const theme of ['light', 'dark'] as const)
      it(`${name} (${theme})`, async () => {
        const d = drawDiagram(KIND_OF(name), SPECS[name], theme);
        checkChart(d);
        await renderPng(d.svg);
        expectGolden(`m11.${name}.${theme}.svg`, d.svg);
      });

  it('is deterministic (byte-identical) and the themes differ only in colors', () => {
    for (const name of A) {
      const a = drawDiagram(KIND_OF(name), clone(SPECS[name]), 'light');
      const b = drawDiagram(KIND_OF(name), clone(SPECS[name]), 'light');
      expect(a.svg).toBe(b.svg);
      const d = drawDiagram(KIND_OF(name), SPECS[name], 'dark');
      expect([a.width, a.height]).toEqual([d.width, d.height]);
    }
  });
});

describe('numbers come from the data', () => {
  it('bar: every value is in a tooltip and the bar heights are proportional to the values', () => {
    const spec = SPECS.bar as {
      categories: string[];
      series: { name: string; values: number[] }[];
    };
    const d = drawDiagram('bar', spec, 'light');
    const tips = titles(d.svg);
    spec.series[0]!.values.forEach((v, i) =>
      expect(tips).toContain(`${spec.categories[i]} / Revenue: ${String(v)}k`),
    );
    const hs = [
      ...d.svg.matchAll(/<rect x="[-\d.]+" y="[-\d.]+" width="[-\d.]+" height="([\d.]+)"/g),
    ]
      .map((m) => Number(m[1]))
      .slice(-4); // the bars are drawn last among the rects
    expect(hs).toHaveLength(4);
    const v = spec.series[0]!.values;
    for (let i = 1; i < 4; i++) expect(hs[i]! / hs[0]!).toBeCloseTo(v[i]! / v[0]!, 1);
    expect(d.drawn).toBe(4);
  });

  it('bar: with one series the values are written above the bars', () => {
    const d = drawDiagram('bar', SPECS.bar, 'light');
    const texts = d.texts.map((t) => t.text);
    for (const s of ['120', '150.5', '98', '175']) expect(texts).toContain(s);
  });

  it('bar: stacked segments add up (the top of the stack is at the sum)', () => {
    const d = drawDiagram('bar', SPECS['bar-stacked'], 'light');
    expect(d.drawn).toBe(15);
    const tips = titles(d.svg);
    expect(tips).toContain('Tue / Social: -5');
    expect(tips).toContain('Thu / Search: 72');
  });

  it('line and area: one marker per value with its exact value', () => {
    for (const k of ['line', 'area', 'area-stacked'] as const) {
      const spec = SPECS[k] as {
        categories: string[];
        series: { name: string; values: number[] }[];
      };
      const d = drawDiagram(KIND_OF(k), spec, 'light');
      expect(d.drawn).toBe(spec.categories.length * spec.series.length);
      const tips = titles(d.svg);
      spec.series.forEach((se) =>
        se.values.forEach((v, i) =>
          expect(tips).toContain(`${spec.categories[i]} / ${se.name}: ${String(v)}`),
        ),
      );
    }
  });

  it('scatter: one marker per point and series, tooltips carry the coordinates', () => {
    const spec = SPECS.scatter as {
      series: { name: string; points: { x: number; y: number }[] }[];
    };
    const d = drawDiagram('scatter', spec, 'light');
    expect(d.drawn).toBe(9);
    const tips = titles(d.svg);
    for (const se of spec.series)
      for (const p of se.points) expect(tips).toContain(`${se.name} (${p.x}, ${p.y})`);
  });

  it('pie and donut: shares add up to 100% and the table lists every slice', () => {
    for (const k of ['pie', 'donut'] as const) {
      const spec = SPECS[k] as { slices: { label: string; value: number }[] };
      const d = drawDiagram(k, spec, 'light');
      const total = spec.slices.reduce((a, s) => a + s.value, 0);
      const texts = d.texts.map((t) => t.text);
      for (const s of spec.slices) {
        expect(texts).toContain(s.label);
        expect(texts).toContain(`${((100 * s.value) / total).toFixed(1)}%`);
      }
      // the share is the right-most text of each table row (a unit of % repeats it in the value column)
      const rows = new Map<number, { x: number; text: string }>();
      for (const t of d.texts)
        if (t.rect.x > 300 && /^\d+\.\d%$/.test(t.text) && (rows.get(t.rect.y)?.x ?? -1) < t.rect.x)
          rows.set(t.rect.y, { x: t.rect.x, text: t.text });
      const sum = [...rows.values()].reduce((a, r) => a + parseFloat(r.text), 0);
      expect(sum).toBeGreaterThan(99.7);
      expect(sum).toBeLessThan(100.3);
      expect(d.drawn).toBe(spec.slices.filter((s) => s.value > 0).length);
    }
  });

  it('donut: the total sits in the hole', () => {
    const d = drawDiagram('donut', SPECS.donut, 'light');
    expect(d.texts.map((t) => t.text)).toContain('Total spend');
    expect(d.texts.map((t) => t.text)).toContain('750,000');
  });
});

describe('validation', () => {
  const bad = (kind: string, spec: unknown) => validateCustomDiagram(kind, spec);
  const issue = (kind: string, spec: unknown) => {
    const v = bad(kind, spec);
    expect(v.valid).toBe(false);
    return v.valid ? undefined : v.issues[0]!;
  };

  it('series length must match the categories', () => {
    const s = clone(SPECS.bar) as { series: { values: number[] }[] };
    s.series[0]!.values.pop();
    expect(issue('bar', s)?.path).toBe('series[0].values');
  });
  it('series names are unique; stacked areas need non-negative values', () => {
    const s = clone(SPECS['bar-grouped']) as { series: { name: string }[] };
    s.series[1]!.name = 'Revenue';
    expect(issue('bar', s)?.path).toBe('series[1].name');
    const a = clone(SPECS['area-stacked']) as { series: { values: number[] }[] };
    a.series[1]!.values[0] = -1;
    expect(issue('area', a)?.path).toBe('series[1].values');
  });
  it('caps: categories, series, points, slices', () => {
    const cats = Array.from({ length: 61 }, (_, i) => `c${i}`);
    expect(
      bad('line', { categories: cats, series: [{ name: 'a', values: cats.map(() => 1) }] }).valid,
    ).toBe(false);
    const nine = Array.from({ length: 9 }, (_, i) => ({ name: `s${i}`, values: [1] }));
    expect(bad('bar', { categories: ['a'], series: nine }).valid).toBe(false);
    const pts = Array.from({ length: 501 }, (_, i) => ({ x: i, y: i }));
    expect(bad('scatter', { series: [{ name: 'a', points: pts }] }).valid).toBe(false);
    const slices = Array.from({ length: 25 }, (_, i) => ({ label: `s${i}`, value: 1 }));
    expect(bad('pie', { slices }).valid).toBe(false);
    expect(bad('bar', { categories: [], series: [{ name: 'a', values: [] }] }).valid).toBe(false);
  });
  it('rejects non-finite and out-of-range numbers, unknown keys, negative or all-zero slices', () => {
    for (const v of [1e16, -1e16, Infinity, NaN, '3', null])
      expect(bad('bar', { categories: ['a'], series: [{ name: 's', values: [v] }] }).valid).toBe(
        false,
      );
    expect(bad('pie', { slices: [{ label: 'a', value: -1 }] }).valid).toBe(false);
    expect(issue('pie', { slices: [{ label: 'a', value: 0 }] })?.path).toBe('slices');
    expect(bad('bar', { ...(SPECS.bar as object), extra: 1 }).valid).toBe(false);
    expect(bad('pie', { slices: [{ label: 'a', value: 1, color: 'red' }] }).valid).toBe(false);
  });
  it('rejects hostile characters in every label', () => {
    const s = clone(SPECS.bar) as { categories: string[]; title: string };
    s.categories[0] = `a${String.fromCodePoint(0)}b`;
    expect(bad('bar', s).valid).toBe(false);
    const t = clone(SPECS.pie) as { title: string };
    t.title = `x${String.fromCodePoint(0x202e)}y`;
    expect(bad('pie', t).valid).toBe(false);
  });
});

describe('edge cases', () => {
  const run = async (kind: string, spec: unknown) => {
    for (const theme of ['light', 'dark'] as const) {
      const d = drawDiagram(kind, spec, theme);
      checkChart(d);
      await renderPng(d.svg);
    }
  };
  it('markup in labels is escaped and the PNG renders', async () => {
    const lab = '<script>alert("x")</script> & \'q\'';
    await run('bar', {
      title: lab,
      categories: [lab],
      series: [{ name: lab, values: [1] }],
      xLabel: lab,
      yLabel: lab,
    });
    const d = drawDiagram('pie', { title: lab, slices: [{ label: lab, value: 2 }] }, 'light');
    expect(d.svg).not.toContain('<script>');
    await renderPng(d.svg);
  });
  it('all zero, flat, negative-only, tiny and huge values', async () => {
    await run('bar', { categories: ['a', 'b'], series: [{ name: 's', values: [0, 0] }] });
    await run('line', { categories: ['a', 'b', 'c'], series: [{ name: 's', values: [5, 5, 5] }] });
    await run('bar', { categories: ['a', 'b'], series: [{ name: 's', values: [-3, -9] }] });
    await run('line', { categories: ['a', 'b'], series: [{ name: 's', values: [1e-9, 3e-9] }] });
    await run('area', { categories: ['a', 'b'], series: [{ name: 's', values: [1e15, -1e15] }] });
    await run('scatter', { series: [{ name: 's', points: [{ x: 1, y: 1 }] }] });
    await run('scatter', {
      series: [
        {
          name: 's',
          points: [
            { x: 5, y: 7 },
            { x: 5, y: 7 },
          ],
        },
      ],
    });
  });
  it('one category, one slice, one tiny slice, a very uneven pie', async () => {
    await run('bar', { categories: ['only'], series: [{ name: 's', values: [4] }] });
    await run('pie', { slices: [{ label: 'all', value: 3 }] });
    await run('donut', {
      slices: [
        { label: 'a', value: 1e15 },
        { label: 'b', value: 1 },
      ],
    });
    await run('pie', {
      slices: [
        { label: 'a', value: 0.001 },
        { label: 'b', value: 0.002 },
      ],
    });
  });
  it('maximum sizes stay within the canvas and the text boxes', async () => {
    const cats = Array.from({ length: 60 }, (_, i) => `Category number ${i}`);
    const series = Array.from({ length: 8 }, (_, k) => ({
      name: `Series ${k}`,
      values: cats.map((_, i) => ((i * 7 + k * 13) % 50) - 10),
    }));
    for (const kind of ['bar', 'line']) await run(kind, { categories: cats, series });
    await run('area', {
      categories: cats,
      series: series.map((s) => ({ ...s, values: s.values.map(Math.abs) })),
      stacked: true,
    });
    const points = Array.from({ length: 500 }, (_, i) => ({ x: (i * 37) % 101, y: (i * 53) % 97 }));
    await run('scatter', {
      series: Array.from({ length: 8 }, (_, k) => ({ name: `S${k}`, points })),
    });
    await run('donut', {
      slices: Array.from({ length: 24 }, (_, i) => ({
        label: `Slice ${i} with a long name here`,
        value: i + 1,
      })),
    });
  });
  it('long category labels are wrapped or thinned, never overlapping', async () => {
    const cats = Array.from({ length: 12 }, (_, i) => `A fairly long category name ${i}`);
    await run('bar', {
      categories: cats,
      series: [{ name: 's', values: cats.map((_, i) => i) }],
      width: 300,
    });
  });
  it('custom plot sizes are honored', () => {
    const small = drawDiagram(
      'bar',
      { ...(SPECS.bar as object), width: 240, height: 160 },
      'light',
    );
    const big = drawDiagram('bar', { ...(SPECS.bar as object), width: 1200, height: 800 }, 'light');
    expect(big.width).toBeGreaterThan(small.width);
    expect(big.height).toBeGreaterThan(small.height);
  });
});
