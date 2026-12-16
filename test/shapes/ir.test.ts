/* eslint-disable @typescript-eslint/no-explicit-any */
// The five new draw fields in the Graph IR (spec: docs/knowledge/spec/shapes-and-ends.md, "IR fields"): enums only,
// rejected at their path, no new draw items or text bytes, shape mode, file names, transform_graph, the tools, the
// JSON Schema and the one line in ir-schema.md.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pathToString } from '../../src/errors.ts';
import { collapse, filter, reduce } from '../../src/graph/transform.ts';
import { inShapeMode } from '../../src/ir/draw.ts';
import { GraphSchema } from '../../src/ir/schema.ts';
import { contentHash } from '../../src/render/index.ts';
import {
  callTool,
  edge,
  errorOf,
  ir,
  node,
  repo,
  req,
  startServer,
  type Server,
} from '../helpers/draw.ts';
import { renderIn } from '../helpers/draw.ts';
import { ENDS, ROLES, SHAPES, TONES } from '../helpers/shapes.ts';

const parse = (g: unknown) => GraphSchema.safeParse(g);
const paths = (g: unknown): string[] => {
  const r = parse(g);
  return r.success ? [] : r.error.issues.map((i) => pathToString(i.path));
};
const accepts = (g: unknown) => {
  const r = parse(g);
  expect(r.success, r.success ? '' : JSON.stringify(r.error.issues).slice(0, 300)).toBe(true);
  return r.success ? r.data : undefined;
};
const withNode = (draw: unknown) =>
  ir([node('a'), node('b', { draw }), node('c')], [edge('a', 'c', { id: 'e1' })]);
const withEdge = (draw: unknown) =>
  ir([node('a'), node('b'), node('c')], [edge('a', 'b'), edge('b', 'c', { id: 'e2', draw })]);

describe('every enum value is accepted, and parsed output equals the input', () => {
  it.each([
    ['shape', SHAPES],
    ['role', ROLES],
    ['tone', TONES],
  ] as const)('node.draw.%s', (field, values) => {
    for (const v of values) {
      const input = withNode({ [field]: v });
      const out: any = accepts(input);
      expect(out.nodes[1].draw, `${field}=${v}`).toEqual({ [field]: v });
    }
  });
  it.each(['head', 'tail'] as const)('edge.draw.%s', (field) => {
    for (const v of ENDS) {
      const out: any = accepts(withEdge({ [field]: v }));
      expect(out.edges[1].draw, `${field}=${v}`).toEqual({ [field]: v });
    }
  });
  it('all five together with the older fields', () => {
    const input = ir(
      [
        node('a', {
          draw: {
            subtitle: 's',
            shape: 'hexagon',
            role: 'service',
            tone: 'level-3',
            emphasis: 'highlight',
          },
        }),
        node('b'),
      ],
      [
        edge('a', 'b', {
          draw: { style: 'dashed', step: 1, head: 'crow-one-many', tail: 'diamond-filled' },
        }),
      ],
    );
    const out: any = accepts(input);
    expect(out.nodes[0].draw).toEqual(input.nodes[0].draw);
    expect(out.edges[0].draw).toEqual(input.edges[0].draw);
  });
  it('the vocabularies are the spec lists (a later value is an additive change, not a silent one)', () => {
    expect(SHAPES).toHaveLength(13);
    expect(ENDS).toHaveLength(11);
    expect(ROLES).toHaveLength(10);
    expect(TONES).toHaveLength(9);
  });
});

