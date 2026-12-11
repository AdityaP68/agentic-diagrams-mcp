/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec section 4 (R23-R25): the Graph IR field `edges[i].draw.spine` (optional literal true). Strict in zod and in the
// exported JSON Schema. The ELK input (`buildElkGraph`) gets straightness on spine edges, a NETWORK_SIMPLEX root and
// FIXED_POS ports on spine nodes only when a spine edge exists (R23, R24); port ids never leave the ELK input; a graph
// with a spine is never packed (R25). Graphviz and Mermaid ignore spine; a lifecycle IR with spine round-trips
// through render_graph.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { buildElkGraph } from '../../src/render/elk.ts';
import { buildModel } from '../../src/render/model.ts';
import { mayPack } from '../../src/render/pack.ts';
import {
  callTool,
  edge,
  errorOf,
  ir,
  node,
  renderIn,
  repo,
  startServer,
  type Server,
} from '../helpers/draw.ts';
import { transfer } from '../helpers/authored-kind-fixes.ts';
import { readRendered } from '../helpers/lifecycle.ts';
import { readable, spineEdgesOf, withoutSpine } from '../helpers/state-machine-readability.ts';

let s: Server;
beforeAll(async () => {
  s = await startServer();
}, 60_000);
afterAll(async () => s?.close());

/** a -> b -> c with draw mode on and the given draw on the first edge. */
const three = (draw: unknown): any =>
  ir(
    [node('a', { kind: 'state' }), node('b', { kind: 'state' }), node('c', { kind: 'state' })],
    [edge('a', 'b', { draw }), edge('b', 'c')],
    { draw: { title: 'Three' } },
  );
const elkOf = (graph: any): any =>
  buildElkGraph(buildModel(GraphSchema.parse(graph), { theme: 'light', rankdir: 'TB' }), 'TB');

/** The readable lifecycle IR as render_diagram saves it. */
async function readableIr(): Promise<{ ir: any; svg: string }> {
  const r = readRendered(
    await callTool(
      s,
      'render_diagram',
      { kind: 'lifecycle', spec: readable(), preview: false },
      240_000,
    ),
  );
  return { ir: r.ir, svg: r.svg };
}

describe('zod: draw.spine is the literal true', () => {
  it('accepts spine: true alone and with the other edge draw fields', () => {
    expect(() => GraphSchema.parse(three({ spine: true }))).not.toThrow();
    const g = GraphSchema.parse(three({ style: 'thick', spine: true, head: 'arrow', step: 2 }));
    expect((g.edges[0] as any).draw.spine).toBe(true);
  });

  it('refuses false, strings, numbers and null at edges[i].draw.spine', () => {
    for (const v of [false, 'true', 1, 0, null, {}]) {
      const r = GraphSchema.safeParse(three({ spine: v }));
      expect(r.success, JSON.stringify(v)).toBe(false);
      const paths = r.error!.issues.map((i) => i.path.join('.'));
      expect(paths, JSON.stringify(v)).toContain('edges.0.draw.spine');
    }
  });

  it('spine on a node draw or on the graph draw is an unknown key', () => {
    const n = three(undefined);
    n.edges[0] = edge('a', 'b');
    n.nodes[0].draw = { spine: true };
    expect(GraphSchema.safeParse(n).success).toBe(false);
    const g = three({ spine: true });
    g.draw.spine = true;
    expect(GraphSchema.safeParse(g).success).toBe(false);
  });

  it('render_graph refuses spine: false with INVALID_INPUT at the edge draw path', async () => {
    const r = await callTool(s, 'render_graph', {
      graph: three({ spine: false }),
      engine: 'elk',
      preview: false,
    });
    expect(r.isError).toBe(true);
    expect(errorOf(r).code).toBe('INVALID_INPUT');
    expect(errorOf(r).path).toMatch(/edges\[0\]\.draw\.spine$/);
  });

  it('validate_diagram kind graph accepts an IR with spine edges', async () => {
    const v = await callTool(s, 'validate_diagram', {
      kind: 'graph',
      source: three({ style: 'thick', spine: true }),
    });
    expect(v.isError, JSON.stringify(v.structuredContent).slice(0, 300)).toBeFalsy();
    expect(v.structuredContent.valid).toBe(true);
  });
});

