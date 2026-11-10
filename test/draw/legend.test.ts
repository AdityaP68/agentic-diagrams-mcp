/* eslint-disable @typescript-eslint/no-explicit-any */
// The generated legend (spec "Legend"): entries in a fixed order, each only when its condition holds, keys on
// `<g class="legend-entry" data-key="KEY">`, at most 12 entries then one `more` element, `unresolved` never folded,
// `legend: "none"` leaves only `unresolved`. The property test derives the expected keys from the IR with the
// spec's rules (test/helpers/draw.ts expectedLegendKeys) and compares them with what is drawn.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  edge,
  expectedDrawnKeys,
  expectedLegendKeys,
  ir,
  legendEntryText,
  legendKeys,
  node,
  renderIn,
  small,
} from '../helpers/draw.ts';

const ENGINES = ['elk', 'graphviz'] as const;
const keysOf = async (g: unknown, engine: 'elk' | 'graphviz' = 'elk') =>
  legendKeys((await renderIn(g, { engine, format: 'svg' })).svg);
const unresolvedNode = (id = 'u') => node(id, { unresolved: true, reason: 'r' });
const unresolvedEdge = (s: string, t: string, extra: Record<string, unknown> = {}) =>
  edge(s, t, { unresolved: true, reason: 'r', ...extra });

describe('the helper derives what the spec says (guards the property test itself)', () => {
  it('orders entries and applies the conditions', () => {
    const g = ir(
      [node('a', { kind: 'x' }), node('b', { kind: 'y' }), unresolvedNode()],
      [
        edge('a', 'b', { draw: { style: 'dotted', step: 1 } }),
        edge('b', 'a', { draw: { emphasis: 'highlight' } }),
        unresolvedEdge('b', 'u', { draw: { style: 'thick', emphasis: 'muted' } }),
      ],
      { draw: {} },
    );
    expect(expectedLegendKeys(g)).toEqual([
      'unresolved',
      'style:solid',
      'style:dotted',
      'emphasis:highlight',
      'step',
      'kind:0',
      'kind:1',
    ]);
    expect(expectedLegendKeys({ ...g, draw: { legend: 'none' } })).toEqual(['unresolved']);
  });
});

