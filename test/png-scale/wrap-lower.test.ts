/* eslint-disable @typescript-eslint/no-explicit-any */
// Banded lowering (contract: docs/knowledge/spec/png-scale.md sections 3.2-3.5 and 5.1): rows per band with spacer
// rows, W + 2 columns, node boxes at local columns, numbered link pairs for flows that cross a band (cells, clash,
// no-free-cell fallback), edge order, the k-link legend entry, `wrap`, the bands = 1 identity, the canvas invariant
// and the caps. Expectations come from the oracle in test/helpers/png-scale.ts (built on today's lowering of the same
// spec without `layout`) and from hand-derived facts for the small fixtures.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { canvasChecks } from '../../src/diagrams/canvas-checks.ts';
import { parseCanvas } from '../../src/diagrams/canvas.ts';
import { THEMES, arbSpec, clone, loadLower, loadParse, reordered } from '../helpers/process.ts';
import {
  LINK_LEGEND,
  canvasIds,
  chainSpec,
  dispute04,
  disputePanels,
  disputePanelsWrap,
  disputeWrap,
  expectedWrap,
  lowerBoth,
  oneLaneClash,
  tieSpec,
  withLayout,
  withoutLayout,
  worstCase,
  wrapProblems,
} from '../helpers/png-scale.ts';

/** Wrapped lowering checked against the oracle; returns it. */
async function checked(raw: any): Promise<{ wrapped: any; base: any; spec: any }> {
  const r = await lowerBoth(raw);
  expect(wrapProblems(r.wrapped, r.base, expectedWrap(r.spec, r.base))).toEqual([]);
  return r;
}
function invariant(l: any): void {
  const r = parseCanvas(clone(l.canvas));
  expect(r.ok, r.ok ? '' : JSON.stringify(r.issues).slice(0, 400)).toBe(true);
  if (!r.ok) return;
  for (const theme of THEMES) expect(canvasChecks(r.spec, theme)).toEqual([]);
  for (const id of canvasIds(l.canvas)) expect(id.length, id).toBeLessThanOrEqual(64);
  const cv = l.canvas;
  expect(cv.rows.length).toBeLessThanOrEqual(24);
  expect(cv.columns.length).toBeLessThanOrEqual(l.wrap && l.wrap.bands > 1 ? 14 : 24);
  expect(cv.boxes.length).toBeLessThanOrEqual(120);
  expect((cv.edges ?? []).length).toBeLessThanOrEqual(150);
}
/** A box without its cell. */
const lookOf = (b: any): any => {
  const c = clone(b);
  delete c.row;
  delete c.col;
  return c;
};
const rowIds = (l: any): string[] => l.canvas.rows.map((r: any) => r.id);
const boxById = (l: any, id: string): any => l.canvas.boxes.find((b: any) => b.id === id);