describe('JSON Schema export', () => {
  const schema = JSON.parse(readFileSync(join(repo, 'schema/graph-ir.schema.json'), 'utf8'));
  it('edge draw lists spine as a constant true; the object stays strict', () => {
    const edgeDraw = schema.properties.edges.items.properties.draw;
    expect(edgeDraw.additionalProperties).toBe(false);
    const spine = edgeDraw.properties.spine;
    expect(spine, 'edges.items.properties.draw.properties.spine').toBeTruthy();
    const literalTrue =
      spine.const === true ||
      (Array.isArray(spine.enum) && spine.enum.length === 1 && spine.enum[0] === true);
    expect(literalTrue, JSON.stringify(spine)).toBe(true);
    expect(edgeDraw.required ?? []).not.toContain('spine');
    expect(schema.properties.nodes.items.properties.draw.properties.spine).toBeUndefined();
  });
});

const STRAIGHT = 'elk.layered.priority.straightness';
const PLACEMENT = 'elk.layered.nodePlacement.strategy';
const PORTS = 'elk.portConstraints';
/** C7: port placement tolerance. */
const TOL = 0.5;

/** Every place the R23 options or R24 ports appear in an ELK input (empty for a graph without spine). */
function spineMarks(elk: any): string[] {
  const out: string[] = [];
  if (elk.layoutOptions?.[PLACEMENT] === 'NETWORK_SIMPLEX') out.push('root NETWORK_SIMPLEX');
  for (const c of elk.children ?? []) {
    if (c.ports?.length) out.push(`ports on ${c.id}`);
    if (c.layoutOptions?.[PORTS] !== undefined) out.push(`portConstraints on ${c.id}`);
  }
  for (const e of elk.edges ?? [])
    if (e.layoutOptions !== undefined) out.push(`options on ${e.id}`);
  return out;
}

/**
 * R23 and R24 on the ELK input of an IR without groups: options on spine edges and the root only; FIXED_POS ports on
 * spine nodes, one 0x0 port per edge end, outgoing SOUTH and incoming NORTH, the spine end at the side centre, the
 * other ends in the left half (non-sink) or right half (sink), ordered by the other endpoint's IR index then edge
 * index, at x = j * (w/2) / (k + 1) (+ w/2 on the right), C7. Returns the violations (empty = kept).
 */
