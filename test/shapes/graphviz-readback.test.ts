/* eslint-disable @typescript-eslint/no-explicit-any */
// Graphviz in shape mode lays out only: a layout DOT is rendered as json0, the painter reads numbers (spec:
// docs/knowledge/spec/shapes-and-ends.md "Painting"). Any missing object, non-finite number or wrong spline point count
// is an INTERNAL render error, never a partial picture; no text is read back. The corruption tests run the job in
// process with `@viz-js/viz` wrapped (a worker thread would not see the mock), the rest through the normal pipeline.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

const ctl = vi.hoisted(() => ({ mode: 'none' as string, seen: [] as string[] }));

const NUM_KEYS = new Set([
  'name',
  'pos',
  'bb',
  'width',
  'height',
  'lp',
  'id',
  '_gvid',
  'tail',
  'head',
  'objects',
  'edges',
  'subgraphs',
  'nodes',
]);
function mutate(g: any): any {
  const objs: any[] = g.objects ?? [];
  const edges: any[] = g.edges ?? [];
  ctl.seen.push(`objects=${objs.length} edges=${edges.length}`);
  switch (ctl.mode) {
    case 'missing-node':
      g.objects = objs.filter((o) => o.name !== 'n0');
      break;
    case 'nan-pos': {
      const o = objs.find((x) => x.name === 'n0');
      if (o) o.pos = 'NaN,10';
      break;
    }
    case 'infinite-width': {
      const o = objs.find((x) => x.name === 'n0');
      if (o) o.width = '1e999';
      break;
    }
    case 'text-width': {
      const o = objs.find((x) => x.name === 'n0');
      if (o) o.height = 'tall';
      break;
    }
    case 'bad-bb':
      g.bb = 'x,y';
      break;
    case 'missing-bb':
      delete g.bb;
      break;
    case 'missing-cluster':
      g.objects = objs.filter((o) => !String(o.name).startsWith('cluster_'));
      break;
    case 'bad-cluster-bb': {
      const o = objs.find((x) => String(x.name).startsWith('cluster_'));
      if (o) o.bb = '1,2,3';
      break;
    }
    case 'missing-edge':
      g.edges = edges.filter((e) => e.id !== 'e0');
      break;
    case 'short-spline': {
      const e = edges.find((x) => x.id === 'e0');
      if (e) e.pos = String(e.pos).split(' ').slice(0, -1).join(' ');
      break;
    }
    case 'long-spline': {
      const e = edges.find((x) => x.id === 'e0');
      if (e) e.pos = `${e.pos} 1,1`;
      break;
    }
    case 'nan-spline': {
      const e = edges.find((x) => x.id === 'e0');
      if (e) e.pos = String(e.pos).replace(/[\d.]+/, 'NaN');
      break;
    }
    case 'scramble-text': {
      // every string that is not a name, a number or an id becomes hostile text
      const walk = (v: any): void => {
        if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object')
          for (const k of Object.keys(v)) {
            if (typeof v[k] === 'string' && !NUM_KEYS.has(k)) v[k] = '"><script>x</script>';
            else walk(v[k]);
          }
      };
      walk(g);
      break;
    }
    default:
  }
  return g;
}
const touch = (format: unknown, out: unknown): unknown => {
  if (typeof format !== 'string' || !format.startsWith('json')) return out;
  if (typeof out === 'string') return JSON.stringify(mutate(JSON.parse(out)));
  if (
    out &&
    typeof out === 'object' &&
    'output' in (out as any) &&
    typeof (out as any).output === 'string'
  )
    return { ...(out as any), output: JSON.stringify(mutate(JSON.parse((out as any).output))) };
  if (
    out &&
    typeof out === 'object' &&
    'output' in (out as any) &&
    (out as any).output &&
    typeof (out as any).output === 'object'
  )
    return { ...(out as any), output: mutate((out as any).output) };
  return mutate(out);
};

