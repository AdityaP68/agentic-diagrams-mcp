/* eslint-disable @typescript-eslint/no-explicit-any */
// Canvas routing, part canvas-routing (30b), from docs/knowledge/spec/authoring-canvas.md: R5 (parallel auto segments
// in one gutter are on distinct tracks at least 6 px apart), R6 (several edges on one box side leave or enter at
// distinct points, ordered by the other end's position; diamond, circle and bullseye keep side midpoints, C10),
// R8 (at most 6 bends), and the crossing-aware choice of routes (section 8 and K8: "separates parallel tracks, spreads
// ports, adds crossing-aware costs"). Pure layout tests through the seam layoutCanvas; the 30a rules stay checked by
// layoutProblems on every case.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  base,
  bendCount,
  bendProblems,
  crossingsOracle,
  diagonals,
  edit,
  fanIn,
  fanOut,
  gutterProblems,
  HINTS_30B,
  itemsOf,
  openCanvas,
  portOffsets,
  seamChecks,
  sideFan,
  type Canvas,
  layoutOfSpec,
  layoutProblems,
  line,
  nestedDetours,
  parallelAround,
  plus,
  portProblems,
  trackProblems,
  labelledPair,
} from '../helpers/canvas.ts';

let cv: Canvas;
beforeAll(async () => {
  cv = await openCanvas();
}, 60_000);
afterAll(async () => cv?.close());

const pts = (layout: any, k: number): [number, number][] => layout.edges[k].points;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

describe('R5: parallel auto segments in one gutter are on distinct tracks at least 6 px apart', () => {
  it('three arrows from a to c that must go around b: tracks 6 px apart, routes differ, 30a rules hold', async () => {
    const { spec, layout } = await layoutOfSpec(parallelAround(3));
    expect(layoutProblems(spec, layout)).toEqual([]);
    expect(trackProblems(spec, layout)).toEqual([]);
    expect(same(pts(layout, 0), pts(layout, 1))).toBe(false);
    expect(same(pts(layout, 1), pts(layout, 2))).toBe(false);
    expect(same(pts(layout, 0), pts(layout, 2))).toBe(false);
  });

  it('D2: gutters hold their tracks: every gutter is at least max(24, 6 x (tracks + 1)) px (3, 5 and 6 parallel detours, the five-edge column)', async () => {
    for (const n of [3, 5, 6]) {
      const { spec, layout } = await layoutOfSpec(parallelAround(n));
      expect(trackProblems(spec, layout), `n=${n}`).toEqual([]);
      expect(gutterProblems(spec, layout), `n=${n}`).toEqual([]);
    }
  });

  it('six parallel arrows between neighbours in one row: six distinct tracks 6 px apart, ends 6 px apart', async () => {
    const { spec, layout } = await layoutOfSpec(labelledPair(6));
    expect(trackProblems(spec, layout)).toEqual([]);
    const ys = new Set(layout.edges.map((e: any) => e.points[0][1]));
    expect(ys.size).toBe(6);
    const sorted = [...ys].map(Number).sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++)
      expect(sorted[i]! - sorted[i - 1]!).toBeGreaterThanOrEqual(6);
  });

  it('two diagonals through the same gutters (2 x 2 grid): no overlapping run closer than 6 px', async () => {
    const { spec, layout } = await layoutOfSpec(diagonals());
    expect(trackProblems(spec, layout)).toEqual([]);
  });

  it('two loops on one box and an edge into it share no track', async () => {
    const s = edit(base(), (c) => {
      c.edges.push(
        { id: 'lp1', from: 'pay', to: 'pay' },
        { id: 'lp2', from: 'pay', to: 'pay' },
        { id: 'in2', from: 'check', to: 'pay' },
      );
    });
    const { spec, layout } = await layoutOfSpec(s);
    expect(trackProblems(spec, layout)).toEqual([]);
    expect(portProblems(spec, layout)).toEqual([]);
  });

  it('five arrows around the same obstacle in a column (vertical gutters) keep 6 px tracks', async () => {
    const s = {
      title: 'Column',
      rows: [{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }],
      columns: [{ id: 'c' }],
      boxes: [
        { id: 'top', row: 'r1', col: 'c', label: 'Top' },
        { id: 'mid', row: 'r2', col: 'c', label: 'Mid' },
        { id: 'bot', row: 'r3', col: 'c', label: 'Bottom' },
      ],
      edges: Array.from({ length: 5 }, (_, i) => ({ id: `v${i}`, from: 'top', to: 'bot' })),
    };
    const { spec, layout } = await layoutOfSpec(s);
    expect(layoutProblems(spec, layout)).toEqual([]);
    expect(trackProblems(spec, layout)).toEqual([]);
  });
});

