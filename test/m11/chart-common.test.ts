// Unit tests of the shared chart helpers: scales, number formatting, arc paths, label placement.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Canvas } from '../../src/diagrams/common.ts';
import {
  domainScale,
  exact,
  fmt,
  linear,
  niceScale,
  onColor,
  placeLabel,
  sectorBBox,
  sectorPath,
  seriesColor,
  short,
} from '../../src/diagrams/chart-common.ts';
import { checkInvariants } from '../helpers/m6.ts';

describe('niceScale', () => {
  it('uses 1-2-5 steps and covers the data', () => {
    const s = niceScale(0, 97);
    expect(s.ticks).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceScale(3, 7).ticks[0]).toBeLessThanOrEqual(3);
    expect(niceScale(-12, 65).ticks).toContain(0);
  });
  it('handles a single value and tiny and huge ranges', () => {
    expect(niceScale(5, 5).ticks.length).toBeGreaterThan(1);
    expect(niceScale(0, 0).ticks).toContain(0);
    const small = niceScale(0.0001, 0.0009);
    expect(small.ticks.every(Number.isFinite)).toBe(true);
    const huge = niceScale(0, 9e14);
    expect(huge.ticks.every(Number.isFinite)).toBe(true);
  });
  it('property: ticks are increasing, cover the range, at most maxTicks + 1, step is 1-2-5 x 10^k', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -1e9, max: 1e9, noNaN: true }),
        fc.double({ min: 0, max: 1e9, noNaN: true }),
        fc.integer({ min: 3, max: 10 }),
        (lo, span, maxTicks) => {
          const s = niceScale(lo, lo + span, maxTicks);
          expect(s.ticks.length).toBeGreaterThanOrEqual(2);
          expect(s.ticks.length).toBeLessThanOrEqual(maxTicks + 1);
          for (let i = 1; i < s.ticks.length; i++)
            expect(s.ticks[i]!).toBeGreaterThan(s.ticks[i - 1]!);
          expect(s.min).toBeLessThanOrEqual(lo + 1e-8 * s.step);
          expect(s.max).toBeGreaterThanOrEqual(lo + span - 1e-8 * s.step);
          const m = s.step / 10 ** Math.floor(Math.log10(s.step) + 1e-9);
          expect([1, 2, 5, 10].some((k) => Math.abs(m - k) < 1e-6)).toBe(true);
        },
      ),
      { numRuns: 300 },
    );
  });
  it('is deterministic', () => {
    expect(niceScale(1.234, 98.76)).toEqual(niceScale(1.234, 98.76));
  });
  it('domainScale can include zero', () => {
    expect(domainScale([5, 9], true).min).toBe(0);
    expect(domainScale([-5, -2], true).max).toBe(0);
    expect(domainScale([105, 109], false).min).toBeGreaterThan(0);
  });
  it('linear maps the scale ends to the pixel ends', () => {
    const s = niceScale(0, 100);
    expect(linear(s, s.min, 10, 110)).toBe(10);
    expect(linear(s, s.max, 10, 110)).toBe(110);
  });
});

