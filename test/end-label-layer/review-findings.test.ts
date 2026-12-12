// Review findings of the placement code (spec B2: caps; N1: distance from the route), as unit tests of
// `placeEndLabels`: the test cap holds exactly, the cap paths mark `unchecked`, building the grid is work, and a bend
// never pulls a nudged label closer than 7.5 px to its route.
import { describe, expect, it } from 'vitest';
import {
  MAX_SEARCHED,
  MAX_TESTS,
  placeEndLabels,
  routeOf,
  type EndLabelRequest,
  type Rect,
} from '../../src/render/paint/end-labels.ts';

const PAGE: Rect = { x0: -1e6, y0: -1e6, x1: 1e6, y1: 1e6 };
const route = (...p: [number, number][]) => routeOf(p.map(([x, y]) => ({ x, y })));
const req = (r: ReturnType<typeof routeOf>, fromEnd = false): EndLabelRequest => ({
  route: r,
  fromEnd,
  width: 12,
});

describe('L1/L2b: the test cap is never passed', () => {
  it('400k stacked boxes: the first search is cut, every label is unchecked, tests <= MAX_TESTS', () => {
    const stack: Rect = { x0: -30, y0: 0, x1: 30, y1: 100 };
    const boxes = Array.from({ length: 400_000 }, () => stack);
    const r = route([0, 0], [0, 100]);
    const stats = { tests: 0 };
    const out = placeEndLabels(
      Array.from({ length: 20 }, () => req(r)),
      boxes,
      [],
      PAGE,
      11,
      stats,
    );
    expect(stats.tests).toBeLessThanOrEqual(MAX_TESTS);
    expect(out.map((s) => s.crowded)).toEqual(Array.from({ length: 20 }, () => 'unchecked'));
  }, 60_000);

  it('100k stacked boxes: the label that reaches the cap and every later one is unchecked at its first spot', () => {
    const stack: Rect = { x0: -30, y0: 0, x1: 30, y1: 100 };
    const boxes = Array.from({ length: 100_000 }, () => stack);
    const r = route([0, 0], [0, 100]);
    const stats = { tests: 0 };
    const out = placeEndLabels(
      Array.from({ length: 12 }, () => req(r)),
      boxes,
      [],
      PAGE,
      11,
      stats,
    );
    expect(stats.tests).toBeLessThanOrEqual(MAX_TESTS);
    const first = out.findIndex((s) => s.crowded === 'unchecked');
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(12);
    for (let i = 0; i < out.length; i++)
      expect(out[i]!.crowded, `label ${i}`).toBe(i < first ? 'box' : 'unchecked');
    // an unchecked label sits at today's spot: 18 px along, 10 px to the left of a route running down
    expect(out[first]!.x).toBeCloseTo(10, 6);
    expect(out[first]!.y).toBeCloseTo(18, 6);
  }, 60_000);
});

describe('L2a: the label cap', () => {
  it("10,001 labels: the first 10,000 are searched, the last is unchecked at today's spot", () => {
    const reqs = Array.from({ length: MAX_SEARCHED + 1 }, (_, i) => {
      const [x, y] = [(i % 100) * 100, Math.floor(i / 100) * 100];
      return req(route([x, y], [x, y]));
    });
    const out = placeEndLabels(reqs, [], [], PAGE, 11);
    expect(out.slice(0, MAX_SEARCHED).filter((s) => s.crowded !== undefined)).toEqual([]);
    const last = out[MAX_SEARCHED]!;
    expect(last.crowded).toBe('unchecked');
    // a zero-length route: the first candidate is 10 px above the point (left of a travel direction of +x)
    expect([last.x, last.y]).toEqual([0, 100 * 100 - 10]);
  }, 60_000);
});

describe('L3: building the grid is work', () => {
  it('50k boxes of 1984 px: bounded time and tests, no per-cell fan-out', () => {
    const boxes: Rect[] = Array.from({ length: 50_000 }, (_, i) => {
      const [x, y] = [(i % 224) * 2048, Math.floor(i / 224) * 2048];
      return { x0: x, y0: y, x1: x + 1984, y1: y + 1984 };
    });
    const stats = { tests: 0 };
    const t0 = performance.now();
    const out = placeEndLabels(
      Array.from({ length: 10 }, (_, i) => req(route([i * 3000, -500], [i * 3000, -100]))),
      boxes,
      [],
      { x0: -1e7, y0: -1e7, x1: 1e7, y1: 1e7 },
      11,
      stats,
    );
    expect(performance.now() - t0).toBeLessThan(10_000);
    expect(stats.tests).toBeLessThanOrEqual(MAX_TESTS);
    expect(out).toHaveLength(10);
  }, 60_000);
});

describe('N1 near a bend: the distance to the route stays 10 +- 2.5', () => {
  it('a nudged label is never inside the corner of a bend within 36 px of the end', () => {
    // a route down 30 px then right 100 px; boxes block both sides at today's distance only
    const r = route([0, 0], [0, 30], [100, 30]);
    const boxes: Rect[] = [
      { x0: 5, y0: 12, x1: 40, y1: 14 },
      { x0: -40, y0: 12, x1: -5, y1: 14 },
    ];
    const out = placeEndLabels([req(r)], boxes, [], PAGE, 11);
    const dist = (x: number, y: number) =>
      Math.min(
        ...r.segs.map((sg) => {
          const ux = (sg.b.x - sg.a.x) / sg.len;
          const uy = (sg.b.y - sg.a.y) / sg.len;
          const t = Math.max(0, Math.min(sg.len, (x - sg.a.x) * ux + (y - sg.a.y) * uy));
          return Math.hypot(x - sg.a.x - t * ux, y - sg.a.y - t * uy);
        }),
      );
    const s = out[0]!;
    expect(Math.abs(dist(s.x, s.y) - 10)).toBeLessThanOrEqual(2.5);
    expect(s.crowded).toBeUndefined();
  });
});