describe('R6: several edges on one box side leave or enter at distinct points, ordered by the other end', () => {
  it('fan-out of three: the three start points are distinct and follow the targets top to bottom', async () => {
    const { spec, layout } = await layoutOfSpec(fanOut(3));
    expect(layoutProblems(spec, layout)).toEqual([]);
    expect(portProblems(spec, layout, { order: true })).toEqual([]);
    const starts = new Set(layout.edges.map((e: any) => JSON.stringify(e.points[0])));
    expect(starts.size).toBe(3);

    // C10: a diamond keeps its side midpoint for every edge (no spreading); a circle or bullseye keeps one outline point
    const dia = fanOut(3);
    dia.boxes[0].shape = 'diamond';
    const d = await layoutOfSpec(dia);
    const box = d.layout.boxes.find((b: any) => b.id === 's');
    for (const e of d.layout.edges) {
      expect(Math.abs(e.points[0][0] - (box.x + box.w))).toBeLessThanOrEqual(1);
      expect(Math.abs(e.points[0][1] - (box.y + box.h / 2))).toBeLessThanOrEqual(1);
    }
    expect(trackProblems(d.spec, d.layout)).toEqual([]);
    for (const shape of ['circle', 'bullseye']) {
      const round = fanOut(3);
      round.boxes[0].shape = shape;
      const r = await layoutOfSpec(round);
      const one = new Set(r.layout.edges.map((e: any) => JSON.stringify(e.points[0])));
      expect(one.size, shape).toBe(1);
      expect(trackProblems(r.spec, r.layout), shape).toEqual([]);
    }
  });

  it('fan-out of five and fan-in of three and five: distinct and ordered', async () => {
    for (const make of [() => fanOut(5), () => fanIn(3), () => fanIn(5)]) {
      const { spec, layout } = await layoutOfSpec(make());
      expect(layoutProblems(spec, layout)).toEqual([]);
      expect(portProblems(spec, layout, { order: true })).toEqual([]);
    }
  });

  it('fan-in of three: the three end points on the target are distinct', async () => {
    const { layout } = await layoutOfSpec(fanIn(3));
    const ends = new Set(
      layout.edges.map((e: any) => JSON.stringify(e.points[e.points.length - 1])),
    );
    expect(ends.size).toBe(3);
  });

  it('antiparallel pair: one shared point on the diamond side (D13), distinct points on the spreading side', async () => {
    const s = edit(base(), (c) => c.edges.push({ id: 'back', from: 'pay', to: 'check' }));
    const { spec, layout } = await layoutOfSpec(s);
    expect(portProblems(spec, layout)).toEqual([]);
    // e2 check -> pay and back pay -> check run between the same two boxes
    const e2 = pts(layout, 1);
    const back = pts(layout, 3);
    expect(back[back.length - 1]).toEqual(e2[0]); // check is a diamond: one port per side
    expect(same(e2[e2.length - 1], back[0])).toBe(false); // pay spreads its ports
  });

  it('exit "e" given to three edges of one box: still distinct points on that side', async () => {
    const s = fanOut(3);
    for (const e of s.edges) e.exit = 'e';
    const { spec, layout } = await layoutOfSpec(s);
    expect(portProblems(spec, layout)).toEqual([]);
    expect(new Set(layout.edges.map((e: any) => JSON.stringify(e.points[0]))).size).toBe(3);
  });
});

describe('R8: auto routes have at most 6 bends', () => {
  it('every auto route of the parallel, fan, diagonal and detour fixtures has at most 6 bends and keeps its tracks', async () => {
    expect(
      bendCount([
        [0, 0],
        [10, 0],
        [10, 10],
        [20, 10],
      ]),
    ).toBe(2);
    const one = await layoutOfSpec(line());
    expect(bendCount(pts(one.layout, 0))).toBeLessThanOrEqual(6);
    for (const make of [
      () => parallelAround(4),
      () => fanOut(5),
      () => diagonals(),
      () => nestedDetours(),
    ]) {
      const { spec, layout } = await layoutOfSpec(make());
      expect(bendProblems(spec, layout)).toEqual([]);
      expect(trackProblems(spec, layout)).toEqual([]);
      expect(portProblems(spec, layout)).toEqual([]);
    }
  });
});

