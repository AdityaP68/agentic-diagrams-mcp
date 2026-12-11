/* eslint-disable @typescript-eslint/no-explicit-any */
// The `graph.draw.dress` field (spec: docs/knowledge/spec/schema-to-dressed-er.md section 1, test list 1, 2, 12):
// valid forms parse unchanged, every rejection at its path, the draw caps do not count it, the JSON Schema lists it,
// file names differ per value and stay for graphs without it, the other tools accept or keep it, the docs, and the
// tool definitions stay byte-identical (plan amendment: `npm run tools:cost` stays 9,003; no tool text says `dress`).
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pathToString } from '../../src/errors.ts';
import { GraphSchema, graphJsonSchema } from '../../src/ir/schema.ts';
import { MERMAID_DRAW_WARNING } from '../helpers/authored-kind-fixes.ts';
import { edge, ir, node } from '../helpers/draw.ts';
import { FIXTURES } from '../helpers/m8-fixtures.ts';
import {
  callTool,
  dressed,
  errorOf,
  openServer,
  readRepo,
  renderVia,
  schemaIrOf,
  sha,
  type Server,
} from '../helpers/schema-to-dressed-er.ts';

const parse = (g: unknown) => GraphSchema.safeParse(g);
const paths = (g: unknown): string[] => {
  const r = parse(g);
  return r.success ? [] : r.error.issues.map((i) => pathToString(i.path));
};
const accepts = (g: unknown): any => {
  const r = parse(g);
  expect(r.success, r.success ? '' : JSON.stringify(r.error.issues).slice(0, 400)).toBe(true);
  return r.success ? r.data : undefined;
};
const readRepoAbs = (p: string): string => readFileSync(p, 'utf8');
const small = (draw: unknown): any =>
  ir([node('a'), node('b')], [edge('a', 'b', { id: 'e1' })], { draw });

describe('D1: valid forms parse unchanged (test 1)', () => {
  const VALID = [
    {},
    { numbers: true },
    { numbers: false },
    { domains: true },
    { domains: false },
    { numbers: true, domains: false },
    { domains: true, numbers: false },
  ];
  for (const dress of VALID)
    it(`dress: ${JSON.stringify(dress)} parses to exactly the input (no defaults filled in)`, () => {
      const g = accepts(small({ dress }));
      expect(g.draw.dress).toEqual(dress);
      expect(Object.keys(g.draw.dress).sort()).toEqual(Object.keys(dress).sort());
    });
  it('dress sits next to the other graph draw fields', () => {
    const draw = {
      title: 'Ledger',
      takeaway: 'Entries balance',
      legend: 'none',
      notes: [{ text: 'n' }],
      legendLabels: [{ key: 'step', label: 'order' }],
      dress: { numbers: true },
    };
    expect(accepts(small(draw)).draw).toEqual(draw);
  });
});

describe('D2: every rejection is INVALID_INPUT at the field path (test 1)', () => {
  it('a dress that is not an object: at draw.dress', () => {
    for (const bad of [true, false, 'rows', 1, null, []])
      expect(paths(small({ dress: bad })), JSON.stringify(bad)).toContain('draw.dress');
  });
  it('numbers and domains that are not booleans: at their own path', () => {
    for (const bad of ['yes', 'true', 1, 0, null, {}])
      expect(paths(small({ dress: { numbers: bad } })), JSON.stringify(bad)).toContain(
        'draw.dress.numbers',
      );
    for (const bad of [1, 'false', null, []])
      expect(paths(small({ dress: { domains: bad } })), JSON.stringify(bad)).toContain(
        'draw.dress.domains',
      );
  });
  it('an unknown key, __proto__, constructor and prototype included, is refused inside dress', () => {
    for (const key of ['colour', 'rows', 'Numbers', '__proto__', 'constructor', 'prototype']) {
      const dress = JSON.parse(`{"numbers":true,"${key}":1}`);
      expect(Object.hasOwn(dress, key)).toBe(true);
      const p = paths(small({ dress }));
      expect(p, `${key}: ${p.join(', ')}`).toContain(`draw.dress.${key}`);
    }
  });
  it('dress exists on the graph draw only: a node or edge draw with dress is refused', () => {
    expect(parse(ir([node('a', { draw: { dress: {} } })])).success).toBe(false);
    expect(
      parse(ir([node('a'), node('b')], [edge('a', 'b', { draw: { dress: {} } })])).success,
    ).toBe(false);
  });
});

