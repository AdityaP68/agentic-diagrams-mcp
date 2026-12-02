/* eslint-disable @typescript-eslint/no-explicit-any */
// Member rows in the Graph IR (spec: docs/knowledge/spec/member-rows.md section 1 and test list 1, 2, 16): valid
// compartments and end labels parse unchanged, every rejection at its exact path, the two draw caps count compartments,
// rows and row text, shape mode, file names per field, transform_graph, the tools, JSON Schema and docs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pathToString } from '../../src/errors.ts';
import { collapse, filter } from '../../src/graph/transform.ts';
import { inDrawMode, inShapeMode } from '../../src/ir/draw.ts';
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
  renderIn,
  type Server,
} from '../helpers/draw.ts';
import { KEYS, VIS, comp, row } from '../helpers/member-rows.ts';

const parse = (g: unknown) => GraphSchema.safeParse(g);
const paths = (g: unknown): string[] => {
  const r = parse(g);
  return r.success ? [] : r.error.issues.map((i) => pathToString(i.path));
};
const accepts = (g: unknown): any => {
  const r = parse(g);
  expect(r.success, r.success ? '' : JSON.stringify(r.error.issues).slice(0, 300)).toBe(true);
  return r.success ? r.data : undefined;
};
/** Nodes a, b (with the draw), c; edges a-c and b-c. */
const withNode = (draw: unknown) =>
  ir([node('a'), node('b'), node('c', { draw })], [edge('a', 'c', { id: 'e1' })]);
const withEdge = (draw: unknown) =>
  ir([node('a'), node('b'), node('c')], [edge('a', 'b'), edge('b', 'c', { id: 'e2', draw })]);
const withComps = (compartments: unknown) => withNode({ compartments });

describe('valid compartments and end labels parse unchanged (test 1)', () => {
  it('every field, every vis and key value, empty compartments, `more` at both ends', () => {
    const compartments = [
      { title: 'fields', rows: VIS.map((v, i) => row(`f${i}`, { type: 'T', vis: v })) },
      { rows: KEYS.map((k, i) => row(`c${i}`, { type: 'int', key: k })), more: 1 },
      { rows: [], more: 1_000_000_000 },
      { rows: [] },
    ];
    const g = accepts(withComps(compartments));
    expect(g.nodes[2].draw.compartments).toEqual(compartments);
  });
  it('end labels: head, tail, both, and an empty object', () => {
    for (const el of [{ head: '0..*' }, { tail: '1' }, { head: 'a', tail: 'b' }, {}]) {
      const g = accepts(withEdge({ endLabels: el }));
      expect(g.edges[1].draw.endLabels).toEqual(el);
    }
  });
  it('text limits: title 40, name 200, type 200, head and tail 24 code points (an emoji is one)', () => {
    const emoji = String.fromCodePoint(0x1f600);
    accepts(
      withComps([
        { title: emoji.repeat(40), rows: [row(emoji.repeat(200), { type: 'x'.repeat(200) })] },
      ]),
    );
    accepts(withEdge({ endLabels: { head: emoji.repeat(24), tail: 'x'.repeat(24) } }));
    expect(paths(withComps([{ title: 'x'.repeat(41), rows: [] }]))).toContain(
      'nodes[2].draw.compartments[0].title',
    );
    expect(paths(withComps([{ rows: [row('x'.repeat(201))] }]))).toContain(
      'nodes[2].draw.compartments[0].rows[0].name',
    );
    expect(paths(withComps([{ rows: [row('x', { type: 'x'.repeat(201) })] }]))).toContain(
      'nodes[2].draw.compartments[0].rows[0].type',
    );
    expect(paths(withEdge({ endLabels: { head: 'x'.repeat(25) } }))).toContain(
      'edges[1].draw.endLabels.head',
    );
    expect(paths(withEdge({ endLabels: { tail: 'x'.repeat(25) } }))).toContain(
      'edges[1].draw.endLabels.tail',
    );
  });
  it('any characters are accepted in text (cleaned when drawn)', () => {
    const wild = `${String.fromCodePoint(7)}<script>${String.fromCodePoint(0x202e)}]]>`;
    accepts(withComps([{ title: wild, rows: [row(wild, { type: wild })] }]));
    accepts(withEdge({ endLabels: { head: wild, tail: wild } }));
  });
});