describe('the 04 dispute process at maxAspect 2.5 (dispute-wrap.json)', () => {
  it('the fixture is the 04 retest spec plus layout 2.5', async () => {
    const s = disputeWrap();
    expect(s.layout).toEqual({ maxAspect: 2.5 });
    expect(withoutLayout(s)).toStrictEqual(dispute04());
  });

  it('2 bands of 12 columns; links 1 and 2 are flows 15 (mSilent -> wonEarly) and 16 (mReview -> mDecide)', async () => {
    const { wrapped, spec } = await checked(disputeWrap());
    expect(wrapped.wrap.bands).toBe(2);
    expect(wrapped.wrap.met).toBe(true);
    expect(wrapped.wrap.links).toBe(2);
    expect(wrapped.wrap.linkFlow).toEqual([15, 16]);
    expect([spec.flows[15].from, spec.flows[15].to]).toEqual(['mSilent', 'wonEarly']);
    expect([spec.flows[16].from, spec.flows[16].to]).toEqual(['mReview', 'mDecide']);
    expect(wrapped.canvas.columns.map((c: any) => c.id)).toEqual(
      Array.from({ length: 14 }, (_, i) => `c${i}`),
    );
  });

  it('rows: band 0 lanes, gap-1, band 1 lanes with the same labels and colours', async () => {
    const { wrapped, base } = await checked(disputeWrap());
    const ids = ['cust', 'agent', 'disp', 'ledger', 'net', 'merch'];
    expect(rowIds(wrapped)).toEqual([
      ...ids.map((i) => `lane-${i}`),
      'gap-1',
      ...ids.map((i) => `b1-lane-${i}`),
    ]);
    const gap = wrapped.canvas.rows[6];
    expect(gap).toEqual({ id: 'gap-1' });
    for (let i = 0; i < 6; i++) {
      expect(wrapped.canvas.rows[7 + i].label).toBe(base.canvas.rows[i].label);
      expect(wrapped.canvas.rows[7 + i].color).toBe(base.canvas.rows[i].color);
    }
    expect(wrapped.wrap.rowLane).toEqual([0, 1, 2, 3, 4, 5, -1, 0, 1, 2, 3, 4, 5]);
  });

  it('link boxes: x15 then x16, out at c13 of band 0, in at c0 of band 1, digits only', async () => {
    const { wrapped } = await checked(disputeWrap());
    const ids = wrapped.canvas.boxes.slice(-4).map((b: any) => b.id);
    expect(ids).toEqual(['x15-out', 'x15-in', 'x16-out', 'x16-in']);
    // flow 15 leaves mReview (the host of mSilent, lane merch) and lands on wonEarly (lane disp)
    expect(boxById(wrapped, 'x15-out')).toMatchObject({
      row: 'lane-merch',
      col: 'c13',
      shape: 'circle',
      label: '1',
    });
    expect(boxById(wrapped, 'x15-in')).toMatchObject({
      row: 'b1-lane-disp',
      col: 'c0',
      shape: 'circle',
      label: '1',
    });
    // flow 16 also leaves lane merch: that cell is taken, the nearest lane (net, the lower index) is used
    expect(boxById(wrapped, 'x16-out')).toMatchObject({ row: 'lane-net', col: 'c13', label: '2' });
    expect(boxById(wrapped, 'x16-in')).toMatchObject({
      row: 'b1-lane-merch',
      col: 'c0',
      label: '2',
    });
  });

  it('edges: f0..f37 first (f15 and f16 end at their out circles), then f15-in and f16-in', async () => {
    const { wrapped } = await checked(disputeWrap());
    const ids = wrapped.canvas.edges.map((e: any) => e.id);
    expect(ids).toEqual([...Array.from({ length: 38 }, (_, i) => `f${i}`), 'f15-in', 'f16-in']);
    expect(wrapped.canvas.edges[15]).toMatchObject({ from: 'n-mReview', to: 'x15-out' });
    expect(wrapped.canvas.edges[16]).toMatchObject({ from: 'n-mReview', to: 'x16-out' });
    expect(wrapped.canvas.edges[38]).toMatchObject({ from: 'x15-in', to: 'n-wonEarly' });
    expect(wrapped.canvas.edges[39]).toMatchObject({ from: 'x16-in', to: 'n-mDecide' });
  });

  it('the legend ends with k-link', async () => {
    const { wrapped, base } = await checked(disputeWrap());
    expect(wrapped.canvas.legend).toEqual([...(base.canvas.legend ?? []), LINK_LEGEND]);
  });

  it('passes the canvas invariant', async () => {
    invariant((await lowerBoth(disputeWrap())).wrapped);
  });
});

describe('the 04 dispute with panels at maxAspect 1.5 (dispute-panels-wrap.json)', () => {
  it('the fixture is dispute-panels.json plus layout 1.5', async () => {
    const s = disputePanelsWrap();
    expect(s.layout).toEqual({ maxAspect: 1.5 });
    expect(withoutLayout(s)).toStrictEqual(disputePanels());
  });
  it('3 bands of 8 columns, rows 6 x 3 + 2, links in flow order, invariant', async () => {
    const { wrapped } = await checked(disputePanelsWrap());
    expect(wrapped.wrap.bands).toBe(3);
    expect(wrapped.canvas.rows).toHaveLength(20);
    expect(wrapped.canvas.columns).toHaveLength(10);
    expect(rowIds(wrapped).filter((r) => r.startsWith('gap-'))).toEqual(['gap-1', 'gap-2']);
    // flows that cross at column 8 and 16 (placement of the 04 spec): 10, 12, 21, 23, 30 (rework back)
    expect(wrapped.wrap.linkFlow).toEqual([10, 12, 21, 23, 30]);
    invariant(wrapped);
  });
});