function portProblems(ir: any, elk: any): string[] {
  const bad: string[] = [];
  const say = (s: string) => bad.push(s);
  const children: any[] = elk.children ?? [];
  const edges: any[] = elk.edges ?? [];
  if (children.length !== ir.nodes.length)
    return [`${children.length} ELK children for ${ir.nodes.length} nodes`];
  if (edges.length !== ir.edges.length)
    return [`${edges.length} ELK edges for ${ir.edges.length} edges`];
  const irIndex = new Map<string, number>(ir.nodes.map((n: any, i: number) => [n.id, i]));
  const childIndex = new Map<string, number>(children.map((c, i) => [c.id, i]));
  const portOf = new Map<string, { node: number; port: any }>();
  children.forEach((c, i) => {
    for (const p of c.ports ?? []) portOf.set(p.id, { node: i, port: p });
  });
  const spine = new Set(spineEdgesOf(ir));
  const spineNodes = new Set<number>();
  for (const k of spine) {
    spineNodes.add(irIndex.get(ir.edges[k].source)!);
    spineNodes.add(irIndex.get(ir.edges[k].target)!);
  }
  const hasOut = new Set<number>(ir.edges.map((e: any) => irIndex.get(e.source)!));
  if (spine.size && elk.layoutOptions?.[PLACEMENT] !== 'NETWORK_SIMPLEX')
    say('root without NETWORK_SIMPLEX');
  children.forEach((c, i) => {
    if (spineNodes.has(i)) {
      if (c.layoutOptions?.[PORTS] !== 'FIXED_POS')
        say(`node ${i}: portConstraints ${c.layoutOptions?.[PORTS]}`);
    } else if (c.ports?.length || c.layoutOptions?.[PORTS] !== undefined)
      say(`node ${i}: ports on a non-spine node`);
  });
  type End = { k: number; other: number; spine: boolean; port: any };
  const sides = new Map<string, End[]>();
  const used = new Set<string>();
  edges.forEach((e, k) => {
    const opts = e.layoutOptions;
    if (spine.has(k)) {
      if (opts?.[STRAIGHT] !== '100') say(`edge ${k}: straightness ${opts?.[STRAIGHT]}`);
    } else if (opts !== undefined) say(`edge ${k}: layoutOptions on an off-spine edge`);
    const s = irIndex.get(ir.edges[k].source)!;
    const t = irIndex.get(ir.edges[k].target)!;
    for (const [ref, node, other, side] of [
      [e.sources?.[0], s, t, 'SOUTH'],
      [e.targets?.[0], t, s, 'NORTH'],
    ] as const) {
      if (!spineNodes.has(node)) {
        if (childIndex.get(ref) !== node)
          say(`edge ${k}: ${side === 'SOUTH' ? 'source' : 'target'} is not node ${node}`);
        continue;
      }
      const p = portOf.get(ref);
      if (!p || p.node !== node) {
        say(`edge ${k}: ${side} end on node ${node} is not one of its ports`);
        continue;
      }
      if (used.has(ref)) say(`edge ${k}: port ${side} shared`);
      used.add(ref);
      if ((p.port.width ?? 0) !== 0 || (p.port.height ?? 0) !== 0)
        say(`edge ${k}: port is not 0x0`);
      const h = children[node].height;
      if (Math.abs(p.port.y - (side === 'SOUTH' ? h : 0)) > TOL)
        say(`edge ${k}: ${side} port at y ${p.port.y}, wanted ${side === 'SOUTH' ? h : 0}`);
      const key = `${node} ${side}`;
      const list = sides.get(key) ?? [];
      list.push({ k, other, spine: spine.has(k), port: p.port });
      sides.set(key, list);
    }
  });
  for (const [key, list] of sides) {
    const node = Number(key.split(' ')[0]);
    const w = children[node].width;
    const mid = w / 2;
    for (const e of list.filter((x) => x.spine))
      if (Math.abs(e.port.x - mid) > TOL) say(`${key}: spine end at x ${e.port.x}, centre ${mid}`);
    const order = (a: End, b: End) => a.other - b.other || a.k - b.k;
    const rest = list.filter((x) => !x.spine);
    const left = rest.filter((x) => hasOut.has(x.other)).sort(order);
    const right = rest.filter((x) => !hasOut.has(x.other)).sort(order);
    for (const [half, ends, start] of [
      ['left', left, 0],
      ['right', right, mid],
    ] as const)
      ends.forEach((e, j) => {
        const want = start + ((j + 1) * mid) / (ends.length + 1);
        if (Math.abs(e.port.x - want) > TOL)
          say(`${key} ${half}: end of edge ${e.k} at x ${e.port.x}, wanted ${want}`);
      });
  }
  return bad;
}

/** Port ids of an ELK input. */
const portIds = (elk: any): string[] =>
  (elk.children ?? []).flatMap((c: any) => (c.ports ?? []).map((p: any) => String(p.id)));

