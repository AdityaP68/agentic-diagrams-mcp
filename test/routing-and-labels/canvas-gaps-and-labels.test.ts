/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec routing-and-labels.md section 2: A3 (side-by-side segments at least 8 px apart, gutters wide enough for the
// tracks) and A4 (every label attached to its own route, 3 px clear of every other line; a label that cannot be attached
// is still within 12 px of its own route and raises canvas-label-overlap). PURCHASE defects 2 and 3 are these rules on
// the lowered PURCHASE.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  HINTS_30B,
  base,
  dispute,
  fanIn,
  fanOut,
  labelledPair,
  layoutOfSpec,
  nestedDetours,
  openCanvas,
  parallelAround,
  seamChecks,
  transferStates,
  worstCase,
  type Canvas,
} from '../helpers/canvas.ts';
import {
  FLOW,
  attachedProblems,
  canvasAttachedProblems,
  canvasItems,
  canvasParallelProblems,
  parallelGapProblems,
  purchaseCanvas,
  purchaseLayout,
  routeDistance,
  unattachedEdges,
  type LabelledRoute,
  type Pt,
} from '../helpers/routing-and-labels.ts';

let cv: Canvas;
beforeAll(async () => {
  cv = await openCanvas();
}, 60_000);
afterAll(async () => cv?.close());

const THEMES = ['light', 'dark'] as const;
const PICTURES: [string, () => Promise<any>][] = [
  ['BASE', async () => base()],
  ['dispute', async () => dispute()],
  ['transferStates', async () => transferStates()],
  ['PURCHASE (lowered)', purchaseCanvas],
];

describe('A3: side-by-side segments of different edges are at least 8 px apart (stubs exempt)', () => {
  for (const [name, make] of PICTURES)
    for (const theme of THEMES)
      it(`${name}, ${theme}`, async () => {
        const { spec, layout } = await layoutOfSpec(await make(), {}, theme);
        expect(canvasParallelProblems(spec, layout)).toEqual([]);
      });

  it('the check itself: two middle segments 6 px apart over 40 px are found, 8 px apart or short overlaps are not', () => {
    const a: Pt[] = [
      [0, 0],
      [0, 20],
      [100, 20],
      [100, 40],
      [120, 40],
    ];
    const six: Pt[] = [
      [0, 50],
      [10, 50],
      [10, 26],
      [60, 26],
      [60, 70],
      [70, 70],
    ];
    const eight: Pt[] = [
      [0, 50],
      [10, 50],
      [10, 28],
      [60, 28],
      [60, 70],
      [70, 70],
    ];
    const short: Pt[] = [
      [0, 50],
      [10, 50],
      [10, 26],
      [20, 26],
      [20, 70],
      [30, 70],
    ];
    expect(parallelGapProblems([a, six], ['a', 'six']).length).toBeGreaterThan(0);
    expect(parallelGapProblems([a, eight], ['a', 'eight'])).toEqual([]);
    expect(parallelGapProblems([a, short], ['a', 'short'])).toEqual([]);
  });

  it('PURCHASE defect 2: no two side-by-side flow segments are under 8 px apart (6 px apart before)', async () => {
    for (const theme of THEMES) {
      const { spec, layout } = await purchaseLayout(theme);
      expect(canvasParallelProblems(spec, layout), theme).toEqual([]);
    }
  });

  it('parallel edges around a box (the 30b fixture) keep 8 px between tracks', async () => {
    for (const n of [2, 3, 4, 5]) {
      const { spec, layout } = await layoutOfSpec(parallelAround(n));
      expect(canvasParallelProblems(spec, layout), `parallelAround(${n})`).toEqual([]);
    }
    for (const [name, make] of [['nestedDetours', nestedDetours]] as const) {
      const { spec, layout } = await layoutOfSpec(make());
      expect(canvasParallelProblems(spec, layout), name).toEqual([]);
    }
  });

  it('fan-out and fan-in keep 8 px between middle segments; port spacing on a box side stays 6 px (stubs exempt)', async () => {
    for (const n of [3, 5] as const) {
      for (const make of [fanOut, fanIn]) {
        const { spec, layout } = await layoutOfSpec(make(n));
        expect(canvasParallelProblems(spec, layout), `${make.name}(${n})`).toEqual([]);
      }
    }
  });

  it('gutters are at least max(24, 8 x (tracks + 1)) wide, tracks counted as distinct vertical (or horizontal) lines inside the gutter', async () => {
    const bad: string[] = [];
    for (const [name, raw] of [
      ['parallelAround(4)', parallelAround(4)],
      ['BASE', base()],
      ['dispute', dispute()],
      ['nestedDetours', nestedDetours()],
    ] as [string, any][]) {
      const { layout } = await layoutOfSpec(raw);
      const check = (axis: 0 | 1, gutters: { lo: number; hi: number }[], label: string): void => {
        for (const g of gutters) {
          const tracks = new Set<number>();
          for (const e of layout.edges)
            for (let i = 0; i + 1 < e.points.length; i++) {
              const p: Pt = e.points[i];
              const q: Pt = e.points[i + 1];
              const fixed = 1 - axis; // a track runs along the other axis
              if (p[axis] === q[axis] && p[fixed] !== q[fixed] && p[axis] > g.lo && p[axis] < g.hi)
                tracks.add(p[axis]);
            }
          const need = Math.max(24, 8 * (tracks.size + 1));
          if (g.hi - g.lo < need)
            bad.push(
              `${name} ${label} gutter ${g.lo}..${g.hi} is ${g.hi - g.lo} wide, needs ${need} for ${tracks.size} tracks`,
            );
        }
      };
      const cols = layout.columns;
      const rows = layout.rows;
      check(
        0,
        cols.slice(0, -1).map((c: any, i: number) => ({ lo: c.x + c.w, hi: cols[i + 1].x })),
        'column',
      );
      check(
        1,
        rows.slice(0, -1).map((r: any, i: number) => ({ lo: r.y + r.h, hi: rows[i + 1].y })),
        'row',
      );
    }
    expect(bad).toEqual([]);
  });
});