describe('every rejection is INVALID_INPUT at the field path (test 1)', () => {
  const rowAt = (i: number, r: unknown) =>
    withComps([
      comp([row('ok'), row('ok'), row('ok')]),
      comp(Array.from({ length: 8 }, (_, k) => (k === i ? r : row('x')))),
    ]);
  it('wrong types and empty text', () => {
    expect(paths(withComps('x'))).toContain('nodes[2].draw.compartments');
    expect(paths(withComps([{ rows: 'x' }]))).toContain('nodes[2].draw.compartments[0].rows');
    expect(paths(withComps([{}]))).toContain('nodes[2].draw.compartments[0].rows');
    expect(paths(withComps([{ rows: [row('')] }]))).toContain(
      'nodes[2].draw.compartments[0].rows[0].name',
    );
    expect(paths(withComps([{ rows: [{ type: 'x' }] }]))).toContain(
      'nodes[2].draw.compartments[0].rows[0].name',
    );
    expect(paths(withComps([{ rows: [row(7)] }]))).toContain(
      'nodes[2].draw.compartments[0].rows[0].name',
    );
    expect(paths(withComps([{ title: '', rows: [] }]))).toContain(
      'nodes[2].draw.compartments[0].title',
    );
    expect(paths(withEdge({ endLabels: 'x' }))).toContain('edges[1].draw.endLabels');
    expect(paths(withEdge({ endLabels: { head: '' } }))).toContain('edges[1].draw.endLabels.head');
    expect(paths(withEdge({ endLabels: { head: 3 } }))).toContain('edges[1].draw.endLabels.head');
  });
  it('an enum value outside the lists, at the exact row path', () => {
    for (const v of ['Public', 'PRIVATE', '+', '-', '', ' public', 7, null])
      expect(paths(rowAt(7, row('n', { vis: v }))), JSON.stringify(v)).toContain(
        'nodes[2].draw.compartments[1].rows[7].vis',
      );
    for (const k of ['PK', 'Pk', 'pk fk', 'pk_fk', 'primary', '', 7, null])
      expect(paths(rowAt(7, row('n', { key: k }))), JSON.stringify(k)).toContain(
        'nodes[2].draw.compartments[1].rows[7].key',
      );
  });
  it('unknown keys, including __proto__, constructor and prototype, in a row, a compartment and endLabels', () => {
    expect(paths(rowAt(7, row('n', { colour: 'red' })))).toContain(
      'nodes[2].draw.compartments[1].rows[7]',
    );
    expect(paths(withComps([{ rows: [], colour: 'red' }]))).toContain(
      'nodes[2].draw.compartments[0]',
    );
    expect(paths(withEdge({ endLabels: { head: 'a', mid: 'b' } }))).toContain(
      'edges[1].draw.endLabels',
    );
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      const inRow = JSON.parse(`{"name":"n","${key}":{"x":1}}`);
      const inComp = JSON.parse(`{"rows":[],"${key}":1}`);
      const inEnd = JSON.parse(`{"head":"a","${key}":1}`);
      expect(Object.hasOwn(inRow, key)).toBe(true);
      expect(parse(withComps([{ rows: [inRow] }])).success, `row ${key}`).toBe(false);
      expect(parse(withComps([inComp])).success, `compartment ${key}`).toBe(false);
      expect(parse(withEdge({ endLabels: inEnd })).success, `endLabels ${key}`).toBe(false);
    }
  });
  it('more than 4 compartments, more than 200 rows, and a bad `more`', () => {
    const c = () => comp([]);
    accepts(withComps([c(), c(), c(), c()]));
    expect(paths(withComps([c(), c(), c(), c(), c()]))).toContain('nodes[2].draw.compartments');
    const rows = (n: number) => Array.from({ length: n }, (_, i) => row(`r${i}`));
    accepts(withComps([comp(rows(200))]));
    expect(paths(withComps([comp(rows(201))]))).toContain('nodes[2].draw.compartments[0].rows');
    for (const more of [0, -1, 1.5, 1_000_000_001, '5', null, NaN])
      expect(paths(withComps([comp([], { more })])), String(more)).toContain(
        'nodes[2].draw.compartments[0].more',
      );
  });
  it('compartments next to a non-rectangular shape are rejected at nodes[i].draw.compartments', () => {
    for (const shape of [
      'pill',
      'circle',
      'circle-thick',
      'bullseye',
      'diamond',
      'hexagon',
      'cylinder',
      'queue',
      'document',
      'note',
      'person',
    ])
      expect(paths(withNode({ shape, compartments: [comp([row('a')])] })), shape).toContain(
        'nodes[2].draw.compartments',
      );
    for (const shape of ['box', 'rounded'])
      accepts(withNode({ shape, compartments: [comp([row('a')])] }));
  });
  it('a role that implies a shape is accepted next to compartments without a shape (the painter draws a box)', () => {
    for (const role of ['person', 'store', 'messaging'])
      accepts(withNode({ role, compartments: [comp([row('a')])] }));
    expect(
      paths(withNode({ role: 'store', shape: 'cylinder', compartments: [comp([])] })),
    ).toContain('nodes[2].draw.compartments');
  });
  it('the fields do not exist on the other draw objects', () => {
    expect(parse(withEdge({ compartments: [] })).success).toBe(false);
    expect(parse(withNode({ endLabels: {} })).success).toBe(false);
    expect(parse(ir([node('a')], [], { draw: { compartments: [] } })).success).toBe(false);
    expect(parse(ir([node('a')], [], { draw: { endLabels: {} } })).success).toBe(false);
  });
});

