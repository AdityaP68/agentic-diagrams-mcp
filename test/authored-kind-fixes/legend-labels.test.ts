/* eslint-disable @typescript-eslint/no-explicit-any */
// Graph IR legend labels (spec section 3, rules L1-L6): `draw.legendLabels` replaces the generated words of the
// legend entry with the same key; schema, caps, hostile text, no-effect cases, schema export, transform_graph,
// export_mermaid and determinism in both engines.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pathToString } from '../../src/errors.ts';
import { GraphSchema, graphJsonSchema } from '../../src/ir/schema.ts';
import {
  BAD_KEYS,
  LEGEND_KEYS,
  MERMAID_DRAW_WARNING,
  RAW_AMP,
  repo,
} from '../helpers/authored-kind-fixes.ts';
import {
  callTool,
  cp,
  edge,
  errorOf,
  hostileCodePoints,
  ir,
  legendEntryText,
  legendKeys,
  node,
  renderIn,
  sliceGroup,
  small,
  startServer,
  type Server,
} from '../helpers/draw.ts';
import { renderPng } from '../helpers/m6.ts';
import { FIXTURES } from '../helpers/m8-fixtures.ts';

const ENGINES = ['elk', 'graphviz'] as const;
type Engine = (typeof ENGINES)[number];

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
const labelled = (items: unknown, extra: Record<string, unknown> = {}) =>
  small({ draw: { legendLabels: items, ...extra } });
const item = (key: string, label = 'meaning') => ({ key, label });

/** Nine entries: three styles, both emphases, step, one tone, one role, one end; no kind entries. */
const legendGraph = (draw: Record<string, unknown> = {}, groups = false): any =>
  ir(
    [
      node('a', { label: 'A', kind: 'x', ...(groups ? { group: 'g1' } : {}) }),
      node('b', { label: 'B', kind: 'x', ...(groups ? { group: 'g1' } : {}) }),
      node('c', { label: 'C', kind: 'x', draw: { emphasis: 'highlight' } }),
      node('d', {
        label: 'D',
        kind: 'x',
        draw: { tone: 'good' },
        ...(groups ? { group: 'g2' } : {}),
      }),
      node('e', { label: 'E', kind: 'x', draw: { role: 'store' } }),
    ],
    [
      edge('a', 'b', { kind: 'calls' }),
      edge('b', 'c', { kind: 'imports', draw: { style: 'dashed', step: 1 } }),
      edge('c', 'd', { kind: 'reads', draw: { style: 'thick', head: 'diamond' } }),
      edge('d', 'e', { kind: 'writes', draw: { emphasis: 'muted' } }),
    ],
    {
      draw,
      ...(groups
        ? {
            groups: [
              { id: 'g1', label: 'Group one' },
              { id: 'g2', label: 'Group two' },
            ],
          }
        : {}),
    },
  );
const NINE = [
  'style:solid',
  'style:dashed',
  'style:thick',
  'emphasis:highlight',
  'emphasis:muted',
  'step',
  'tone:good',
  'role:store',
  'end:diamond',
];
/** Words the generated entries use (spec draw.md and shapes-and-ends.md); none of them in our labels. */
const GENERATED: Record<string, string> = {
  'style:solid': 'calls',
  'style:dashed': 'imports',
  'style:thick': 'reads',
  'emphasis:highlight': 'highlighted',
  'tone:good': 'good',
  'role:store': 'store',
  'end:diamond': 'aggregation',
};
const WORDS = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel', 'india'];
const meaning = (i: number) => `${WORDS[i % WORDS.length]} meaning`;
const allNine = () => NINE.map((k, i) => item(k, meaning(i)));

/** The sample of an entry: its markup without text, as a list of tag names. */
const sampleOf = (svg: string, key: string): string[] => {
  const i = svg.indexOf(`data-key="${key}"`);
  const open = svg.lastIndexOf('<g', i);
  const html = sliceGroup(svg, open).replace(/<(text|title)\b[\s\S]*?<\/\1>/g, '');
  return [...html.matchAll(/<([a-zA-Z]+)\b/g)].map((m) => m[1]!);
};
const svgOf = async (g: unknown, engine: Engine = 'elk') =>
  (await renderIn(g, { engine, format: 'svg' })).svg;

