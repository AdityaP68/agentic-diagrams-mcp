// Unit tests of the readable pass (src/graph/readable.ts): the depth choice, kept nodes, the cap on attempts and the
// time limit, and the two sums that must hold at every depth (merged + kept = from.nodes; drawn weight + internal
// weight = from.weight) over random path graphs. The tool-level tests are in test/readable.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DiagramError } from '../../src/errors.ts';
import { GraphSchema, type Graph } from '../../src/ir/schema.ts';
import {
  MAX_ATTEMPT_DEPTH,
  maxCollapsibleFolderDepth,
  readableCollapse,
  totalWeight,
} from '../../src/graph/readable.ts';
import { dress } from '../../src/graph/dress.ts';
import { collapse, edgeWeight } from '../../src/graph/transform.ts';

const FAR = Date.now() + 3_600_000;
const mk = (nodes: Record<string, unknown>[], edges: Record<string, unknown>[] = []): Graph =>
  GraphSchema.parse({ version: 1, directed: true, nodes, edges, groups: [], meta: {} });
const file = (id: string) => ({ id, label: id.split('/').pop(), kind: 'file' });
const edge = (source: string, target: string, count?: number) => ({
  source,
  target,
  kind: 'import',
  ...(count === undefined ? {} : { attrs: { count } }),
});
const opts = { by: 'path' as const, threshold: 60, deadline: FAR };

