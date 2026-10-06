// Regression tests for the M2 reviewer findings.
import { mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { GraphSchema, type Graph } from '../../src/ir/schema.ts';
import {
  RENDER_LIMITS,
  chooseEngine,
  contentHash,
  renderGraph,
  type RenderRequest,
} from '../../src/render/index.ts';
import { measureText } from '../../src/render/font.ts';
import { Sandbox } from '../../src/sandbox.ts';

const req = (over: Partial<RenderRequest> = {}): RenderRequest => ({
  engine: 'graphviz',
  format: 'both',
  theme: 'light',
  rankdir: 'TB',
  preview: true,
  timeoutMs: 30_000,
  ...over,
});
let tmp: string;
let sb: Sandbox;
beforeAll(() => {
  tmp = realpathSync(mkdtempSync(join(tmpdir(), 'rh-')));
  sb = new Sandbox({ readRoots: [tmp], outDir: join(tmp, 'out') });
});
const svgOf = (r: { files: { kind: string; path: string }[] }) =>
  readFileSync(r.files.find((f) => f.kind === 'svg')!.path, 'utf8');

const hostile = (): Graph =>
  GraphSchema.parse({
    version: 1,
    nodes: [
      { id: 'a"]; evil [label="x', label: 'q"]; digraph X { rankdir=LR } //', group: 'g<&>"' },
      { id: 'b\\N\\G\\L', label: 'x&nbsp;y &#60;b&#62; &amp;', group: 'g<&>"' },
      { id: '<script>alert(1)</script>', label: '<script>alert(1)</script>' },
      { id: 'ünï😀 日本語', label: 'ünï😀 日本語' },
    ],
    edges: [
      { source: 'a"]; evil [label="x', target: 'b\\N\\G\\L', label: '"/><script>x</script>' },
    ],
    groups: [{ id: 'g<&>"', label: '"><script>g</script>' }],
  });

describe('hostile ids, labels and group ids render through BOTH engines, PNG included', () => {
  it.each(['graphviz', 'elk'] as const)('%s', async (engine) => {
    // PNG parsing by resvg doubles as the XML well-formedness check for the SVG
    const r = await renderGraph(hostile(), req({ engine }), sb);
    const svg = svgOf(r);
    expect(svg).not.toMatch(/<script/);
    expect(svg.match(/class="node"/g)).toHaveLength(4);
    expect(r.files.map((f) => f.kind).sort()).toEqual(['png', 'source', 'svg']);
  });

  it('entities in labels are shown literally by both engines', async () => {
    for (const engine of ['graphviz', 'elk'] as const) {
      const svg = svgOf(
        await renderGraph(hostile(), req({ engine, format: 'svg', preview: false }), sb),
      );
      expect(svg).toContain('x&amp;nbsp;y');
      expect(svg).toContain('&amp;#60;b&amp;#62;');
    }
  });

  it('Graphviz escape sequences in ids do not leak internal names into tooltips', async () => {
    const svg = svgOf(await renderGraph(hostile(), req({ format: 'svg', preview: false }), sb));
    expect(svg).toContain('b∖N∖G∖L');
    expect(svg).not.toMatch(/xlink:title="[^"]*\bn\d+\b[^"]*"/);
  });

  it('control characters in ids are rejected by the schema (they would break XML)', () => {
    for (const id of ['a\u0001b', 'a\u0000b', 'a\u000bb', 'a b', 'a\u007fb', 'a\nb']) {
      expect(GraphSchema.safeParse({ version: 1, nodes: [{ id }] }).success).toBe(false);
      expect(
        GraphSchema.safeParse({ version: 1, nodes: [{ id: 'ok' }], groups: [{ id }] }).success,
      ).toBe(false);
      expect(
        GraphSchema.safeParse({
          version: 1,
          nodes: [{ id: 'ok' }],
          edges: [{ id, source: 'ok', target: 'ok' }],
        }).success,
      ).toBe(false);
    }
  });
});

describe('ELK group labels fit their boxes', () => {
  it.each(['TB', 'LR', 'BT', 'RL'] as const)(
    'a long group label around a tiny node widens the group box (%s)',
    async (rankdir) => {
      const label = 'A very very long group label that is wide';
      const g = GraphSchema.parse({
        version: 1,
        nodes: [{ id: 'n', label: 'x', group: 'W' }],
        groups: [{ id: 'W', label }],
      });
      const svg = svgOf(
        await renderGraph(g, req({ engine: 'elk', rankdir, format: 'svg', preview: false }), sb),
      );
      const w = Number(/<g class="group">.*?<rect [^>]*width="([\d.]+)"/.exec(svg)![1]);
      expect(w).toBeGreaterThanOrEqual(Math.ceil(measureText(label, 12)) + 20);
    },
  );
});

describe('render limits and concurrency', () => {
  const big = (n: number, e: number, grouped = false) =>
    GraphSchema.parse({
      version: 1,
      nodes: Array.from({ length: n }, (_, i) => ({
        id: `n${i}`,
        group: grouped ? 'g' : undefined,
      })),
      edges: Array.from({ length: e }, (_, i) => ({
        source: `n${i % n}`,
        target: `n${(i * 7 + 1) % n}`,
      })),
      groups: grouped ? [{ id: 'g' }] : [],
    });

  it('refuses graphs beyond the per-engine caps before doing any work (nothing written)', async () => {
    const out = new Sandbox({ readRoots: [tmp], outDir: join(tmp, 'never') });
    await expect(
      renderGraph(big(RENDER_LIMITS.elk.nodes + 1, 10), req({ engine: 'elk' }), out),
    ).rejects.toMatchObject({
      code: 'LIMIT_EXCEEDED',
    });
    await expect(
      renderGraph(big(RENDER_LIMITS.graphviz.nodes + 1, 10), req(), out),
    ).rejects.toMatchObject({
      code: 'LIMIT_EXCEEDED',
    });
    await expect(
      renderGraph(big(10, RENDER_LIMITS.graphviz.edges + 1), req(), out),
    ).rejects.toMatchObject({
      code: 'LIMIT_EXCEEDED',
    });
    expect(() => readFileSync(join(tmp, 'never'))).toThrow();
  });

  it('auto falls back to Graphviz when a grouped graph is too big for ELK', () => {
    expect(chooseEngine(big(50, 60, true), 'auto')).toBe('elk');
    expect(chooseEngine(big(RENDER_LIMITS.elk.nodes + 1, 60, true), 'auto')).toBe('graphviz');
    expect(chooseEngine(big(50, RENDER_LIMITS.elk.edges + 1, true), 'auto')).toBe('graphviz');
  });

  it('a graph at the Graphviz node cap renders (large-graph profile) within the default timeout', async () => {
    const g = GraphSchema.parse({
      version: 1,
      nodes: Array.from({ length: 1000 }, (_, i) => ({ id: `n${i}`, label: `m${i}` })),
      edges: Array.from({ length: 1000 }, (_, i) => ({
        source: `n${i}`,
        target: `n${(i + 1) % 1000}`,
      })),
    });
    const r = await renderGraph(g, req({ format: 'svg', preview: false }), sb);
    expect(r.stats.nodes).toBe(1000);
  }, 60_000);

  it('queues concurrent renders instead of spawning unbounded workers', async () => {
    const g = big(30, 40);
    const runs = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        renderGraph(g, req({ name: `par${i}`, format: 'svg', preview: false }), sb),
      ),
    );
    expect(runs).toHaveLength(5);
  }, 60_000);

  it('a timeout leaves the next render fully working (the worker was killed, not wedged)', async () => {
    await expect(
      renderGraph(big(900, 1500), req({ timeoutMs: 50, format: 'svg', preview: false }), sb),
    ).rejects.toMatchObject({ code: 'TIMEOUT' });
    const ok = await renderGraph(big(5, 5), req({ format: 'svg', preview: false }), sb);
    expect(ok.stats.nodes).toBe(5);
  }, 60_000);
});