describe('L2: schema (GraphSchema)', () => {
  it('accepts every legend key of the enum, one at a time and 24 at once', () => {
    expect(LEGEND_KEYS).toHaveLength(38);
    for (const key of LEGEND_KEYS) accepts(labelled([item(key)]));
    const out = accepts(labelled(LEGEND_KEYS.slice(0, 24).map((k) => item(k))));
    expect(out.draw.legendLabels).toHaveLength(24);
  });

  it('parsed output equals the input', () => {
    const items = [item('style:thick', 'happy path'), item('tone:level-0', 'no money held')];
    expect(accepts(labelled(items)).draw.legendLabels).toEqual(items);
  });

  it('keys outside the enum: at draw.legendLabels[i].key', () => {
    for (const key of BAD_KEYS)
      expect(paths(labelled([item('step'), item(key)])), `key "${key}"`).toContain(
        'draw.legendLabels[1].key',
      );
    for (const key of [1, null, 'Style:solid', 'style:wavy', 'role:robot', 'end:arrowhead'])
      expect(paths(labelled([item(key as any)])), String(key)).toContain(
        'draw.legendLabels[0].key',
      );
  });

  it('a repeated key: at the second draw.legendLabels[i].key', () => {
    const p = paths(labelled([item('step'), item('tone:good'), item('step', 'again')]));
    expect(p).toContain('draw.legendLabels[2].key');
    expect(p).not.toContain('draw.legendLabels[0].key');
  });

  it('empty list and 25 items: at draw.legendLabels', () => {
    expect(paths(labelled([]))).toContain('draw.legendLabels');
    expect(paths(labelled(LEGEND_KEYS.slice(0, 25).map((k) => item(k))))).toContain(
      'draw.legendLabels',
    );
  });

  it('label: 1 to 60 code points (an emoji is one)', () => {
    accepts(labelled([item('step', 'x'.repeat(60))]));
    accepts(labelled([item('step', cp(0x1f600).repeat(60))]));
    expect(paths(labelled([item('step', 'x'.repeat(61))]))).toContain('draw.legendLabels[0].label');
    expect(paths(labelled([item('step', '')]))).toContain('draw.legendLabels[0].label');
    expect(paths(labelled([{ key: 'step' }]))).toContain('draw.legendLabels[0].label');
    expect(paths(labelled([{ key: 'step', label: 7 }]))).toContain('draw.legendLabels[0].label');
  });

  it('an unknown key inside an item, __proto__ and constructor included, is refused at that item', () => {
    for (const extra of [
      '{"key":"step","label":"x","color":"red"}',
      '{"key":"step","label":"x","__proto__":{"y":1}}',
      '{"key":"step","label":"x","constructor":1}',
    ]) {
      const p = paths(labelled([JSON.parse(extra)]));
      expect(
        p.some((x) => /^draw\.legendLabels\[0\](\.[A-Za-z_]+)?$/.test(x)),
        `${extra}: ${p}`,
      ).toBe(true);
    }
  });

  it('a non-array value is refused at draw.legendLabels', () => {
    for (const bad of ['step', {}, 1, null])
      expect(paths(labelled(bad)), JSON.stringify(bad)).toContain('draw.legendLabels');
  });
});

describe('L4: the two draw caps count legend labels (GraphSchema, issue at draw)', () => {
  /** 2,000 nodes and `edges` edges with an empty draw each, plus the graph draw with `labels` items. */
  const items = (edges: number, labels: number): any =>
    ir(
      Array.from({ length: 2000 }, (_, i) => node(`n${i}`, { draw: {} })),
      Array.from({ length: edges }, (_, i) =>
        edge(`n${i % 2000}`, `n${(i + 1) % 2000}`, { draw: {} }),
      ),
      { draw: { legendLabels: LEGEND_KEYS.slice(0, labels).map((k) => item(k, 'x')) } },
    );
  it('20,000 items pass, 20,001 (the last one a legend label) is over the item cap', () => {
    // 1 graph draw + 2,000 + 17,976 + 23 = 20,000
    accepts(items(17_976, 23));
    expect(paths(items(17_976, 24))).toContain('draw');
  }, 60_000);

  /** Node descriptions of exactly `bytes` UTF-8 bytes plus one legend label. */
  const bytes = (n: number, label: string): any => {
    const nodes: any[] = [];
    let left = n;
    while (left > 0) {
      const take = Math.min(left, 160);
      nodes.push(node(`n${nodes.length}`, { draw: { description: 'a'.repeat(take) } }));
      left -= take;
    }
    return ir(nodes, [], { draw: { legendLabels: [item('step', label)] } });
  };
  it('200,000 bytes of draw text pass, 200,001 (the last byte in a legend label) is over the text cap', () => {
    accepts(bytes(200_000 - 6, 'abcdef'));
    expect(paths(bytes(200_000 - 6, 'abcdefg'))).toContain('draw');
  }, 60_000);
});