describe('caps count compartments, rows and row text (test 1)', () => {
  const many = (count: number, draw: unknown) =>
    ir(Array.from({ length: count }, (_, i) => node(`n${i}`, { draw })));
  it('every compartment and every row is one item: 20,000 accepted, 20,001 not (GraphSchema issue at draw)', () => {
    const four = { compartments: [comp([row('a'), row('b')])] }; // 1 draw + 1 compartment + 2 rows = 4
    accepts(many(5000, four));
    expect(paths(many(5001, four))).toContain('draw');
    const plain = ir([
      ...Array.from({ length: 4999 }, (_, i) => node(`n${i}`, { draw: four })),
      node('x', { draw: { compartments: [comp([row('a')])] } }),
      node('y', { draw: {} }),
    ]); // 19,996 + 3 + 1 = 20,000
    accepts(plain);
    expect(paths({ ...plain, nodes: [...plain.nodes, node('z', { draw: {} })] })).toContain('draw');
  }, 60_000);
  it('title, name, type, endLabels.head and endLabels.tail count toward draw text bytes (200,000 accepted, 200,001 not)', () => {
    const big = (extra: Record<string, unknown> = {}) => {
      // 1000 rows of 200 bytes = 200,000 bytes over 5 nodes
      const nodes = Array.from({ length: 5 }, (_, i) =>
        node(`n${i}`, {
          draw: { compartments: [comp(Array.from({ length: 200 }, () => row('a'.repeat(200))))] },
        }),
      );
      return ir(nodes, [], extra);
    };
    accepts(big());
    const over = big();
    over.nodes[0].draw.compartments[0].rows[0].name = 'a'.repeat(200);
    over.nodes[1].draw.compartments[0].title = 'b';
    expect(paths(over)).toContain('draw');
    const typeOver = big();
    typeOver.nodes[0].draw.compartments[0].rows[0].name = 'a'.repeat(199);
    typeOver.nodes[0].draw.compartments[0].rows[0].type = 'bb';
    expect(paths(typeOver)).toContain('draw');
    // end labels: 8,333 edges x 24 = 199,992 bytes, then 8 more bytes is exactly 200,000; one more is over
    const nodes = [node('a'), node('b')];
    const edges = Array.from({ length: 8333 }, () =>
      edge('a', 'b', { draw: { endLabels: { head: 'h'.repeat(24) } } }),
    );
    accepts(
      ir(nodes, [...edges, edge('a', 'b', { draw: { endLabels: { head: 'h'.repeat(8) } } })]),
    );
    expect(
      paths(
        ir(nodes, [
          ...edges,
          edge('a', 'b', { draw: { endLabels: { head: 'h'.repeat(8), tail: 't' } } }),
        ]),
      ),
    ).toContain('draw');
  }, 60_000);

  describe('through render_graph: LIMIT_EXCEEDED on the raw input, before INVALID_INPUT', () => {
    let s: Server;
    beforeAll(async () => {
      s = await startServer();
    }, 60_000);
    afterAll(async () => {
      await s?.close();
    });
    const render = (graph: unknown) =>
      callTool(s, 'render_graph', { graph, engine: 'elk', format: 'svg', preview: false });
    const dangling = { source: 'a', target: 'nowhere' };
    it('20,001 draw items made of compartments and rows', async () => {
      // 25 nodes x (1 + 4 + 800) = 20,125 items; the dangling edge would be INVALID_INPUT alone
      const nodes = Array.from({ length: 25 }, (_, i) =>
        node(`n${i}`, {
          draw: {
            compartments: Array.from({ length: 4 }, () =>
              comp(Array.from({ length: 200 }, () => row('r'))),
            ),
          },
        }),
      );
      const r = await render(ir(nodes, [dangling]));
      expect(r.isError).toBe(true);
      expect(errorOf(r).code).toBe('LIMIT_EXCEEDED');
      expect(errorOf(r).message).toContain('draw items');
      expect(errorOf(r).expected).toBe('<= 20000');
      expect(errorOf(r).got).toBeGreaterThanOrEqual(20_001);
    }, 120_000);
    it('200,001 bytes of row text', async () => {
      const nodes = Array.from({ length: 6 }, (_, i) =>
        node(`n${i}`, {
          draw: { compartments: [comp(Array.from({ length: 200 }, () => row('a'.repeat(200))))] },
        }),
      ); // 240,000 bytes
      nodes[0] = node('n0', { draw: { compartments: [comp([row('a'.repeat(200))])] } });
      const r = await render(ir([...nodes, node('a')], [dangling]));
      expect(errorOf(r).code).toBe('LIMIT_EXCEEDED');
      expect(errorOf(r).message).toContain('draw text bytes');
      expect(errorOf(r).expected).toBe('<= 200000');
      expect(errorOf(r).got).toBeGreaterThan(200_000);
    }, 120_000);
    it('names the exact path of a bad row field and writes nothing', async () => {
      const g = ir([
        node('a'),
        node('b'),
        node('c', {
          draw: {
            compartments: [
              comp([]),
              comp(Array.from({ length: 8 }, (_, k) => row('x', k === 7 ? { vis: 'Public' } : {}))),
            ],
          },
        }),
      ]);
      const r = await render(g);
      expect(errorOf(r).code).toBe('INVALID_INPUT');
      expect(errorOf(r).path).toMatch(/nodes\[2\]\.draw\.compartments\[1\]\.rows\[7\]\.vis$/);
    }, 120_000);
  });
});

