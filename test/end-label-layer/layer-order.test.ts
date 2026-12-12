/* eslint-disable @typescript-eslint/no-explicit-any */
// Paint order of the end labels (spec: docs/knowledge/spec/end-label-layer.md section 1, tests T1 and T2): one
// `end-label-layer` group after the last node, head then tail per edge in edge paint order, no end label left inside an
// edge group, and no layer element at all when no end label is drawn.
import { describe, expect, it } from 'vitest';
import { groupsWith, nodeGroups } from '../helpers/draw.ts';
import {
  ENGINES,
  MATRIX,
  both,
  draw,
  drawFixture,
  edgeGroups,
  expectedEnds,
  hub,
  labelsOf,
  layersOf,
  linked,
  parallel,
  viewportOf,
} from '../helpers/end-label-layer.ts';

const MAIN = ['hub', 'both', 'self', 'parallel', 'sheet'] as const;

/** Spec T1 for one picture. */
function expectLayerAfterNodes(svg: string, graph: any): void {
  const labels = labelsOf(svg);
  const want = expectedEnds(graph);
  expect(want.length).toBeGreaterThan(0);
  expect(labels.map((l) => [l.end, l.text])).toEqual(want);

  // P1: one layer, after the last node group has closed
  const layers = layersOf(svg);
  expect(layers).toHaveLength(1);
  const nodes = nodeGroups(svg);
  expect(nodes.length).toBeGreaterThan(0);
  const last = nodes[nodes.length - 1]!;
  const lastEnd = last.index + last.html.length;
  const layer = layers[0]!;
  expect(layer.index).toBeGreaterThanOrEqual(lastEnd);
  for (const l of labels) expect(l.index, `${l.end} ${l.text}`).toBeGreaterThan(last.index);

  // every end label is inside the layer and the layer holds nothing else
  expect(groupsWith(layer.html.slice(1), 'end-label')).toHaveLength(labels.length);
  for (const l of labels) {
    expect(l.index).toBeGreaterThan(layer.index);
    expect(l.index + l.html.length).toBeLessThanOrEqual(layer.index + layer.html.length);
  }
  const rest = layer.html
    .replace(/<g\b[^>]*\bclass="end-label"[^>]*>[\s\S]*?<\/text><\/g>/g, '')
    .replace(/^<g\b[^>]*>/, '')
    .replace(/<\/g>$/, '');
  expect(rest, 'the layer holds only end-label groups').toBe('');

  // P2: no end label inside an edge group
  for (const g of edgeGroups(svg)) expect(g.html).not.toContain('end-label');

  // P2: the kept element and attributes
  for (const l of labels) {
    expect(l.html).toMatch(/<g\b[^>]*\bdata-end="(head|tail)"/);
    expect(l.html).toContain('dy="0.35em"');
    expect(l.html).toContain('text-anchor="middle"');
    expect(l.html).toContain('paint-order="stroke"');
    expect(l.html).toContain('stroke-width="3"');
    expect(Number.isFinite(l.x) && Number.isFinite(l.y)).toBe(true);
  }
}

describe.each(MAIN)('T1: end labels are one layer after the nodes (%s)', (name) => {
  it.each(MATRIX)(
    '$engine $rankdir (classic, light)',
    async ({ engine, rankdir }) => {
      const { svg, g } = await drawFixture(name, engine, rankdir);
      expectLayerAfterNodes(svg, g);
    },
    120_000,
  );
});

describe('T1: the other styles and themes keep the order', () => {
  it.each([
    { name: 'hub', style: 'classic', theme: 'dark' },
    { name: 'sheet', style: 'classic', theme: 'dark' },
    { name: 'hub', style: 'line', theme: 'light' },
    { name: 'sheet', style: 'line', theme: 'dark' },
  ] as const)(
    '$name elk $style $theme',
    async ({ name, style, theme }) => {
      const { svg, g } = await drawFixture(name, 'elk', 'TB', style, theme);
      expectLayerAfterNodes(svg, g);
    },
    120_000,
  );

  it('a mono style writes font-family on the label text, a sans style does not', async () => {
    const classic = await drawFixture('hub', 'elk', 'TB', 'classic');
    const line = await drawFixture('hub', 'elk', 'TB', 'line');
    for (const l of labelsOf(classic.svg)) expect(l.mono).toBe(false);
    // mono is "node family is mono": either every label has a font-family or none, never a mix
    expect(new Set(labelsOf(line.svg).map((l) => l.mono)).size).toBe(1);
  }, 120_000);
});

