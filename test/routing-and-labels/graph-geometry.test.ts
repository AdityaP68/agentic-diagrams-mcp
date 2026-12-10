/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec routing-and-labels.md section 3 (B2-B4) and section 4 (LEDGER): the seam `graphGeometry(graph, { engine: "elk" })`
// of src/render/geometry.ts and the pictures it describes. Labels are attached (B2), no route runs through a node (B3),
// fewer crossings (B4), bounds and determinism (section 6). LEDGER is written by task 1; its tests fail until then.
import { describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { renderIn } from '../helpers/draw.ts';
import {
  L_BEFORE,
  MRS_BEFORE,
  SS_BEFORE,
  bigDrawGraph,
  geometryAttachedProblems,
  geometryCrossings,
  geometryOf,
  labelMeetings,
  ledger,
  memberRowsSheet,
  routeThroughNodeProblems,
  shapeSheetGraph,
  longGraph,
  WORDS_100,
  type Geometry,
} from '../helpers/routing-and-labels.ts';

const SHEETS: [string, () => any, number][] = [
  ['member-rows-sheet', memberRowsSheet, MRS_BEFORE],
  ['shape-sheet', shapeSheetGraph, SS_BEFORE],
];
const idOf = (g: any) => (i: number) => String(g.edges[i]?.id ?? g.edges[i]?.source ?? i);

describe('the LEDGER fixture (spec section 4)', () => {
  it('is valid IR in draw mode: 14 tables with member rows, 18 or more foreign keys with crow ends and a label, 2 dashed edges, 4 groups', () => {
    const g = ledger();
    const parsed = GraphSchema.parse(g);
    const withRows = parsed.nodes.filter((n: any) =>
      (n.draw?.compartments ?? []).some((c: any) => (c.rows ?? []).length > 0),
    );
    expect(withRows.length).toBe(14);
    expect(parsed.groups.length).toBe(4);
    const crow = (e: any) =>
      String(e.draw?.head ?? '').startsWith('crow-') &&
      String(e.draw?.tail ?? '').startsWith('crow-');
    const fks = parsed.edges.filter(
      (e: any) => crow(e) && typeof e.label === 'string' && e.label.length > 0,
    );
    expect(fks.length).toBeGreaterThanOrEqual(18);
    const dashed = parsed.edges.filter((e: any) => e.draw?.style === 'dashed');
    expect(dashed.length).toBe(2);
    for (const n of parsed.nodes) expect((n.label ?? '').length).toBeGreaterThan(0);
  });

  it('renders on ELK within limits (no error, a PNG)', async () => {
    const d = await renderIn(ledger(), { engine: 'elk', format: 'both' });
    expect(d.svg.length).toBeGreaterThan(1000);
    expect(d.png?.length ?? 0).toBeGreaterThan(1000);
    expect(d.result.stats.nodes).toBe(ledger().nodes.length);
  }, 120_000);
});

describe('the seam graphGeometry (spec section 3)', () => {
  it('returns width, height and one entry per node, group and edge, indexed by position in the IR arrays', async () => {
    const raw = memberRowsSheet();
    const g = await geometryOf(raw);
    expect(g.width).toBeGreaterThan(0);
    expect(g.height).toBeGreaterThan(0);
    expect(g.nodes.map((n) => n.index)).toEqual(raw.nodes.map((_: any, i: number) => i));
    expect(g.edges.map((e) => e.index)).toEqual(raw.edges.map((_: any, i: number) => i));
    expect(g.groups.map((x) => x.index)).toEqual((raw.groups ?? []).map((_: any, i: number) => i));
    for (const r of [...g.nodes, ...g.groups])
      for (const k of ['x', 'y', 'w', 'h'] as const) expect(Number.isFinite(r[k])).toBe(true);
    for (const e of g.edges) {
      expect(e.points.length).toBeGreaterThanOrEqual(2);
      for (const p of e.points) expect(p.length).toBe(2);
    }
  });

  it('is pure: the same input gives the same bytes twice, and the theme option is accepted', async () => {
    const a = await geometryOf(memberRowsSheet());
    const b = await geometryOf(memberRowsSheet());
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    const c = await geometryOf(memberRowsSheet(), { theme: 'dark' });
    expect(c.nodes.length).toBe(a.nodes.length);
  });

  it('throws on a graph that is not in draw mode', async () => {
    const plain = longGraph('x', { plain: true });
    await expect((async () => await geometryOf(plain))()).rejects.toThrow();
  });

  it('accepts a graph in draw mode through a graph-level draw block alone', async () => {
    const g: Geometry = await geometryOf(longGraph(WORDS_100));
    expect(g.edges.length).toBe(1);
    expect(g.edges[0]!.label, 'the label of the only edge is in the seam').toBeTruthy();
  });
});

describe('B2: every edge label of the draw-mode ELK graphs is attached and meets no other label', () => {
  for (const [name, make] of SHEETS)
    it(name, async () => {
      const raw = make();
      const g = await geometryOf(raw);
      expect(geometryAttachedProblems(g, idOf(raw))).toEqual([]);
      expect(labelMeetings(g)).toEqual([]);
    });

  it('LEDGER', async () => {
    const raw = ledger();
    const g = await geometryOf(raw);
    expect(
      g.edges.filter((e) => e.label).length,
      'LEDGER has labelled edges',
    ).toBeGreaterThanOrEqual(18);
    expect(geometryAttachedProblems(g, idOf(raw))).toEqual([]);
    expect(labelMeetings(g)).toEqual([]);
  }, 120_000);
});

describe('B3: no edge route meets a node rect other than its own source and target', () => {
  for (const [name, make] of SHEETS.slice(0, 1))
    it(name, async () => {
      const raw = make();
      expect(routeThroughNodeProblems(raw, await geometryOf(raw))).toEqual([]);
    });

  it('LEDGER', async () => {
    const raw = ledger();
    expect(routeThroughNodeProblems(raw, await geometryOf(raw))).toEqual([]);
  }, 120_000);
});

describe('B4: fewer crossings', () => {
  it('LEDGER: at most L_before - 1 (L_before is recorded by task 1 in the helper)', async () => {
    expect(
      L_BEFORE,
      'L_before: spec section 5, filled in by task 1 into test/helpers/routing-and-labels.ts',
    ).not.toBeNull();
    const g = await geometryOf(ledger());
    expect(geometryCrossings(g)).toBeLessThanOrEqual((L_BEFORE ?? 0) - 1);
  }, 120_000);

  for (const [name, make, before] of SHEETS)
    it(`${name}: no more than before (${before})`, async () => {
      expect(geometryCrossings(await geometryOf(make()))).toBeLessThanOrEqual(before);
    });
});

describe('bounds and determinism (spec section 6)', () => {
  it('LEDGER geometry is the same bytes twice', async () => {
    const a = await geometryOf(ledger());
    const b = await geometryOf(ledger());
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  }, 120_000);

  it('an ELK draw graph of 200 nodes and 500 edges renders (no timeout) and gives the same bytes twice', async () => {
    const raw = bigDrawGraph(200, 500);
    const t0 = performance.now();
    const a = await renderIn(raw, { engine: 'elk', format: 'svg', timeoutMs: 120_000 });
    const ms = performance.now() - t0;
    expect(a.result.stats.nodes).toBe(200);
    expect(a.result.stats.edges).toBe(500);
    // the before/after layout-time comparison (at most +10 % or +300 ms) is the task 4 benchmark; here only a loose bound
    expect(ms, `render took ${Math.round(ms)} ms`).toBeLessThan(110_000);
    const g = await geometryOf(raw);
    expect(g.edges.length).toBe(500);
    const b = await renderIn(raw, { engine: 'elk', format: 'svg', timeoutMs: 120_000 });
    expect(b.svg).toBe(a.svg);
  }, 400_000);
});