vi.mock('@viz-js/viz', async (orig) => {
  const real: any = await orig();
  return {
    ...real,
    instance: async () => {
      const viz = await real.instance();
      return new Proxy(viz, {
        get(target, prop) {
          const v = target[prop];
          if (typeof v !== 'function') return v;
          if (
            prop === 'render' ||
            prop === 'renderString' ||
            prop === 'renderJSON' ||
            prop === 'renderFormats'
          )
            return (input: unknown, options: any = {}) => {
              const fmt = prop === 'renderJSON' ? 'json' : options.format;
              const out = v.call(target, input, options);
              return out && typeof (out as any).then === 'function'
                ? (out as any).then((o: unknown) => touch(fmt, o))
                : touch(fmt, out);
            };
          return v.bind(target);
        },
      });
    },
  };
});

import { DiagramError } from '../../src/errors.ts';
import { GraphSchema } from '../../src/ir/schema.ts';
import { chooseEngine } from '../../src/render/index.ts';
import { runJob } from '../../src/render/jobs.ts';
import { cp, hostileCodePoints, nodeGroups } from '../helpers/draw.ts';
import {
  SHAPES,
  bboxOf,
  bodyPolys,
  drawStyled,
  edge,
  edgeGroups,
  elements,
  ir,
  node,
  nodeByLabel,
  pairsPerShape,
  routeEnds,
  shapeSheet,
  endsSheet,
  stepOfEdge,
} from '../helpers/shapes.ts';

const job = (graph: unknown, opts: Record<string, unknown> = {}) =>
  runJob({
    kind: 'graphviz',
    graph: GraphSchema.parse(graph),
    opts: { theme: 'light', rankdir: 'TB', ...opts },
  } as never) as Promise<{ svg: string; source: string; truncatedLabels?: number }>;
const withMode = async <T>(mode: string, fn: () => Promise<T>): Promise<T> => {
  ctl.mode = mode;
  try {
    return await fn();
  } finally {
    ctl.mode = 'none';
  }
};
const grouped = () =>
  ir(
    [
      node('a', { label: 'A', group: 'g', draw: { shape: 'diamond' } }),
      node('b', { label: 'B', group: 'g', draw: { shape: 'cylinder' } }),
      node('c', { label: 'C', group: 'h', draw: { shape: 'hexagon' } }),
      node('d', { label: 'D', draw: { shape: 'person' } }),
    ],
    [
      edge('a', 'b', { id: 'e0', draw: { step: 1 } }),
      edge('b', 'c', { id: 'e1', draw: { step: 2 } }),
      edge('c', 'd', { id: 'e2', draw: { step: 3 } }),
    ],
    {
      groups: [
        { id: 'g', label: 'Group G', parent: 'h' },
        { id: 'h', label: 'Group H' },
      ],
    },
  );

