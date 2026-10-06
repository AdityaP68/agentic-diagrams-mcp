import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DiagramError } from '../../src/errors.ts';
import { GraphSchema } from '../../src/ir/schema.ts';
import { collapse, filter, focus, reduce } from '../../src/graph/transform.ts';
import { mkGraph, naiveReach } from '../helpers/m4-graph.ts';

const pairs = (g: ReturnType<typeof mkGraph>) => g.edges.map((e) => `${e.source}>${e.target}`);
const none = () => undefined;

const FOLDERS = mkGraph(
  ['src/a/x.ts', 'src/a/y.ts', 'src/b/z.ts', 'lib/q.ts', 'root.ts', 'ext:foo', 'unresolved:gone'],
  [
    ['src/a/x.ts', 'src/a/y.ts'],
    ['src/a/x.ts', 'src/b/z.ts'],
    ['src/a/y.ts', 'src/b/z.ts'],
    ['src/b/z.ts', 'lib/q.ts'],
    ['lib/q.ts', 'ext:foo'],
    ['root.ts', 'src/a/x.ts'],
    ['src/a/x.ts', 'ext:foo'],
    { s: 'src/b/z.ts', t: 'unresolved:gone', unresolved: true },
    { s: 'src/a/y.ts', t: 'unresolved:gone', unresolved: true },
  ],
  { groups: true, kinds: { 'ext:foo': 'package', 'unresolved:gone': 'unresolved' } },
);

describe('collapse', () => {
  it('collapses to depth 1 with aggregated counts, keeping externals and unresolved nodes', () => {
    const r = collapse(FOLDERS, { by: 'path', depth: 1 });
    expect(r.graph.nodes.map((n) => n.id)).toEqual([
      'ext:foo',
      'lib',
      'root.ts',
      'src',
      'unresolved:gone',
    ]);
    expect(r.graph.groups).toEqual([]);
    const byPair = Object.fromEntries(r.graph.edges.map((e) => [`${e.source}>${e.target}`, e]));
    expect(Object.keys(byPair).sort()).toEqual([
      'lib>ext:foo',
      'root.ts>src',
      'src>ext:foo',
      'src>lib',
      'src>unresolved:gone',
    ]);
    expect(byPair['src>unresolved:gone']).toMatchObject({ unresolved: true, attrs: { count: 2 } });
    expect(byPair['src>lib']!.attrs.count).toBe(1);
    const src = r.graph.nodes.find((n) => n.id === 'src')!;
    expect(src).toMatchObject({
      kind: 'folder',
      label: 'src',
      attrs: { files: 3, internalEdges: 3, collapsed: true },
    });
    expect(r.stats).toMatchObject({
      op: 'collapse',
      nodesBefore: 7,
      nodesAfter: 5,
      internalEdges: 3,
    });
    expect(GraphSchema.safeParse(r.graph).success).toBe(true);
  });
  it('collapses to depth 2 (shallower directories collapse into themselves)', () => {
    const r = collapse(FOLDERS, { by: 'path', depth: 2 });
    expect(r.graph.nodes.map((n) => n.id)).toEqual([
      'ext:foo',
      'lib',
      'root.ts',
      'src/a',
      'src/b',
      'unresolved:gone',
    ]);
    const e = r.graph.edges.find((x) => x.source === 'src/a' && x.target === 'src/b')!;
    expect(e.attrs.count).toBe(2);
    expect(r.graph.nodes.find((n) => n.id === 'src/a')!.attrs.internalEdges).toBe(1);
  });
  it('collapses by group depth and keeps ungrouped nodes', () => {
    const r = collapse(FOLDERS, { by: 'group', depth: 1 });
    expect(r.graph.nodes.map((n) => n.id)).toEqual([
      'ext:foo',
      'lib',
      'root.ts',
      'src',
      'unresolved:gone',
    ]);
  });
  it('sums existing counts, marks mixed kinds, and avoids id clashes', () => {
    const g = mkGraph(
      ['d/a', 'd/b', 'e/c', 'd'],
      [
        { s: 'd/a', t: 'e/c', kind: 'import', attrs: { count: 3, typeOnly: true } },
        { s: 'd/b', t: 'e/c', kind: 'call', attrs: { count: 2, typeOnly: true } },
      ],
    );
    const r = collapse(g, { by: 'path', depth: 1 });
    expect(r.graph.nodes.map((n) => n.id)).toEqual(['d', 'd/', 'e']);
    const e = r.graph.edges[0]!;
    expect(e).toMatchObject({
      source: 'd/',
      target: 'e',
      kind: 'mixed',
      attrs: { count: 5, typeOnly: true },
    });
  });
  it('conserves the edge count (property)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: 0, max: 7 }), fc.integer({ min: 0, max: 7 })), {
          maxLength: 25,
        }),
        fc.integer({ min: 1, max: 3 }),
        (es, depth) => {
          const ids = Array.from({ length: 8 }, (_, i) => `f${i % 3}/g${i % 2}/n${i}`);
          const g = mkGraph(
            ids,
            es.map(([a, b]) => [ids[a]!, ids[b]!] as [string, string]),
          );
          const r = collapse(g, { by: 'path', depth });
          const total =
            r.graph.edges.reduce((a, e) => a + (e.attrs.count as number), 0) +
            (r.stats.internalEdges as number);
          expect(total).toBe(g.edges.length);
          expect(GraphSchema.safeParse(r.graph).success).toBe(true);
        },
      ),
    );
  });
});