describe('anything else is INVALID_INPUT at the field path', () => {
  const bad: unknown[] = [
    'Box',
    'BOX',
    ' box',
    'accent',
    'topic',
    'cloud',
    'bar',
    'level-5',
    'level-',
    'level-0 ',
    'Level-0',
    '',
    7,
    0,
    null,
    true,
    [],
    {},
    '__proto__',
    'constructor',
    'prototype',
    'toString',
  ];
  it.each([
    ['shape', 'nodes[1].draw.shape', (v: unknown) => withNode({ shape: v })],
    ['role', 'nodes[1].draw.role', (v: unknown) => withNode({ role: v })],
    ['tone', 'nodes[1].draw.tone', (v: unknown) => withNode({ tone: v })],
    ['head', 'edges[1].draw.head', (v: unknown) => withEdge({ head: v })],
    ['tail', 'edges[1].draw.tail', (v: unknown) => withEdge({ tail: v })],
  ])('%s', (_f, path, mk) => {
    for (const v of bad) expect(paths(mk(v)), JSON.stringify(v)).toContain(path);
  });
  it('a value of another field is not accepted (cylinder is no role, arrow no shape, good no role)', () => {
    expect(paths(withNode({ role: 'cylinder' }))).toContain('nodes[1].draw.role');
    expect(paths(withNode({ shape: 'arrow' }))).toContain('nodes[1].draw.shape');
    expect(paths(withNode({ shape: 'good' }))).toContain('nodes[1].draw.shape');
    expect(paths(withNode({ tone: 'person' }))).toContain('nodes[1].draw.tone');
    expect(paths(withEdge({ head: 'box' }))).toContain('edges[1].draw.head');
    expect(paths(withEdge({ tail: 'pill' }))).toContain('edges[1].draw.tail');
  });
  it('the node fields do not exist on edges, the edge fields not on nodes, nothing on groups or the graph', () => {
    for (const k of ['shape', 'role', 'tone']) {
      expect(parse(withEdge({ [k]: 'box' })).success, `edge ${k}`).toBe(false);
      expect(parse(ir([node('a')], [], { draw: { [k]: 'box' } })).success, `graph ${k}`).toBe(
        false,
      );
    }
    for (const k of ['head', 'tail']) {
      expect(parse(withNode({ [k]: 'arrow' })).success, `node ${k}`).toBe(false);
      expect(parse(ir([node('a')], [], { draw: { [k]: 'arrow' } })).success, `graph ${k}`).toBe(
        false,
      );
    }
    const g = ir([node('a', { group: 'g' })], [], {
      groups: [{ id: 'g', label: 'G', draw: { shape: 'box' } }],
    });
    expect(parse(g).success).toBe(false);
  });
  it('unknown keys stay rejected, including __proto__, constructor and prototype as keys', () => {
    expect(paths(withNode({ shape: 'box', colour: 'red' }))).toContain('nodes[1].draw');
    expect(paths(withEdge({ head: 'arrow', colour: 'red' }))).toContain('edges[1].draw');
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      const lit = `{"shape":"box","${key}":{"x":1}}`;
      expect(Object.hasOwn(JSON.parse(lit), key)).toBe(true);
      expect(parse(withNode(JSON.parse(lit))).success, `node ${key}`).toBe(false);
      const e = `{"head":"arrow","${key}":1}`;
      expect(parse(withEdge(JSON.parse(e))).success, `edge ${key}`).toBe(false);
    }
  });
  it('a valid value next to a bad one still reports only the bad one', () => {
    const p = paths(withNode({ shape: 'box', role: 'cloud', tone: 'good' }));
    expect(p).toContain('nodes[1].draw.role');
    expect(p).not.toContain('nodes[1].draw.shape');
    expect(p).not.toContain('nodes[1].draw.tone');
  });
});

describe('the fields add no draw items and no draw text bytes', () => {
  const many = (count: number, draw: unknown) =>
    ir(Array.from({ length: count }, (_, i) => node(`n${i}`, { draw })));
  it('one node draw is one item however many of the new fields it has: 20,000 are accepted, 20,001 are not', () => {
    const full = { shape: 'person', role: 'store', tone: 'level-4' };
    accepts(many(20_000, full));
    expect(paths(many(20_001, full))).toContain('draw');
  }, 60_000);
  it('an edge draw with both ends is one item', () => {
    const nodes = Array.from({ length: 100 }, (_, i) => node(`n${i}`));
    const edges = Array.from({ length: 19_999 }, (_, i) =>
      edge(`n${i % 100}`, `n${(i + 1) % 100}`, {
        draw: { head: 'crow-one', tail: 'crow-zero-many' },
      }),
    );
    accepts(ir(nodes, [...edges, edge('n0', 'n1', { draw: { head: 'open', tail: 'circle' } })]));
    expect(
      paths(ir(nodes, [...edges, edge('n0', 'n1', { draw: {} }), edge('n0', 'n2', { draw: {} })])),
    ).toContain('draw');
  }, 60_000);
});