describe('the layout DOT (saved source of a shape-mode Graphviz picture)', () => {
  const GV: Record<string, string> = {
    box: 'box',
    rounded: 'box',
    pill: 'box',
    circle: 'circle',
    'circle-thick': 'circle',
    bullseye: 'circle',
    diamond: 'diamond',
    hexagon: 'hexagon',
    cylinder: 'cylinder',
    queue: 'box',
    document: 'box',
    note: 'box',
    person: 'box',
  };
  it('names nodes n<i>, gives each a fixed size and the Graphviz shape that clips like its outline', async () => {
    const g = pairsPerShape(SHAPES, { head: 'arrow' });
    const { source } = await job(g);
    SHAPES.forEach((s, i) => {
      for (const j of [2 * i, 2 * i + 1]) {
        const m = new RegExp(`(^|\\n)\\s*"?n${j}"?\\s*\\[([^\\n]*)\\]`).exec(source);
        expect(m, `node n${j} (${s}) in the DOT`).not.toBeNull();
        const attrs = m![2]!;
        expect(attrs, `${s} shape`).toMatch(
          new RegExp(`shape\\s*=\\s*"?${GV[s]}"?[,;\\s\\]]|shape\\s*=\\s*"?${GV[s]}"?$`),
        );
        expect(attrs, `${s} fixed size`).toMatch(/fixedsize\s*=\s*"?(true|shape)"?/);
        expect(attrs).toMatch(/\bwidth\s*=/);
        expect(attrs).toMatch(/\bheight\s*=/);
      }
    });
  }, 60_000);
  it('every edge is dir=none with id="e<index>"; Graphviz draws no arrowheads', async () => {
    const g = pairsPerShape(SHAPES.slice(0, 4), { head: 'diamond' });
    const { source } = await job(g);
    const lines = source.split('\n').filter((l) => /->|--/.test(l));
    expect(lines.length).toBe(4);
    lines.forEach((l, i) => {
      expect(l).toMatch(/dir\s*=\s*"?none"?/);
      expect(l).toContain(`id="e${i}"`);
      expect(l).not.toMatch(/arrowhead|arrowtail/);
    });
  }, 60_000);
  it('clusters are cluster_<i> and the groups are in the DOT', async () => {
    const { source } = await job(grouped());
    expect(source).toMatch(/subgraph\s+"?cluster_0"?/);
    expect(source).toMatch(/subgraph\s+"?cluster_1"?/);
  }, 60_000);
  it('the picture is the saved source of an in-process render and the engine is graphviz', async () => {
    const d = await drawStyled('classic', pairsPerShape(SHAPES.slice(0, 3), { head: 'open' }), {
      engine: 'graphviz',
      theme: 'light',
    });
    expect(d.result.engine).toBe('graphviz');
    const src = readFileSync(d.result.files.find((f) => f.kind === 'source')!.path, 'utf8');
    expect(src).toMatch(/dir\s*=\s*"?none"?/);
    expect(d.svg).toMatch(/marker-end="url\(#end-open-e\)"/);
  }, 60_000);
  it('a graph not in shape mode is drawn by Graphviz itself, as before', async () => {
    const g = ir(
      [node('a', { label: 'A', draw: { subtitle: 's' } }), node('b', { label: 'B' })],
      [edge('a', 'b')],
    );
    const { source } = await job(g);
    expect(source).not.toMatch(/dir\s*=\s*"?none"?/);
  }, 60_000);
  it('node statements send no text (fixedsize makes it unused); cluster and edge labels are still sent', async () => {
    const g = grouped();
    g.edges[0].label = 'EDGE-LABEL';
    const { source } = await job(g);
    const nodeLines = source.split('\n').filter((l) => /^\s*n\d+\s*\[/.test(l));
    expect(nodeLines.length).toBe(4);
    for (const l of nodeLines) expect(l).toMatch(/label=""/);
    expect(source).not.toMatch(/label="(A|B|C|D)"/);
    expect(source).toContain('Group G');
    expect(source).toContain('EDGE-LABEL');
  }, 60_000);
  it('labels, subtitles and badges of the hostile kind stay quoted: the DOT parses (the picture renders)', async () => {
    const evil = [
      `a"b`,
      `]]> -->`,
      `x\\"; y -> z [label="q"`,
      `${cp(0x202e)}rtl`,
      '<b>',
      'W'.repeat(2000),
    ];
    const g = ir(
      evil.map((s, i) =>
        node(`n${i}`, {
          label: s,
          kind: Array.from(s).slice(0, 64).join(''),
          draw: { shape: SHAPES[i]! },
        }),
      ),
      evil.slice(1).map((_, i) => edge(`n${i}`, `n${i + 1}`, { label: evil[i]! })),
    );
    const { svg } = await job(g);
    expect(hostileCodePoints(svg, true)).toEqual([]);
    expect(nodeGroups(svg).length).toBe(evil.length);
  }, 60_000);
});

describe('the read-back', () => {
  it('Y is flipped: the first rank is at the top (TB) and the first column at the left (LR)', async () => {
    const g = ir(
      [
        node('a', { label: 'First', draw: { shape: 'diamond' } }),
        node('b', { label: 'Second', draw: { shape: 'hexagon' } }),
      ],
      [edge('a', 'b', { draw: { step: 1 } })],
    );
    for (const [rankdir, axis] of [
      ['TB', 'y'],
      ['LR', 'x'],
    ] as const) {
      const { svg } = await job(g, { rankdir });
      const a = bboxOf(bodyPolys(nodeByLabel(svg, 'First')));
      const b = bboxOf(bodyPolys(nodeByLabel(svg, 'Second')));
      if (axis === 'y') expect(a.maxY).toBeLessThan(b.minY + 1);
      else expect(a.maxX).toBeLessThan(b.minX + 1);
      const r = routeEnds(edgeGroups(svg)[0]!.html);
      if (axis === 'y') expect(r.tail[1]).toBeLessThan(r.head[1]);
      else expect(r.tail[0]).toBeLessThan(r.head[0]);
    }
  }, 60_000);
  it('Graphviz routes are cubic Bezier paths with 3n + 1 points', async () => {
    const { svg } = await job(pairsPerShape(SHAPES.slice(0, 5)));
    for (const g of edgeGroups(svg)) {
      const path = elements(g.html).find((e) => e.tag === 'path')!;
      const d = path.attrs.d!;
      expect(d).toMatch(/^M[-\d.e, ]+(C[-\d.e, ]+)+/);
      const cs = d.split('C').slice(1);
      for (const seg of cs) expect(seg.trim().split(/[\s,]+/).length % 6, d).toBe(0);
    }
  }, 60_000);
  it('edge labels are placed by lp: the label sits near its route', async () => {
    const g = ir(
      [
        node('a', { label: 'A', draw: { shape: 'diamond' } }),
        node('b', { label: 'B', draw: { shape: 'circle' } }),
      ],
      [edge('a', 'b', { label: 'carries', draw: { step: 1 } })],
    );
    const { svg } = await job(g);
    const m = [
      ...svg.matchAll(/<text\b[^>]*\bx="([-\d.]+)"[^>]*\by="([-\d.]+)"[^>]*>([^<]*carries[^<]*)</g),
    ][0];
    expect(m, 'edge label drawn').toBeDefined();
    const r = routeEnds(edgeGroups(svg)[0]!.html);
    const xs = r.points.map((p) => p[0]);
    const ys = r.points.map((p) => p[1]);
    expect(Number(m![1])).toBeGreaterThan(Math.min(...xs) - 120);
    expect(Number(m![1])).toBeLessThan(Math.max(...xs) + 120);
    expect(Number(m![2])).toBeGreaterThan(Math.min(...ys) - 40);
    expect(Number(m![2])).toBeLessThan(Math.max(...ys) + 40);
  }, 60_000);
  it('the frame wraps the result: title and legend come with it', async () => {
    const g = shapeSheet();
    g.draw = { title: 'Sheet title' };
    const { svg } = await job(g);
    expect(svg).toContain('Sheet title');
    expect(svg).toMatch(/data-key="tone:good"/);
  }, 60_000);
});

describe('groups without nodes (Graphviz writes an empty cluster with no box)', () => {
  const emptyGroupPicture = (extra: Record<string, unknown> = {}) =>
    ir(
      [node('a', { label: 'A', draw: { shape: 'circle' } }), node('b', { label: 'B' })],
      [edge('a', 'b')],
      { groups: [{ id: 'empty', label: 'Empty group' }], ...extra },
    );
  const groupBoxes = (svg: string) =>
    [...svg.matchAll(/<g class="group">[\s\S]*?<\/g>/g)].map((g) => g[0]);
  const titles = (g: string) => [...g.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);

  it('one empty group next to a drawn pair renders with engine graphviz', async () => {
    const d = await drawStyled('classic', emptyGroupPicture(), {
      engine: 'graphviz',
      theme: 'light',
    });
    expect(d.result.engine).toBe('graphviz');
    expect(nodeGroups(d.svg).length).toBe(2);
  }, 60_000);
  it('a nested empty group (parent holds only the empty child) renders', async () => {
    const g = ir(
      [node('a', { label: 'A', draw: { shape: 'circle' } }), node('b', { label: 'B' })],
      [edge('a', 'b')],
      {
        groups: [
          { id: 'p', label: 'Parent' },
          { id: 'c', label: 'Child', parent: 'p' },
        ],
      },
    );
    const d = await drawStyled('classic', g, { engine: 'graphviz', theme: 'light' });
    expect(groupBoxes(d.svg).length).toBe(2);
  }, 60_000);
  it('auto mode (no edges, tone only, empty groups) picks Graphviz and renders', async () => {
    const g = ir(
      [node('a', { label: 'A', draw: { tone: 'good' } }), node('b', { label: 'B' })],
      [],
      { groups: [{ id: 'empty', label: 'Empty group' }] },
    );
    const d = await drawStyled('classic', g, { engine: 'auto', theme: 'light' });
    expect(d.result.engine).toBe('graphviz');
    expect(groupBoxes(d.svg).length).toBe(1);
  }, 60_000);
  it('the empty group is an empty box with its title on both engines, no extra node is drawn', async () => {
    for (const engine of ['elk', 'graphviz'] as const) {
      const d = await drawStyled('classic', emptyGroupPicture(), { engine, theme: 'light' });
      expect(d.result.engine).toBe(engine);
      const boxes = groupBoxes(d.svg);
      expect(boxes.length, engine).toBe(1);
      expect(titles(boxes[0]!), engine).toContain('Empty group');
      expect(nodeGroups(d.svg).length, engine).toBe(2);
      const m = /<rect\b[^>]*width="([\d.]+)"[^>]*height="([\d.]+)"/.exec(boxes[0]!);
      expect(m, `${engine} group box`).not.toBeNull();
      expect(Number(m![1])).toBeGreaterThan(0);
      expect(Number(m![2])).toBeGreaterThan(0);
    }
  }, 120_000);
});

describe('corrupt layouts are an INTERNAL error, never a partial picture', () => {
  const plain = () => pairsPerShape(SHAPES.slice(0, 3), { head: 'arrow' });
  const cases: [string, () => unknown][] = [
    ['missing-node', plain],
    ['nan-pos', plain],
    ['infinite-width', plain],
    ['text-width', plain],
    ['bad-bb', plain],
    ['missing-bb', plain],
    ['missing-edge', plain],
    ['short-spline', plain],
    ['long-spline', plain],
    ['nan-spline', plain],
    ['missing-cluster', grouped],
    ['bad-cluster-bb', grouped],
  ];
  it.each(cases)(
    '%s',
    async (mode, make) => {
      // the mutation must have a target, or the test proves nothing
      ctl.seen.length = 0;
      const out = await withMode(mode, async () => {
        try {
          return { ok: true as const, v: await job(make()) };
        } catch (e) {
          return { ok: false as const, e };
        }
      });
      expect(
        ctl.seen.length,
        `${mode}: the wrapped Graphviz produced a json layout`,
      ).toBeGreaterThan(0);
      expect(out.ok, `${mode}: a corrupt layout must not draw`).toBe(false);
      if (!out.ok) {
        expect(out.e).toBeInstanceOf(DiagramError);
        expect((out.e as DiagramError).code).toBe('INTERNAL');
        expect((out.e as DiagramError).message).not.toMatch(/<script|NaN|1e999/);
      }
    },
    60_000,
  );

  it('the same jobs without corruption draw (the wrapper is transparent)', async () => {
    const old = await job(
      ir([node('a', { label: 'A' }), node('b', { label: 'B' })], [edge('a', 'b')]),
    );
    expect(old.svg).toContain('</svg>');
    const a = await job(plain());
    const b = await job(grouped());
    expect(a.svg).toContain('</svg>');
    expect(b.svg).toContain('</svg>');
  }, 60_000);

  it('no text is read back: scrambling every string of the layout except names and numbers changes nothing', async () => {
    for (const make of [plain, grouped, () => shapeSheet(), () => endsSheet()]) {
      const g = make();
      const a = await job(g);
      const b = await withMode('scramble-text', () => job(g));
      expect(b.svg).toBe(a.svg);
      expect(b.source).toBe(a.source);
    }
  }, 120_000);
});

describe('deterministic, under packing and with a cluster', () => {
  const comps = (n: number) =>
    ir(
      Array.from({ length: n * 2 }, (_, i) =>
        node(`n${i}`, {
          label: `Node ${i}`,
          kind: i % 3 ? 'a' : 'b',
          draw: { shape: SHAPES[i % SHAPES.length]! },
        }),
      ),
      Array.from({ length: n }, (_, i) =>
        edge(`n${2 * i}`, `n${2 * i + 1}`, { draw: { step: i + 1, head: 'open' } }),
      ),
    );
  const overlaps = (svg: string, labels: string[]): string[] => {
    const boxes = labels.map((l) => [l, bboxOf(bodyPolys(nodeByLabel(svg, l)))] as const);
    const bad: string[] = [];
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const [la, a] = boxes[i]!;
        const [lb, b] = boxes[j]!;
        if (
          a.minX < b.maxX - 1 &&
          b.minX < a.maxX - 1 &&
          a.minY < b.maxY - 1 &&
          b.minY < a.maxY - 1
        )
          bad.push(`${la}/${lb}`);
      }
    return bad;
  };
  it('the same bytes twice, with the engine run in separate renders', async () => {
    const g = comps(4);
    const a = await drawStyled('classic', g, {
      engine: 'graphviz',
      theme: 'light',
      format: 'both',
    });
    const b = await drawStyled('classic', g, {
      engine: 'graphviz',
      theme: 'light',
      format: 'both',
    });
    expect(b.svg).toBe(a.svg);
    expect(Buffer.compare(b.png!, a.png!)).toBe(0);
    expect(b.names).toEqual(a.names);
  }, 120_000);
  it('many separate components are packed: same bytes twice, no overlapping nodes, all five fields at work', async () => {
    const g = comps(24);
    const a = await drawStyled('classic', g, { engine: 'graphviz', theme: 'light' });
    const b = await drawStyled('classic', g, { engine: 'graphviz', theme: 'light' });
    expect(b.svg).toBe(a.svg);
    expect(
      overlaps(
        a.svg,
        Array.from({ length: 48 }, (_, i) => `Node ${i}`),
      ),
    ).toEqual([]);
    expect(
      edgeGroups(a.svg)
        .map((e) => stepOfEdge(e.html))
        .sort((x, y) => x! - y!),
    ).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
  }, 180_000);
  it('with clusters (nested): same bytes twice, nodes keep apart, group titles drawn', async () => {
    const a = await drawStyled('classic', grouped(), { engine: 'graphviz', theme: 'light' });
    const b = await drawStyled('classic', grouped(), { engine: 'graphviz', theme: 'light' });
    expect(b.svg).toBe(a.svg);
    expect(overlaps(a.svg, ['A', 'B', 'C', 'D'])).toEqual([]);
    expect(a.svg).toContain('Group G');
    expect(a.svg).toContain('Group H');
  }, 120_000);
  it('packing plus clusters plus the sheets, light and dark, line and classic: identical twice', async () => {
    for (const style of ['classic', 'line'])
      for (const theme of ['light', 'dark'] as const) {
        const a = await drawStyled(style, endsSheet(), { engine: 'graphviz', theme });
        const b = await drawStyled(style, endsSheet(), { engine: 'graphviz', theme });
        expect(b.svg, `${style} ${theme}`).toBe(a.svg);
      }
  }, 240_000);
  it('the engine choice of auto is unchanged by the five fields', async () => {
    const withFields = comps(6);
    const without = JSON.parse(JSON.stringify(withFields));
    for (const n of without.nodes) delete n.draw;
    for (const e of without.edges) e.draw = { step: e.draw.step };
    for (const g of [withFields, without, grouped(), shapeSheet()]) {
      const parsed = GraphSchema.parse(g);
      expect(['graphviz', 'elk']).toContain(chooseEngine(parsed, 'auto'));
    }
    expect(chooseEngine(GraphSchema.parse(withFields), 'auto')).toBe(
      chooseEngine(GraphSchema.parse(without), 'auto'),
    );
    const sheet = shapeSheet();
    const bare = JSON.parse(JSON.stringify(sheet));
    for (const n of bare.nodes) delete n.draw;
    expect(chooseEngine(GraphSchema.parse(sheet), 'auto')).toBe(
      chooseEngine(GraphSchema.parse(bare), 'auto'),
    );
  });
});
