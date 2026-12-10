/* eslint-disable @typescript-eslint/no-explicit-any */
// Regression tests for the findings of the second independent review of routing-and-labels (M1, M2, L1, L3, L4). One
// file, named by finding in each title; the first review's tests are in review-findings.test.ts.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { placeLabels } from '../../src/render/canvas/labels.ts';
import { countCrossings } from '../../src/render/canvas/route.ts';
import { separateStubs } from '../../src/render/canvas/stubs.ts';
import { layoutOfSpec, transferStates } from '../helpers/canvas.ts';
import { callTool, renderIn, startServer, type Server } from '../helpers/draw.ts';
import { ledger, rectsMeet } from '../helpers/routing-and-labels.ts';

describe('M1: a clamped label is clamped before it is scored, so the clamp never moves it onto a node', () => {
  it('a route at the right edge of a narrow page: the label keeps its given place, clear of the node', () => {
    const node = { x: 50, y: 0, w: 20, h: 100 };
    const keep = { x: 10, y: 40, w: 30, h: 12 };
    const [got] = placeLabels({
      width: 95,
      height: 100,
      margin: 0,
      boxes: [],
      solids: [node],
      edges: [
        {
          points: [
            [90, 0],
            [90, 100],
          ],
          head: false,
          tail: false,
        },
      ],
      sizes: [{ w: 30, h: 12 }],
      keep: [keep],
      rowLines: [],
      colLines: [],
      laneRows: [],
      laneCols: [],
      clamp: true,
    });
    expect(got).toBeDefined();
    const r = { x: got!.x, y: got!.y, w: got!.w, h: got!.h };
    expect(rectsMeet(r, node), JSON.stringify(r)).toBe(false);
    // every place beside the route is pulled onto the node by the clamp: nothing is better than the given place
    expect(r).toEqual(keep);
    expect(r.x + r.w).toBeLessThanOrEqual(95);
  });
});

/** The spec of the second review's trial 22: it needs the label retry of the first stage and the repair rounds. */
const TRIAL_22 = {
  title: 'T',
  rows: [{ id: 'r0', label: 'Lane 0' }, { id: 'r1' }],
  columns: [{ id: 'c0' }, { id: 'c1' }, { id: 'c2' }],
  boxes: [
    { id: 'b0', row: 'r0', col: 'c0', label: 'Box 0' },
    { id: 'b1', row: 'r0', col: 'c1', label: 'Box 1' },
    { id: 'b2', row: 'r1', col: 'c2', label: 'Box 2' },
    { id: 'b3', row: 'r0', col: 'c2', label: 'Box 3' },
    { id: 'b4', row: 'r1', col: 'c1', label: 'Box 4' },
  ],
  edges: [
    { id: 'e0', from: 'b3', to: 'b4', label: 'retry after a long wait' },
    { id: 'e1', from: 'b1', to: 'b3', label: 'yes' },
    { id: 'e2', from: 'b4', to: 'b3', label: 'yes' },
    { id: 'e3', from: 'b4', to: 'b3', label: 'no' },
    { id: 'e4', from: 'b1', to: 'b4', label: 'ok' },
    { id: 'e5', from: 'b4', to: 'b1', label: 'retry after a long wait' },
    { id: 'e6', from: 'b0', to: 'b1', label: 'no' },
    { id: 'e7', from: 'b4', to: 'b3', label: 'ok' },
    { id: 'e8', from: 'b4', to: 'b3', label: 'no' },
    { id: 'e9', from: 'b1', to: 'b3', label: 'x' },
    { id: 'e10', from: 'b2', to: 'b1', label: 'ok' },
    { id: 'e11', from: 'b3', to: 'b4', label: 'retry after a long wait' },
    { id: 'e12', from: 'b3', to: 'b4', label: 'retry after a long wait' },
    { id: 'e13', from: 'b3', to: 'b2', label: 'retry after a long wait' },
    { id: 'e14', from: 'b4', to: 'b0', label: 'ok' },
  ],
};

/** Boxes and routes only: the first layout without its label retry differs from it in label places (and page size). */
const shapeOf = (l: any): string =>
  JSON.stringify({ boxes: l.boxes, routes: l.edges.map((e: any) => e.points) });