describe.each(ENGINES)('legend entries (%s)', (engine) => {
  it('no entries when nothing qualifies, and no unresolved entry without unresolved items', async () => {
    expect(await keysOf(small({ draw: {} }), engine)).toEqual([]);
  }, 60_000);

  it('unresolved: any unresolved node or edge, even with legend none (then the only entry)', async () => {
    const node1 = ir([node('a'), unresolvedNode()], [edge('a', 'u')], { draw: {} });
    const edge1 = ir([node('a'), node('b')], [unresolvedEdge('a', 'b')], { draw: {} });
    expect(await keysOf(node1, engine)).toEqual(['unresolved']);
    expect(await keysOf(edge1, engine)).toEqual(['unresolved']);
    for (const g of [node1, edge1]) {
      expect(await keysOf({ ...g, draw: { legend: 'none' } }, engine)).toEqual(['unresolved']);
      expect(await keysOf({ ...g, draw: { legend: 'auto' } }, engine)).toEqual(['unresolved']);
    }
  }, 120_000);

  it('legend none removes every entry except unresolved', async () => {
    const g = ir(
      [node('a', { kind: 'x' }), node('b', { kind: 'y' }), unresolvedNode()],
      [
        edge('a', 'b', { draw: { style: 'dashed', step: 1, emphasis: 'highlight' } }),
        edge('b', 'a', { draw: { emphasis: 'muted' } }),
      ],
      { draw: { legend: 'none', title: 'Still framed' } },
    );
    expect(await keysOf(g, engine)).toEqual(['unresolved']);
    const noUnresolved = ir(
      [node('a', { kind: 'x' }), node('b', { kind: 'y' })],
      [edge('a', 'b')],
      {
        draw: { legend: 'none', title: 'T' },
      },
    );
    expect(await keysOf(noUnresolved, engine)).toEqual([]);
  }, 120_000);

  it('style entries need 2 or more distinct effective styles among resolved edges (absent style is solid)', async () => {
    const one = small({ draw: {} });
    one.edges.forEach((e: any) => (e.draw = { style: 'dashed' }));
    expect(await keysOf(one, engine), 'only dashed').toEqual([]);
    const plainAndSolid = small({ draw: {} });
    plainAndSolid.edges[0].draw = { style: 'solid' };
    expect(await keysOf(plainAndSolid, engine), 'solid and absent are one style').toEqual([]);
    const two = small({ draw: {} });
    two.edges[0].draw = { style: 'dotted' };
    expect(await keysOf(two, engine)).toEqual(['style:solid', 'style:dotted']);
    const all = ir(
      [node('a'), node('b'), node('c'), node('d'), node('e')],
      [
        edge('a', 'b', { draw: { style: 'thick' } }),
        edge('b', 'c', { draw: { style: 'dotted' } }),
        edge('c', 'd', { draw: { style: 'dashed' } }),
        edge('d', 'e'),
      ],
      { draw: {} },
    );
    expect(await keysOf(all, engine)).toEqual([
      'style:solid',
      'style:dashed',
      'style:dotted',
      'style:thick',
    ]);
  }, 120_000);

  it('unresolved edges do not count toward styles', async () => {
    const g = ir(
      [node('a'), node('b'), node('c')],
      [edge('a', 'b'), unresolvedEdge('b', 'c', { draw: { style: 'dotted' } })],
      { draw: {} },
    );
    expect(await keysOf(g, engine)).toEqual(['unresolved']);
  }, 60_000);

  it('style labels: up to 3 sorted edge kinds plus +N, else "<style> line"', async () => {
    const g = ir(
      [node('a'), node('b')],
      [
        edge('a', 'b', { kind: 'import', draw: { style: 'dashed' } }),
        edge('a', 'b', { kind: 'call', draw: { style: 'dashed' } }),
        edge('a', 'b', { kind: 'c', draw: { style: 'dashed' } }),
        edge('a', 'b', { kind: 'b', draw: { style: 'dashed' } }),
        edge('a', 'b', { kind: 'a', draw: { style: 'dashed' } }),
        edge('a', 'b', { draw: { style: 'dotted' } }),
        edge('a', 'b', { kind: 'solo' }),
      ],
      { draw: {} },
    );
    const svg = (await renderIn(g, { engine, format: 'svg' })).svg;
    expect(legendEntryText(svg, 'style:dashed')).toMatch(/a,\s*b,\s*c\s*\+2/);
    expect(legendEntryText(svg, 'style:dotted')).toMatch(/dotted line/);
    expect(legendEntryText(svg, 'style:solid')).toMatch(/solo/);
  }, 60_000);

  it('emphasis entries: highlight and muted, from what is drawn (attrs.highlight counts in draw mode)', async () => {
    const hl = small({ draw: {} });
    hl.nodes[0].draw = { emphasis: 'highlight' };
    expect(await keysOf(hl, engine)).toEqual(['emphasis:highlight']);
    const attrs = small({ draw: {} });
    attrs.nodes[1].attrs = { highlight: true };
    expect(await keysOf(attrs, engine)).toEqual(['emphasis:highlight']);
    const muted = small({ draw: {} });
    muted.edges[0].draw = { emphasis: 'muted' };
    expect(await keysOf(muted, engine)).toEqual(['emphasis:muted']);
    const both = small({ draw: {} });
    both.nodes[0].draw = { emphasis: 'highlight' };
    both.edges[0].draw = { emphasis: 'muted' };
    expect(await keysOf(both, engine)).toEqual(['emphasis:highlight', 'emphasis:muted']);
  }, 120_000);

  it('draw.emphasis beats attrs.highlight in the legend: muted over highlight is muted only', async () => {
    const g = small({ draw: {} });
    g.nodes[0].attrs = { highlight: true };
    g.nodes[0].draw = { emphasis: 'muted' };
    expect(await keysOf(g, engine)).toEqual(['emphasis:muted']);
  }, 60_000);

  it('muted on an unresolved item is ignored; highlight on one still shows', async () => {
    const m = ir(
      [node('a'), unresolvedNode()],
      [edge('a', 'u', { unresolved: true, reason: 'r' })],
      {
        draw: {},
      },
    );
    m.nodes[1].draw = { emphasis: 'muted' };
    m.edges[0].draw = { emphasis: 'muted' };
    expect(await keysOf(m, engine)).toEqual(['unresolved']);
    m.nodes[1].draw = { emphasis: 'highlight' };
    expect(await keysOf(m, engine)).toEqual(['unresolved', 'emphasis:highlight']);
  }, 60_000);

  it('step: any edge with a step', async () => {
    const g = small({ draw: {} });
    g.edges[1].draw = { step: 2 };
    expect(await keysOf(g, engine)).toEqual(['step']);
  }, 60_000);

  it('kinds: 2 or more distinct kinds among resolved, non-muted nodes; one entry per kind in code-unit order', async () => {
    const g = ir(
      [node('a', { kind: 'zeta' }), node('b', { kind: 'Alpha' }), node('c', { kind: 'mid' })],
      [edge('a', 'b')],
      { draw: {} },
    );
    const svg = (await renderIn(g, { engine, format: 'svg' })).svg;
    expect(legendKeys(svg)).toEqual(['kind:0', 'kind:1', 'kind:2']);
    // code-unit order: "Alpha" < "mid" < "zeta"
    expect(legendEntryText(svg, 'kind:0')).toContain('Alpha');
    expect(legendEntryText(svg, 'kind:1')).toContain('mid');
    expect(legendEntryText(svg, 'kind:2')).toContain('zeta');
    // one kind: none. A second kind only on a muted or an unresolved node: none.
    const one = ir([node('a', { kind: 'x' }), node('b', { kind: 'x' })], [], { draw: {} });
    expect(await keysOf(one, engine)).toEqual([]);
    const mutedOther = ir([node('a', { kind: 'x' }), node('b', { kind: 'y' })], [], { draw: {} });
    mutedOther.nodes[1].draw = { emphasis: 'muted' };
    expect(await keysOf(mutedOther, engine)).toEqual(['emphasis:muted']);
    const unresolvedOther = ir(
      [node('a', { kind: 'x' }), node('b', { kind: 'y', unresolved: true, reason: 'r' })],
      [],
      {
        draw: {},
      },
    );
    expect(await keysOf(unresolvedOther, engine)).toEqual(['unresolved']);
  }, 120_000);
});

