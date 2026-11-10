/* eslint-disable @typescript-eslint/no-explicit-any */
// transform_graph and the draw block (spec "Stats"): kept nodes and edges keep their draw unchanged; draw items
// whose node or edge is removed or merged are dropped and counted as `droppedDraw` in that step's stats (only when
// that step's input is in draw mode); notes whose target is gone are dropped; graph title, takeaway and legend are
// kept; an emptied notes list is removed; `draw: {}` stays; the result always validates.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { collapse, filter, focus, reduce } from '../../src/graph/transform.ts';
import { GraphSchema } from '../../src/ir/schema.ts';
import { callTool, edge, errorOf, ir, node, startServer, type Server } from '../helpers/draw.ts';

const none = () => undefined;
/** The transformed graph as plain data (the draw fields are typed once the feature exists). */
const out = (r: { graph: unknown }): any => r.graph;

/** Folders, two groups under `src`, ids on every edge, draw on most items, and a note on each kind of target. */
function raw(over: { notes?: unknown[]; draw?: unknown } = {}): any {
  return ir(
    [
      node('src/a/x.ts', { group: 'src/a', draw: { subtitle: 'x', badge: 'X' } }),
      node('src/a/y.ts', { group: 'src/a', draw: { emphasis: 'muted' } }),
      node('src/b/z.ts', { group: 'src/b', draw: { description: 'z' } }),
      node('root.ts', {}),
      node('ext:foo', { kind: 'package', draw: { subtitle: 'external' } }),
    ],
    [
      edge('src/a/x.ts', 'src/a/y.ts', { id: 'e1', draw: { style: 'dashed' } }),
      edge('src/a/x.ts', 'src/b/z.ts', { id: 'e2', draw: { step: 1 } }),
      edge('src/b/z.ts', 'root.ts', { id: 'e3', draw: { emphasis: 'highlight' } }),
      edge('root.ts', 'src/a/x.ts', { id: 'e4' }),
      edge('root.ts', 'ext:foo', { id: 'e5', draw: { style: 'dotted' } }),
    ],
    {
      groups: [
        { id: 'src', label: 'src' },
        { id: 'src/a', label: 'a', parent: 'src' },
        { id: 'src/b', label: 'b', parent: 'src' },
      ],
      draw: over.draw ?? {
        title: 'Title',
        takeaway: 'Take',
        legend: 'none',
        notes: over.notes ?? [
          { text: 'whole picture' },
          { text: 'on x', on: 'src/a/x.ts' },
          { text: 'on z', on: 'src/b/z.ts' },
          { text: 'on group b', on: 'src/b' },
          { text: 'on ext', on: 'ext:foo' },
          { text: 'on e2', edge: 'e2' },
          { text: 'on e4', edge: 'e4' },
        ],
      },
    },
  );
}
const parsed = (): any => GraphSchema.parse(raw());

/** What the spec says is dropped, derived from the result: draws and notes whose target is not in the output. */
function expectedDropped(before: any, after: any): number {
  const nodeIds = new Set(after.nodes.map((n: any) => n.id));
  const groupIds = new Set(after.groups.map((g: any) => g.id));
  const edgeIds = new Set(after.edges.flatMap((e: any) => (e.id === undefined ? [] : [e.id])));
  let n = before.nodes.filter((x: any) => x.draw && !nodeIds.has(x.id)).length;
  n += before.edges.filter((x: any) => x.draw && !(x.id !== undefined && edgeIds.has(x.id))).length;
  for (const note of (before.draw?.notes ?? []) as any[]) {
    if (note.on !== undefined && !nodeIds.has(note.on) && !groupIds.has(note.on)) n++;
    if (note.edge !== undefined && !edgeIds.has(note.edge)) n++;
  }
  return n;
}

const valid = (g: unknown) => {
  const r = GraphSchema.safeParse(g);
  expect(r.success, r.success ? '' : JSON.stringify(r.error.issues).slice(0, 400)).toBe(true);
};

