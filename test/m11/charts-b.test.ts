// M11 batch B: histogram, boxplot, heatmap, radar, waterfall, chart-funnel. The statistics are recomputed here
// by independent code (or by hand for the fixtures); goldens, invariants, PNG render, caps and hostile input.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { drawDiagram, validateCustomDiagram } from '../../src/diagrams/index.ts';
import { boxStats, histogramBins } from '../../src/diagrams/chart-stats.ts';
import { waterfallBars } from '../../src/diagrams/chart-flow.ts';
import { SPECS } from '../fixtures/m11/specs.ts';
import { expectGolden } from '../helpers/golden.ts';
import { checkChart } from '../helpers/m11.ts';
import { renderPng } from '../helpers/m6.ts';

const B = ['histogram', 'boxplot', 'heatmap', 'radar', 'waterfall', 'chart-funnel'];
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const titles = (svg: string): string[] =>
  [...svg.matchAll(/<title>([^<]*)<\/title>/g)].map((m) => m[1]!);

describe('M11 batch B goldens', () => {
  for (const name of B)
    for (const theme of ['light', 'dark'] as const)
      it(`${name} (${theme})`, async () => {
        const d = drawDiagram(name, SPECS[name], theme);
        checkChart(d);
        await renderPng(d.svg);
        expectGolden(`m11.${name}.${theme}.svg`, d.svg);
      });

  it('is deterministic', () => {
    for (const name of B)
      expect(drawDiagram(name, clone(SPECS[name]), 'light').svg).toBe(
        drawDiagram(name, clone(SPECS[name]), 'light').svg,
      );
  });
});

describe('histogram', () => {
  // independent counting: scan the edges instead of dividing
  const count = (values: number[], edges: number[]): number[] =>
    edges.slice(0, -1).map((lo, i) => {
      const last = i === edges.length - 2;
      return values.filter((v) => v >= lo && (last ? v <= edges[i + 1]! : v < edges[i + 1]!))
        .length;
    });

  it('bin counts match an independent count and always add up', () => {
    fc.assert(
      fc.property(
        fc.array(
          // the schema floor: nonzero values are at least 1e-9 in size
          fc
            .double({ min: -1000, max: 1000, noNaN: true })
            .filter((x) => x === 0 || Math.abs(x) >= 1e-9),
          { minLength: 1, maxLength: 300 },
        ),
        fc.integer({ min: 1, max: 40 }),
        (values, bins) => {
          const b = histogramBins(values, bins);
          expect(b.counts.reduce((a, k) => a + k, 0)).toBe(values.length);
          if (new Set(values).size > 1) expect(b.counts).toEqual(count(values, b.edges));
        },
      ),
      { numRuns: 200 },
    );
  });
  it('the fixture has the hand-counted bins (8 bins over 12..120, width 13.5)', () => {
    const b = histogramBins((SPECS.histogram as { values: number[] }).values, 8);
    expect(b.edges[0]).toBe(12);
    expect(b.edges[8]).toBe(120);
    expect(b.counts).toEqual([8, 6, 4, 1, 1, 1, 0, 1]);
    const tips = titles(drawDiagram('histogram', SPECS.histogram, 'light').svg);
    expect(tips).toContain('[12ms, 25.5ms): 8');
    expect(tips).toContain('[106.5ms, 120ms]: 1');
  });
  it('defaults to Sturges bins; identical values make one visible bin', async () => {
    expect(histogramBins(Array.from({ length: 100 }, (_, i) => i)).counts).toHaveLength(8);
    const same = histogramBins([5, 5, 5], 3);
    expect(same.counts.reduce((a, k) => a + k, 0)).toBe(3);
    const d = drawDiagram('histogram', { values: [5, 5, 5] }, 'light');
    checkChart(d);
    await renderPng(d.svg);
  });
});