// ---- more than 12 entries ----------------------------------------------------------------------------------------

/** 16 qualifying entries: unresolved, 4 styles, highlight, muted, step, and 8 kinds. */
function crowded(): any {
  const nodes = Array.from({ length: 8 }, (_, i) => node(`n${i}`, { kind: `k${i}` }));
  nodes.push(unresolvedNode());
  return ir(
    nodes,
    [
      edge('n0', 'n1', { draw: { style: 'dashed' } }),
      edge('n1', 'n2', { draw: { style: 'dotted' } }),
      edge('n2', 'n3', { draw: { style: 'thick' } }),
      edge('n3', 'n4'),
      edge('n4', 'n5', { draw: { emphasis: 'muted', step: 1 } }),
      edge('n5', 'n6', { draw: { emphasis: 'highlight' } }),
      unresolvedEdge('n6', 'u'),
    ],
    { draw: {} },
  );
}

describe.each(ENGINES)('the 12-entry cap (%s)', (engine) => {
  it('draws the first 12 entries and one "+N more" with N the rest; unresolved is not folded', async () => {
    const g = crowded();
    expect(expectedLegendKeys(g)).toHaveLength(16);
    const svg = (await renderIn(g, { engine, format: 'svg' })).svg;
    expect(legendKeys(svg)).toEqual([
      'unresolved',
      'style:solid',
      'style:dashed',
      'style:dotted',
      'style:thick',
      'emphasis:highlight',
      'emphasis:muted',
      'step',
      'kind:0',
      'kind:1',
      'kind:2',
      'kind:3',
      'more',
    ]);
    expect(legendEntryText(svg, 'more')).toMatch(/\+4 more/);
    expect(expectedDrawnKeys(g)).toEqual({ keys: legendKeys(svg), more: 4 });
  }, 60_000);

  it('exactly 12 qualifying entries have no "more"; 13 have "+1 more"', async () => {
    const twelve = crowded();
    twelve.nodes = twelve.nodes.filter((n: any) => !['n7', 'n6', 'n5', 'n4'].includes(n.id));
    twelve.edges = [
      edge('n0', 'n1', { draw: { style: 'dashed' } }),
      edge('n1', 'n2', { draw: { style: 'dotted' } }),
      edge('n2', 'n3', { draw: { style: 'thick', step: 1 } }),
      edge('n3', 'n0', { draw: { emphasis: 'muted' } }),
      edge('n0', 'n2', { draw: { emphasis: 'highlight' } }),
      unresolvedEdge('n3', 'u'),
    ];
    // unresolved, 4 styles, highlight, muted, step = 8; 4 kinds (n0..n3) = 12
    const k12 = await keysOf(twelve, engine);
    expect(k12).toHaveLength(12);
    expect(k12).not.toContain('more');
    const thirteen = crowded();
    thirteen.nodes = thirteen.nodes.filter((n: any) => !['n7', 'n6', 'n5'].includes(n.id));
    thirteen.edges = twelve.edges.concat([edge('n4', 'n0')]);
    const svg = (await renderIn(thirteen, { engine, format: 'svg' })).svg;
    // 8 + 5 kinds = 13: the last kind folds into "+1 more"
    expect(legendKeys(svg)).toHaveLength(13);
    expect(legendKeys(svg).at(-1)).toBe('more');
    expect(legendEntryText(svg, 'more')).toMatch(/\+1 more/);
  }, 120_000);

  it('legend none on a crowded graph leaves only unresolved', async () => {
    const g = { ...crowded(), draw: { legend: 'none' } };
    expect(await keysOf(g, engine)).toEqual(['unresolved']);
  }, 60_000);
});