describe.each(ENGINES)('L1: a label replaces the generated words (%s)', (engine) => {
  it('the nine entries of the test graph are drawn (control)', async () => {
    expect(legendKeys(await svgOf(legendGraph(), engine))).toEqual(NINE);
  }, 60_000);

  it('every family: style, emphasis, step, tone, role, end', async () => {
    const before = await svgOf(legendGraph(), engine);
    const after = await svgOf(legendGraph({ legendLabels: allNine() }), engine);
    NINE.forEach((key, i) => {
      const text = legendEntryText(after, key);
      expect(text, key).toContain(meaning(i));
      expect(text, key).not.toBe(legendEntryText(before, key));
      if (GENERATED[key]) expect(text, key).not.toContain(GENERATED[key]);
    });
  }, 60_000);

  it('order, count and samples are unchanged', async () => {
    const before = await svgOf(legendGraph(), engine);
    const after = await svgOf(legendGraph({ legendLabels: allNine() }), engine);
    expect(legendKeys(after)).toEqual(legendKeys(before));
    for (const key of NINE) expect(sampleOf(after, key), key).toEqual(sampleOf(before, key));
  }, 60_000);

  it('only the entries named are changed', async () => {
    const before = await svgOf(legendGraph(), engine);
    const after = await svgOf(
      legendGraph({ legendLabels: [item('style:thick', 'happy path')] }),
      engine,
    );
    expect(legendEntryText(after, 'style:thick')).toContain('happy path');
    for (const key of NINE.filter((k) => k !== 'style:thick'))
      expect(legendEntryText(after, key), key).toBe(legendEntryText(before, key));
  }, 60_000);

  it('grouped roles: the key is the entry key (first role of the group); the other role name has no effect', async () => {
    const g = (draw: Record<string, unknown> = {}) =>
      ir(
        [
          node('a', { label: 'A', draw: { role: 'service' } }),
          node('b', { label: 'B', draw: { role: 'system' } }),
        ],
        [edge('a', 'b')],
        { draw },
      );
    const before = await svgOf(g(), engine);
    expect(legendKeys(before).filter((k) => k.startsWith('role:'))).toEqual(['role:service']);
    const after = await svgOf(g({ legendLabels: [item('role:service', 'our services')] }), engine);
    expect(legendEntryText(after, 'role:service')).toContain('our services');
    expect(legendEntryText(after, 'role:service')).not.toContain('system');
    const other = await svgOf(g({ legendLabels: [item('role:system', 'never drawn')] }), engine);
    expect(other).not.toContain('never drawn');
    expect(other).toBe(before);
  }, 60_000);

  it('vis: the member-row entry', async () => {
    const g = (draw: Record<string, unknown> = {}) =>
      ir(
        [
          node('a', {
            label: 'A',
            draw: { compartments: [{ rows: [{ name: 'id', vis: 'private' }] }] },
          }),
          node('b', { label: 'B' }),
        ],
        [edge('a', 'b')],
        { draw },
      );
    const before = await svgOf(g(), engine);
    expect(legendKeys(before)).toContain('vis');
    const after = await svgOf(g({ legendLabels: [item('vis', 'who can see a field')] }), engine);
    expect(legendEntryText(after, 'vis')).toContain('who can see a field');
    expect(legendEntryText(after, 'vis')).not.toContain('private');
  }, 60_000);

  it('the 12-entry cap: a label on a folded key is not drawn, `more` and the order are unchanged', async () => {
    const tones = ['good', 'warn', 'bad', 'level-0', 'level-1', 'level-2', 'level-3', 'level-4'];
    const g = (draw: Record<string, unknown> = {}) =>
      ir(
        [
          node('a', { label: 'A', kind: 'x' }),
          node('b', { label: 'B', kind: 'x' }),
          ...tones.map((t, i) => node(`t${i}`, { label: `T${i}`, kind: 'x', draw: { tone: t } })),
        ],
        [
          edge('a', 'b', { kind: 'k1' }),
          edge('b', 't0', { kind: 'k2', draw: { style: 'dashed' } }),
          edge('t0', 't1', { kind: 'k3', draw: { style: 'dotted' } }),
          edge('t1', 't2', { kind: 'k4', draw: { style: 'thick' } }),
          edge('t2', 't3', { kind: 'k1', draw: { emphasis: 'highlight' } }),
          edge('t3', 't4', { kind: 'k1', draw: { emphasis: 'muted' } }),
          edge('t4', 't5', { kind: 'k1', draw: { step: 1 } }),
        ],
        { draw },
      );
    const before = await svgOf(g(), engine);
    const keys = legendKeys(before);
    expect(keys).toHaveLength(13);
    expect(keys.at(-1)).toBe('more');
    expect(keys).toContain('tone:level-1');
    expect(keys).not.toContain('tone:level-4');
    const after = await svgOf(
      g({
        legendLabels: [item('tone:level-4', 'folded away'), item('tone:level-1', 'twelfth entry')],
      }),
      engine,
    );
    expect(legendKeys(after)).toEqual(keys);
    expect(after).not.toContain('folded away');
    expect(legendEntryText(after, 'tone:level-1')).toContain('twelfth entry');
    expect(legendEntryText(after, 'more')).toBe(legendEntryText(before, 'more'));
  }, 60_000);
});