describe('shape mode', () => {
  const g = (...parts: Record<string, unknown>[]) => {
    const [n0 = {}, e0 = {}] = parts;
    return GraphSchema.parse(ir([node('a', n0), node('b')], [edge('a', 'b', e0)]));
  };
  it('is true when any node draw has shape, role or tone, or any edge draw has head or tail', () => {
    expect(inShapeMode(g({ draw: { shape: 'box' } }))).toBe(true);
    expect(inShapeMode(g({ draw: { role: 'store' } }))).toBe(true);
    expect(inShapeMode(g({ draw: { tone: 'neutral' } }))).toBe(true);
    expect(inShapeMode(g({}, { draw: { head: 'none' } }))).toBe(true);
    expect(inShapeMode(g({}, { draw: { tail: 'arrow' } }))).toBe(true);
    const second = GraphSchema.parse(ir([node('a'), node('b', { draw: { tone: 'good' } })], []));
    expect(inShapeMode(second)).toBe(true);
  });
  it('is false for every other graph, draw mode or not', () => {
    expect(inShapeMode(g())).toBe(false);
    expect(inShapeMode(g({ draw: {} }, { draw: {} }))).toBe(false);
    expect(
      inShapeMode(
        g(
          { draw: { subtitle: 's', description: 'd', badge: 'b', emphasis: 'highlight' } },
          { draw: { style: 'dashed', step: 2, emphasis: 'muted' } },
        ),
      ),
    ).toBe(false);
    expect(inShapeMode(GraphSchema.parse(ir([node('a')], [], { draw: { title: 't' } })))).toBe(
      false,
    );
  });
  it('implies draw mode: a shape-mode graph is in draw mode', async () => {
    const { inDrawMode } = await import('../../src/ir/draw.ts');
    expect(inDrawMode(g({ draw: { shape: 'diamond' } }))).toBe(true);
    expect(inDrawMode(g({}, { draw: { head: 'open' } }))).toBe(true);
  });
});