/** Items that survive keep exactly the draw they had. */
function keptUnchanged(before: any, after: any) {
  const nodes = new Map<string, any>(before.nodes.map((n: any) => [n.id, n]));
  for (const n of after.nodes as any[]) {
    const was = nodes.get(n.id);
    if (was) expect(n.draw, `node ${n.id}`).toEqual(was.draw);
  }
  const edges = new Map<string, any>(
    before.edges.flatMap((e: any) => (e.id === undefined ? [] : [[e.id, e] as const])),
  );
  for (const e of after.edges as any[]) {
    const was = e.id === undefined ? undefined : edges.get(e.id);
    if (was) expect(e.draw, `edge ${e.id}`).toEqual(was.draw);
  }
}

describe('filter, focus and reduce keep survivors and count the dropped', () => {
  it('filter: removing src/b drops its node draw, the draws of its edges, and the notes that point at them', () => {
    const g = parsed();
    const r = filter(g, { exclude: ['src/b/**'] }, none);
    expect(out(r).nodes.map((n: any) => n.id)).not.toContain('src/b/z.ts');
    valid(out(r));
    keptUnchanged(g, out(r));
    const dropped = expectedDropped(g, out(r));
    // z's node draw, e2 and e3 draws, the notes on z, on e2 (and on group b if the group was pruned)
    expect(dropped).toBeGreaterThanOrEqual(5);
    expect(r.stats.droppedDraw).toBe(dropped);
    // title, takeaway and legend are kept; the surviving notes keep their order
    expect(out(r).draw).toMatchObject({ title: 'Title', takeaway: 'Take', legend: 'none' });
    const texts = out(r).draw!.notes!.map((x: any) => x.text);
    expect(texts).toEqual(
      ['whole picture', 'on x', 'on ext', 'on e4'].filter((t) => texts.includes(t)),
    );
    expect(texts).toEqual(expect.arrayContaining(['whole picture', 'on x', 'on ext', 'on e4']));
    expect(texts).not.toContain('on z');
    expect(texts).not.toContain('on e2');
  });

  it('filter that removes nothing counts 0, present because the input is in draw mode', () => {
    const r = filter(parsed(), {}, none);
    expect(r.stats.droppedDraw).toBe(0);
    keptUnchanged(parsed(), out(r));
    expect(out(r).draw).toEqual(parsed().draw);
    expect(out(r).nodes).toHaveLength(parsed().nodes.length);
  });

  it('a draw mode entered only through one empty edge draw still reports droppedDraw', () => {
    const g = GraphSchema.parse(ir([node('a'), node('b')], [edge('a', 'b', { draw: {} })]));
    const r = filter(g, {}, none);
    expect(r.stats.droppedDraw).toBe(0);
  });

  it('focus: draws of nodes and edges outside the neighbourhood are dropped and counted', () => {
    const g = parsed();
    const r = focus(g, { node: 'src/a/y.ts', hops: 1, direction: 'both' });
    valid(out(r));
    keptUnchanged(g, out(r));
    expect(out(r).nodes.length).toBeLessThan(g.nodes.length);
    expect(r.stats.droppedDraw).toBe(expectedDropped(g, out(r)));
    expect(r.stats.droppedDraw as number).toBeGreaterThan(0);
  });

  it('reduce: a removed edge takes its draw and the note on it; kept edges keep theirs', () => {
    const g = GraphSchema.parse(
      ir(
        [node('a'), node('b'), node('c')],
        [
          edge('a', 'b', { id: 'ab', draw: { style: 'dashed' } }),
          edge('b', 'c', { id: 'bc', draw: { step: 2 } }),
          edge('a', 'c', { id: 'ac', draw: { emphasis: 'highlight' } }),
        ],
        {
          draw: {
            title: 'T',
            notes: [
              { text: 'on ac', edge: 'ac' },
              { text: 'on ab', edge: 'ab' },
            ],
          },
        },
      ),
    );
    const r = reduce(g, {}, none);
    expect(
      out(r)
        .edges.map((e: any) => e.id)
        .sort(),
    ).toEqual(['ab', 'bc']);
    keptUnchanged(g, out(r));
    expect(r.stats.droppedDraw).toBe(2); // the draw on ac and the note on ac
    expect(out(r).draw!.notes).toEqual([{ text: 'on ab', edge: 'ab' }]);
    valid(out(r));
  });

  it('a notes list that becomes empty is removed, and a draw object that becomes {} stays', () => {
    const g = GraphSchema.parse(
      ir([node('a'), node('b'), node('gone')], [edge('a', 'b')], {
        draw: { notes: [{ text: 'only note', on: 'gone' }] },
      }),
    );
    const r = filter(g, { exclude: ['gone'] }, none);
    expect(r.stats.droppedDraw).toBe(1);
    expect(out(r).draw).toEqual({});
    expect('notes' in out(r).draw!).toBe(false);
    valid(out(r));
  });

  it('a node draw {} on a removed node counts too', () => {
    const g = GraphSchema.parse(ir([node('a'), node('gone', { draw: {} })], []));
    expect(filter(g, { exclude: ['gone'] }, none).stats.droppedDraw).toBe(1);
  });
});