describe('number formatting', () => {
  it('exact keeps up to 15 significant digits and never uses an exponent or rounds to zero', () => {
    const cases: [number, string][] = [
      [0.1 + 0.2, '0.3'],
      [150.5, '150.5'],
      [-0, '0'],
      [5e-7, '0.0000005'],
      [-1e-7, '-0.0000001'],
      [1.5e-9, '0.0000000015'],
      [123456789012345, '123456789012345'],
      [1e15 - 1, '999999999999999'],
      [1e15, '1000000000000000'],
      [-1e15, '-1000000000000000'],
      [123456789.123456, '123456789.123456'],
    ];
    for (const [v, want] of cases) expect(exact(v), String(v)).toBe(want);
  });
  it('short is never rounded to zero or doubled', () => {
    expect(short(-5e-7)).toBe('-5e-7');
    expect(short(1.23e14)).toBe('123T');
    expect(short(2.5e12)).toBe('2.5T');
  });
  it('neighbouring ticks never share a label', () => {
    const cases: [number, number][] = [
      [1.00001, 1.00005],
      [1.0000001, 1.0000009],
      [999999999998000, 1e15],
      [-987654321098765, -987654321098000],
      [0, 1.5e6],
      [0, 3e12],
      [1e-9, 9e-9],
    ];
    for (const [lo, hi] of cases) {
      const s = niceScale(lo, hi);
      const labels = s.ticks.map((v) => fmt(v, s.step));
      expect(new Set(labels).size, `${lo}..${hi}: ${labels.join(' ')}`).toBe(labels.length);
      expect(new Set(s.ticks).size).toBe(s.ticks.length);
    }
  });
  it('property: tick labels are distinct over the whole allowed range', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.double({ min: -1e15, max: 1e15, noNaN: true }),
          fc.double({ min: -10, max: 10, noNaN: true }),
        ),
        fc.oneof(
          fc.double({ min: 1e-9, max: 1e-3, noNaN: true }),
          fc.double({ min: 0, max: 1e15, noNaN: true }),
        ),
        (lo, span) => {
          const hi = Math.min(1e15, lo + span);
          const s = niceScale(lo, hi);
          const labels = s.ticks.map((v) => fmt(v, s.step));
          expect(new Set(labels).size).toBe(labels.length);
          expect(s.ticks.every(Number.isFinite)).toBe(true);
        },
      ),
      { numRuns: 500 },
    );
  });
  it('axis units are the same for every tick of one axis', () => {
    const s = niceScale(0, 1.5e6);
    const labels = s.ticks.map((v) => fmt(v, s.step));
    expect(labels.every((l) => l === '0' || l.endsWith('M'))).toBe(true);
  });
  it('seriesColor gives 24 distinct colors per theme', () => {
    for (const theme of ['light', 'dark'] as const)
      expect(new Set(Array.from({ length: 24 }, (_, i) => seriesColor(theme, i))).size).toBe(24);
  });
  it('sectorBBox terminates for any angles', () => {
    const b = sectorBBox(0, 0, 0, 10, 0, Infinity);
    expect(b).toBeTruthy();
  });
  it('short has at most 4 significant digits, separators and B/M suffixes', () => {
    expect(short(1234.5678)).toBe('1,235');
    expect(short(2_500_000)).toBe('2.5M');
    expect(short(-3_100_000_000)).toBe('-3.1B');
    expect(short(0.123456)).toBe('0.1235');
    expect(short(-0)).toBe('0');
  });
  it('fmt follows the step', () => {
    expect(fmt(2.5, 0.5)).toBe('2.5');
    expect(fmt(1000, 200)).toBe('1,000');
    expect(fmt(-0.0, 1)).toBe('0');
  });
});

describe('sectors', () => {
  it('draws finite paths for any angle pair, including a full circle', () => {
    for (const [a0, a1] of [
      [0, 1],
      [0, Math.PI],
      [1, 6],
      [0, 2 * Math.PI],
    ] as const)
      for (const r0 of [0, 40])
        expect(sectorPath(100, 100, r0, 80, a0, a1)).not.toMatch(/NaN|Infinity/);
  });
  it('bounding box contains the arc extremes', () => {
    const b = sectorBBox(0, 0, 0, 10, 0, Math.PI); // right half
    expect(b.x).toBeCloseTo(0);
    expect(b.w).toBeCloseTo(10);
    expect(b.y).toBeCloseTo(-10);
    expect(b.h).toBeCloseTo(20);
    const full = sectorBBox(0, 0, 0, 10, 0, 2 * Math.PI);
    expect(full.w).toBeCloseTo(20);
  });
  it('onColor picks a readable text color', () => {
    expect(onColor('#ffffff')).toBe('#000000');
    expect(onColor('#000000')).toBe('#ffffff');
  });
});

describe('placeLabel', () => {
  it('keeps labels inside their slot and records their box', () => {
    const c = new Canvas('light');
    placeLabel(c, 'A very long label that cannot fit in forty pixels', 100, 10, 40, {
      anchor: 'middle',
      group: 'g',
      id: 'x',
    });
    const d = c.finish('t');
    checkInvariants(d);
    expect(d.truncatedLabels).toBe(1);
    expect(d.boxes).toHaveLength(1);
  });
});