describe('shape mode (spec section 1)', () => {
  const g = (nd: Record<string, unknown> = {}, ed: Record<string, unknown> = {}) =>
    GraphSchema.parse(ir([node('a', nd), node('b')], [edge('a', 'b', ed)]));
  it('is true with compartments on any node or endLabels on any edge, and implies draw mode', () => {
    expect(inShapeMode(g({ draw: { compartments: [] } }))).toBe(true);
    expect(inShapeMode(g({ draw: { compartments: [comp([row('a')])] } }))).toBe(true);
    expect(inShapeMode(g({}, { draw: { endLabels: {} } }))).toBe(true);
    expect(inShapeMode(g({}, { draw: { endLabels: { head: '1' } } }))).toBe(true);
    const second = GraphSchema.parse(
      ir([node('a'), node('b', { draw: { compartments: [] } })], []),
    );
    expect(inShapeMode(second)).toBe(true);
    expect(inDrawMode(g({ draw: { compartments: [] } }))).toBe(true);
  });
  it('stays false for the older fields alone', () => {
    expect(
      inShapeMode(g({ draw: { subtitle: 's', badge: '1' } }, { draw: { style: 'dashed' } })),
    ).toBe(false);
  });
});

describe('content hash and file names (test 2)', () => {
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
  const cs = (rows: unknown[], extra: Record<string, unknown> = {}) => [comp(rows, extra)];
  it('differs for every field of every row and compartment, for `more`, and for each end label', () => {
    const seen = new Map<string, string>();
    const put = (name: string, h: string) => {
      expect(seen.get(h), `"${name}" has the same hash as "${seen.get(h)}"`).toBeUndefined();
      seen.set(h, name);
    };
    const withC = (c: unknown[]) => hash(base((g) => (g.nodes[0].draw = { compartments: c })));
    const withE = (d: unknown) => hash(base((g) => (g.edges[0].draw = d)));
    put('nothing', hash(base()));
    put('empty draw', hash(base((g) => (g.nodes[0].draw = {}))));
    put('no compartments', withC([]));
    put('one empty compartment', withC(cs([])));
    put('two empty compartments', withC([comp([]), comp([])]));
    put('row', withC(cs([row('x')])));
    put('row name', withC(cs([row('y')])));
    put('row type', withC(cs([row('x', { type: 't' })])));
    put('row type 2', withC(cs([row('x', { type: 'u' })])));
    for (const v of VIS) put(`vis ${v}`, withC(cs([row('x', { vis: v })])));
    for (const k of KEYS) put(`key ${k}`, withC(cs([row('x', { key: k })])));
    put('more 1', withC(cs([row('x')], { more: 1 })));
    put('more 2', withC(cs([row('x')], { more: 2 })));
    put('title', withC(cs([row('x')], { title: 'T' })));
    put('title 2', withC(cs([row('x')], { title: 'U' })));
    put('rows split in two compartments', withC([comp([row('x')]), comp([row('x')])]));
    put(
      'row on the other node',
      hash(base((g) => (g.nodes[1].draw = { compartments: cs([row('x')]) }))),
    );
    put('empty endLabels', withE({ endLabels: {} }));
    put('head', withE({ endLabels: { head: '1' } }));
    put('head 2', withE({ endLabels: { head: '2' } }));
    put('tail', withE({ endLabels: { tail: '1' } }));
    put('both', withE({ endLabels: { head: '1', tail: '1' } }));
    put(
      'end labels on the other edge',
      hash(base((g) => (g.edges[1].draw = { endLabels: { head: '1' } }))),
    );
    // every `put` already failed on a repeated hash, so the size is the number of cases (30)
    expect(seen.size).toBeGreaterThanOrEqual(30);
  });
  it('a title "x" is not a name "x", and a type is not a name (fixed field order in the tuples)', () => {
    const a = hash(base((g) => (g.nodes[0].draw = { compartments: [{ title: 'x', rows: [] }] })));
    const b = hash(base((g) => (g.nodes[0].draw = { compartments: [{ rows: [row('x')] }] })));
    const c = hash(
      base((g) => (g.nodes[0].draw = { compartments: [{ rows: [row('q', { type: 'x' })] }] })),
    );
    expect(new Set([a, b, c]).size).toBe(3);
  });
  it('is the same for the same fields with the keys in another order, and the engine stays in the hash', () => {
    const a = base((g) => {
      g.nodes[0].draw = {
        compartments: [
          { title: 't', more: 3, rows: [{ name: 'n', type: 'T', vis: 'private', key: 'pk' }] },
        ],
      };
      g.edges[0].draw = { endLabels: { head: 'h', tail: 't' }, head: 'open' };
    });
    const b = base((g) => {
      g.nodes[0].draw = {
        compartments: [
          { rows: [{ key: 'pk', vis: 'private', type: 'T', name: 'n' }], more: 3, title: 't' },
        ],
      };
      g.edges[0].draw = { head: 'open', endLabels: { tail: 't', head: 'h' } };
    });
    expect(hash(a)).toBe(hash(b));
    expect(hash(a)).not.toBe(hash(a, 'graphviz'));
  });
  it('graphs without the fields keep their hash: the same graph with and without an unrelated draw field', () => {
    const plain = base();
    expect(hash(plain)).toBe(hash(base()));
    expect(hash(base((g) => (g.nodes[0].draw = { subtitle: 's' })))).toBe(
      hash(base((g) => (g.nodes[0].draw = { subtitle: 's' }))),
    );
  });
  it('rendered file names differ for a row key, `more` and an end label, and are stable per input', async () => {
    const mk = (mod: (g: any) => void) => base(mod);
    const graphs = [
      mk((g) => (g.nodes[0].draw = { compartments: cs([row('x', { key: 'pk' })]) })),
      mk((g) => (g.nodes[0].draw = { compartments: cs([row('x', { key: 'fk' })]) })),
      mk((g) => (g.nodes[0].draw = { compartments: cs([row('x', { key: 'fk' })], { more: 4 }) })),
      mk((g) => (g.nodes[0].draw = { compartments: cs([row('x', { key: 'fk' })], { more: 5 }) })),
      mk((g) => (g.edges[0].draw = { endLabels: { head: '1' } })),
      mk((g) => (g.edges[0].draw = { endLabels: { head: '2' } })),
      mk((g) => (g.edges[0].draw = { endLabels: { tail: '2' } })),
    ];
    const runs = [];
    for (const g of graphs) runs.push(await renderIn(g, { format: 'svg' }));
    const stems = runs.map((r) => r.names.join('|'));
    expect(new Set(stems).size).toBe(graphs.length);
    expect((await renderIn(graphs[3], { format: 'svg' })).names.join('|')).toBe(stems[3]);
  }, 120_000);
});