describe('content hash and file names', () => {
  const hash = (raw: unknown, engine: 'elk' | 'graphviz' = 'elk') =>
    contentHash(GraphSchema.parse(raw), engine, req({ engine }));
  const base = (mod: (g: any) => void = () => undefined) => {
    const g = ir(
      [node('a', { label: 'A' }), node('b', { label: 'B' }), node('c', { label: 'C' })],
      [edge('a', 'b', { id: 'e1' }), edge('b', 'c', { id: 'e2' })],
    );
    mod(g);
    return g;
  };
  it('differs for every value of every field, on any node or edge, and from "no field" (also "none" and "arrow")', () => {
    const seen = new Map<string, string>();
    const put = (name: string, h: string) => {
      expect(seen.get(h), `"${name}" has the same hash as "${seen.get(h)}"`).toBeUndefined();
      seen.set(h, name);
    };
    put('nothing', hash(base()));
    put('empty node draw', hash(base((g) => (g.nodes[0].draw = {}))));
    put('empty edge draw', hash(base((g) => (g.edges[0].draw = {}))));
    for (const s of SHAPES) put(`shape ${s}`, hash(base((g) => (g.nodes[0].draw = { shape: s }))));
    for (const r of ROLES) put(`role ${r}`, hash(base((g) => (g.nodes[0].draw = { role: r }))));
    for (const t of TONES) put(`tone ${t}`, hash(base((g) => (g.nodes[0].draw = { tone: t }))));
    for (const e of ENDS) put(`head ${e}`, hash(base((g) => (g.edges[0].draw = { head: e }))));
    for (const e of ENDS) put(`tail ${e}`, hash(base((g) => (g.edges[0].draw = { tail: e }))));
    put('shape on the other node', hash(base((g) => (g.nodes[1].draw = { shape: 'box' }))));
    put('head on the other edge', hash(base((g) => (g.edges[1].draw = { head: 'open' }))));
    put('both ends', hash(base((g) => (g.edges[0].draw = { head: 'open', tail: 'open' }))));
    put('shape and role', hash(base((g) => (g.nodes[0].draw = { shape: 'box', role: 'store' }))));
    put('role and tone', hash(base((g) => (g.nodes[0].draw = { role: 'store', tone: 'good' }))));
    // 3 + 5 single-field extras; every value of every field is its own entry
    expect(seen.size).toBe(3 + SHAPES.length + ROLES.length + TONES.length + 2 * ENDS.length + 5);
  });
  it('is the same for the same draw with its keys in another order (shape, role, tone; head, tail)', () => {
    const a = base((g) => {
      g.nodes[0].draw = {
        shape: 'cylinder',
        role: 'store',
        tone: 'warn',
        emphasis: 'muted',
        badge: 'b',
      };
      g.edges[0].draw = { head: 'open', tail: 'circle', step: 2, style: 'dotted' };
    });
    const b = base((g) => {
      g.nodes[0].draw = {
        badge: 'b',
        emphasis: 'muted',
        tone: 'warn',
        role: 'store',
        shape: 'cylinder',
      };
      g.edges[0].draw = { style: 'dotted', step: 2, tail: 'circle', head: 'open' };
    });
    expect(hash(a)).toBe(hash(b));
    expect(hash(a, 'graphviz')).toBe(hash(b, 'graphviz'));
  });
  it('tells a head from the same end as a tail, and a role from the same word as a tone', () => {
    const head = hash(base((g) => (g.edges[0].draw = { head: 'diamond' })));
    const tail = hash(base((g) => (g.edges[0].draw = { tail: 'diamond' })));
    expect(head).not.toBe(tail);
    const role = hash(base((g) => (g.nodes[0].draw = { role: 'neutral' })));
    const tone = hash(base((g) => (g.nodes[0].draw = { tone: 'neutral' })));
    expect(role).not.toBe(tone);
    const shapePerson = hash(base((g) => (g.nodes[0].draw = { shape: 'person' })));
    const rolePerson = hash(base((g) => (g.nodes[0].draw = { role: 'person' })));
    expect(shapePerson).not.toBe(rolePerson);
  });
  it('the engine is still part of the hash', () => {
    const g = base((x) => (x.nodes[0].draw = { shape: 'box' }));
    expect(hash(g, 'elk')).not.toBe(hash(g, 'graphviz'));
  });
  it('rendered file names differ for a shape, a role, a tone and an end, and are stable per input', async () => {
    const mk = (mod: (g: any) => void) => base(mod);
    const graphs = [
      mk(() => undefined),
      mk((g) => (g.nodes[0].draw = { shape: 'diamond' })),
      mk((g) => (g.nodes[0].draw = { role: 'store' })),
      mk((g) => (g.nodes[0].draw = { tone: 'bad' })),
      mk((g) => (g.edges[0].draw = { head: 'crow-one' })),
      mk((g) => (g.edges[0].draw = { tail: 'crow-one' })),
    ];
    const runs = await Promise.all(graphs.map((g) => renderIn(g, { format: 'svg' })));
    const stems = runs.map((r) => r.names.join('|'));
    expect(new Set(stems).size).toBe(graphs.length);
    expect((await renderIn(graphs[1], { format: 'svg' })).names.join('|')).toBe(stems[1]);
  }, 120_000);
});