describe('filter', () => {
  it('applies globs, kinds and hideExternals, and prunes groups', () => {
    const r = filter(FOLDERS, { include: ['src/**', 'ext:*'], hideExternals: true });
    expect(r.graph.nodes.map((n) => n.id)).toEqual(['src/a/x.ts', 'src/a/y.ts', 'src/b/z.ts']);
    expect(pairs(r.graph)).toEqual([
      'src/a/x.ts>src/a/y.ts',
      'src/a/x.ts>src/b/z.ts',
      'src/a/y.ts>src/b/z.ts',
    ]);
    expect(r.graph.groups.map((x) => x.id)).toEqual(['src', 'src/a', 'src/b']);
    expect(GraphSchema.safeParse(r.graph).success).toBe(true);
  });
  it('excludes by glob, hides unresolved, drops isolated nodes, filters edge kinds and type-only edges', () => {
    const a = filter(FOLDERS, { exclude: ['src/b/**'], hideUnresolved: true });
    expect(a.graph.nodes.map((n) => n.id)).not.toContain('src/b/z.ts');
    expect(a.graph.nodes.map((n) => n.id)).not.toContain('unresolved:gone');
    const g = mkGraph(
      ['a', 'b', 'c', 'd'],
      [
        { s: 'a', t: 'b', kind: 'import' },
        { s: 'b', t: 'c', kind: 'call' },
        { s: 'a', t: 'c', attrs: { typeOnly: true } },
      ],
    );
    expect(pairs(filter(g, { edgeKinds: ['call'] }).graph)).toEqual(['b>c']);
    expect(pairs(filter(g, { excludeEdgeKinds: ['call'], excludeTypeOnly: true }).graph)).toEqual([
      'a>b',
    ]);
    expect(
      filter(g, { edgeKinds: ['call'], dropIsolated: true }).graph.nodes.map((n) => n.id),
    ).toEqual(['b', 'c']);
  });
  it('reports bad globs as INVALID_INPUT', () => {
    expect(() => filter(FOLDERS, { include: ['a'.repeat(400)] })).toThrow(DiagramError);
  });
});