describe('boxplot', () => {
  it('quartiles, whiskers and outliers match the hand computation', () => {
    const beta = boxStats([8, 9, 10, 10, 11, 12, 12, 13, 14, 15]);
    expect([beta.q1, beta.median, beta.q3]).toEqual([10, 11.5, 12.75]);
    expect([beta.whiskerLow, beta.whiskerHigh, beta.outliers.length]).toEqual([8, 15, 0]);
    const alpha = boxStats([4, 5, 5, 6, 7, 7, 8, 9, 9, 10, 11, 25]);
    expect([alpha.q1, alpha.median, alpha.q3]).toEqual([5.75, 7.5, 9.25]);
    expect([alpha.whiskerLow, alpha.whiskerHigh, alpha.outliers]).toEqual([4, 11, [25]]);
    const d = drawDiagram('boxplot', SPECS.boxplot, 'light');
    expect(titles(d.svg)).toContain(
      'Alpha: n=12, min 4min, Q1 5.75min, median 7.5min, Q3 9.25min, max 25min; whiskers 4min to 11min; 1 outliers',
    );
    expect(titles(d.svg)).toContain('Alpha outlier: 25min');
  });
  it('property: order of the statistics and every value is a whisker value or an outlier', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc
            .double({ min: -1e6, max: 1e6, noNaN: true })
            .filter((x) => x === 0 || Math.abs(x) > 1e-300), // no subnormals
          { minLength: 1, maxLength: 200 },
        ),
        (v) => {
          const s = boxStats(v);
          expect(s.min).toBeLessThanOrEqual(s.whiskerLow);
          expect(s.whiskerLow).toBeLessThanOrEqual(s.q1);
          expect(s.q1).toBeLessThanOrEqual(s.median);
          expect(s.median).toBeLessThanOrEqual(s.q3);
          expect(s.q3).toBeLessThanOrEqual(s.whiskerHigh);
          expect(s.whiskerHigh).toBeLessThanOrEqual(s.max);
          const inside = v.filter((x) => x >= s.whiskerLow && x <= s.whiskerHigh).length;
          expect(inside + s.outliers.length).toBe(v.length);
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('heatmap', () => {
  it('every cell has its value in the tooltip and the extremes get the extreme colors', () => {
    const spec = SPECS.heatmap as { rows: string[]; columns: string[]; values: number[][] };
    const svg = drawDiagram('heatmap', spec, 'light').svg;
    const tips = titles(svg);
    spec.values.forEach((row, r) =>
      row.forEach((v, c) => expect(tips).toContain(`${spec.rows[r]} / ${spec.columns[c]}: ${v}`)),
    );
    const fillOf = (tip: string) =>
      new RegExp(`<g><title>${tip}</title><rect [^>]*fill="(#[0-9a-f]{6})"`).exec(svg)?.[1];
    expect(fillOf('Wed / 15: 14')).toBe('#08306b');
    expect(fillOf('Fri / 13: 0')).toBe('#eef4fb');
  });
  it('maximum size 60 x 60 renders inside the canvas', async () => {
    const rows = Array.from({ length: 60 }, (_, i) => `Row ${i}`);
    const columns = Array.from({ length: 60 }, (_, i) => `Col ${i}`);
    const values = rows.map((_, r) => columns.map((_, c) => ((r * 31 + c * 17) % 23) - 5));
    const d = drawDiagram('heatmap', { rows, columns, values }, 'dark');
    checkChart(d);
    expect(d.drawn).toBe(3600);
    await renderPng(d.svg);
  });
  it('a single cell and a flat matrix render', async () => {
    for (const values of [
      [[3]],
      [
        [2, 2],
        [2, 2],
      ],
    ]) {
      const rows = values.map((_, i) => `r${i}`);
      const columns = values[0]!.map((_, i) => `c${i}`);
      const d = drawDiagram('heatmap', { rows, columns, values }, 'light');
      checkChart(d);
      await renderPng(d.svg);
    }
  });
});

describe('radar, waterfall, funnel numbers', () => {
  it('radar: one marker per value with its axis', () => {
    const spec = SPECS.radar as { axes: string[]; series: { name: string; values: number[] }[] };
    const d = drawDiagram('radar', spec, 'light');
    expect(d.drawn).toBe(12);
    const tips = titles(d.svg);
    for (const se of spec.series)
      se.values.forEach((v, i) => expect(tips).toContain(`${se.name} / ${spec.axes[i]}: ${v}`));
  });
  it('waterfall: running totals are summed independently and shown', () => {
    const bars = waterfallBars((SPECS.waterfall as { steps: never[] }).steps);
    expect(bars.map((b) => b.total)).toEqual([500, 290, 290, 140, 80, 105, 105]);
    expect(bars.map((b) => b.kind)).toEqual([
      'increase',
      'decrease',
      'total',
      'decrease',
      'decrease',
      'increase',
      'total',
    ]);
    const d = drawDiagram('waterfall', SPECS.waterfall, 'light');
    const tips = titles(d.svg);
    expect(tips).toContain('Cost of sales: -210k (total 290k)');
    expect(tips).toContain('Other income: +25k (total 105k)');
    expect(tips).toContain('Net profit: total 105k');
    expect(d.drawn).toBe(7);
  });
  it('funnel: conversion rates are computed from the values', () => {
    const d = drawDiagram('chart-funnel', SPECS['chart-funnel'], 'light');
    const tips = titles(d.svg);
    expect(tips).toContain('Signed up: 3400; 28.3% of first, 28.3% of previous');
    expect(tips).toContain('Activated: 1800; 15.0% of first, 52.9% of previous');
    expect(tips).toContain('Paid: 420; 3.5% of first, 23.3% of previous');
    // bar widths are proportional to the values
    const w = [...d.svg.matchAll(/<rect x="[-\d.]+" y="[-\d.]+" width="([\d.]+)"/g)].map((m) =>
      Number(m[1]),
    );
    const first = w[0]!;
    expect(w[1]! / first).toBeCloseTo(3400 / 12000, 2);
    expect(w[3]! / first).toBeCloseTo(420 / 12000, 2);
  });
  it('funnel with a zero first stage shows n/a, never NaN', async () => {
    const d = drawDiagram(
      'chart-funnel',
      {
        stages: [
          { label: 'a', value: 0 },
          { label: 'b', value: 0 },
        ],
      },
      'light',
    );
    expect(d.texts.some((t) => t.text.includes('n/a'))).toBe(true);
    checkChart(d);
    await renderPng(d.svg);
  });
});

describe('validation', () => {
  const issue = (kind: string, spec: unknown) => {
    const v = validateCustomDiagram(kind, spec);
    expect(v.valid).toBe(false);
    return v.valid ? undefined : v.issues[0]!;
  };
  const valid = (kind: string, spec: unknown) => validateCustomDiagram(kind, spec).valid;

  it('histogram and boxplot caps', () => {
    expect(valid('histogram', { values: Array.from({ length: 5000 }, (_, i) => i) })).toBe(true);
    expect(valid('histogram', { values: Array.from({ length: 5001 }, (_, i) => i) })).toBe(false);
    expect(valid('histogram', { values: [1], bins: 101 })).toBe(false);
    expect(valid('histogram', { values: [1], bins: 0 })).toBe(false);
    expect(valid('histogram', { values: [] })).toBe(false);
    const g = (k: number) => Array.from({ length: k }, (_, i) => ({ name: `g${i}`, values: [1] }));
    expect(valid('boxplot', { groups: g(12) })).toBe(true);
    expect(valid('boxplot', { groups: g(13) })).toBe(false);
    expect(
      valid('boxplot', { groups: [{ name: 'a', values: Array.from({ length: 2001 }, () => 1) }] }),
    ).toBe(false);
    expect(
      issue('boxplot', {
        groups: [
          { name: 'a', values: [1] },
          { name: 'a', values: [2] },
        ],
      })?.path,
    ).toBe('groups[1].name');
  });
  it('heatmap shape is checked at the exact path', () => {
    const s = clone(SPECS.heatmap) as { values: number[][] };
    s.values[2]!.pop();
    expect(issue('heatmap', s)?.path).toBe('values[2]');
    s.values.pop();
    expect(issue('heatmap', s)?.path).toBe('values');
    const big = Array.from({ length: 61 }, (_, i) => `r${i}`);
    expect(valid('heatmap', { rows: big, columns: ['a'], values: big.map(() => [1]) })).toBe(false);
  });
  it('radar needs 3 to 12 axes, equal lengths, non-negative values', () => {
    expect(valid('radar', { axes: ['a', 'b'], series: [{ name: 's', values: [1, 2] }] })).toBe(
      false,
    );
    expect(
      issue('radar', { axes: ['a', 'b', 'c'], series: [{ name: 's', values: [1, 2] }] })?.path,
    ).toBe('series[0].values');
    expect(
      valid('radar', { axes: ['a', 'b', 'c'], series: [{ name: 's', values: [1, -2, 3] }] }),
    ).toBe(false);
    expect(
      valid('radar', { axes: ['a', 'b', 'c'], series: [{ name: 's', values: [0, 0, 0] }] }),
    ).toBe(true);
  });
  it('waterfall steps need exactly one of value and total', () => {
    expect(issue('waterfall', { steps: [{ label: 'a' }] })?.path).toBe('steps[0].value');
    expect(issue('waterfall', { steps: [{ label: 'a', value: 1, total: true }] })?.path).toBe(
      'steps[0].value',
    );
    expect(
      valid('waterfall', {
        steps: Array.from({ length: 41 }, (_, i) => ({ label: `s${i}`, value: 1 })),
      }),
    ).toBe(false);
    expect(valid('waterfall', { steps: [{ label: 'a', total: true }] })).toBe(true);
  });
  it('funnel caps and negative values', () => {
    expect(valid('chart-funnel', { stages: [{ label: 'a', value: -1 }] })).toBe(false);
    expect(
      valid('chart-funnel', {
        stages: Array.from({ length: 13 }, (_, i) => ({ label: `s${i}`, value: 1 })),
      }),
    ).toBe(false);
    expect(valid('chart-funnel', { stages: [{ label: 'a', value: 1, extra: 1 }] })).toBe(false);
  });
  it('hostile characters are rejected in every label', () => {
    const bad = `x${String.fromCodePoint(0x200b)}y`;
    expect(valid('chart-funnel', { stages: [{ label: bad, value: 1 }] })).toBe(false);
    expect(valid('heatmap', { rows: [bad], columns: ['a'], values: [[1]] })).toBe(false);
    expect(
      valid('radar', { axes: [bad, 'b', 'c'], series: [{ name: 's', values: [1, 1, 1] }] }),
    ).toBe(false);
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
  it('markup in labels is escaped', async () => {
    const lab = '<b>"x"</b> & \'y\'';
    await run('radar', {
      title: lab,
      axes: [lab, 'b', 'c'],
      series: [{ name: lab, values: [1, 2, 3] }],
    });
    await run('waterfall', {
      title: lab,
      steps: [
        { label: lab, value: 3 },
        { label: 'end', total: true },
      ],
    });
    await run('chart-funnel', { title: lab, stages: [{ label: lab, value: 3 }] });
    await run('boxplot', { title: lab, groups: [{ name: lab, values: [1, 2, 3] }] });
    expect(
      drawDiagram('heatmap', { rows: [lab], columns: [lab], values: [[1]] }, 'light').svg,
    ).not.toContain('<b>');
  });
  it('extreme magnitudes, negatives and single values', async () => {
    await run('histogram', { values: [-1e15, 1e15] });
    await run('histogram', { values: [1e-9, 2e-9, 3e-9], bins: 3 });
    await run('boxplot', {
      groups: [
        { name: 'a', values: [7] },
        { name: 'b', values: [-1e15, 1e15, 0] },
      ],
    });
    await run('waterfall', {
      steps: [
        { label: 'a', value: -5 },
        { label: 'b', value: -5 },
        { label: 'sum', total: true },
      ],
    });
    await run('waterfall', { steps: [{ label: 'sum', total: true }] });
    await run('radar', { axes: ['a', 'b', 'c'], series: [{ name: 's', values: [0, 0, 0] }] });
    await run('radar', { axes: ['a', 'b', 'c'], series: [{ name: 's', values: [1e15, 1, 1e-9] }] });
    await run('chart-funnel', {
      stages: [
        { label: 'up', value: 1 },
        { label: 'more', value: 5 },
      ],
    });
  });
  it('maximum sizes', async () => {
    const values = Array.from({ length: 5000 }, (_, i) => Math.sin(i) * 100 + (i % 7));
    await run('histogram', { values, bins: 100 });
    const groups = Array.from({ length: 12 }, (_, g) => ({
      name: `Group ${g} with a longer name`,
      values: Array.from({ length: 1600 }, (_, i) => Math.cos(i * (g + 1)) * 50 + g),
    }));
    await run('boxplot', { groups });
    const axes = Array.from({ length: 12 }, (_, i) => `Dimension number ${i}`);
    await run('radar', {
      axes,
      series: Array.from({ length: 6 }, (_, k) => ({
        name: `S${k}`,
        values: axes.map((_, i) => (i * 3 + k) % 11),
      })),
    });
    const steps = Array.from({ length: 40 }, (_, i) =>
      i % 9 === 8
        ? { label: `Subtotal ${i}`, total: true }
        : { label: `Step ${i}`, value: (i % 5) * 7 - 12 },
    );
    await run('waterfall', { steps });
    await run('chart-funnel', {
      stages: Array.from({ length: 12 }, (_, i) => ({
        label: `Stage ${i} of the funnel`,
        value: 1000 - i * 70,
      })),
    });
  });
});