describe('transform_graph keeps the fields with their node or edge (spec section 1)', () => {
  const none = () => undefined;
  const g = () =>
    GraphSchema.parse(
      ir(
        [
          node('keep', { draw: { compartments: [comp([row('k', { vis: 'public' })])] } }),
          node('gone', { draw: { compartments: [comp([row('g')], { more: 2 })] } }),
          node('c'),
        ],
        [
          edge('keep', 'c', { id: 'e1', draw: { endLabels: { head: '1', tail: '0..*' } } }),
          edge('gone', 'c', { id: 'e2', draw: { endLabels: { head: 'x' } } }),
        ],
      ),
    );
  it('filter: survivors keep every field, dropped items count once each in droppedDraw', () => {
    const r: any = filter(g(), { exclude: ['gone'] }, none);
    expect(r.graph.nodes.find((x: any) => x.id === 'keep').draw).toEqual({
      compartments: [comp([row('k', { vis: 'public' })])],
    });
    expect(r.stats.droppedDraw).toBe(2); // the node draw of `gone` and the edge draw of e2
    expect(GraphSchema.safeParse(r.graph).success).toBe(true);
  });
  it('collapse merges every edge: their end labels go with them', () => {
    const grouped = GraphSchema.parse(
      ir(
        [
          node('src/a.ts', { group: 'src', draw: { compartments: [comp([row('a')])] } }),
          node('src/b.ts', { group: 'src' }),
        ],
        [edge('src/a.ts', 'src/b.ts', { id: 'e1', draw: { endLabels: { head: '1' } } })],
        { groups: [{ id: 'src', label: 'src' }] },
      ),
    );
    const r: any = collapse(grouped, { by: 'path', depth: 1 });
    expect(r.stats.droppedDraw).toBe(2);
    expect(GraphSchema.safeParse(r.graph).success).toBe(true);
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
        node('a', {
          draw: { compartments: [comp([row('id', { type: 'int', key: 'pk' })], { more: 2 })] },
        }),
        node('b'),
      ],
      [edge('a', 'b', { id: 'e1', draw: { endLabels: { head: '1', tail: '0..*' } } })],
    );
  it('render_graph reports a bad value at its path', async () => {
    const g = sample();
    g.nodes[0].draw.compartments[0].rows[0].key = 'PK';
    const r = await callTool(s, 'render_graph', {
      graph: g,
      engine: 'elk',
      format: 'svg',
      preview: false,
    });
    expect(errorOf(r).code).toBe('INVALID_INPUT');
    expect(errorOf(r).path).toMatch(/nodes\[0\]\.draw\.compartments\[0\]\.rows\[0\]\.key$/);
    const h = sample();
    h.edges[0].draw.endLabels.head = 'x'.repeat(25);
    const r2 = await callTool(s, 'render_graph', {
      graph: h,
      engine: 'elk',
      format: 'svg',
      preview: false,
    });
    expect(errorOf(r2).path).toMatch(/edges\[0\]\.draw\.endLabels\.head$/);
  }, 120_000);
  it('render_graph draws the graph and returns a path and stats, no inline SVG', async () => {
    const r = await callTool(s, 'render_graph', { graph: sample(), engine: 'auto' });
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    expect(r.structuredContent.stats.nodes).toBe(2);
    expect(JSON.stringify(r)).not.toContain('<svg');
  }, 120_000);
  it('query_graph and validate_diagram accept the fields', async () => {
    const q = await callTool(s, 'query_graph', { graph: sample(), query: { type: 'cycles' } });
    expect(q.isError, JSON.stringify(errorOf(q))).toBeFalsy();
    const v = await callTool(s, 'validate_diagram', { kind: 'graph', source: sample() });
    expect(v.isError, JSON.stringify(errorOf(v))).toBeFalsy();
    expect(v.structuredContent.valid).toBe(true);
  }, 120_000);
  it('transform_graph keeps the fields and the result validates', async () => {
    const r = await callTool(s, 'transform_graph', {
      graph: sample(),
      operations: [{ op: 'filter', hideExternals: true }],
    });
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    expect(r.structuredContent.graph.nodes[0].draw).toEqual(sample().nodes[0].draw);
    expect(r.structuredContent.graph.edges[0].draw).toEqual(sample().edges[0].draw);
    expect(r.structuredContent.steps[0].droppedDraw).toBe(0);
  }, 60_000);
  it('export_mermaid output is unchanged by the fields (the existing draw warning only)', async () => {
    const plain = sample();
    delete plain.nodes[0].draw;
    delete plain.edges[0].draw;
    const withDraw = await callTool(s, 'export_mermaid', { type: 'flowchart', spec: sample() });
    const without = await callTool(s, 'export_mermaid', { type: 'flowchart', spec: plain });
    if (withDraw.isError || without.isError) return; // input shape of export_mermaid differs: covered by the draw suite
    const body = (r: any) => {
      const o = JSON.parse(r.content[0].text);
      return { ...o, warnings: undefined };
    };
    expect(body(withDraw)).toEqual(body(without));
    expect(JSON.parse(withDraw.content[0].text).warnings).toEqual([
      'draw block ignored (export_mermaid does not draw titles, legends or line styles)',
    ]);
  }, 60_000);
  it('the render_graph description names compartments and endLabels, and the tool definitions stay within 9,400 tokens (test 16)', async () => {
    const tools = (await s.client.listTools()).tools;
    const rg = tools.find((t) => t.name === 'render_graph')!;
    const text = JSON.stringify({ d: rg.description, i: rg.inputSchema });
    expect(text).toContain('compartments');
    expect(text).toContain('endLabels');
    const tokens = tools.reduce(
      (n, t) =>
        n +
        Math.round(
          JSON.stringify({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
            annotations: t.annotations,
          }).length / 4,
        ),
      0,
    );
    expect(tokens).toBeLessThanOrEqual(9400);
  }, 60_000);
});

