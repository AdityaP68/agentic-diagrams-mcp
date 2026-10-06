import { mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fc from 'fast-check';
import { beforeAll, describe, expect, it } from 'vitest';
import { GraphSchema, type Graph } from '../../src/ir/schema.ts';
import { chooseEngine, renderGraph, type RenderRequest } from '../../src/render/index.ts';
import { toDot } from '../../src/render/dot.ts';
import { measureText } from '../../src/render/font.ts';
import { layoutLabel } from '../../src/render/labels.ts';
import { buildModel } from '../../src/render/model.ts';
import { runInWorker } from '../../src/render/pool.ts';
import { Sandbox } from '../../src/sandbox.ts';
import { expectGolden } from '../helpers/golden.ts';

const fixture = (n: string) =>
  GraphSchema.parse(
    JSON.parse(readFileSync(join(import.meta.dirname, `../fixtures/graphs/${n}.json`), 'utf8')),
  );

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
  tmp = realpathSync(mkdtempSync(join(tmpdir(), 'render-')));
  sb = new Sandbox({ readRoots: [tmp], outDir: join(tmp, 'out') });
});

const pngDims = (b: Uint8Array) => {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return {
    sig: Buffer.from(b.subarray(0, 8)).toString('hex'),
    w: dv.getUint32(16),
    h: dv.getUint32(20),
  };
};
const PNG_SIG = '89504e470d0a1a0a';

describe('text measurement and labels', () => {
  it('measures with real glyph advances', () => {
    expect(measureText('', 13)).toBe(0);
    expect(measureText('i', 13)).toBeLessThan(measureText('W', 13));
    expect(measureText('WWWW', 13)).toBeCloseTo(4 * measureText('W', 13), 5);
    expect(measureText('abc', 26)).toBeCloseTo(2 * measureText('abc', 13), 5);
    expect(measureText('日本語', 13)).toBeGreaterThan(0); // unmapped glyphs fall back to .notdef width, never NaN
  });
  it('wraps and truncates so text never exceeds its box', () => {
    const b = layoutLabel('word '.repeat(60), { fontSize: 13, maxWidth: 200, maxLines: 3 });
    expect(b.lines).toHaveLength(3);
    expect(b.lines[2]!.endsWith('…')).toBe(true);
    expect(b.width).toBeLessThanOrEqual(200);
    const long = layoutLabel('x'.repeat(500), { fontSize: 13, maxWidth: 100, maxLines: 2 });
    expect(long.width).toBeLessThanOrEqual(100);
  });
  it('strips control characters and never returns zero lines', () => {
    expect(
      layoutLabel('a\nb\u0000c d', { fontSize: 13, maxWidth: 400, maxLines: 2 }).lines.join('|'),
    ).toBe('a b c d');
    expect(layoutLabel('', { fontSize: 13, maxWidth: 100, maxLines: 2 }).lines).toEqual(['']);
  });
});