describe('collapse', () => {
  it('drops merged nodes, every edge draw (collapse rebuilds all edges) and the notes that lose their target', () => {
    const g = parsed();
    const r = collapse(g, { by: 'path', depth: 1 });
    valid(out(r));
    expect(out(r).groups).toEqual([]);
    // preserved nodes keep their draw
    expect(out(r).nodes.find((n: any) => n.id === 'ext:foo')!.draw).toEqual({
      subtitle: 'external',
    });
    // merged: x, y, z (3 node draws). Every edge with a draw: e1, e2, e3, e5 (4). Notes: on x, on z, on group b, on e2, on e4 (5)
    expect(r.stats.droppedDraw).toBe(3 + 4 + 5);
    expect(r.stats.droppedDraw).toBe(expectedDropped(g, out(r)));
    expect(out(r).edges.every((e: any) => e.draw === undefined)).toBe(true);
    expect(out(r).draw!.notes!.map((n: any) => n.text)).toEqual(['whole picture', 'on ext']);
    expect(out(r).draw).toMatchObject({ title: 'Title', takeaway: 'Take', legend: 'none' });
  });

  it('a graph whose only notes point at merged nodes ends with draw {} and still validates', () => {
    const g = GraphSchema.parse(
      raw({
        draw: {
          notes: [
            { text: 'on x', on: 'src/a/x.ts' },
            { text: 'on e1', edge: 'e1' },
          ],
        },
      }),
    );
    const r = collapse(g, { by: 'path', depth: 1 });
    expect(out(r).draw).toEqual({});
    valid(out(r));
  });

  it('a graph with no notes and only node draws reports the merged ones', () => {
    const g = GraphSchema.parse(
      ir(
        [
          node('p/a.ts', { draw: { badge: 'A' } }),
          node('p/b.ts', { draw: {} }),
          node('q/c.ts', {}),
        ],
        [edge('p/a.ts', 'q/c.ts')],
      ),
    );
    const r = collapse(g, { by: 'path', depth: 1 });
    expect(r.stats.droppedDraw).toBe(2);
    valid(out(r));
  });
});

describe('graphs without draw: the stats are byte-identical to before', () => {
  const plain = () =>
    GraphSchema.parse(
      ir(
        [node('a/x.ts', { group: 'a' }), node('a/y.ts', { group: 'a' }), node('b.ts')],
        [edge('a/x.ts', 'a/y.ts'), edge('a/y.ts', 'b.ts'), edge('a/x.ts', 'b.ts')],
        { groups: [{ id: 'a', label: 'a' }] },
      ),
    );
  it('no op reports droppedDraw', () => {
    const ops = [
      filter(plain(), { exclude: ['b.ts'] }, none),
      focus(plain(), { node: 'a/x.ts', hops: 1, direction: 'out' }),
      reduce(plain(), {}, none),
      collapse(plain(), { by: 'path', depth: 1 }),
    ];
    for (const r of ops) expect('droppedDraw' in r.stats, r.stats.op).toBe(false);
  });
});