describe('transform_graph keeps the fields with their node or edge and counts them dropped like the rest of that draw', () => {
  const none = () => undefined;
  const g = () =>
    GraphSchema.parse(
      ir(
        [
          node('keep', { draw: { shape: 'diamond', role: 'service', tone: 'good' } }),
          node('gone', { draw: { shape: 'cylinder', role: 'store', tone: 'bad' } }),
          node('c', { draw: { tone: 'level-2' } }),
        ],
        [
          edge('keep', 'c', { id: 'e1', draw: { head: 'open', tail: 'circle' } }),
          edge('gone', 'c', { id: 'e2', draw: { head: 'crow-one-many' } }),
          edge('keep', 'gone', { id: 'e3', draw: { tail: 'diamond' } }),
        ],
        { draw: { title: 'T' } },
      ),
    );
  it('filter: survivors keep every field unchanged; dropped items count once each', () => {
    const before = g();
    const r: any = filter(before, { exclude: ['gone'] }, none);
    const n = r.graph.nodes.find((x: any) => x.id === 'keep');
    expect(n.draw).toEqual({ shape: 'diamond', role: 'service', tone: 'good' });
    expect(r.graph.nodes.find((x: any) => x.id === 'c').draw).toEqual({ tone: 'level-2' });
    expect(r.graph.edges.find((x: any) => x.id === 'e1').draw).toEqual({
      head: 'open',
      tail: 'circle',
    });
    expect(r.graph.nodes.map((x: any) => x.id)).not.toContain('gone');
    // the node draw of `gone` and the draws of e2 and e3: three items, not one per field
    expect(r.stats.droppedDraw).toBe(3);
    expect(GraphSchema.safeParse(r.graph).success).toBe(true);
  });
  it('collapse merges every edge and the nodes it folds: all their draws are dropped', () => {
    const grouped = GraphSchema.parse(
      ir(
        [
          node('src/a.ts', { group: 'src', draw: { shape: 'box', tone: 'warn' } }),
          node('src/b.ts', { group: 'src', draw: { role: 'store' } }),
          node('ext:x', { kind: 'package', draw: { shape: 'hexagon' } }),
        ],
        [
          edge('src/a.ts', 'src/b.ts', { id: 'e1', draw: { head: 'open' } }),
          edge('src/b.ts', 'ext:x', { id: 'e2', draw: { tail: 'circle' } }),
        ],
        { groups: [{ id: 'src', label: 'src' }] },
      ),
    );
    const r: any = collapse(grouped, { by: 'path', depth: 1 });
    expect(r.graph.nodes.find((x: any) => x.id === 'ext:x').draw).toEqual({ shape: 'hexagon' });
    expect(r.stats.droppedDraw).toBe(2 + 2);
    expect(GraphSchema.safeParse(r.graph).success).toBe(true);
  });
  it('reduce: a removed edge takes its ends with it; kept edges keep theirs', () => {
    const tri = GraphSchema.parse(
      ir(
        [node('a'), node('b'), node('c')],
        [
          edge('a', 'b', { id: 'ab', draw: { head: 'open' } }),
          edge('b', 'c', { id: 'bc', draw: { tail: 'diamond' } }),
          edge('a', 'c', { id: 'ac', draw: { head: 'crow-one', tail: 'crow-one' } }),
        ],
      ),
    );
    const r: any = reduce(tri, {}, none);
    expect(r.graph.edges.map((e: any) => e.id).sort()).toEqual(['ab', 'bc']);
    expect(r.graph.edges.find((e: any) => e.id === 'ab').draw).toEqual({ head: 'open' });
    expect(r.stats.droppedDraw).toBe(1);
  });
});

describe('the tools', () => {
  let s: Server;
  beforeAll(async () => {
    s = await startServer();
  }, 60_000);
  afterAll(async () => {
    await s?.close();
  });
  const sample = () =>
    ir(
      [
        node('a', { draw: { shape: 'person', tone: 'good' } }),
        node('b', { draw: { role: 'store' } }),
        node('c', { draw: { shape: 'diamond' } }),
      ],
      [
        edge('a', 'b', { id: 'e1', draw: { head: 'crow-one-many', tail: 'diamond' } }),
        edge('b', 'c'),
        edge('c', 'a'),
      ],
    );

  it('render_graph reports an unknown value at its path, writes nothing and names the field', async () => {
    for (const [mod, re] of [
      [(g: any) => (g.nodes[1].draw = { shape: 'Box' }), /nodes\[1\]\.draw\.shape$/],
      [(g: any) => (g.nodes[2].draw = { role: 'accent' }), /nodes\[2\]\.draw\.role$/],
      [(g: any) => (g.nodes[0].draw = { tone: 'level-5' }), /nodes\[0\]\.draw\.tone$/],
      [(g: any) => (g.edges[0].draw = { head: 'bar' }), /edges\[0\]\.draw\.head$/],
      [(g: any) => (g.edges[1].draw = { tail: '__proto__' }), /edges\[1\]\.draw\.tail$/],
    ] as [(g: any) => void, RegExp][]) {
      const g = sample();
      mod(g);
      const r = await callTool(s, 'render_graph', {
        graph: g,
        engine: 'elk',
        format: 'svg',
        preview: false,
      });
      expect(r.isError).toBe(true);
      expect(errorOf(r).code).toBe('INVALID_INPUT');
      expect(errorOf(r).path).toMatch(re);
    }
  }, 120_000);

  it('render_graph draws a shape-mode graph and returns a path and stats, no inline SVG', async () => {
    const r = await callTool(s, 'render_graph', { graph: sample(), engine: 'auto' });
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    expect(r.structuredContent.stats.nodes).toBe(3);
    expect(JSON.stringify(r)).not.toContain('<svg');
  }, 120_000);

  it('query_graph and validate_diagram accept the fields', async () => {
    const q = await callTool(s, 'query_graph', { graph: sample(), query: { type: 'cycles' } });
    expect(q.isError, JSON.stringify(errorOf(q))).toBeFalsy();
    expect(q.structuredContent.cycleCount).toBe(1);
    const v = await callTool(s, 'validate_diagram', { kind: 'graph', source: sample() });
    expect(v.isError, JSON.stringify(errorOf(v))).toBeFalsy();
    expect(v.structuredContent.valid).toBe(true);
    const bad = sample();
    bad.nodes[0].draw.shape = 'cloud';
    const w = await callTool(s, 'validate_diagram', { kind: 'graph', source: bad });
    expect(w.isError === true || w.structuredContent.valid === false).toBe(true);
    expect(JSON.stringify(w.structuredContent)).toContain('nodes[0].draw.shape');
  }, 120_000);

  it('transform_graph keeps the fields (a filter that removes nothing) and the result validates', async () => {
    const r = await callTool(s, 'transform_graph', {
      graph: sample(),
      operations: [{ op: 'filter', hideExternals: true }],
    });
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    const out = r.structuredContent.graph;
    expect(out.nodes[0].draw).toEqual({ shape: 'person', tone: 'good' });
    expect(out.edges[0].draw).toEqual({ head: 'crow-one-many', tail: 'diamond' });
    expect(r.structuredContent.steps[0].droppedDraw).toBe(0);
  }, 60_000);
});