describe('DOT emitter', () => {
  const hostile: Graph = GraphSchema.parse({
    version: 1,
    nodes: [
      { id: 'a"]; evil [label="x', label: 'q"]; digraph X { rankdir=LR } //' },
      { id: 'b\\', label: 'back\\slash \\n \\l "quoted"' },
      { id: 'c\\N \\G \\L &amp; <b>', label: 'line\nbreak\r\nhere x&nbsp;y &#60;b&#62;' },
    ],
    edges: [{ source: 'a"]; evil [label="x', target: 'b\\', label: '"; foo -> bar; "' }],
    groups: [{ id: 'g"}', label: '}} subgraph x {' }],
  });
  it('never emits ids or label text as DOT syntax', () => {
    const dot = toDot(buildModel(hostile, { theme: 'light', rankdir: 'TB' }), 'TB');
    expect(dot.match(/^\s*n\d+ \[/gm)).toHaveLength(3);
    // statements are only ours: one edge, one cluster, one digraph header; label text never starts a statement
    expect(dot.match(/^\s*n\d+ -> n\d+/gm)).toHaveLength(1);
    expect(dot.match(/^\s*(subgraph|digraph|graph)\b/gm)).toHaveLength(3); // digraph G, cluster, + "graph [" defaults
    const stmts = dot.split('\n').filter((l) => /^\s*(subgraph|digraph) /.test(l));
    expect(stmts).toHaveLength(2);
  });
  it('still renders (Graphviz parses it) and yields exactly the expected nodes', async () => {
    const r = await renderGraph(hostile, req({ format: 'svg', preview: false }), sb);
    const svg = readFileSync(r.files.find((f) => f.kind === 'svg')!.path, 'utf8');
    expect(svg.match(/class="node"/g)).toHaveLength(3);
    expect(svg).not.toContain('<script');
  });
});

describe('renderGraph', () => {
  it.each(['graphviz', 'elk'] as const)(
    '%s: writes svg, png and source inside outDir only',
    async (engine) => {
      const r = await renderGraph(fixture('modules'), req({ engine }), sb);
      expect(r.engine).toBe(engine);
      expect(r.files.map((f) => f.kind).sort()).toEqual(['png', 'source', 'svg']);
      for (const f of r.files) expect(f.path.startsWith(join(tmp, 'out') + '/')).toBe(true);
      const svg = readFileSync(r.files.find((f) => f.kind === 'svg')!.path, 'utf8');
      for (const label of ['main.ts', 'config.ts', 'external libs', 'plugin loaded at runtime'])
        expect(svg).toContain(label);
      const png = readFileSync(r.files.find((f) => f.kind === 'png')!.path);
      const d = pngDims(png);
      expect(d.sig).toBe(PNG_SIG);
      expect(d.w).toBe(r.stats.pngWidth);
      expect(r.preview && r.preview.png.length).toBeLessThanOrEqual(150_000);
      expect(pngDims(r.preview!.png).sig).toBe(PNG_SIG);
      expect(r.stats).toMatchObject({ nodes: 8, edges: 8, groups: 4, unresolved: 2 });
    },
  );

  it('source is saved next to the render: .dot for graphviz, ELK input .json for elk', async () => {
    const a = await renderGraph(fixture('flat'), req({ engine: 'graphviz' }), sb);
    expect(a.files.find((f) => f.kind === 'source')!.path.endsWith('.dot')).toBe(true);
    expect(readFileSync(a.files.find((f) => f.kind === 'source')!.path, 'utf8')).toMatch(
      /^digraph G \{/,
    );
    const b = await renderGraph(fixture('flat'), req({ engine: 'elk' }), sb);
    expect(
      JSON.parse(readFileSync(b.files.find((f) => f.kind === 'source')!.path, 'utf8')).id,
    ).toBe('root');
  });

  it('format svg writes no png; format png writes no svg; preview can be off', async () => {
    const s = await renderGraph(fixture('flat'), req({ format: 'svg', preview: false }), sb);
    expect(s.files.map((f) => f.kind).sort()).toEqual(['source', 'svg']);
    expect(s.preview).toBeUndefined();
    const p = await renderGraph(fixture('flat'), req({ format: 'png', preview: false }), sb);
    expect(p.files.map((f) => f.kind).sort()).toEqual(['png', 'source']);
  });

  it('is byte-identical across 3 runs per engine and theme (file names are content hashes)', async () => {
    for (const engine of ['graphviz', 'elk'] as const) {
      for (const theme of ['light', 'dark'] as const) {
        const runs = [];
        for (let i = 0; i < 3; i++) {
          const r = await renderGraph(
            fixture('modules'),
            req({ engine, theme, rankdir: 'LR' }),
            sb,
          );
          runs.push(
            r.files
              .map((f) => `${f.path}:${Buffer.from(readFileSync(f.path)).toString('base64')}`)
              .join('|'),
          );
        }
        expect(new Set(runs).size).toBe(1);
      }
    }
  }, 120_000); // 5 s alone; the full suite runs many worker-heavy files in parallel

  it('file names change with the content, engine, theme and direction', async () => {
    const names = new Set<string>();
    for (const o of [
      {},
      { theme: 'dark' as const },
      { rankdir: 'LR' as const },
      { engine: 'elk' as const },
    ]) {
      names.add(
        (await renderGraph(fixture('flat'), req({ format: 'svg', preview: false, ...o }), sb))
          .files[0]!.path,
      );
    }
    expect(names.size).toBe(4);
  });

  it('name prefix is validated by the sandbox', async () => {
    const r = await renderGraph(
      fixture('flat'),
      req({ name: 'my-diagram', format: 'svg', preview: false }),
      sb,
    );
    expect(r.files[0]!.path).toMatch(/my-diagram-graph-[0-9a-f]{12}\.svg$/);
    await expect(renderGraph(fixture('flat'), req({ name: '../evil' }), sb)).rejects.toMatchObject({
      code: 'PATH_DENIED',
    });
    await expect(renderGraph(fixture('flat'), req({ name: 'x/y' }), sb)).rejects.toMatchObject({
      code: 'PATH_DENIED',
    });
  });

  it('auto picks ELK for grouped graphs with edges, Graphviz otherwise', () => {
    expect(chooseEngine(fixture('modules'), 'auto')).toBe('elk');
    expect(chooseEngine(fixture('flat'), 'auto')).toBe('graphviz');
    expect(chooseEngine(fixture('modules'), 'graphviz')).toBe('graphviz');
  });

  it('supports undirected graphs and empty graphs', async () => {
    const u = GraphSchema.parse({
      version: 1,
      directed: false,
      nodes: [{ id: 'a' }, { id: 'b' }],
      edges: [{ source: 'a', target: 'b' }],
    });
    for (const engine of ['graphviz', 'elk'] as const) {
      const r = await renderGraph(u, req({ engine, format: 'svg', preview: false }), sb);
      const svg = readFileSync(r.files.find((f) => f.kind === 'svg')!.path, 'utf8');
      expect(svg).not.toMatch(/marker/);
      expect(svg.match(/<polygon/g)?.length ?? 0).toBe(engine === 'graphviz' ? 1 : 0); // graphviz: only the background
    }
    const e = GraphSchema.parse({ version: 1, nodes: [] });
    for (const engine of ['graphviz', 'elk'] as const) {
      const r = await renderGraph(e, req({ engine, preview: true }), sb);
      expect(r.stats.nodes).toBe(0);
    }
  });
});

describe('goldens (normalized SVG)', () => {
  const cases: [string, 'graphviz' | 'elk', 'TB' | 'LR'][] = [
    ['flat', 'graphviz', 'LR'],
    ['flat', 'elk', 'LR'],
    ['modules', 'graphviz', 'LR'],
    ['modules', 'elk', 'LR'],
  ];
  it.each(cases)('%s via %s (%s)', async (name, engine, rankdir) => {
    const r = await renderGraph(
      fixture(name),
      req({ engine, rankdir, format: 'svg', preview: false }),
      sb,
    );
    expectGolden(
      `${name}.${engine}.${rankdir}.svg`,
      readFileSync(r.files.find((f) => f.kind === 'svg')!.path, 'utf8'),
    );
  });
});

describe('text never overflows its box', () => {
  it('measured label width fits the node width minus padding, for hostile and long labels', () => {
    const g = GraphSchema.parse({
      version: 1,
      nodes: [
        { id: 'a', label: 'W'.repeat(300) },
        { id: 'b', label: 'Supercalifragilisticexpialidocious '.repeat(10) },
        { id: 'c', label: 'ÅÄÖ 日本語 emoji 😀 mix' },
        { id: 'd', label: 'i' },
      ],
    });
    for (const n of buildModel(g, { theme: 'light', rankdir: 'TB' }).nodes) {
      expect(n.label.width + 24).toBeLessThanOrEqual(n.width);
      expect(n.label.lines.length).toBeLessThanOrEqual(3);
    }
  });
});

describe('limits and robustness', () => {
  it('times out cleanly and kills the worker', async () => {
    await expect(
      runInWorker(
        { kind: 'graphviz', graph: fixture('modules'), opts: { theme: 'light', rankdir: 'TB' } },
        1,
      ),
    ).rejects.toMatchObject({
      code: 'TIMEOUT',
    });
  });

  it('renders a 500-node graph within budget (3 s) with Graphviz, and ELK completes too', async () => {
    let seed = 42;
    const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const nodes = Array.from({ length: 500 }, (_, i) => ({
      id: `n${i}`,
      label: `module-${i}.ts`,
      kind: ['a', 'b', 'c'][i % 3],
    }));
    const edges = Array.from({ length: 700 }, () => {
      const s = Math.floor(rnd() * 499);
      return { source: `n${s}`, target: `n${s + 1 + Math.floor(rnd() * (499 - s))}` };
    });
    const g = GraphSchema.parse({ version: 1, nodes, edges });
    const t0 = Date.now();
    const r = await renderGraph(g, req({ format: 'svg', preview: false }), sb);
    const ms = Date.now() - t0;
    expect(ms).toBeLessThan(3000);
    expect(
      readFileSync(r.files.find((f) => f.kind === 'svg')!.path, 'utf8').match(/class="node"/g),
    ).toHaveLength(500);
    // ELK is capped lower (see RENDER_LIMITS): it refuses 500 nodes and handles a graph within its cap
    await expect(
      renderGraph(g, req({ engine: 'elk', format: 'svg', preview: false }), sb),
    ).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED' });
    const small = GraphSchema.parse({
      version: 1,
      nodes: nodes.slice(0, 150),
      edges: edges
        .filter((e) => Number(e.source.slice(1)) < 149 && Number(e.target.slice(1)) < 150)
        .slice(0, 200),
    });
    const e = await renderGraph(small, req({ engine: 'elk', format: 'svg', preview: false }), sb);
    expect(e.stats.nodes).toBe(150);
  }, 60_000);

  it('PNG preview of a large drawing still respects the byte cap by downscaling', async () => {
    const nodes = Array.from({ length: 300 }, (_, i) => ({ id: `n${i}`, label: `service-${i}` }));
    const edges = Array.from({ length: 299 }, (_, i) => ({ source: `n${i}`, target: `n${i + 1}` }));
    const r = await renderGraph(
      GraphSchema.parse({ version: 1, nodes, edges }),
      req({ rankdir: 'LR' }),
      sb,
    );
    expect(r.preview!.png.length).toBeLessThanOrEqual(150_000);
    expect(r.preview!.width).toBeLessThanOrEqual(800);
  }, 60_000);
});

describe('property: random graphs render with every node present', () => {
  const label = fc.string({ maxLength: 60 });
  const arbGraph = fc
    .integer({ min: 1, max: 10 })
    .chain((n) =>
      fc.record({
        labels: fc.array(label, { minLength: n, maxLength: n }),
        edges: fc.array(
          fc.tuple(fc.integer({ min: 0, max: n - 1 }), fc.integer({ min: 0, max: n - 1 }), label),
          { maxLength: 15 },
        ),
        unresolved: fc.array(fc.boolean(), { minLength: n, maxLength: n }),
        grouped: fc.boolean(),
      }),
    )
    .map(({ labels, edges, unresolved, grouped }) =>
      GraphSchema.parse({
        version: 1,
        nodes: labels.map((l, i) => ({
          id: `id-${i}`,
          label: l,
          unresolved: unresolved[i] || undefined,
          group: grouped && i % 2 ? 'g' : undefined,
        })),
        edges: edges.map(([s, t, l]) => ({
          source: `id-${s}`,
          target: `id-${t}`,
          label: l || undefined,
        })),
        groups: grouped ? [{ id: 'g', label: 'group' }] : [],
      }),
    );

  it.each(['graphviz', 'elk'] as const)(
    '%s',
    async (engine) => {
      await fc.assert(
        fc.asyncProperty(arbGraph, async (g) => {
          const r = await renderGraph(g, req({ engine, format: 'svg', preview: false }), sb);
          const svg = readFileSync(r.files.find((f) => f.kind === 'svg')!.path, 'utf8');
          expect(svg.match(/class="node"/g)?.length ?? 0).toBe(g.nodes.length);
          expect(svg).not.toMatch(/<script|<foreignObject/);
        }),
        { numRuns: 12, seed: 1234 },
      );
    },
    120_000,
  );
});
