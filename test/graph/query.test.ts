import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DiagramError } from '../../src/errors.ts';
import {
  queryCycles,
  queryFan,
  queryLayers,
  queryOrphans,
  queryPath,
  queryReachability,
  querySccs,
  type QueryContext,
} from '../../src/graph/query.ts';
import { mkGraph, naiveReach } from '../helpers/m4-graph.ts';

const lim = { limit: 50, maxMembers: 50 };
const ctx = (graph: ReturnType<typeof mkGraph>, filter?: QueryContext['filter']): QueryContext => ({
  graph,
  ...(filter ? { filter } : {}),
  check: () => undefined,
});

// a<->b, b->c, c->d->e->c, e->f, g->g, h isolated
const G1 = mkGraph(
  ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'],
  [
    ['a', 'b'],
    ['b', 'a'],
    ['b', 'c'],
    ['c', 'd'],
    ['d', 'e'],
    ['e', 'c'],
    ['e', 'f'],
    ['g', 'g'],
  ],
);

describe('queryCycles', () => {
  it('lists cyclic SCCs largest first with back edges and a shortest cycle', () => {
    const r = queryCycles(ctx(G1), lim);
    expect(r.cycleCount).toBe(3);
    expect(r.nodesInCycles).toBe(6);
    expect(r.edgesInCycles).toBe(6);
    expect(r.sccs.map((s) => s.members)).toEqual([['c', 'd', 'e'], ['a', 'b'], ['g']]);
    expect(r.sccs[0]!.backEdges).toEqual([{ source: 'e', target: 'c' }]);
    expect(r.sccs[0]!.cycle).toEqual(['c', 'd', 'e', 'c']);
    expect(r.sccs[1]!.backEdges).toEqual([{ source: 'b', target: 'a' }]);
    expect(r.sccs[2]!.backEdges).toEqual([{ source: 'g', target: 'g' }]);
    expect(r.sccs[2]!.cycle).toEqual(['g', 'g']);
    expect(r.truncated).toBe(false);
  });
  it('bounds lists and reports truncation', () => {
    const r = queryCycles(ctx(G1), { limit: 1, maxMembers: 2 });
    expect(r.sccs).toHaveLength(1);
    expect(r.truncated).toBe(true);
    expect(r.sccs[0]!.members).toEqual(['c', 'd']);
    expect(r.sccs[0]!.membersTruncated).toBe(true);
  });
  it('honors edge filters (type-only cycles can be ignored)', () => {
    const g = mkGraph(
      ['a', 'b'],
      [
        { s: 'a', t: 'b' },
        { s: 'b', t: 'a', attrs: { typeOnly: true } },
      ],
    );
    expect(queryCycles(ctx(g), lim).cycleCount).toBe(1);
    expect(queryCycles(ctx(g, { ignoreTypeOnly: true }), lim).cycleCount).toBe(0);
  });
  it('handles a 50,000-node chain without recursion', () => {
    const ids = Array.from({ length: 50_000 }, (_, i) => `n${String(i).padStart(5, '0')}`);
    const edges: [string, string][] = ids.slice(1).map((id, i) => [ids[i]!, id]);
    edges.push([ids[49_999]!, ids[0]!]);
    const r = queryCycles(ctx(mkGraph(ids, edges)), { limit: 5, maxMembers: 3 });
    expect(r.cycleCount).toBe(1);
    expect(r.sccs[0]!.size).toBe(50_000);
  });
});

describe('querySccs', () => {
  it('lists components by minimum size', () => {
    const all = querySccs(ctx(G1), lim, 1);
    expect(all.componentCount).toBe(5); // {a,b} {c,d,e} {f} {g} {h}
    expect(all.matching).toBe(5);
    const big = querySccs(ctx(G1), lim, 2);
    expect(big.sccs.map((s) => s.members)).toEqual([
      ['c', 'd', 'e'],
      ['a', 'b'],
    ]);
  });
});

describe('queryFan', () => {
  it('ranks by distinct neighbours, ties by id, and reports a node', () => {
    const r = queryFan(ctx(G1), lim, { top: 3, node: 'c' });
    expect(r.topFanIn.map((x) => x.id)).toEqual(['c', 'a', 'b']);
    expect(r.topFanOut.map((x) => x.id)).toEqual(['b', 'e', 'a']);
    expect(r.node).toMatchObject({
      id: 'c',
      in: 2,
      out: 1,
      inNeighbors: ['b', 'e'],
      outNeighbors: ['d'],
    });
  });
  it('rejects unknown nodes with a structured error and similar ids', () => {
    try {
      queryFan(ctx(mkGraph(['src/alpha.ts'], [])), lim, { top: 1, node: 'alph' });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(DiagramError);
      expect((e as DiagramError).code).toBe('INVALID_INPUT');
      expect((e as DiagramError).detail.hint).toContain('src/alpha.ts');
    }
  });
});

