/* eslint-disable @typescript-eslint/no-explicit-any */
// Regression tests for the two collapse bugs the readable pass builds on (docs/plans/readable-code-graphs.md section 3):
// a self-loop on a kept node used to vanish without a trace, and a negative, fractional or unsafe `attrs.count` used to
// leak into the summed weights. The spec's count invariant needs both fixed; they are checked on collapse itself and
// through transform_graph, whose collapse output changes only for such odd inputs.
import { describe, expect, it } from 'vitest';
import { collapse } from '../../src/graph/transform.ts';
import { GraphSchema } from '../../src/ir/schema.ts';
import { openWorkspace, pictureOf, type Workspace } from '../helpers/readable-fixtures.ts';

const node = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  label: id,
  kind: 'file',
  ...extra,
});
const edge = (
  source: string,
  target: string,
  count?: unknown,
  extra: Record<string, unknown> = {},
) => ({
  source,
  target,
  kind: 'import',
  ...(count === undefined ? {} : { attrs: { count } }),
  ...extra,
});
const graph = (nodes: unknown[], edges: unknown[]): any => ({
  version: 1,
  directed: true,
  nodes,
  edges,
  groups: [],
  meta: {},
});

/** Sum of the drawn `attrs.count` of a collapsed graph (1 when absent). */
const drawnWeight = (g: any) => g.edges.reduce((a: number, e: any) => a + (e.attrs?.count ?? 1), 0);

describe('a self-loop on a kept node is counted, not dropped', () => {
  // root.ts has no folder and ext:lib is a package: both are kept as they are; each has a loop of weight 1
  const raw = () =>
    graph(
      [
        node('a/x.ts'),
        node('a/y.ts'),
        node('b/z.ts'),
        node('root.ts'),
        node('ext:lib', { kind: 'package' }),
      ],
      [
        edge('a/x.ts', 'a/y.ts'),
        edge('a/y.ts', 'b/z.ts'),
        edge('b/z.ts', 'root.ts'),
        edge('root.ts', 'root.ts'),
        edge('ext:lib', 'ext:lib'),
      ],
    );

  it('collapse reports keptSelfLoops and the total weight is conserved', () => {
    const g = GraphSchema.parse(raw());
    const r = collapse(g, { by: 'path', depth: 1 });
    expect(r.stats.keptSelfLoops).toBe(2);
    const internal = Number(r.stats.internalEdges ?? 0);
    expect(drawnWeight(r.graph) + internal + Number(r.stats.keptSelfLoops)).toBe(g.edges.length);
    expect(GraphSchema.safeParse(r.graph).success).toBe(true);
  });

  it('is the same through transform_graph: the step stats carry keptSelfLoops', async () => {
    const ws: Workspace = await openWorkspace();
    try {
      const r = await ws.run('transform_graph', {
        graph: raw(),
        operations: [{ op: 'collapse', by: 'path', depth: 1 }],
      });
      expect(r.isError, JSON.stringify(r.structuredContent?.error)).toBeFalsy();
      expect(r.structuredContent.steps[0].keptSelfLoops).toBe(2);
      const saved = pictureOf(r).ir;
      expect(GraphSchema.safeParse(saved).success).toBe(true);
    } finally {
      await ws.close();
    }
  }, 120_000);

  it('a graph without such loops reports none and is unchanged by the fix', () => {
    const g = GraphSchema.parse(
      graph(
        [node('a/x.ts'), node('b/y.ts'), node('root.ts')],
        [edge('a/x.ts', 'b/y.ts'), edge('b/y.ts', 'root.ts')],
      ),
    );
    const r = collapse(g, { by: 'path', depth: 1 });
    expect(r.stats.keptSelfLoops ?? 0).toBe(0);
    expect(drawnWeight(r.graph) + Number(r.stats.internalEdges ?? 0)).toBe(2);
  });
});

describe('weights: a count counts only when it is a positive safe integer, else 1', () => {
  const raw = () =>
    graph(
      [node('a/x.ts'), node('b/z.ts'), node('c/w.ts')],
      [
        // a -> b: negative, fractional and a valid 4
        edge('a/x.ts', 'b/z.ts', -5),
        edge('a/x.ts', 'b/z.ts', 2.5),
        edge('a/x.ts', 'b/z.ts', 4),
        // b -> c: zero, an unsafe integer and a string
        edge('b/z.ts', 'c/w.ts', 0),
        edge('b/z.ts', 'c/w.ts', 2 ** 60),
        edge('b/z.ts', 'c/w.ts', '3'),
        // c -> a: a plain valid count
        edge('c/w.ts', 'a/x.ts', 7),
      ],
    );
  const countOf = (g: any, s: string, t: string) =>
    g.edges.find((e: any) => e.source === s && e.target === t)?.attrs?.count;

  it('collapse sums 1 for each odd count and the count itself for a valid one', () => {
    const r = collapse(GraphSchema.parse(raw()), { by: 'path', depth: 1 });
    expect(countOf(r.graph, 'a', 'b')).toBe(1 + 1 + 4);
    expect(countOf(r.graph, 'b', 'c')).toBe(1 + 1 + 1);
    expect(countOf(r.graph, 'c', 'a')).toBe(7);
    for (const e of r.graph.edges) {
      const c = (e.attrs as any).count;
      expect(Number.isSafeInteger(c) && c > 0).toBe(true);
    }
  });

  it('a negative or fractional count never lowers or splits the total', () => {
    const r = collapse(GraphSchema.parse(raw()), { by: 'path', depth: 1 });
    expect(drawnWeight(r.graph)).toBe(6 + 3 + 7);
  });

  it('is the same through transform_graph (saved IR)', async () => {
    const ws: Workspace = await openWorkspace();
    try {
      const r = await ws.run('transform_graph', {
        graph: raw(),
        operations: [{ op: 'collapse', by: 'path', depth: 1 }],
      });
      expect(r.isError, JSON.stringify(r.structuredContent?.error)).toBeFalsy();
      const saved = pictureOf(r).ir;
      expect(countOf(saved, 'a', 'b')).toBe(6);
      expect(countOf(saved, 'b', 'c')).toBe(3);
    } finally {
      await ws.close();
    }
  }, 120_000);
});