/**
 * For every clock reading n at which the deadline passes: TIMEOUT (T), one of the layouts with 0, 1 or 2 repair rounds (f,
 * o, F), or the first layout with its label retry cut short (s: same boxes and routes as f, labels as first placed).
 */
async function clockSweep(raw: unknown): Promise<string> {
  const json = async (extra: Record<string, unknown>) =>
    JSON.stringify((await layoutOfSpec(raw, extra)).layout);
  const first = await json({ maxRepairRounds: 0 });
  const firstShape = shapeOf(JSON.parse(first));
  const kinds = new Map<string, string>([
    [first, 'f'],
    [await json({ maxRepairRounds: 1 }), 'o'],
    [await json({}), 'F'],
  ]);
  let total = 0;
  await layoutOfSpec(raw, { deadline: 1, now: () => (total++, 0) });
  let out = '';
  for (let n = 0; n <= total; n++) {
    let calls = 0;
    try {
      const got = await json({ deadline: 1, now: () => (++calls > n ? 2 : 0) });
      out += kinds.get(got) ?? (shapeOf(JSON.parse(got)) === firstShape ? 's' : '?');
    } catch (e: any) {
      if (e?.code !== 'TIMEOUT') throw e;
      out += 'T';
    }
  }
  return out;
}

describe('M2: once the layout is complete, the clock never turns it into TIMEOUT', () => {
  for (const [name, raw] of [
    ['trial 22 (stage-1 retry and repair)', TRIAL_22],
    ['TRANSFER-STATES', transferStates()],
  ] as const)
    it(`${name}: TIMEOUT up to some reading, then always a complete layout (first or repaired)`, async () => {
      const sweep = await clockSweep(raw);
      expect(sweep, 'only TIMEOUT or a known layout').toMatch(/^[TsfoF]+$/);
      // monotonic: never TIMEOUT for a reading larger than one that succeeded (and a cut label retry only before the first
      // layout is complete)
      expect(sweep, sweep).toMatch(/^T*s*[foF]+$/);
      expect(sweep.endsWith('F'), 'with every reading the full layout').toBe(true);
    }, 600_000);
});

describe('L1: a stub never slides when the bend after it lies on its line', () => {
  it('the second review spec (two boxes in one cell, every side used) has no slanted segment', async () => {
    const raw = {
      title: 'G',
      rows: [{ id: 'r0', label: 'Row 0' }],
      columns: [{ id: 'c0' }, { id: 'c1' }, { id: 'c2' }],
      boxes: [
        { id: 'b0', row: 'r0', col: 'c1', label: 'Box', shape: 'diamond' },
        { id: 'b1', row: 'r0', col: 'c1', label: 'A' },
      ],
      edges: [
        { id: 'e0', from: 'b1', to: 'b0', enter: 'n', label: 'ok' },
        { id: 'e1', from: 'b0', to: 'b1', exit: 'e', enter: 's', label: 'refund refused' },
        { id: 'e2', from: 'b1', to: 'b0', exit: 'w' },
        { id: 'e3', from: 'b0', to: 'b1', exit: 's', enter: 'w' },
        { id: 'e4', from: 'b1', to: 'b0', exit: 's', label: 'ok' },
        { id: 'e5', from: 'b0', to: 'b1', enter: 'w', label: 'ok' },
        { id: 'e6', from: 'b0', to: 'b1', exit: 'w', enter: 'w', label: 'refund refused' },
        { id: 'e7', from: 'b1', to: 'b0', exit: 'e', label: 'refund refused' },
      ],
    };
    const { layout } = await layoutOfSpec(raw);
    const slanted: string[] = [];
    layout.edges.forEach((e: any, k: number) => {
      const pts = e.points as [number, number][];
      if (pts.length < 3) return;
      for (let i = 0; i + 1 < pts.length; i++)
        if (pts[i]![0] !== pts[i + 1]![0] && pts[i]![1] !== pts[i + 1]![1])
          slanted.push(`edge ${k}: ${JSON.stringify(pts)}`);
    });
    expect(slanted).toEqual([]);
  });
});

// ---------- L3: separateStubs on generated orthogonal routes --------------------------------------------------------