describe('readableCollapse', () => {
  it('returns a graph at or under the threshold as it is', () => {
    const g = mk([file('a/x.ts'), file('b/y.ts')], [edge('a/x.ts', 'b/y.ts')]);
    const r = readableCollapse(g, opts);
    expect(r.graph).toBe(g);
    expect(r.info).toEqual({ threshold: 60, notCollapsed: 'under-threshold' });
  });

  it('says there is nothing to collapse by when no collapsible node has a folder', () => {
    const g = mk(Array.from({ length: 61 }, (_, i) => file(`f${i}.ts`)));
    expect(readableCollapse(g, opts).info.notCollapsed).toBe('no-folders');
    // folders only inside preserved nodes do not count
    const h = mk([
      ...Array.from({ length: 61 }, (_, i) => file(`f${i}.ts`)),
      { id: 'ext:@scope/pkg/deep', kind: 'package' },
    ]);
    expect(readableCollapse(h, opts).info.notCollapsed).toBe('no-folders');
  });

  it('picks the deepest depth with at most the threshold, never more than 32 attempts', () => {
    // 2000 nodes, 32 folders deep, one leaf folder per file at depth 32 and fewer as the depth drops
    const nodes: Record<string, unknown>[] = [];
    for (let i = 0; i < 2000; i++) {
      const top = `t${i % 40}`;
      const mid = Array.from({ length: 30 }, (_, k) => `s${k}`);
      nodes.push(file(`${top}/${mid.join('/')}/u${i}/f.ts`));
    }
    const edges = Array.from({ length: 20_000 }, (_, i) =>
      edge(nodes[i % 2000]!.id as string, nodes[(i * 7 + 3) % 2000]!.id as string),
    );
    const g = mk(nodes, edges);
    const t0 = Date.now();
    const r = readableCollapse(g, opts);
    expect(Date.now() - t0).toBeLessThan(3_000);
    const c = r.info.collapsed!;
    expect(c.depth).toBeLessThanOrEqual(MAX_ATTEMPT_DEPTH);
    expect(c.to.nodes).toBeLessThanOrEqual(60);
    expect(c.merged + c.kept).toBe(2000);
    const drawn = r.graph.edges.reduce((a, e) => a + (e.attrs.count as number), 0);
    expect(drawn + c.internalWeight).toBe(c.from.weight);
  });

  it('uses depth 1 and overThreshold when nothing fits', () => {
    const g = mk(Array.from({ length: 70 }, (_, i) => file(`d${i}/f.ts`)));
    const c = readableCollapse(g, opts).info.collapsed!;
    expect(c).toMatchObject({ depth: 1, overThreshold: true, boxes: 70, merged: 70, kept: 0 });
  });

  it('keeps preserved and folderless nodes, and counts self-loops on them as internal weight', () => {
    const nodes = [
      ...Array.from({ length: 70 }, (_, i) => file(`d${i % 5}/f${i}.ts`)),
      file('root.ts'),
      { id: 'ext:lib', kind: 'package' },
      { id: 'unresolved:x', kind: 'unresolved', unresolved: true },
    ];
    const g = mk(nodes, [
      edge('root.ts', 'root.ts', 3),
      edge('ext:lib', 'ext:lib'),
      edge('d0/f0.ts', 'ext:lib', 2),
      edge('d1/f1.ts', 'd1/f6.ts'),
      edge('d1/f1.ts', 'unresolved:x'),
    ]);
    const r = readableCollapse(g, opts);
    const c = r.info.collapsed!;
    expect(c).toMatchObject({ depth: 1, boxes: 5, kept: 3, merged: 70 });
    expect(c.from.weight).toBe(3 + 1 + 2 + 1 + 1);
    expect(c.internalWeight).toBe(3 + 1 + 1); // two kept self-loops and one same-box line
    expect(r.graph.nodes.filter((n) => n.attrs.collapsed !== true).map((n) => n.id)).toEqual([
      'ext:lib',
      'root.ts',
      'unresolved:x',
    ]);
  });

  it('explicitDepth collapses to exactly that depth, whatever the size', () => {
    const g = mk(
      [file('a/b/x.ts'), file('a/b/y.ts'), file('a/c/z.ts')],
      [edge('a/b/x.ts', 'a/c/z.ts')],
    );
    const c = readableCollapse(g, { ...opts, explicitDepth: 1 }).info.collapsed!;
    expect(c).toMatchObject({ depth: 1, boxes: 1, merged: 3, kept: 0, internalWeight: 1 });
    expect(c.overThreshold).toBeUndefined();
  });

  it('by group follows the group chains', () => {
    const nodes = Array.from({ length: 80 }, (_, i) => ({
      ...file(`n${i}`),
      group: `g${i % 10}/c${i % 3}`,
    }));
    const groups = Array.from({ length: 10 }, (_, i) => ({ id: `g${i}` }));
    const sub = Array.from({ length: 10 }, (_, i) =>
      Array.from({ length: 3 }, (_, k) => ({ id: `g${i}/c${k}`, parent: `g${i}` })),
    ).flat();
    const g = GraphSchema.parse({
      version: 1,
      directed: true,
      nodes,
      edges: [],
      groups: [...groups, ...sub],
      meta: {},
    });
    const c = readableCollapse(g, { ...opts, by: 'group' }).info.collapsed!;
    expect(c.by).toBe('group');
    expect(c.depth).toBe(2); // the deepest chain is 2 and depth 2 gives 30 boxes (at most 60)
    expect(c.boxes).toBe(30);
    expect(c.to.nodes).toBeLessThanOrEqual(60);
  });

  it('throws TIMEOUT past the deadline, never choosing another depth', () => {
    const g = mk(Array.from({ length: 70 }, (_, i) => file(`d${i}/f.ts`)));
    expect(() => readableCollapse(g, { ...opts, deadline: Date.now() - 1 })).toThrow(DiagramError);
    try {
      readableCollapse(g, { ...opts, deadline: Date.now() - 1 });
    } catch (e) {
      expect((e as DiagramError).code).toBe('TIMEOUT');
    }
  });
});