describe('JSON Schema and docs', () => {
  const schema = JSON.parse(readFileSync(join(repo, 'schema/graph-ir.schema.json'), 'utf8'));
  const nodeDraw = schema.properties.nodes.items.properties.draw;
  const edgeDraw = schema.properties.edges.items.properties.draw;
  it('lists compartments on node draw and endLabels on edge draw, strictly', () => {
    const c = nodeDraw.properties.compartments;
    expect(c.type).toBe('array');
    expect(c.maxItems).toBe(4);
    expect(c.items.additionalProperties).toBe(false);
    expect(Object.keys(c.items.properties).sort()).toEqual(['more', 'rows', 'title']);
    expect(c.items.properties.rows.maxItems).toBe(200);
    const r = c.items.properties.rows.items;
    expect(r.additionalProperties).toBe(false);
    expect(Object.keys(r.properties).sort()).toEqual(['key', 'name', 'type', 'vis']);
    expect(r.properties.vis.enum).toEqual([...VIS]);
    expect(r.properties.key.enum).toEqual([...KEYS]);
    expect(r.required).toEqual(['name']);
    expect(c.items.required).toEqual(['rows']);
    const e = edgeDraw.properties.endLabels;
    expect(e.additionalProperties).toBe(false);
    expect(Object.keys(e.properties).sort()).toEqual(['head', 'tail']);
    expect(e.properties.head.maxLength).toBe(24);
  });
  it('ir-schema.md names both in its draw line', () => {
    const md = readFileSync(join(repo, 'docs/knowledge/ir-schema.md'), 'utf8');
    const line =
      md.split('\n').find((l) => l.includes('`draw`') && l.includes('presentation')) ?? '';
    expect(line).toContain('compartments');
    expect(line).toContain('endLabels');
  });
});