type Pt = [number, number];
/** A 3 x 3 grid of 60 x 40 boxes, 100 px apart. */
const BOXES = Array.from({ length: 9 }, (_, i) => ({
  x: 20 + 100 * (i % 3),
  y: 20 + 100 * Math.floor(i / 3),
  w: 60,
  h: 40,
  r0: Math.floor(i / 3),
  r1: Math.floor(i / 3),
  c0: i % 3,
  c1: i % 3,
  shape: 'rounded',
}));
const routeArb = fc.record({
  a: fc.nat(8),
  b: fc.nat(8),
  vertical: fc.boolean(),
  pa: fc.nat(4),
  pb: fc.nat(4),
  mid: fc.nat(5),
});
type RouteSpec = { a: number; b: number; vertical: boolean; pa: number; pb: number; mid: number };
/** East side to west side (or south to north): port, bend, bend, port; few port places, so stubs often share a line. */
const routeOf = (r: RouteSpec): Pt[] => {
  const A = BOXES[r.a]!;
  const B = BOXES[r.b]!;
  if (r.vertical) {
    const x0 = A.x + 6 + 12 * r.pa;
    const y1 = A.y + A.h + 8 + 4 * r.mid;
    const x2 = B.x + 6 + 12 * r.pb;
    return [
      [x0, A.y + A.h],
      [x0, y1],
      [x2, y1],
      [x2, B.y],
    ];
  }
  const y0 = A.y + 6 + 6 * r.pa;
  const x1 = A.x + A.w + 8 + 4 * r.mid;
  const y2 = B.y + 6 + 6 * r.pb;
  return [
    [A.x + A.w, y0],
    [x1, y0],
    [x1, y2],
    [B.x, y2],
  ];
};

/** Segments of two routes on one line over more than 1 px. */
const overlapsOf = (a: Pt[], b: Pt[]): number => {
  let n = 0;
  for (let i = 0; i + 1 < a.length; i++)
    for (let j = 0; j + 1 < b.length; j++) {
      const [p, q] = [a[i]!, a[i + 1]!];
      const [r, s] = [b[j]!, b[j + 1]!];
      const h = p[1] === q[1] && r[1] === s[1] && p[1] === r[1];
      const v = p[0] === q[0] && r[0] === s[0] && p[0] === r[0];
      if (!h && !v) continue;
      const ax = h ? 0 : 1;
      const lo = Math.max(Math.min(p[ax], q[ax]), Math.min(r[ax], s[ax]));
      const hi = Math.min(Math.max(p[ax], q[ax]), Math.max(r[ax], s[ax]));
      if (hi - lo > 1) n++;
    }
  return n;
};
/** C20: segments on lines less than 8 px apart that do not overlap and leave less than 24 px between their ends. */
const endToEndOf = (a: Pt[], b: Pt[]): number => {
  let n = 0;
  for (let i = 0; i + 1 < a.length; i++)
    for (let j = 0; j + 1 < b.length; j++) {
      const [p, q] = [a[i]!, a[i + 1]!];
      const [r, s] = [b[j]!, b[j + 1]!];
      const h = p[1] === q[1] && r[1] === s[1] && p[0] !== q[0] && r[0] !== s[0];
      const v = p[0] === q[0] && r[0] === s[0] && p[1] !== q[1] && r[1] !== s[1];
      if (!h && !v) continue;
      const ax = h ? 0 : 1;
      if (Math.abs(p[1 - ax]! - r[1 - ax]!) >= 8) continue;
      const lo = Math.max(Math.min(p[ax]!, q[ax]!), Math.min(r[ax]!, s[ax]!));
      const hi = Math.min(Math.max(p[ax]!, q[ax]!), Math.max(r[ax]!, s[ax]!));
      if (hi - lo <= 1 && lo - hi < 24) n++;
    }
  return n;
};
/** Per pair of edges: crossings, overlaps and end-to-end pairs (an overlap can hide a crossing of two routes that swap sides on it). */
const meetings = (routes: Pt[][]): number[] => {
  const out: number[] = [];
  for (let i = 0; i < routes.length; i++)
    for (let j = i + 1; j < routes.length; j++)
      out.push(
        countCrossings([routes[i]!, routes[j]!]) +
          overlapsOf(routes[i]!, routes[j]!) +
          endToEndOf(routes[i]!, routes[j]!),
      );
  return out;
};