describe('crossing-aware routes: a crossing-free choice exists and is taken', () => {
  it('the two diagonals of a 2 x 2 grid do not cross (one goes around the outside) and keep their tracks', async () => {
    const { spec, layout } = await layoutOfSpec(diagonals());
    expect(trackProblems(spec, layout)).toEqual([]);
    expect(layout.crossings).toBe(0);

    // the other cases of the group: two detours around the middle column, PLUS(3) and PLUS(4) (v edges only)
    const nested = await layoutOfSpec(nestedDetours());
    expect(trackProblems(nested.spec, nested.layout)).toEqual([]);
    expect(nested.layout.crossings).toBe(0);
    expect(crossingsOracle(nested.layout.edges.map((e: any) => e.points))).toBe(0);
    const p3 = await layoutOfSpec(plus(3));
    expect(p3.layout.crossings).toBe(3); // unavoidable crossings stay counted exactly (spec section 6)
    expect(trackProblems(p3.spec, p3.layout)).toEqual([]);
    expect((await layoutOfSpec(plus(4, { onlyV: true }))).layout.crossings).toBe(0);
  });

  it('D7: a -> b then c -> d in a 2 x 2 grid (a r1c1, c r1c2, d r2c1, b r2c2) has no crossing: one edge detours', async () => {
    const raw = {
      title: 'D7',
      rows: [{ id: 'r1' }, { id: 'r2' }],
      columns: [{ id: 'c1' }, { id: 'c2' }],
      boxes: [
        { id: 'a', row: 'r1', col: 'c1', label: 'A' },
        { id: 'c', row: 'r1', col: 'c2', label: 'C' },
        { id: 'd', row: 'r2', col: 'c1', label: 'D' },
        { id: 'b', row: 'r2', col: 'c2', label: 'B' },
      ],
      edges: [
        { id: 'x1', from: 'a', to: 'b' },
        { id: 'x2', from: 'c', to: 'd' },
      ],
    };
    const { spec, layout } = await layoutOfSpec(raw);
    expect(trackProblems(spec, layout)).toEqual([]);
    expect(layout.crossings).toBe(0);
    const r = await cv.drawn(raw);
    expect(r.sc.stats.crossings).toBe(0);
  });

  it('three parallel detours of the same pair keep their tracks and gutters wide enough (D2)', async () => {
    const { spec, layout } = await layoutOfSpec(parallelAround(3));
    expect(trackProblems(spec, layout)).toEqual([]);
    expect(gutterProblems(spec, layout)).toEqual([]);
  });
});

describe('D2: port capacity of one side, and canvas-port-crowded', () => {
  /** The capacity of an e/w side of the box `s` of sideFan: floor(L / 6) - 1 with L the box height (7 on a 48 px side). */
  async function capacity(): Promise<number> {
    const { layout } = await layoutOfSpec(sideFan(1));
    const b = layout.boxes.find((x: any) => x.id === 's');
    return Math.floor(b.h / 6) - 1;
  }

  it('n ports on a side sit at round(L x k / (n + 1)) from the side start, in target order, up to the capacity', async () => {
    const cap = await capacity();
    expect(cap).toBeGreaterThanOrEqual(1);
    for (const n of [1, 2, 3, cap]) {
      const { spec, layout } = await layoutOfSpec(sideFan(n));
      const s = layout.boxes.find((x: any) => x.id === 's');
      const want = portOffsets(n, s.h).map((o) => s.y + o);
      expect(
        layout.edges.map((e: any) => e.points[0][1]),
        `n=${n}`,
      ).toEqual(want);
      for (const e of layout.edges) expect(e.points[0][0]).toBe(s.x + s.w);
      expect(trackProblems(spec, layout), `n=${n}`).toEqual([]);
      expect(portProblems(spec, layout, { order: true }), `n=${n}`).toEqual([]);
      for (let k = 1; k < want.length; k++)
        expect(want[k]! - want[k - 1]!).toBeGreaterThanOrEqual(6);
    }
  });

  it('within the capacity there is no canvas-port-crowded item; one more port gives exactly one info item at boxes[0] with the fixed hint', async () => {
    const cap = await capacity();
    const ok = await layoutOfSpec(sideFan(cap));
    expect(
      (await seamChecks(ok.spec, ok.layout)).filter((f: any) => f.code === 'canvas-port-crowded'),
    ).toEqual([]);
    for (const n of [cap + 1, cap + 2]) {
      const { spec, layout } = await layoutOfSpec(sideFan(n));
      const items = (await seamChecks(spec, layout)).filter(
        (f: any) => f.code === 'canvas-port-crowded',
      );
      expect(items, `n=${n}`).toHaveLength(1);
      expect(items[0]).toMatchObject({
        code: 'canvas-port-crowded',
        severity: 'info',
        path: 'boxes[0]',
        hint: HINTS_30B['canvas-port-crowded'],
      });
    }
  });

  it('past the capacity the same formula holds with no minimum gap, and render_diagram reports the item', async () => {
    const cap = await capacity();
    const n = cap + 1;
    const { layout } = await layoutOfSpec(sideFan(n));
    const s = layout.boxes.find((x: any) => x.id === 's');
    expect(layout.edges.map((e: any) => e.points[0][1])).toEqual(
      portOffsets(n, s.h).map((o) => s.y + o),
    );
    const d = await cv.drawn(sideFan(n));
    const items = itemsOf(d.sc.checks, 'canvas-port-crowded');
    expect(items).toHaveLength(1);
    expect(items[0].path).toBe('boxes[0]');
    const ok = await cv.drawn(sideFan(cap));
    expect(itemsOf(ok.sc.checks, 'canvas-port-crowded')).toEqual([]);
  });

  it('one item per box: two crowded sides of one box still give one item', async () => {
    const cap = await capacity();
    const raw = sideFan(cap + 1);
    // the same box also gets a crowded west side: cap + 1 edges from the targets into s, entering at "w"
    raw.edges.push(
      ...Array.from({ length: cap + 1 }, (_, i) => ({
        id: `g${i}`,
        from: `t${i}`,
        to: 's',
        enter: 'e',
      })),
    );
    const { spec, layout } = await layoutOfSpec(raw);
    const items = (await seamChecks(spec, layout)).filter(
      (f: any) => f.code === 'canvas-port-crowded' && f.path === 'boxes[0]',
    );
    expect(items).toHaveLength(1);
  });
});