describe.each(ENGINES)('L3 and L5: no effect (%s)', (engine) => {
  it('a valid key with no drawn entry changes no SVG byte', async () => {
    const before = await svgOf(legendGraph(), engine);
    const after = await svgOf(
      legendGraph({ legendLabels: [item('tone:bad', 'no such entry'), item('vis', 'none here')] }),
      engine,
    );
    expect(after).toBe(before);
  }, 60_000);

  it('legend "none": labels change no SVG byte', async () => {
    const before = await svgOf(legendGraph({ legend: 'none', title: 'T' }), engine);
    const after = await svgOf(
      legendGraph({ legend: 'none', title: 'T', legendLabels: allNine() }),
      engine,
    );
    expect(after).toBe(before);
    for (const w of WORDS) expect(after).not.toContain(`${w} meaning`);
  }, 60_000);

  it('absent field: no legendLabels in the parsed IR, the legend reads the generated words', async () => {
    expect('legendLabels' in accepts(legendGraph()).draw).toBe(false);
    const svg = await svgOf(legendGraph(), engine);
    expect(legendEntryText(svg, 'end:diamond')).toContain('aggregation');
  }, 60_000);
});

describe('L4: hostile labels', () => {
  const HOSTILE: [string, string][] = [
    ['C0', `a${cp(1)}b`],
    ['DEL', `a${cp(0x7f)}b`],
    ['bidi', `a${cp(0x202e)}b`],
    ['zero-width', `a${cp(0x200b)}b`],
    ['line separator', `a${cp(0x2028)}b`],
    ['paragraph separator', `a${cp(0x2029)}b`],
    ['script', '<script>alert(1)</script>'],
    ['cdata end', 'x ]]> y'],
    ['ampersand', 'salt & pepper'],
  ];
  for (const engine of ENGINES)
    it(`${engine}: never reach the SVG raw; the SVG is well formed and renders a PNG`, async () => {
      const plain = await svgOf(legendGraph(), engine);
      const svg = await svgOf(
        legendGraph({ legendLabels: NINE.map((k, i) => item(k, HOSTILE[i]![1])) }),
        engine,
      );
      expect(hostileCodePoints(svg)).toEqual([]);
      expect(svg).not.toContain('<script');
      expect(svg.split(']]>').length).toBe(plain.split(']]>').length);
      expect(svg).not.toMatch(RAW_AMP);
      expect(legendEntryText(svg, NINE[8]!)).toContain('salt & pepper');
      // drawn as text (escaped in the file), possibly cut with an ellipsis (clarification 13)
      expect(legendEntryText(svg, NINE[6]!)).toContain('<scr');
      expect(svg).toContain('&lt;scr');
      await renderPng(svg);
    }, 60_000);

  it('a label that is empty after cleaning adds 1 to truncatedLabels', async () => {
    const stats = async (label: string) =>
      (
        await renderIn(legendGraph({ legendLabels: [item('step', label)] }), {
          engine: 'elk',
          format: 'svg',
        })
      ).result.stats.truncatedLabels;
    expect(await stats(cp(0x200b, 0x200b))).toBe((await stats('steps')) + 1);
  }, 60_000);
});