describe('D3: dress counts no draw item and no draw text byte (test 1)', () => {
  /** 2,000 nodes and `edges` edges with an empty draw each, plus the graph draw. */
  const atItems = (edges: number, draw: Record<string, unknown>): any =>
    ir(
      Array.from({ length: 2000 }, (_, i) => node(`n${i}`, { draw: {} })),
      Array.from({ length: edges }, (_, i) =>
        edge(`n${i % 2000}`, `n${(i + 1) % 2000}`, { draw: {} }),
      ),
      { draw },
    );
  it('a graph at 20,000 draw items stays valid with dress added; 20,001 is still over the cap', () => {
    // 1 graph draw + 2,000 node draws + 17,999 edge draws = 20,000
    accepts(atItems(17_999, { dress: { numbers: true, domains: true } }));
    expect(paths(atItems(18_000, { dress: {} }))).toContain('draw');
  }, 60_000);
  it('a graph at 200,000 draw text bytes stays valid with dress added', () => {
    const nodes: any[] = [];
    for (let left = 200_000; left > 0; left -= 160)
      nodes.push(node(`n${nodes.length}`, { draw: { description: 'a'.repeat(160) } }));
    accepts(ir(nodes, [], { draw: { dress: { numbers: true } } }));
  }, 60_000);
});

describe('D3: the JSON Schema export lists dress; ir-schema.md does not change', () => {
  const dressIn = (schema: any): any => schema.properties.draw.properties.dress;
  it('graphJsonSchema() and the committed file: a strict object of two booleans', () => {
    for (const schema of [
      graphJsonSchema() as any,
      JSON.parse(readRepo('schema/graph-ir.schema.json')),
    ]) {
      const d = dressIn(schema);
      expect(d, 'draw.dress in the JSON Schema').toBeDefined();
      expect(d.type).toBe('object');
      expect(d.additionalProperties).toBe(false);
      expect(Object.keys(d.properties).sort()).toEqual(['domains', 'numbers']);
      expect(d.properties.numbers.type).toBe('boolean');
      expect(d.properties.domains.type).toBe('boolean');
      expect(d.required ?? []).toEqual([]);
    }
  });
  it('docs/knowledge/ir-schema.md does not mention dress (the always-loaded docs are at budget)', () => {
    expect(readRepo('docs/knowledge/ir-schema.md')).not.toMatch(/dress/i);
  });
  it('draw.md and the graph-ir syntax guide document graph.draw.dress (plan amendment)', () => {
    expect(readRepo('docs/knowledge/spec/draw.md')).toContain('dress');
    expect(readRepo('docs/knowledge/syntax/graph-ir.md')).toContain('dress');
  });
});