describe('L3: separating stubs never adds a crossing (an overlap that hid one may become it)', () => {
  it('generated routes: no pair of edges meets more often; no slanted segment; ends stay on their box side', () => {
    let runs = 0;
    fc.assert(
      fc.property(fc.array(routeArb, { minLength: 2, maxLength: 16 }), (list) => {
        runs++;
        const before = list.map(routeOf);
        const routes = before.map((pts) => pts.map((p) => [p[0], p[1]] as Pt));
        separateStubs({
          routes,
          from: list.map((r) => r.a),
          to: list.map((r) => r.b),
          movable: list.map(() => true),
          rects: BOXES,
          tick: () => {},
        });
        const msg = JSON.stringify(list);
        // no pair of edges meets more often; an overlap may become a crossing of the same two edges
        const was = meetings(before);
        meetings(routes).forEach((n, i) => expect(n, msg).toBeLessThanOrEqual(was[i]!));
        // so a new crossing only ever replaces an overlap or an end-to-end pair that was removed
        const overlaps = (rs: Pt[][]): number =>
          rs.reduce(
            (n, a, x) =>
              n + rs.slice(x + 1).reduce((m, b) => m + overlapsOf(a, b) + endToEndOf(a, b), 0),
            0,
          );
        expect(countCrossings(routes) - countCrossings(before), msg).toBeLessThanOrEqual(
          overlaps(before) - overlaps(routes),
        );
        routes.forEach((pts, k) => {
          for (let i = 0; i + 1 < pts.length; i++)
            expect(
              pts[i]![0] === pts[i + 1]![0] || pts[i]![1] === pts[i + 1]![1],
              `slanted ${k} ${msg}`,
            ).toBe(true);
          // the port moves along its side: the side's coordinate is unchanged
          const axis = list[k]!.vertical ? 1 : 0;
          expect(pts[0]![axis], msg).toBe(before[k]![0]![axis]);
          expect(pts[pts.length - 1]![axis], msg).toBe(before[k]![pts.length - 1]![axis]);
        });
      }),
      { numRuns: 400, seed: 20261211, interruptAfterTimeLimit: 120_000 },
    );
    expect(runs).toBe(400);
  }, 180_000);
});

// ---------- L4: stats.unattachedLabels -------------------------------------------------------------------------------

/** Four labelled self-loops on one node in draw mode: ELK puts some of their labels where they are not attached. */
const SELF_LOOPS = {
  version: 1,
  directed: true,
  nodes: [{ id: 'n0', label: 'N0' }],
  edges: [0, 1, 2, 3].map((i) => ({
    source: 'n0',
    target: 'n0',
    label: `self loop label number ${i}`,
  })),
  draw: { title: 'Loops' },
};

describe('L4: stats.unattachedLabels counts the labels left unattached, and only then', () => {
  let srv: Server;
  beforeAll(async () => {
    srv = await startServer();
  }, 90_000);
  afterAll(async () => {
    await srv?.close();
  });
  it('absent for LEDGER (draw mode, every label attached) and for a plain graph', async () => {
    const d = await renderIn(ledger(), { engine: 'elk', format: 'svg' });
    expect(d.result.stats).not.toHaveProperty('unattachedLabels');
    const plain = { ...SELF_LOOPS, draw: undefined };
    delete (plain as any).draw;
    const p = await renderIn(plain, { engine: 'elk', format: 'svg' });
    expect(p.result.stats).not.toHaveProperty('unattachedLabels');
  }, 120_000);
  it('a crafted detached case: the count and a warning that holds no label text', async () => {
    const r = await callTool(srv, 'render_graph', {
      graph: SELF_LOOPS,
      engine: 'elk',
      format: 'svg',
      preview: false,
    });
    expect(r.isError, JSON.stringify(r).slice(0, 400)).toBeFalsy();
    const sc = r.structuredContent;
    expect(sc.stats.unattachedLabels).toBeGreaterThan(0);
    const warnings: string[] = sc.warnings ?? [];
    const w = warnings.filter((s) => /edge label\(s\) found no place/.test(s));
    expect(w).toHaveLength(1);
    expect(w[0]).toMatch(new RegExp(`^${sc.stats.unattachedLabels} edge label`));
    for (const s of warnings) expect(s).not.toMatch(/self loop|label number|N0|Loops/);
  }, 120_000);
});
