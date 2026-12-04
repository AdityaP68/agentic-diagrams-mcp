/* eslint-disable @typescript-eslint/no-explicit-any */
// F7 (spec section 10): no silent fallback route. When the lattice finds no route for an auto edge, the edge is drawn
// straight and gets canvas-route-fallback (info, edges[i], fixed hint), plus canvas-arrow-through-box if it crosses a
// box. The failure is not reachable through the input, so the tests force it through the seam option
// layoutCanvas(spec, { theme, maxVisits: 0 }), "which forces the fallback for every auto edge with more than one
// segment". Single-segment edges need no search and keep their route.
import { describe, expect, it } from 'vitest';
import {
  HINTS_30B,
  base,
  edit,
  isDirectEdge,
  layoutOfSpec,
  line,
  meetsInterior,
  dispute,
  seamChecks,
  transferStates,
  worstCase,
  nonIntegers,
} from '../helpers/canvas.ts';

const of = (fs: any[], code: string) => fs.filter((f) => f.code === code);

describe('F7: maxVisits 0 forces the straight fallback with an info item', () => {
  it('LINE (a -> c around b): the edge becomes one straight segment through b, with the info item and the error', async () => {
    const forced = await layoutOfSpec(line(), { maxVisits: 0 });
    const free = await layoutOfSpec(line());
    expect(free.layout.edges[0].points.length).toBeGreaterThan(2);
    const e = forced.layout.edges[0];
    expect(e.points).toHaveLength(2);
    const b = forced.layout.boxes.find((x: any) => x.id === 'b');
    expect(meetsInterior(e.points[0], e.points[1], b)).toBe(true);
    expect(e.through).toEqual([1]);
    // D9: layout edges carry fallback: boolean
    expect(e.fallback).toBe(true);
    expect(free.layout.edges[0].fallback).toBe(false);
    expect(nonIntegers(forced.layout)).toEqual([]);
    // without the option the same spec raises nothing
    expect(of(await seamChecks(free.spec, free.layout), 'canvas-route-fallback')).toEqual([]);

    const fs = await seamChecks(forced.spec, forced.layout);
    const fb = of(fs, 'canvas-route-fallback');
    expect(fb).toHaveLength(1);
    expect(fb[0]).toMatchObject({
      code: 'canvas-route-fallback',
      severity: 'info',
      path: 'edges[0]',
      hint: HINTS_30B['canvas-route-fallback'],
    });
    const through = of(fs, 'canvas-arrow-through-box');
    expect(through).toHaveLength(1);
    expect(through[0]).toMatchObject({
      path: 'edges[0]',
      related: ['boxes[1]'],
      severity: 'error',
    });
  });

  it('BASE: only the edge with more than one segment (e3, three segments) falls back; e1 and e2 keep their one segment', async () => {
    const free = await layoutOfSpec(base());
    const forced = await layoutOfSpec(base(), { maxVisits: 0 });
    expect(free.layout.edges[2].points.length).toBeGreaterThan(2);
    expect(forced.layout.edges[0].points).toEqual(free.layout.edges[0].points);
    expect(forced.layout.edges[1].points).toEqual(free.layout.edges[1].points);
    expect(forced.layout.edges[2].points).toHaveLength(2);
    expect(forced.layout.edges.map((e: any) => e.fallback)).toEqual([false, false, true]);
    expect(free.layout.edges.map((e: any) => e.fallback)).toEqual([false, false, false]);
    const fb = of(await seamChecks(forced.spec, forced.layout), 'canvas-route-fallback');
    expect(fb.map((f) => f.path)).toEqual(['edges[2]']);
  });

  it('dispute picture (brief 04, D27): every edge that is not a loop and not direct falls back to one straight segment and gets one item; direct edges never', async () => {
    const forced = await layoutOfSpec(dispute(), { maxVisits: 0 });
    const edges: any[] = forced.spec.edges;
    const direct = edges
      .map((e, k) => (isDirectEdge(forced.spec, e) ? k : -1))
      .filter((k) => k >= 0);
    expect(direct).toEqual(expect.arrayContaining([1, 2, 3, 5, 7, 13, 17]));
    const searched = edges
      .map((e, k) => (e.from !== e.to && e.route !== 'straight' && !direct.includes(k) ? k : -1))
      .filter((k) => k >= 0);
    expect(searched.length).toBeGreaterThan(0);
    const got = of(await seamChecks(forced.spec, forced.layout), 'canvas-route-fallback').map(
      (f) => f.path,
    );
    expect(got.sort()).toEqual(searched.map((k) => `edges[${k}]`).sort());
    forced.layout.edges.forEach((e: any, k: number) => {
      expect(e.fallback, e.id).toBe(searched.includes(k));
      if (searched.includes(k)) expect(e.points, e.id).toHaveLength(2);
      else if (direct.includes(k)) expect([2, 4], e.id).toContain(e.points.length);
    });
    expect(JSON.stringify(forced.layout)).toBe(
      JSON.stringify((await layoutOfSpec(dispute(), { maxVisits: 0 })).layout),
    );
  });

  it('an edge with route "straight" never gets the item; its auto twin does', async () => {
    const s = edit(line(), (c) => {
      c.edges[0].route = 'straight';
      c.edges.push({ id: 'y', from: 'a', to: 'c' });
    });
    const { spec, layout } = await layoutOfSpec(s, { maxVisits: 0 });
    const fb = of(await seamChecks(spec, layout), 'canvas-route-fallback');
    expect(fb.map((f) => f.path)).toEqual(['edges[1]']);
  });

  it('D8: a loop never uses the lattice: with maxVisits 0 it keeps its points and has fallback false', async () => {
    const s = edit(base(), (c) => c.edges.push({ id: 'lp', from: 'pay', to: 'pay' }));
    const free = await layoutOfSpec(s);
    const forced = await layoutOfSpec(s, { maxVisits: 0 });
    expect(forced.layout.edges[3].points).toEqual(free.layout.edges[3].points);
    expect(forced.layout.edges[3].fallback).toBe(false);
    expect(forced.layout.edges[2].fallback).toBe(true); // the multi-segment edge next to it still falls back
    expect(
      of(await seamChecks(forced.spec, forced.layout), 'canvas-route-fallback').map((f) => f.path),
    ).toEqual(['edges[2]']);
  });
});