describe('D18: ports are spaced per side (D17), and the crowded count uses the same side alone', () => {
  /** A (r2, c1) and B (r2, c2); `exits` edges exit "e" from A and six enter "w" into B, besides A -> B. */
  const busy = (exits: number): any => {
    const others = ['r1', 'r3'].flatMap((row) => ['c1', 'c2', 'c3'].map((col) => ({ row, col })));
    return {
      title: 'Per side',
      rows: [{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }],
      columns: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }],
      boxes: [
        { id: 'A', row: 'r2', col: 'c1', label: 'A' },
        { id: 'B', row: 'r2', col: 'c2', label: 'B' },
        ...others.map((o, i) => ({ id: `o${i}`, ...o, label: `O${i}` })),
      ],
      edges: [
        { id: 'ab', from: 'A', to: 'B' },
        ...Array.from({ length: exits }, (_, i) => ({
          id: `x${i}`,
          from: 'A',
          to: `o${i % 6}`,
          exit: 'e',
        })),
        ...Array.from({ length: 6 }, (_, i) => ({
          id: `n${i}`,
          from: `o${i}`,
          to: 'B',
          enter: 'w',
        })),
      ],
    };
  };
  const crowded = async (spec: any, layout: any) =>
    (await seamChecks(spec, layout)).filter((f: any) => f.code === 'canvas-port-crowded');

  it('seven ports on A east (and on B west) sit at round(48 k / 8) and nothing is crowded', async () => {
    const { spec, layout } = await layoutOfSpec(busy(6));
    const A = layout.boxes.find((b: any) => b.id === 'A');
    const B = layout.boxes.find((b: any) => b.id === 'B');
    expect([A.h, B.h]).toEqual([48, 48]);
    const starts = layout.edges.slice(0, 7).map((e: any) => e.points[0]);
    for (const p of starts) expect(p[0]).toBe(A.x + A.w);
    const want = [6, 12, 18, 24, 30, 36, 42];
    expect(starts.map((p: any) => p[1] - A.y).sort((a: number, b: number) => a - b)).toEqual(want);
    const ends = [0, 7, 8, 9, 10, 11, 12].map((k) => layout.edges[k].points.at(-1));
    for (const p of ends) expect(p[0]).toBe(B.x);
    expect(ends.map((p: any) => p[1] - B.y).sort((a: number, b: number) => a - b)).toEqual(want);
    expect(await crowded(spec, layout)).toEqual([]);
  });

  it('one more exit from A (eight ports) gives exactly one canvas-port-crowded, at A', async () => {
    const { spec, layout } = await layoutOfSpec(busy(7));
    const items = await crowded(spec, layout);
    expect(items.map((f: any) => f.path)).toEqual(['boxes[0]']);
    expect(items[0].hint).toBe(HINTS_30B['canvas-port-crowded']);
  });
});