describe('JSON Schema and docs', () => {
  const schema = JSON.parse(readFileSync(join(repo, 'schema/graph-ir.schema.json'), 'utf8'));
  /** Every `enum` array anywhere in the schema, as strings. */
  const enums = (v: any, out: string[][] = []): string[][] => {
    if (Array.isArray(v)) v.forEach((x) => enums(x, out));
    else if (v && typeof v === 'object') {
      if (Array.isArray(v.enum)) out.push(v.enum.map(String));
      Object.values(v).forEach((x) => enums(x, out));
    }
    return out;
  };
  it('lists the five enums on the node and edge draw objects, in spec order, and nothing else is added', () => {
    const nodeDraw = schema.properties.nodes.items.properties.draw;
    expect(nodeDraw.additionalProperties).toBe(false);
    expect(Object.keys(nodeDraw.properties).sort()).toEqual([
      'badge',
      'compartments',
      'description',
      'emphasis',
      'role',
      'shape',
      'subtitle',
      'tone',
    ]);
    expect(nodeDraw.properties.shape.enum).toEqual([...SHAPES]);
    expect(nodeDraw.properties.role.enum).toEqual([...ROLES]);
    expect(nodeDraw.properties.tone.enum).toEqual([...TONES]);
    const edgeDraw = schema.properties.edges.items.properties.draw;
    expect(edgeDraw.additionalProperties).toBe(false);
    expect(Object.keys(edgeDraw.properties).sort()).toEqual([
      'emphasis',
      'endLabels',
      'head',
      'spine',
      'step',
      'style',
      'tail',
      'tone',
    ]);
    expect(edgeDraw.properties.head.enum).toEqual([...ENDS]);
    expect(edgeDraw.properties.tail.enum).toEqual([...ENDS]);
    expect(schema.properties.draw.properties.shape).toBeUndefined();
    expect(schema.properties.groups.items.properties.draw).toBeUndefined();
    const all = enums(schema).map((e) => e.join('|'));
    for (const list of [SHAPES, ENDS, ROLES, TONES]) expect(all).toContain([...list].join('|'));
  });
  it('ir-schema.md names the five fields in its draw line, and stays inside its byte budget', () => {
    const md = readFileSync(join(repo, 'docs/knowledge/ir-schema.md'), 'utf8');
    const line = md.split('\n').find((l) => l.includes('Optional `draw`'));
    expect(line, 'the draw line of ir-schema.md').toBeTruthy();
    for (const f of ['shape', 'role', 'tone', 'head', 'tail']) expect(line, f).toContain(f);
    expect(Buffer.byteLength(md)).toBeLessThanOrEqual(2_500);
  });
});