describe('D23: a larger visit limit never takes a route away', () => {
  const cases: [string, () => any][] = [
    [
      'BASE plus the reverse arrow of e2',
      () => edit(base(), (c) => c.edges.push({ id: 'back', from: 'pay', to: 'check' })),
    ],
    ['the transfer-states brief', () => transferStates()],
  ];
  for (const [name, make] of cases)
    it(`${name}: maxVisits 0..4000 step 250, fallback false stays false`, async () => {
      const routed = new Set<number>();
      const lost: string[] = [];
      for (let k = 0; k <= 4000; k += 250) {
        const { layout } = await layoutOfSpec(make(), { maxVisits: k });
        layout.edges.forEach((e: any, i: number) => {
          expect(typeof e.fallback).toBe('boolean');
          if (!e.fallback) routed.add(i);
          else if (routed.has(i)) lost.push(`${e.id} falls back again at maxVisits ${k}`);
        });
        if (k === 0) expect(layout.edges.some((e: any) => e.fallback)).toBe(true);
      }
      expect(lost).toEqual([]);
    }, 60_000);
});

describe('D24: the layout deadline is checked in every stage', () => {
  const DEADLINE = 100;
  /** layoutCanvas with a fake clock that is past the deadline from its `from`-th reading on; returns the readings too. */
  async function run(from: number, extra: Record<string, unknown> = {}) {
    let calls = 0;
    const now = () => (++calls >= from ? DEADLINE + 1 : 0);
    let error: any;
    try {
      await layoutOfSpec(worstCase(), { deadline: DEADLINE, now, ...extra });
    } catch (e) {
      error = e;
    }
    return { calls, error };
  }
  const isTimeout = (e: any) =>
    expect(`${e?.code} ${e?.message}`).toMatch(/TIMEOUT|ran out of time/);

  it('a clock that passes the deadline only at the last reading of a clean run (after routing) still throws the timeout', async () => {
    const clean = await run(Number.MAX_SAFE_INTEGER);
    expect(clean.error).toBeUndefined();
    expect(clean.calls).toBeGreaterThan(0);
    isTimeout((await run(clean.calls)).error);
    isTimeout((await run(1)).error);
  }, 60_000);

  it('with maxVisits 0 (no search at all) the later stages still read the clock and throw', async () => {
    const clean = await run(Number.MAX_SAFE_INTEGER, { maxVisits: 0 });
    expect(clean.error).toBeUndefined();
    expect(clean.calls).toBeGreaterThan(0);
    isTimeout((await run(clean.calls, { maxVisits: 0 })).error);
  }, 60_000);
});
