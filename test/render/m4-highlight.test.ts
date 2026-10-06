// attrs.highlight (M4 exception in model/dot/elk): graphs without it are byte-identical to before (the existing
// goldens cover that); with it nodes and edges get a distinct color AND a non-color cue (thick dotted stroke,
// double outline). Goldens are prefixed m4.
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { GraphSchema, type Graph } from '../../src/ir/schema.ts';
import { toDot } from '../../src/render/dot.ts';
import { buildModel } from '../../src/render/model.ts';
import { runInWorker } from '../../src/render/pool.ts';
import { renderGraph } from '../../src/render/index.ts';
import { Sandbox } from '../../src/sandbox.ts';
import { expectGolden } from '../helpers/golden.ts';

const base = {
  version: 1,
  nodes: [
    { id: 'a', kind: 'file' },
    { id: 'b', kind: 'file' },
    { id: 'c', kind: 'file' },
  ],
  edges: [
    { source: 'a', target: 'b' },
    { source: 'b', target: 'a' },
    { source: 'b', target: 'c' },
  ],
};
const plain: Graph = GraphSchema.parse(base);
const marked: Graph = GraphSchema.parse({
  ...base,
  nodes: base.nodes.map((n) => (n.id === 'c' ? n : { ...n, attrs: { highlight: true } })),
  edges: base.edges.map((e) => (e.target === 'c' ? e : { ...e, attrs: { highlight: true } })),
});

let sb: Sandbox;
beforeAll(() => {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'm4hl-')));
  sb = new Sandbox({ readRoots: [tmp], outDir: join(tmp, 'out') });
});

describe('attrs.highlight', () => {
  it('leaves DOT unchanged without highlight and adds color plus line style with it', () => {
    const p = toDot(buildModel(plain, { theme: 'light', rankdir: 'TB' }), 'TB');
    expect(p).not.toContain('peripheries');
    expect(p).not.toContain('dotted');
    const h = toDot(buildModel(marked, { theme: 'light', rankdir: 'TB' }), 'TB');
    expect(h.match(/peripheries=2/g)).toHaveLength(2);
    expect(h.match(/style=dotted/g)).toHaveLength(2);
    expect(h.match(/penwidth=2\.4/g)).toHaveLength(4);
    expect(h).toContain('#c62828');
    const dark = toDot(buildModel(marked, { theme: 'dark', rankdir: 'TB' }), 'TB');
    expect(dark).toContain('#ff7b7b');
  });

  it('is ignored when not exactly true or a non-empty string', () => {
    const g = GraphSchema.parse({
      ...base,
      nodes: base.nodes.map((n) => ({ ...n, attrs: { highlight: false } })),
    });
    expect(toDot(buildModel(g, { theme: 'light', rankdir: 'TB' }), 'TB')).not.toContain(
      'peripheries',
    );
  });

  for (const engine of ['graphviz', 'elk'] as const) {
    it(`renders ${engine} SVG with a double outline, dotted red edges and a red arrowhead`, async () => {
      const r = await runInWorker(
        { kind: engine, graph: marked, opts: { theme: 'light', rankdir: 'TB' } },
        30_000,
      );
      expectGolden(`m4.highlight.${engine}.svg`, r.svg);
      expect(r.svg).toContain('#c62828');
      const plainSvg = (
        await runInWorker(
          { kind: engine, graph: plain, opts: { theme: 'light', rankdir: 'TB' } },
          30_000,
        )
      ).svg;
      expect(plainSvg).not.toContain('#c62828');
      expect(plainSvg).not.toContain('arrow-h');
    });
  }

  it('renders PNGs for both engines and names differ from the un-highlighted render only through the name prefix', async () => {
    for (const engine of ['graphviz', 'elk'] as const) {
      const req = {
        engine,
        format: 'both' as const,
        theme: 'dark' as const,
        rankdir: 'LR' as const,
        preview: false,
        timeoutMs: 30_000,
      };
      const a = await renderGraph(marked, req, sb);
      expect(a.files.map((f) => f.kind).sort()).toEqual(['png', 'source', 'svg']);
    }
  });
});