describe('R23: ELK options only when a spine edge exists', () => {
  it('a graph without spine: no straightness, no NETWORK_SIMPLEX root, no ports, no edge options', () => {
    expect(spineMarks(elkOf(three({ style: 'thick' })))).toEqual([]);
  });

  it('a spine edge: straightness "100" on it only, NETWORK_SIMPLEX at the root, ports on its two nodes', () => {
    const g = three({ style: 'thick', spine: true });
    expect(portProblems(g, elkOf(g))).toEqual([]);
  });

  it('the TRANSFER IR (no spine): none of the marks', async () => {
    const r = readRendered(
      await callTool(
        s,
        'render_diagram',
        { kind: 'lifecycle', spec: transfer(), preview: false },
        240_000,
      ),
    );
    expect(spineMarks(elkOf(r.ir))).toEqual([]);
  }, 240_000);

  it('the readable IR with every spine removed: none of the marks', async () => {
    expect(spineMarks(elkOf(withoutSpine((await readableIr()).ir)))).toEqual([]);
  }, 240_000);

  it('the readable lifecycle: options, ports and sides exactly as R23 and R24 say', async () => {
    const { ir: g } = await readableIr();
    expect(spineEdgesOf(g)).toHaveLength(10);
    expect(portProblems(g, elkOf(g))).toEqual([]);
  }, 240_000);
});

describe('R24: ports on spine nodes', () => {
  /** s is the spine start; a sink copy, a non-sink side state, a self-loop and parallel edges around the spine. */
  const busy = (): any =>
    ir(
      [
        node('@start', { kind: 'start', label: '' }),
        node('s', { kind: 'state' }),
        node('m', { kind: 'state' }),
        node('x', { kind: 'state' }),
        node('end', { kind: 'state' }),
        node('@jump:s:x', { kind: 'state' }),
        node('done', { kind: 'state' }),
      ],
      [
        edge('@start', 's', { draw: { style: 'thick', spine: true } }),
        edge('s', 'm', { draw: { style: 'thick', spine: true } }),
        edge('s', '@jump:s:x'),
        edge('s', 'x'),
        edge('x', 'm'),
        edge('m', 'm'),
        edge('s', 'done'),
        edge('m', 'end', { draw: { style: 'thick', spine: true } }),
        edge('x', 'end'),
        edge('s', 'x', { label: 'again' }),
        edge('x', 's'),
      ],
      { draw: { title: 'Busy' } },
    );

  it('outgoing SOUTH, incoming NORTH, spine end centred, sinks right, others left, ordered and evenly spread', () => {
    const g = busy();
    expect(portProblems(g, elkOf(g))).toEqual([]);
  });

  it('node s: the sink ends (@jump:s:x, done) are right of the centre, x ends left of it', () => {
    const g = busy();
    const elk = elkOf(g);
    const s1 = elk.children[1];
    expect(s1.ports, 'node s has ports').toBeDefined();
    const xOf = (k: number) => s1.ports.find((p: any) => p.id === elk.edges[k].sources[0]).x;
    const mid = s1.width / 2;
    expect(xOf(1)).toBeCloseTo(mid, 6);
    for (const k of [2, 6]) expect(xOf(k), `edge ${k}`).toBeGreaterThan(mid);
    for (const k of [3, 9]) expect(xOf(k), `edge ${k}`).toBeLessThan(mid);
    expect(xOf(3)).toBeLessThan(xOf(9)); // same other endpoint: edge index order
    expect(xOf(2)).toBeLessThan(xOf(6)); // @jump:s:x (index 5) before done (index 6)
  });

  it('port ids never reach the IR, the SVG or the result (the saved ELK source may hold them, C7)', async () => {
    const g = busy();
    const ids = portIds(elkOf(g));
    expect(ids.length).toBeGreaterThan(0);
    const r = await callTool(s, 'render_graph', {
      graph: g,
      engine: 'elk',
      rankdir: 'TB',
      format: 'svg',
      preview: false,
    });
    expect(r.isError, JSON.stringify(r.structuredContent).slice(0, 300)).toBeFalsy();
    const svg = readFileSync(
      r.structuredContent.files.find((f: any) => f.kind === 'svg').path,
      'utf8',
    );
    const result = JSON.stringify(r.structuredContent);
    const irText = JSON.stringify(g);
    for (const id of ids) {
      const quoted = new RegExp(`["'>]${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'<]`);
      expect(svg, id).not.toMatch(quoted);
      expect(result, id).not.toMatch(quoted);
      expect(irText, id).not.toMatch(quoted);
    }
    const { ir: lifecycleIr, svg: lifecycleSvg } = await readableIr();
    for (const id of portIds(elkOf(lifecycleIr))) {
      const quoted = new RegExp(`["'>]${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'<]`);
      expect(lifecycleSvg, id).not.toMatch(quoted);
      expect(JSON.stringify(lifecycleIr), id).not.toMatch(quoted);
    }
  }, 240_000);
});