// ---- property: drawn keys equal the keys derived from the IR -----------------------------------------------------

const opt = <T>(a: fc.Arbitrary<T>) => fc.option(a, { nil: undefined });
const arbNode = fc.record({
  kind: fc.constantFrom('file', 'class', 'svc'),
  unresolved: fc.boolean(),
  emphasis: opt(fc.constantFrom('highlight', 'muted')),
  attrsHl: fc.boolean(),
  emptyDraw: fc.boolean(),
});
const arbEdge = fc.record({
  s: fc.nat(),
  t: fc.nat(),
  kind: fc.constantFrom('import', 'call'),
  unresolved: fc.boolean(),
  style: opt(fc.constantFrom('solid', 'dashed', 'dotted', 'thick')),
  step: opt(fc.integer({ min: 1, max: 99 })),
  emphasis: opt(fc.constantFrom('highlight', 'muted')),
  attrsHl: fc.boolean(),
  emptyDraw: fc.boolean(),
});
const arbGraph = fc.record({
  nodes: fc.array(arbNode, { minLength: 2, maxLength: 6 }),
  edges: fc.array(arbEdge, { minLength: 1, maxLength: 6 }),
  legend: opt(fc.constantFrom('auto', 'none')),
  engine: fc.constantFrom(...ENGINES),
});

function build(r: any): any {
  const n = r.nodes.length;
  const nodes = r.nodes.map((x: any, i: number) => {
    const draw: any = {};
    if (x.emphasis) draw.emphasis = x.emphasis;
    return node(`n${i}`, {
      kind: x.kind,
      ...(x.unresolved ? { unresolved: true, reason: 'r' } : {}),
      ...(!x.unresolved && x.attrsHl ? { attrs: { highlight: true } } : {}),
      ...(x.emphasis || x.emptyDraw ? { draw } : {}),
    });
  });
  const edges = r.edges.map((x: any) => {
    const s = x.s % n;
    let t = x.t % n;
    if (t === s) t = (t + 1) % n;
    const draw: any = {};
    if (x.style) draw.style = x.style;
    if (x.step !== undefined) draw.step = x.step;
    if (x.emphasis) draw.emphasis = x.emphasis;
    return edge(`n${s}`, `n${t}`, {
      kind: x.kind,
      ...(x.unresolved ? { unresolved: true, reason: 'r' } : {}),
      ...(!x.unresolved && x.attrsHl ? { attrs: { highlight: true } } : {}),
      ...(Object.keys(draw).length || x.emptyDraw ? { draw } : {}),
    });
  });
  return ir(nodes, edges, { draw: r.legend ? { legend: r.legend } : {} });
}

describe('legend keys equal the set derived from the drawn items (property)', () => {
  it('seeded random draw graphs, both engines', async () => {
    await fc.assert(
      fc.asyncProperty(arbGraph, async (r) => {
        const g = build(r);
        const drawn = legendKeys((await renderIn(g, { engine: r.engine, format: 'svg' })).svg);
        expect(drawn, JSON.stringify(g)).toEqual(expectedDrawnKeys(g).keys);
        // keys are unique and "unresolved" comes first when present
        expect(new Set(drawn).size).toBe(drawn.length);
        if (drawn.includes('unresolved')) expect(drawn[0]).toBe('unresolved');
        if (g.draw.legend === 'none') expect(drawn.filter((k) => k !== 'unresolved')).toEqual([]);
      }),
      { seed: 20261111, numRuns: 20 },
    );
  }, 180_000);
});