describe('the tools', () => {
  let s: Server;
  let shop: any;
  beforeAll(async () => {
    s = await openServer();
    shop = await schemaIrOf(s, 'shop');
  }, 120_000);
  afterAll(async () => s?.close());

  it('D2 through render_graph: INVALID_INPUT at the path of the field', async () => {
    const cases: [unknown, RegExp][] = [
      [true, /(^|\.)draw\.dress$/],
      ['rows', /(^|\.)draw\.dress$/],
      [{ numbers: 'yes' }, /(^|\.)draw\.dress\.numbers$/],
      [{ domains: 1 }, /(^|\.)draw\.dress\.domains$/],
      [{ colour: 'red' }, /(^|\.)draw\.dress\.colour$/],
    ];
    for (const [dress, path] of cases) {
      const r = await callTool(s, 'render_graph', {
        graph: dressed(shop, dress as any),
        engine: 'elk',
        format: 'svg',
        preview: false,
      });
      expect(r.isError, JSON.stringify(dress)).toBe(true);
      expect(errorOf(r).code).toBe('INVALID_INPUT');
      expect(errorOf(r).path, JSON.stringify(dress)).toMatch(path);
    }
  }, 120_000);

  it('D4: file names differ for absent, {}, numbers true/false and domains true/false; stable per input', async () => {
    const variants: [string, any][] = [
      ['absent', undefined],
      ['{}', {}],
      ['numbers true', { numbers: true }],
      ['numbers false', { numbers: false }],
      ['domains true', { domains: true }],
      ['domains false', { domains: false }],
    ];
    const stems = new Map<string, string>();
    for (const [name, dress] of variants) {
      const g = dress === undefined ? shop : dressed(shop, dress);
      const r = await renderVia(s, g);
      const stem = r.names.join('|');
      expect(stems.get(stem), `"${name}" has the same file names as "${stems.get(stem)}"`).toBe(
        undefined,
      );
      stems.set(stem, name);
    }
    expect(stems.size).toBe(variants.length);
    const again = await renderVia(s, dressed(shop, { numbers: true }));
    expect(stems.get(again.names.join('|'))).toBe('numbers true');
  }, 240_000);

  it('W2: render_graph of the saved shop IR without dress keeps the names and bytes it had before the feature', async () => {
    // captured from the tool before the feature was built (both engines, svg, light, no preview)
    const BEFORE = {
      graphviz: {
        names: ['graph-2be0cdbeaf18.dot', 'graph-2be0cdbeaf18.svg'],
        svg: 'ca627bb3dc431dc72e3dfe1d9e6a64483572ee3b1ea03505acb4ae4064715edf',
      },
      elk: {
        names: ['graph-27149987f448.json', 'graph-27149987f448.svg'],
        svg: '9bd79035490ad69e76e1ef5da57cd0ca7e77d639b0bd7436e03cc20a0288f399',
      },
    } as const;
    for (const engine of ['graphviz', 'elk'] as const) {
      const r = await renderVia(s, shop, { engine });
      expect(r.names, engine).toEqual(BEFORE[engine].names);
      expect(sha(r.svg), engine).toBe(BEFORE[engine].svg);
      expect(Object.keys(r.sc).sort(), `${engine}: no rows key without dress (W5)`).toEqual([
        'engine',
        'files',
        'stats',
      ]);
    }
  }, 120_000);

  it('W2: the pinned render_graph baseline of test/readable/other-tools-unchanged.test.ts holds', async () => {
    const IR_SMALL = {
      version: 1,
      directed: true,
      nodes: [
        { id: 'a', label: 'Alpha', kind: 'file' },
        { id: 'b', label: 'Beta', kind: 'file' },
        { id: 'c', label: 'Gamma', kind: 'file' },
      ],
      edges: [
        { source: 'a', target: 'b' },
        { source: 'b', target: 'c' },
        { source: 'c', target: 'a' },
      ],
      groups: [],
      meta: {},
    };
    const r = await renderVia(s, IR_SMALL, { engine: 'graphviz' });
    expect(r.names).toEqual(['graph-351b1bfa364f.dot', 'graph-351b1bfa364f.svg']);
    expect(sha(r.svg)).toBe('93c6d762abb6e8a81a220c2512dd43f4657a645585d4c1d5fccca430f59e925a');
  }, 60_000);

  it('D5: transform_graph keeps graph.draw.dress with the graph draw', async () => {
    const g = dressed(shop, { numbers: true, domains: false }, { title: 'Shop' });
    const r = await callTool(s, 'transform_graph', {
      graph: g,
      operations: [{ op: 'filter', exclude: ['table:products'] }],
    });
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    expect(r.structuredContent.graph.draw.dress).toEqual({ numbers: true, domains: false });
    expect(r.structuredContent.graph.draw.title).toBe('Shop');
    expect(GraphSchema.safeParse(r.structuredContent.graph).success).toBe(true);
  }, 60_000);

  it('D5: query_graph and validate_diagram accept it', async () => {
    const g = dressed(shop, { numbers: true });
    const q = await callTool(s, 'query_graph', { graph: g, query: { type: 'cycles' } });
    expect(q.isError, JSON.stringify(errorOf(q))).toBeFalsy();
    const v = await callTool(s, 'validate_diagram', { kind: 'graph', source: g });
    expect(v.isError, JSON.stringify(errorOf(v))).toBeFalsy();
    expect(v.structuredContent.valid).toBe(true);
  }, 60_000);

  it('D5: export_mermaid gives the existing draw warning and an unchanged output', async () => {
    const flow = () => JSON.parse(JSON.stringify(FIXTURES.flowchart.spec));
    const mermaid = (spec: unknown) =>
      callTool(s, 'export_mermaid', { type: 'flowchart', spec, direction: 'LR' });
    const plain = await mermaid(flow());
    expect(plain.isError, JSON.stringify(errorOf(plain))).toBeFalsy();
    const drawn = flow();
    drawn.draw = { dress: { numbers: true } };
    const r = await mermaid(drawn);
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    expect(r.structuredContent.warnings).toContain(MERMAID_DRAW_WARNING);
    expect(readRepoAbs(r.structuredContent.path)).toBe(readRepoAbs(plain.structuredContent.path));
  }, 60_000);

  it('test 12: the tool definitions are byte-identical in size (9,003 tokens, 18 tools) and never mention dress', async () => {
    const tools = (await s.client.listTools()).tools;
    expect(tools).toHaveLength(18);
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
    expect(tokens).toBe(9003);
    const mentions = tools.filter((t) => /dress/i.test(JSON.stringify(t))).map((t) => t.name);
    expect(mentions).toEqual([]);
  }, 60_000);
});