describe('focus', () => {
  const chain = mkGraph(
    ['a', 'b', 'c', 'd', 'e'],
    [
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'd'],
      ['d', 'e'],
      ['a', 'c'],
    ],
  );
  it('keeps nodes within k hops and the induced edges', () => {
    expect(
      focus(chain, { node: 'b', hops: 0, direction: 'both' }).graph.nodes.map((n) => n.id),
    ).toEqual(['b']);
    const one = focus(chain, { node: 'b', hops: 1, direction: 'both' }).graph;
    expect(one.nodes.map((n) => n.id)).toEqual(['a', 'b', 'c']);
    expect(pairs(one)).toEqual(['a>b', 'a>c', 'b>c']);
    expect(one.meta).toMatchObject({ focus: 'b', focusHops: 1 });
    expect(
      focus(chain, { node: 'b', hops: 2, direction: 'out' }).graph.nodes.map((n) => n.id),
    ).toEqual(['b', 'c', 'd']);
    expect(
      focus(chain, { node: 'c', hops: 1, direction: 'in' }).graph.nodes.map((n) => n.id),
    ).toEqual(['a', 'b', 'c']);
  });
  it('rejects unknown nodes', () => {
    expect(() => focus(chain, { node: 'zz', hops: 1, direction: 'both' })).toThrow(DiagramError);
  });
  it('matches a naive BFS (property)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: 0, max: 6 }), fc.integer({ min: 0, max: 6 })), {
          maxLength: 20,
        }),
        fc.integer({ min: 0, max: 4 }),
        fc.constantFrom('in', 'out', 'both' as const),
        (es, hops, direction) => {
          const ids = Array.from({ length: 7 }, (_, i) => `n${i}`);
          const g = mkGraph(
            ids,
            es.map(([a, b]) => [ids[a]!, ids[b]!] as [string, string]),
          );
          let frontier = new Set(['n0']);
          const seen = new Set(['n0']);
          for (let h = 0; h < hops; h++) {
            const next = new Set<string>();
            for (const e of g.edges)
              for (const [from, to, dir] of [
                [e.source, e.target, 'out'],
                [e.target, e.source, 'in'],
              ] as const)
                if (
                  (direction === 'both' || direction === dir) &&
                  frontier.has(from) &&
                  !seen.has(to)
                )
                  next.add(to);
            for (const x of next) seen.add(x);
            frontier = next;
          }
          const r = focus(g, { node: 'n0', hops, direction });
          expect(r.graph.nodes.map((n) => n.id)).toEqual([...seen].sort());
        },
      ),
    );
  });
});

describe('reduce', () => {
  it('removes redundant edges of a DAG', () => {
    const g = mkGraph(
      ['a', 'b', 'c', 'd'],
      [
        ['a', 'b'],
        ['b', 'c'],
        ['a', 'c'],
        ['c', 'd'],
        ['a', 'd'],
        ['b', 'd'],
      ],
    );
    const r = reduce(g, {}, none);
    expect(pairs(r.graph)).toEqual(['a>b', 'b>c', 'c>d']);
    expect(r.stats.removedEdges).toBe(3);
  });
  it('keeps every edge inside a cycle and reduces between components', () => {
    const g = mkGraph(
      ['x', 'y', 'z', 'w'],
      [
        ['x', 'y'],
        ['y', 'x'],
        ['y', 'z'],
        ['z', 'w'],
        ['x', 'w'],
        ['y', 'w'],
      ],
    );
    const r = reduce(g, {}, none);
    expect(pairs(r.graph)).toEqual(['x>y', 'y>x', 'y>z', 'z>w']);
    expect(r.stats).toMatchObject({ removedEdges: 2, components: 3, cyclicComponents: 1 });
  });
  it('never removes unresolved edges or edges of other kinds', () => {
    const g = mkGraph(
      ['a', 'b', 'c', 'u'],
      [
        ['a', 'b'],
        ['b', 'c'],
        { s: 'a', t: 'c', kind: 'other' },
        { s: 'b', t: 'u', unresolved: true },
        { s: 'a', t: 'u', unresolved: true },
      ],
    );
    expect(pairs(reduce(g, { edgeKinds: ['import'] }, none).graph)).toContain('a>c');
    expect(pairs(reduce(g, {}, none).graph)).not.toContain('a>c');
    expect(pairs(reduce(g, {}, none).graph)).toContain('a>u');
  });
  it('preserves reachability and leaves no redundant edge on DAGs (property)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: 0, max: 7 }), fc.integer({ min: 0, max: 7 })), {
          maxLength: 30,
        }),
        (es) => {
          const ids = Array.from({ length: 8 }, (_, i) => `n${i}`);
          const ps = [
            ...new Set(
              es
                .filter(([a, b]) => a !== b)
                .map(([a, b]) => `${ids[Math.min(a, b)]!}>${ids[Math.max(a, b)]!}`),
            ),
          ].map((s) => s.split('>') as [string, string]);
          const g = mkGraph(ids, ps);
          const r = reduce(g, {}, none).graph;
          const before = naiveReach(ids, ps);
          const rp = r.edges.map((e) => [e.source, e.target] as [string, string]);
          const after = naiveReach(ids, rp);
          for (const i of ids)
            expect([...after.get(i)!].sort()).toEqual([...before.get(i)!].sort());
          // minimal: dropping any remaining edge changes reachability
          for (let k = 0; k < rp.length; k++) {
            const without = naiveReach(
              ids,
              rp.filter((_, j) => j !== k),
            );
            expect(without.get(rp[k]![0])!.has(rp[k]![1])).toBe(false);
          }
        },
      ),
    );
  });
});