describe.each(ENGINES)('T1: framed and mid-labelled pictures (%s)', (engine) => {
  it('a titled picture with notes carries the layer inside the frame body', async () => {
    const g = hub();
    g.draw = {
      title: 'Hub and spokes',
      takeaway: 'Every table points at the hub.',
      notes: [{ text: 'Numbers are cardinalities.' }],
    };
    const d = await draw(g, engine);
    expectLayerAfterNodes(d.svg, g);
    const bodyOpen = d.svg.search(/<svg\b[^>]*\bclass="frame-body"/);
    expect(bodyOpen).toBeGreaterThan(-1);
    const bodyClose = d.svg.indexOf('</svg>', bodyOpen);
    const layer = layersOf(d.svg)[0]!;
    expect(layer.index).toBeGreaterThan(bodyOpen);
    expect(layer.index + layer.html.length).toBeLessThan(bodyClose);
    expect(viewportOf(d.svg).width).toBeGreaterThan(0);
  }, 120_000);

  it('mid-edge labels and step marks stay in their edge groups; end labels leave them', async () => {
    const g = both(true);
    g.edges[0].draw.step = 1;
    const d = await draw(g, engine);
    expectLayerAfterNodes(d.svg, g);
    const groups = edgeGroups(d.svg);
    expect(groups.some((e) => /link 0/.test(e.html))).toBe(true);
    expect(groups.some((e) => e.html.includes('draw_step'))).toBe(true);
  }, 120_000);
});

describe.each(ENGINES)('T2: no end label drawn, no layer written (%s)', (engine) => {
  const none = (g: any) => {
    const d = draw(g, engine);
    return d;
  };
  it('ends without endLabels write no end-label-layer and no end-label', async () => {
    const d = await none(linked({}));
    expect(d.svg).not.toContain('end-label-layer');
    expect(d.svg).not.toContain('end-label');
    expect(d.svg).not.toContain('data-crowded');
  }, 120_000);

  it('endLabels: {} writes no layer', async () => {
    const g = linked({});
    g.edges[0].draw = { head: 'crow-one', tail: 'crow-zero-many', endLabels: {} };
    const d = await none(g);
    expect(d.svg).not.toContain('end-label-layer');
    expect(d.svg).not.toContain('end-label');
  }, 120_000);

  it('a graph without any draw block writes no layer', async () => {
    const d = await none({
      version: 1,
      directed: true,
      nodes: [{ id: 'a', label: 'A', kind: 'file' }],
      edges: [],
      groups: [],
      meta: {},
    });
    expect(d.svg).not.toContain('end-label-layer');
  }, 120_000);

  it('labels that clean to nothing draw nothing, so they write no layer either', async () => {
    const zero = String.fromCodePoint(0x200b);
    const d = await none(linked({ head: zero.repeat(3), tail: String.fromCodePoint(0x7) }));
    expect(d.svg).not.toContain('end-label');
  }, 120_000);

  it('adding one label to a layer-free picture adds exactly one layer', async () => {
    const d = await none(linked({ head: '1' }));
    expect(layersOf(d.svg)).toHaveLength(1);
    expect(labelsOf(d.svg)).toHaveLength(1);
  }, 120_000);

  it('a parallel-edge picture with labels on some edges only: layer holds just those', async () => {
    const g = parallel(4);
    g.edges[1].draw.endLabels = {};
    g.edges[3].draw.endLabels = { tail: 'x' };
    const d = await none(g);
    expect(labelsOf(d.svg).map((l) => [l.end, l.text])).toEqual(expectedEnds(g));
    expect(layersOf(d.svg)).toHaveLength(1);
  }, 120_000);
});