describe('L5: schema export, tools', () => {
  it('the JSON Schema export (function and committed file) has the field and its keys', () => {
    const fromCode = JSON.stringify(graphJsonSchema());
    const fromFile = readFileSync(join(repo, 'schema/graph-ir.schema.json'), 'utf8');
    for (const text of [fromCode, fromFile]) {
      expect(text).toContain('legendLabels');
      for (const key of [
        'style:thick',
        'emphasis:highlight',
        'tone:level-4',
        'role:neutral',
        'end:crow-zero-many',
        'vis',
      ])
        expect(text, key).toContain(`"${key}"`);
    }
  });

  let s: Server;
  beforeAll(async () => {
    s = await startServer();
  }, 60_000);
  afterAll(async () => s?.close());

  it('render_graph refuses a bad key at the path and writes the label when valid', async () => {
    const bad = await callTool(s, 'render_graph', {
      graph: labelled([item('step'), item('kind:0')]),
      engine: 'elk',
      format: 'svg',
      preview: false,
    });
    expect(bad.isError).toBe(true);
    expect(errorOf(bad).code).toBe('INVALID_INPUT');
    expect(errorOf(bad).path).toMatch(/(^|\.)draw\.legendLabels\[1\]\.key$/);
    const dup = await callTool(s, 'render_graph', {
      graph: labelled([item('step'), item('step')]),
      engine: 'elk',
      format: 'svg',
      preview: false,
    });
    expect(errorOf(dup).path).toMatch(/(^|\.)draw\.legendLabels\[1\]\.key$/);
  }, 60_000);

  it('validate_diagram kind graph accepts it', async () => {
    const v = await callTool(s, 'validate_diagram', {
      kind: 'graph',
      source: legendGraph({ legendLabels: allNine() }),
    });
    expect(v.isError, JSON.stringify(v.structuredContent).slice(0, 300)).toBeFalsy();
    expect(v.structuredContent.valid).toBe(true);
  });

  it('transform_graph keeps it like title', async () => {
    const g = legendGraph({ title: 'T', legendLabels: allNine() });
    g.nodes.push(node('ext:lib', { label: 'lib', kind: 'package', unresolved: true, reason: 'r' }));
    const r = await callTool(s, 'transform_graph', {
      graph: g,
      operations: [{ op: 'filter', hideExternals: true }],
    });
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    expect(r.structuredContent.graph.draw.title).toBe('T');
    expect(r.structuredContent.graph.draw.legendLabels).toEqual(allNine());
  });

  it('export_mermaid ignores it with the existing draw warning, output unchanged', async () => {
    const flow = () => JSON.parse(JSON.stringify(FIXTURES.flowchart.spec));
    const mermaid = (spec: unknown) =>
      callTool(s, 'export_mermaid', { type: 'flowchart', spec, direction: 'LR' });
    const plain = await mermaid(flow());
    expect(plain.isError, JSON.stringify(errorOf(plain))).toBeFalsy();
    const drawn = flow();
    drawn.draw = { legendLabels: [item('step', 'order of work')] };
    const r = await mermaid(drawn);
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    expect(r.structuredContent.warnings).toContain(MERMAID_DRAW_WARNING);
    expect(readFileSync(r.structuredContent.path, 'utf8')).toBe(
      readFileSync(plain.structuredContent.path, 'utf8'),
    );
  }, 60_000);
});

describe('L6: determinism', () => {
  const cases: [Engine, boolean][] = [
    ['graphviz', false],
    ['elk', true],
  ];
  for (const [engine, groups] of cases)
    it(`${engine} ${groups ? 'grouped' : 'flat'}: same input, same SVG, PNG and file names`, async () => {
      const g = () => legendGraph({ title: 'T', legendLabels: allNine() }, groups);
      const a = await renderIn(g(), { engine, format: 'both' });
      const b = await renderIn(g(), { engine, format: 'both' });
      expect(legendKeys(a.svg)).toEqual(NINE);
      expect(b.svg).toBe(a.svg);
      expect(b.png!.equals(a.png!)).toBe(true);
      expect(b.names).toEqual(a.names);
    }, 120_000);

  it('the file name hash covers the labels', async () => {
    const a = await renderIn(legendGraph({ legendLabels: [item('step', 'one')] }), {
      format: 'svg',
    });
    const b = await renderIn(legendGraph({ legendLabels: [item('step', 'two')] }), {
      format: 'svg',
    });
    expect(a.names).not.toEqual(b.names);
  }, 60_000);
});