describe('cells and fallbacks', () => {
  it('one lane: the second crossing out of band 0 finds no free cell and stays a direct edge, no number used', async () => {
    const { wrapped, base } = await checked(oneLaneClash());
    expect(wrapped.wrap).toEqual({
      bands: 2,
      met: true,
      links: 2,
      rowLane: [0, -1, 0],
      linkFlow: [3, 8],
    });
    expect(wrapped.canvas.boxes.slice(-4).map((b: any) => [b.id, b.row, b.col, b.label])).toEqual([
      ['x3-out', 'lane-a', 'c5', '1'],
      ['x3-in', 'b1-lane-a', 'c0', '1'],
      ['x8-out', 'b1-lane-a', 'c5', '2'],
      ['x8-in', 'lane-a', 'c0', '2'],
    ]);
    expect(wrapped.canvas.edges[7]).toEqual(base.canvas.edges[7]);
    // the rework second segment keeps the dashed style, no label and no tail
    const second = wrapped.canvas.edges.find((e: any) => e.id === 'f8-in');
    expect(second).toMatchObject({ from: 'x8-in', to: 'n-n1' });
    expect(second.style).toBe(base.canvas.edges[8].style);
    expect(second.label).toBeUndefined();
    invariant(wrapped);
  });

  it('three lanes: a taken cell moves to the nearest lane, the lower index first on a tie', async () => {
    const { wrapped } = await checked(tieSpec());
    expect(wrapped.wrap.bands).toBe(2);
    expect(wrapped.wrap.linkFlow).toEqual([3, 7, 8]);
    const facts = wrapped.canvas.boxes.slice(-6).map((b: any) => [b.id, b.row, b.col, b.label]);
    expect(facts).toEqual([
      ['x3-out', 'lane-b', 'c5', '1'],
      ['x3-in', 'b1-lane-b', 'c0', '1'],
      ['x7-out', 'lane-a', 'c5', '2'],
      ['x7-in', 'b1-lane-a', 'c0', '2'],
      ['x8-out', 'lane-c', 'c5', '3'],
      ['x8-in', 'b1-lane-c', 'c0', '3'],
    ]);
    invariant(wrapped);
  });

  it('every node box keeps its look; only row and col change', async () => {
    const { wrapped, base } = await checked(tieSpec());
    base.canvas.boxes.forEach((b: any, j: number) => {
      const w = wrapped.canvas.boxes[j];
      expect(lookOf(w)).toEqual(lookOf(b));
    });
  });

  it('a self flow and same-band flows in both directions are drawn as today', async () => {
    const s = chainSpec(8, 1);
    s.flows.push(
      { from: 'n2', to: 'n2', kind: 'rework' },
      { from: 'n3', to: 'n0', kind: 'rework' },
      { from: 'n6', to: 'n4', kind: 'rework' },
    );
    const { wrapped, base } = await checked(withLayout(s, 3));
    expect(wrapped.wrap.bands).toBe(2);
    for (const k of [7, 8, 9]) expect(wrapped.canvas.edges[k]).toEqual(base.canvas.edges[k]);
  });

  it('the 30-link cap is never passed and link counts stay within the cells (worst case)', async () => {
    const { wrapped } = await checked(worstCase());
    expect(wrapped.wrap.bands).toBe(8);
    expect(wrapped.wrap.links).toBeLessThanOrEqual(30);
    expect(wrapped.wrap.links).toBeLessThanOrEqual(8);
    invariant(wrapped);
  });
});

describe('bands = 1', () => {
  it('met or not, the canvas deep-equals the lowering without layout', async () => {
    for (const raw of [
      withLayout(chainSpec(24, 12), 1), // K = 1, not met
      withLayout(chainSpec(2, 1), 1), // K = 1, not met
      withLayout(chainSpec(6, 2), 6), // met at k = 1
    ]) {
      const { wrapped, base } = await checked(raw);
      expect(wrapped.wrap.bands).toBe(1);
      expect(wrapped.canvas).toEqual(base.canvas);
      expect(wrapped.wrap.links).toBe(0);
      expect(wrapped.wrap.linkFlow).toEqual([]);
    }
  });
});