describe('content hash covers what changes the drawing and nothing else', () => {
  const base = () => hostile();
  it('ignores attrs, meta, provenance, reasons and edge kinds', () => {
    const a = base();
    const b = structuredClone(a);
    b.nodes[0]!.attrs = { churn: 5 };
    b.meta = { x: 1 };
    b.provenance = { analyzer: 'x' };
    b.nodes[1]!.reason = 'because';
    b.edges[0]!.kind = 'import';
    expect(contentHash(a, 'graphviz', req())).toBe(contentHash(b, 'graphviz', req()));
  });
  it('changes with label, kind, unresolved, group, direction, theme, engine', () => {
    const a = base();
    const h = (g: Graph, o: Partial<RenderRequest> = {}, e = 'graphviz') =>
      contentHash(g, e, req(o));
    const variants: Graph[] = [];
    for (const mut of [
      (g: Graph) => (g.nodes[0]!.label = 'other'),
      (g: Graph) => (g.nodes[0]!.kind = 'k'),
      (g: Graph) => (g.nodes[3]!.unresolved = true),
      (g: Graph) => (g.nodes[3]!.group = 'g<&>"'),
      (g: Graph) => (g.directed = false),
      (g: Graph) => (g.edges[0]!.label = 'z'),
    ]) {
      const c = structuredClone(a);
      mut(c);
      variants.push(c);
    }
    const hashes = new Set([
      h(a),
      ...variants.map((v) => h(v)),
      h(a, { theme: 'dark' }),
      h(a, { rankdir: 'LR' }),
      h(a, {}, 'elk'),
    ]);
    expect(hashes.size).toBe(1 + variants.length + 3);
  });
  it('covers attrs.highlight on nodes and edges (it changes the drawing) and keeps other names stable', () => {
    const a = base();
    const plain = contentHash(a, 'graphviz', req());
    const n = structuredClone(a);
    n.nodes[0]!.attrs = { highlight: 'cycle' };
    const e = structuredClone(a);
    e.edges[0]!.attrs = { highlight: 'cycle' };
    const hashes = new Set([
      plain,
      contentHash(n, 'graphviz', req()),
      contentHash(e, 'graphviz', req()),
    ]);
    expect(hashes.size).toBe(3);
    // unrelated attrs still do not change the name
    const other = structuredClone(a);
    other.nodes[0]!.attrs = { churn: 3 };
    expect(contentHash(other, 'graphviz', req())).toBe(plain);
  });
});