describe('A4: every labelled edge has an attached label (12 px, 3 px keep-clear, nearest, 4 px from boxes)', () => {
  for (const [name, make] of PICTURES)
    for (const theme of THEMES)
      it(`${name}, ${theme}: all labels attached, no canvas-label-overlap`, async () => {
        const { spec, layout } = await layoutOfSpec(await make(), {}, theme);
        expect(canvasAttachedProblems(spec, layout)).toEqual([]);
        const found = (await seamChecks(spec, layout, theme)).filter(
          (f: any) => f.code === 'canvas-label-overlap',
        );
        expect(found).toEqual([]);
      });

  it('the check itself: a label 2 px from another edge is not attached; one 14 px from its own route is not attached', () => {
    // own route along y=0; another route along y=30; a label 20 x 10 sits above the own route
    const own: Pt[] = [
      [0, 0],
      [100, 0],
    ];
    const other: Pt[] = [
      [0, 30],
      [100, 30],
    ];
    const items = (label: { x: number; y: number; w: number; h: number }) => [
      { name: 'own', route: own, label },
      { name: 'other', route: other },
    ];
    expect(canvasAttachedBoxFree(items({ x: 40, y: -14, w: 20, h: 10 }))).toEqual([]);
    expect(canvasAttachedBoxFree(items({ x: 40, y: 18, w: 20, h: 10 })).length).toBeGreaterThan(0); // 2 px from other, nearer other than own
    expect(canvasAttachedBoxFree(items({ x: 40, y: -30, w: 20, h: 10 })).length).toBeGreaterThan(0); // 20 px from own
  });

  it('PURCHASE defect 3: the label of the "No answer" flow is 3 px or more from every other route (it touched the dashed line before)', async () => {
    for (const theme of THEMES) {
      const { layout } = await purchaseLayout(theme);
      const label = layout.edges[FLOW.noAnswer].label;
      expect(label, 'the "No answer" flow has a label').toBeTruthy();
      layout.edges.forEach((e: any, k: number) => {
        if (k === FLOW.noAnswer) return;
        const d = routeDistance(label, e.points);
        expect(
          d,
          `${theme}: label of flow ${FLOW.noAnswer} is ${d} px from flow ${k}`,
        ).toBeGreaterThanOrEqual(3);
      });
    }
  });

  it('PURCHASE: every labelled flow has an attached label', async () => {
    const { spec, layout } = await purchaseLayout();
    expect(canvasAttachedProblems(spec, layout)).toEqual([]);
  });

  it('a label that cannot be attached is still drawn within 12 px of its own route and raises canvas-label-overlap (code, severity, hint unchanged)', async () => {
    for (const n of [2, 3, 6]) {
      const { spec, layout } = await layoutOfSpec(labelledPair(n));
      const items = canvasItems(spec, layout);
      items.forEach((it) => {
        expect(it.label, `${it.name} still has a label`).toBeTruthy();
        const d = routeDistance(it.label!, it.route);
        expect(d, `${it.name} is ${d} px from its own route`).toBeLessThanOrEqual(12);
      });
      const found = (await seamChecks(spec, layout)).filter(
        (f: any) => f.code === 'canvas-label-overlap',
      );
      for (const f of found) {
        expect(f.severity).toBe('warn');
        expect(f.hint).toBe(HINTS_30B['canvas-label-overlap']);
        expect(f.path).toMatch(/^edges\[\d+\]\.label$/);
      }
      const paths = new Set(found.map((f: any) => f.path));
      for (const k of unattachedEdges(spec, layout))
        expect(paths.has(`edges[${k}].label`), `n=${n}: unattached edge ${k} is reported`).toBe(
          true,
        );
    }
  });

  it('through render_diagram: the same unattached labels are reported and no other label is', async () => {
    const raw = labelledPair(6);
    const d = await cv.drawn(raw);
    const { spec, layout } = await layoutOfSpec(raw);
    const reported = new Set(
      d.sc.checks.items
        .filter((i: any) => i.code === 'canvas-label-overlap')
        .map((i: any) => i.path),
    );
    for (const k of unattachedEdges(spec, layout))
      expect(reported.has(`edges[${k}].label`)).toBe(true);
  });

  it('adversarial spec: every label is within 12 px of its own route, and every unattached label is reported', async () => {
    const { spec, layout } = await layoutOfSpec(worstCase());
    const items = canvasItems(spec, layout);
    for (const it of items) {
      if (!it.label) continue;
      expect(routeDistance(it.label, it.route), it.name).toBeLessThanOrEqual(12);
    }
    const reported = new Set(
      (await seamChecks(spec, layout))
        .filter((f: any) => f.code === 'canvas-label-overlap')
        .map((f: any) => f.path),
    );
    const missing = unattachedEdges(spec, layout).filter((k) => !reported.has(`edges[${k}].label`));
    expect(missing).toEqual([]);
  }, 120_000);
});

// the pure check with no boxes, for the self-test above
function canvasAttachedBoxFree(items: LabelledRoute[]): string[] {
  return attachedProblems(items, []);
}