describe('readableCollapse (property)', () => {
  const pathArb = fc
    .array(fc.constantFrom('a', 'b', 'c', 'd'), { minLength: 0, maxLength: 5 })
    .map((segs) => segs);
  const graphArb = fc
    .record({
      paths: fc.uniqueArray(
        fc
          .tuple(pathArb, fc.integer({ min: 0, max: 400 }))
          .map(([s, n]) => [...s, `f${n}.ts`].join('/')),
        { minLength: 1, maxLength: 120 },
      ),
      edges: fc.array(
        fc.tuple(
          fc.nat(500),
          fc.nat(500),
          fc.option(fc.integer({ min: -3, max: 6 }), { nil: undefined }),
        ),
        { maxLength: 200 },
      ),
      threshold: fc.integer({ min: 1, max: 80 }),
    })
    .map(({ paths, edges, threshold }) => ({
      g: mk(
        paths.map(file),
        edges.map(([a, b, c]) => edge(paths[a % paths.length]!, paths[b % paths.length]!, c)),
      ),
      threshold,
    }));

  it('merged + kept = from.nodes and the drawn weight plus the internal weight = from.weight', () => {
    fc.assert(
      fc.property(graphArb, ({ g, threshold }) => {
        const r = readableCollapse(g, { by: 'path', threshold, deadline: FAR });
        const c = r.info.collapsed;
        if (!c) {
          expect(r.graph).toBe(g);
          return;
        }
        expect(c.merged + c.kept).toBe(g.nodes.length);
        expect(c.boxes + c.kept).toBe(r.graph.nodes.length);
        expect(c.from.weight).toBe(totalWeight(g));
        const drawn = r.graph.edges.reduce((a, e) => a + (e.attrs.count as number), 0);
        expect(drawn + c.internalWeight).toBe(c.from.weight);
        if (c.overThreshold !== true) expect(c.to.nodes).toBeLessThanOrEqual(threshold);
        // the chosen depth is the deepest that fits
        for (
          let d = c.depth + 1;
          d <= maxCollapsibleFolderDepth(g) && c.overThreshold !== true;
          d++
        )
          expect(collapse(g, { by: 'path', depth: d }).graph.nodes.length).toBeGreaterThan(
            threshold,
          );
      }),
      { numRuns: 100 },
    );
  });
});

describe('weights never pass the safe integer limit', () => {
  const M = Number.MAX_SAFE_INTEGER;
  const g = mk(
    [file('a/x.ts'), file('a/y.ts'), file('b/z.ts'), file('b/w.ts'), file('r.ts')],
    [
      edge('a/x.ts', 'b/z.ts', M),
      edge('a/y.ts', 'b/w.ts', M),
      edge('a/x.ts', 'a/y.ts', M),
      edge('a/y.ts', 'a/x.ts', M),
      edge('r.ts', 'r.ts', M),
      edge('r.ts', 'r.ts', M),
    ],
  );

  it('merged line counts, internal weights and kept self-loops are clamped', () => {
    const r = collapse(g, { by: 'path', depth: 1 });
    expect(r.graph.edges).toHaveLength(1);
    expect(r.graph.edges[0]!.attrs.count).toBe(M);
    expect(edgeWeight(r.graph.edges[0]!)).toBe(M);
    expect(r.stats.internalEdges).toBe(M);
    expect(r.stats.keptSelfLoops).toBe(M);
    expect(totalWeight(g)).toBe(M);
  });

  it('the drawn label is the merged weight', () => {
    const r = collapse(g, { by: 'path', depth: 1 });
    const out = dress(r.graph, {
      tool: 'imports',
      rootName: 'p',
      info: { threshold: 60, notCollapsed: 'under-threshold' },
      cycles: 0,
    });
    expect(out.edges[0]!.label).toBeUndefined();
    const withLabels = dress(r.graph, {
      tool: 'imports',
      rootName: 'p',
      info: {
        threshold: 60,
        collapsed: {
          by: 'path',
          depth: 1,
          from: { nodes: 5, edges: 6, weight: M },
          to: { nodes: 3, edges: 1 },
          boxes: 2,
          merged: 4,
          kept: 1,
          internalWeight: M,
        },
      },
      cycles: 0,
    });
    expect(withLabels.edges[0]!.label).toBe(String(M));
  });
});

describe('readableCollapse, no depth within the line limit', () => {
  it('picks the depth with the fewest lines among those within the box limit', () => {
    // 8 folders x 3 subfolders x 2 files, every file importing every other: depth 2 has 24 boxes (within 30) and
    // about 550 lines, depth 1 has 8 boxes and 56 lines (still over 40): depth 1 has the fewest lines
    const ids: string[] = [];
    for (let t = 0; t < 8; t++)
      for (let s = 0; s < 3; s++) for (const f of ['a', 'b']) ids.push(`t${t}/s${s}/${f}.ts`);
    const edges = ids.flatMap((a) => ids.filter((b) => b !== a).map((b) => edge(a, b)));
    const r = readableCollapse(mk(ids.map(file), edges), { ...opts, threshold: 30 });
    expect(r.info.collapsed).toMatchObject({ depth: 1, boxes: 8 });
    expect(r.info.collapsed?.to.edges).toBe(56);
    expect(r.info.collapsed?.overThreshold).toBeUndefined();
  });
});