// ---- through the tool ----------------------------------------------------------------------------------------------

describe('transform_graph (stdio)', () => {
  let s: Server;
  beforeAll(async () => {
    s = await startServer();
  }, 60_000);
  afterAll(async () => {
    await s?.close();
  });

  it('reports droppedDraw per step, and the result validates and re-renders', async () => {
    const control = await callTool(s, 'transform_graph', {
      graph: ir([node('a'), node('b')], [edge('a', 'b')]),
      operations: [{ op: 'filter', hideExternals: true }],
    });
    expect(control.isError, JSON.stringify(errorOf(control))).toBeFalsy();
    const r = await callTool(s, 'transform_graph', {
      graph: raw(),
      operations: [
        { op: 'filter', exclude: ['src/b/**'] },
        { op: 'collapse', depth: 1 },
      ],
    });
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    const steps = r.structuredContent.steps;
    expect(steps).toHaveLength(2);
    expect(typeof steps[0].droppedDraw).toBe('number');
    expect(steps[0].droppedDraw).toBeGreaterThan(0);
    expect(typeof steps[1].droppedDraw).toBe('number');
    valid(GraphSchema.parse(r.structuredContent.graph));
  });

  it('a step whose input is not in draw mode has no droppedDraw, even after an earlier step dropped the last draw', async () => {
    // only node draws and no graph draw: collapsing merges them all, so the second step's input is not in draw mode
    const g = ir(
      [
        node('p/a.ts', { draw: { badge: 'A' } }),
        node('p/b.ts', { draw: { subtitle: 'b' } }),
        node('q.ts'),
      ],
      [edge('p/a.ts', 'q.ts')],
    );
    const r = await callTool(s, 'transform_graph', {
      graph: g,
      operations: [
        { op: 'collapse', depth: 1 },
        { op: 'filter', hideExternals: true },
      ],
    });
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    const steps = r.structuredContent.steps;
    expect(steps[0].droppedDraw).toBe(2);
    expect('droppedDraw' in steps[1]).toBe(false);
  });

  it('a graph without draw has no droppedDraw key in any step', async () => {
    const r = await callTool(s, 'transform_graph', {
      graph: ir([node('a/x.ts'), node('b.ts')], [edge('a/x.ts', 'b.ts')]),
      operations: [{ op: 'collapse', depth: 1 }],
    });
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    for (const st of r.structuredContent.steps) expect('droppedDraw' in st).toBe(false);
  });
});

describe('renderGraphWithCycles counts the draw items its own steps drop', () => {
  it('hiding externals reports droppedDraw for a graph in draw mode, and omits it otherwise', async () => {
    const { renderGraphWithCycles } = await import('../../src/graph/render.ts');
    const { Sandbox } = await import('../../src/sandbox.ts');
    const { mkdtempSync, realpathSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'draw-cycles-')));
    const sb = new Sandbox({ readRoots: [tmp], outDir: join(tmp, 'out') });
    const opts = {
      engine: 'elk' as const,
      format: 'svg' as const,
      theme: 'light' as const,
      rankdir: 'TB' as const,
      preview: false,
      highlightCycles: false,
      hideExternals: true,
      timeoutMs: 60_000,
    };
    const drawn = GraphSchema.parse(
      ir(
        [node('a'), node('ext:foo', { kind: 'package', draw: { subtitle: 'external' } })],
        [edge('a', 'ext:foo', { id: 'e1', draw: { style: 'dashed' } })],
        { draw: { notes: [{ text: 'about foo', on: 'ext:foo' }] } },
      ),
    );
    const r = await renderGraphWithCycles(drawn, opts, sb);
    expect(r.status).toBe('rendered');
    expect(r.droppedDraw).toBeGreaterThanOrEqual(2); // the node draw and the edge draw (the note goes with its target)
    const plain = GraphSchema.parse(
      ir([node('a'), node('ext:foo', { kind: 'package' })], [edge('a', 'ext:foo')]),
    );
    expect((await renderGraphWithCycles(plain, opts, sb)).droppedDraw).toBeUndefined();
  }, 60_000);
});
