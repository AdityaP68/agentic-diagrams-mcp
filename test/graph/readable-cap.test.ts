// The render-time cap loop on top of the readable pass (src/graph/render.ts, prepareReadable): a graph that the
// readable pass reduces to at most 60 nodes but that still has more lines than the Graphviz render cap collapses once
// more, and every line weight is still either drawn on a line or counted as internal.
import { describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { prepareReadable } from '../../src/graph/render.ts';

const FAR = Date.now() + 3_600_000;
/** 11 top folders x 5 subfolders x 2 files (110 files, 55 boxes at depth 2), every file importing every other. */
const dense = () => {
  const ids: string[] = [];
  for (let t = 0; t < 11; t++)
    for (let s = 0; s < 5; s++) for (const f of ['a', 'b']) ids.push(`t${t}/s${s}/${f}.ts`);
  const edges = [];
  for (const a of ids)
    for (const b of ids) if (a !== b) edges.push({ source: a, target: b, kind: 'import' });
  return GraphSchema.parse({
    version: 1,
    directed: true,
    nodes: ids.map((id) => ({ id, label: 'f.ts', kind: 'file' })),
    edges,
    groups: [],
    meta: {},
  });
};

describe('prepareReadable cap loop', () => {
  const base = { by: 'path', tool: 'imports', rootName: 'p', highlightCycles: false } as const;

  it('collapses again when the lines exceed the render cap, and accounts for every line', () => {
    const d = dense();
    const p = prepareReadable(d, { ...base, capLoop: true, deadline: FAR });
    const c = p.readable.collapsed!;
    expect(c).toMatchObject({ by: 'path', depth: 1, merged: 110, kept: 0, boxes: 11 });
    expect(c.from).toMatchObject({ nodes: 110, edges: 11_990, weight: 11_990 });
    expect(p.shown.nodes).toBe(11);
    expect(p.shown.edges).toBeLessThanOrEqual(2000);
    const drawn = p.drawn.edges.reduce((a, e) => a + Number(e.label), 0);
    expect(drawn + c.internalWeight).toBe(c.from.weight);
    expect(p.drawn.draw?.title).toBe('Imports (depth 1): p');
  });

  it('without the loop (symbol pictures, explicit depth) the first collapse stays', () => {
    const d = dense();
    const p = prepareReadable(d, { ...base, capLoop: false, deadline: FAR });
    // no depth has at most 40 lines: the one with the fewest lines among those within 60 boxes is the first collapse
    expect(p.readable.collapsed).toMatchObject({ depth: 1, boxes: 11 });
    expect(p.shown.edges).toBe(110);
    const e = prepareReadable(d, { ...base, capLoop: true, explicitDepth: 2, deadline: FAR });
    expect(e.readable.collapsed).toMatchObject({ depth: 2, boxes: 55 });
  });

  it('collapses the original graph, not the first collapse: ids such as p and p/q0 never become two boxes', () => {
    // p/x.ts and p/q0..q58/f.ts, p/q0/g.ts: depth 2 gives the boxes p and p/q0..p/q58 (60, at most 60) with 3,422 lines,
    // more than the render cap, so the cap loop runs; the box of depth 1 is the single folder p
    const ids = ['p/x.ts', ...Array.from({ length: 59 }, (_, i) => `p/q${i}/f.ts`), 'p/q0/g.ts'];
    const qs = ids.filter((id) => id.endsWith('/f.ts'));
    const edges = qs.flatMap((a) => qs.map((b) => ({ source: a, target: b, kind: 'import' })));
    const d = GraphSchema.parse({
      version: 1,
      directed: true,
      nodes: ids.map((id) => ({ id, label: id, kind: 'file' })),
      edges,
      groups: [],
      meta: {},
    });
    expect(d.nodes).toHaveLength(61);
    expect(edges).toHaveLength(3481);
    const p = prepareReadable(d, { ...base, capLoop: true, deadline: FAR });
    const c = p.readable.collapsed!;
    expect(c).toMatchObject({ depth: 1, boxes: 1, kept: 0, merged: 61, internalWeight: 3481 });
    expect(c.to).toEqual({ nodes: 1, edges: 0 });
    expect(p.drawn.nodes.map((n) => n.id)).toEqual(['p']);
    expect(new Set(p.drawn.nodes.map((n) => n.id)).size).toBe(p.drawn.nodes.length);
  });
});