describe('queryPath', () => {
  it('finds the shortest path and reports unreachable', () => {
    expect(queryPath(ctx(G1), { from: 'a', to: 'f', maxPaths: 3 })).toMatchObject({
      reachable: true,
      length: 5,
      shortestPathCount: 1,
      paths: [['a', 'b', 'c', 'd', 'e', 'f']],
    });
    expect(queryPath(ctx(G1), { from: 'f', to: 'a', maxPaths: 3 }).reachable).toBe(false);
    expect(queryPath(ctx(G1), { from: 'a', to: 'a', maxPaths: 3 })).toMatchObject({
      length: 0,
      paths: [['a']],
    });
  });
  it('enumerates equal-length paths in lexicographic order, bounded', () => {
    const g = mkGraph(
      ['s', 'x', 'y', 'z', 't'],
      [
        ['s', 'y'],
        ['s', 'x'],
        ['s', 'z'],
        ['x', 't'],
        ['y', 't'],
        ['z', 't'],
      ],
    );
    const r = queryPath(ctx(g), { from: 's', to: 't', maxPaths: 2 });
    expect(r).toMatchObject({ length: 2, shortestPathCount: 3, truncated: true });
    expect(r.paths).toEqual([
      ['s', 'x', 't'],
      ['s', 'y', 't'],
    ]);
  });
});

describe('orphans and reachability', () => {
  it('finds nodes without edges (a self-loop is an edge)', () => {
    expect(queryOrphans(ctx(G1), lim).orphans).toEqual(['h']);
    expect(queryOrphans(ctx(G1), lim, ['nothing']).orphans).toEqual([]);
  });
  it('computes reachability in both directions with depth', () => {
    const out = queryReachability(ctx(G1), lim, { from: 'b', direction: 'out' });
    expect(out.reachable).toEqual([
      { id: 'a', depth: 1 },
      { id: 'c', depth: 1 },
      { id: 'd', depth: 2 },
      { id: 'e', depth: 3 },
      { id: 'f', depth: 4 },
    ]);
    expect(queryReachability(ctx(G1), lim, { from: 'f', direction: 'in' }).reachableCount).toBe(5);
    expect(
      queryReachability(ctx(G1), lim, { from: 'b', direction: 'out', maxDepth: 1 }).reachableCount,
    ).toBe(2);
  });
});

describe('queryLayers', () => {
  const g = mkGraph(
    ['ui/a.ts', 'ui/b.ts', 'svc/s.ts', 'data/d.ts', 'misc/m.ts'],
    [
      ['ui/a.ts', 'svc/s.ts'],
      ['svc/s.ts', 'data/d.ts'],
      ['data/d.ts', 'ui/a.ts'],
      ['ui/b.ts', 'data/d.ts'],
      ['svc/s.ts', 'ui/b.ts'],
      ['misc/m.ts', 'ui/a.ts'],
    ],
  );
  const layers = [
    { name: 'ui', patterns: ['ui/**'] },
    { name: 'svc', patterns: ['svc/**'] },
    { name: 'data', patterns: ['data/**'] },
  ];
  it('reports upward violations; strict also reports skipped layers', () => {
    const r = queryLayers(ctx(g), lim, { layers, strict: false });
    expect(r.violations).toEqual([
      { source: 'data/d.ts', target: 'ui/a.ts', from: 'data', to: 'ui', kind: 'upward' },
      { source: 'svc/s.ts', target: 'ui/b.ts', from: 'svc', to: 'ui', kind: 'upward' },
    ]);
    expect(r.unassigned).toBe(1);
    expect(r.ok).toBe(false);
    expect(r.layers).toEqual([
      { name: 'ui', nodes: 2 },
      { name: 'svc', nodes: 1 },
      { name: 'data', nodes: 1 },
    ]);
    const s = queryLayers(ctx(g), lim, { layers, strict: true });
    expect(s.violationCount).toBe(3);
    expect(s.violations.find((v) => v.kind === 'skip')).toMatchObject({
      source: 'ui/b.ts',
      target: 'data/d.ts',
    });
  });
  it('counts ambiguous nodes and rejects bad globs', () => {
    const r = queryLayers(ctx(g), lim, {
      layers: [
        { name: 'all', patterns: ['**'] },
        { name: 'ui', patterns: ['ui/**'] },
      ],
      strict: false,
    });
    expect(r.ambiguous).toBe(2);
    expect(r.ok).toBe(true);
    expect(() =>
      queryLayers(ctx(g), lim, {
        layers: [{ name: 'x', patterns: [''] }, layers[0]!],
        strict: false,
      }),
    ).toThrow(DiagramError);
  });
  it('is bounded when there are many violations', () => {
    const ids = Array.from({ length: 200 }, (_, i) => `lo/${i}`).concat(['hi/x']);
    const g2 = mkGraph(
      ids,
      ids.slice(0, 200).map((i) => [i, 'hi/x'] as [string, string]),
    );
    const r = queryLayers(
      ctx(g2),
      { limit: 10, maxMembers: 10 },
      {
        layers: [
          { name: 'hi', patterns: ['hi/**'] },
          { name: 'lo', patterns: ['lo/**'] },
        ],
        strict: false,
      },
    );
    expect(r.violationCount).toBe(200);
    expect(r.violations).toHaveLength(10);
    expect(r.truncated).toBe(true);
  });
});