describe('R25 (C8): a graph with a spine edge is never packed', () => {
  /** A spine chain a -> b -> c plus n isolated nodes. */
  const parts = (spine: boolean, n = 30): any =>
    ir(
      [
        node('a', { kind: 'state' }),
        node('b', { kind: 'state' }),
        node('c', { kind: 'state' }),
        ...Array.from({ length: n }, (_, i) => node(`i${i}`, { kind: 'state' })),
      ],
      [
        edge('a', 'b', { draw: { style: 'thick', ...(spine ? { spine: true } : {}) } }),
        edge('b', 'c', { draw: { style: 'thick' } }),
      ],
      { draw: { title: 'Parts' } },
    );
  const packs = (g: any): boolean =>
    mayPack(buildModel(GraphSchema.parse(g), { theme: 'light', rankdir: 'TB' }), 'elk');

  it('control: without spine the model may be packed', () => {
    expect(packs(parts(false))).toBe(true);
  });

  it('with one spine edge mayPack is false', () => {
    expect(packs(parts(true))).toBe(false);
    expect(packs(three({ style: 'thick', spine: true }))).toBe(false);
  });

  it('the readable lifecycle IR is not packed; the same IR without spine may be', async () => {
    const { ir: g } = await readableIr();
    expect(packs(g)).toBe(false);
    expect(packs(withoutSpine(g))).toBe(true); // 33 nodes + 53 edges: under the pack size limit today
  }, 240_000);
});

describe('Graphviz and Mermaid ignore spine', () => {
  it('graphviz: the same SVG bytes with and without spine', async () => {
    const a = await renderIn(three({ style: 'thick', spine: true }), {
      engine: 'graphviz',
      format: 'svg',
    });
    const b = await renderIn(three({ style: 'thick' }), { engine: 'graphviz', format: 'svg' });
    expect(a.svg).toBe(b.svg);
  }, 60_000);

  it('export_mermaid: the same Mermaid text with and without spine', async () => {
    const m = (graph: any) => callTool(s, 'export_mermaid', { type: 'state-machine', spec: graph });
    const a = await m(three({ style: 'thick', spine: true }));
    const b = await m(three({ style: 'thick' }));
    expect(a.isError, JSON.stringify(errorOf(a))).toBeFalsy();
    expect(b.isError, JSON.stringify(errorOf(b))).toBeFalsy();
    expect(readFileSync(a.structuredContent.path, 'utf8')).toBe(
      readFileSync(b.structuredContent.path, 'utf8'),
    );
    expect(a.structuredContent.warnings).toEqual(b.structuredContent.warnings);
  }, 60_000);
});

describe('round trip: the saved lifecycle IR through render_graph', () => {
  it('validate_diagram kind graph accepts it; render_graph elk TB draws the same SVG bytes', async () => {
    const d = await readableIr();
    const v = await callTool(s, 'validate_diagram', { kind: 'graph', source: d.ir });
    expect(v.isError, JSON.stringify(v.structuredContent).slice(0, 300)).toBeFalsy();
    expect(v.structuredContent.valid).toBe(true);
    const g = readRendered(
      await callTool(
        s,
        'render_graph',
        {
          graph: d.ir,
          engine: 'elk',
          rankdir: 'TB',
          theme: 'light',
          format: 'both',
          preview: false,
        },
        240_000,
      ),
    );
    expect(g.svg).toBe(d.svg);
  }, 240_000);
});