describe('hostile and bounds', () => {
  it('a 56-character lane id in band 7 gives a 64-character row id that the canvas accepts', async () => {
    const id = `L${'x'.repeat(55)}`;
    const raw = withLayout(
      chainSpec(24, 1, () => id),
      1,
    );
    const { wrapped } = await checked(raw);
    expect(wrapped.wrap.bands).toBe(8);
    expect(rowIds(wrapped)).toContain(`b7-lane-${id}`);
    expect(`b7-lane-${id}`).toHaveLength(64);
    invariant(wrapped);
  });

  it('56-character node ids and a lane label canary: no label text in any id', async () => {
    const s = chainSpec(24, 2);
    s.lanes[0].label = 'Zqx canary lane';
    s.lanes[1].label = 'Zqx canary lane2';
    s.nodes.forEach((n: any, i: number) => {
      const nid = `N${String(i).padStart(2, '0')}${'y'.repeat(53)}`;
      for (const f of s.flows) {
        if (f.from === n.id) f.from = nid;
        if (f.to === n.id) f.to = nid;
      }
      n.id = nid;
      n.label = `Zqx node ${i}`;
    });
    const { wrapped } = await checked(withLayout(s, 1));
    expect(wrapped.wrap.bands).toBeGreaterThan(1);
    for (const id of canvasIds(wrapped.canvas)) expect(id).not.toMatch(/zqx|canary/i);
    invariant(wrapped);
  });

  it('every link box label is decimal digits only, numbered 1..links in box order', async () => {
    for (const raw of [disputeWrap(), disputePanelsWrap(), worstCase(), tieSpec()]) {
      const { wrapped, base } = await lowerBoth(raw);
      const links = wrapped.canvas.boxes.slice(base.canvas.boxes.length);
      expect(links).toHaveLength(2 * wrapped.wrap.links);
      links.forEach((b: any, j: number) => {
        expect(b.label).toMatch(/^[0-9]+$/);
        expect(b.label).toBe(String(Math.floor(j / 2) + 1));
        expect(b.body).toBeUndefined();
      });
    }
  });

  it('the worst case lowers quickly (O(nodes + flows x L))', async () => {
    const lowerProcess = await loadLower();
    const parseProcess = await loadParse();
    const r = parseProcess(worstCase());
    expect(r.ok).toBe(true);
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) lowerProcess(r.spec);
    expect((performance.now() - t0) / 20).toBeLessThan(250);
  });
});

describe('determinism', () => {
  it('two lowerings are identical and the spec is not changed', async () => {
    const lowerProcess = await loadLower();
    const parseProcess = await loadParse();
    const r = parseProcess(disputePanelsWrap());
    expect(r.ok).toBe(true);
    const before = JSON.stringify(r.spec);
    const a = JSON.stringify(lowerProcess(r.spec));
    expect(JSON.stringify(lowerProcess(r.spec))).toBe(a);
    expect(JSON.stringify(r.spec)).toBe(before);
  });
  it('reversed object keys lower to the same value', async () => {
    const a = (await lowerBoth(disputeWrap())).wrapped;
    const b = (await lowerBoth(reordered(disputeWrap()))).wrapped;
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });
});

describe('invariant (property): every valid spec with any valid layout', () => {
  it('generated specs (fixed seed) lower as the oracle says and to a clean canvas', async () => {
    const parseProcess = await loadParse();
    const lowerProcess = await loadLower();
    fc.assert(
      fc.property(
        arbSpec({ plain: false }),
        fc.oneof(fc.constantFrom(1, 1.5, 2, 3, 6), fc.double({ min: 1, max: 6, noNaN: true })),
        (raw, a) => {
          const withL = { ...raw, layout: { maxAspect: a } };
          const p = parseProcess(clone(withL));
          expect(p.ok, JSON.stringify(p.issues)?.slice(0, 400)).toBe(true);
          const q = parseProcess(clone(raw));
          const wrapped = lowerProcess(p.spec);
          const base = lowerProcess(q.spec);
          expect(wrapProblems(wrapped, base, expectedWrap(p.spec, base))).toEqual([]);
          invariant(wrapped);
        },
      ),
      { seed: 20261211, numRuns: 150 },
    );
  }, 60_000);

  it('long chains over 1..4 lanes (many bands, many crossings) stay clean', async () => {
    const cases = fc.sample(
      fc.record({
        C: fc.integer({ min: 2, max: 24 }),
        L: fc.integer({ min: 1, max: 4 }),
        a: fc.double({ min: 1, max: 6, noNaN: true }),
        extra: fc.array(fc.tuple(fc.nat(23), fc.nat(23)), { maxLength: 20 }),
      }),
      { seed: 20261212, numRuns: 80 },
    );
    for (const { C, L, a, extra } of cases) {
      const s = chainSpec(C, L);
      const seen = new Set<string>();
      for (const [x, y] of extra) {
        const from = x % C;
        const to = y % C;
        if (from === to || seen.has(`${from}>${to}`) || to === from + 1) continue;
        seen.add(`${from}>${to}`);
        s.flows.push({ from: `n${from}`, to: `n${to}`, kind: to < from ? 'rework' : 'message' });
      }
      const r = await checked(withLayout(s, a));
      invariant(r.wrapped);
    }
  }, 60_000);
});