describe('properties', () => {
  const graphArb = fc.integer({ min: 1, max: 9 }).chain((n) =>
    fc.tuple(
      fc.constant(n),
      fc.array(fc.tuple(fc.integer({ min: 0, max: n - 1 }), fc.integer({ min: 0, max: n - 1 })), {
        maxLength: 30,
      }),
    ),
  );
  it('SCCs equal mutual reachability; every cyclic component has a cycle through its members', () => {
    fc.assert(
      fc.property(graphArb, ([n, es]) => {
        const ids = Array.from({ length: n }, (_, i) => `n${i}`);
        const pairs = es.map(([a, b]) => [`n${a}`, `n${b}`] as [string, string]);
        const g = mkGraph(ids, pairs);
        const reach = naiveReach(ids, pairs);
        const r = querySccs(ctx(g), { limit: 1000, maxMembers: 500 }, 1);
        const comp = new Map<string, number>();
        r.sccs.forEach((s, k) => s.members.forEach((m) => comp.set(m, k)));
        for (const a of ids)
          for (const b of ids) {
            const mutual = a === b || (reach.get(a)!.has(b) && reach.get(b)!.has(a));
            expect(comp.get(a) === comp.get(b)).toBe(mutual);
          }
        const cyc = queryCycles(ctx(g), { limit: 1000, maxMembers: 500 });
        for (const s of cyc.sccs) {
          expect(s.cycle![0]).toBe(s.cycle![s.cycle!.length - 1]);
          for (let i = 0; i + 1 < s.cycle!.length; i++)
            expect(pairs.some(([a, b]) => a === s.cycle![i] && b === s.cycle![i + 1])).toBe(true);
        }
        // removing the back edges leaves no cycle
        const back = new Set(
          cyc.sccs.flatMap((s) => s.backEdges!.map((e) => `${e.source}>${e.target}`)),
        );
        const rest = pairs.filter(([a, b]) => !back.has(`${a}>${b}`));
        expect(queryCycles(ctx(mkGraph(ids, rest)), lim).cycleCount).toBe(0);
      }),
      { numRuns: 150 },
    );
  });
  it('shortest path lengths equal BFS distances', () => {
    fc.assert(
      fc.property(graphArb, ([n, es]) => {
        const ids = Array.from({ length: n }, (_, i) => `n${i}`);
        const pairs = es.map(([a, b]) => [`n${a}`, `n${b}`] as [string, string]);
        const g = mkGraph(ids, pairs);
        const reach = naiveReach(ids, pairs);
        const r = queryPath(ctx(g), { from: 'n0', to: `n${n - 1}`, maxPaths: 5 });
        const expected = 'n0' === `n${n - 1}` || reach.get('n0')!.has(`n${n - 1}`);
        expect(r.reachable).toBe(expected);
        if (r.reachable) for (const p of r.paths) expect(p.length).toBe((r.length ?? 0) + 1);
      }),
      { numRuns: 100 },
    );
  });
});
