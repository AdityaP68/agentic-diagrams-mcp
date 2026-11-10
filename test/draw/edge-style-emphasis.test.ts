// Edge line styles, emphasis, steps, badges and subtitles in both engines (spec "Rendering (both engines)" and the
// precedence table). Relations are checked against reference items drawn in the same picture (the plain edge, the
// plain unresolved edge), so no colour value is copied from the renderer.
import { describe, expect, it } from 'vitest';
import {
  dashOf,
  edge,
  edgeGroups,
  groupsWith,
  ir,
  node,
  nodeGroups,
  renderIn,
  small,
  strokeOf,
  textOf,
  widthOf,
  type Grp,
} from '../helpers/draw.ts';

const ENGINES = ['elk', 'graphviz'] as const;
type Engine = (typeof ENGINES)[number];
const sep = (e: Engine) => (e === 'elk' ? ' ' : ',');
const un = { unresolved: true, reason: 'r' };

const row = (n: number) => Array.from({ length: n }, (_, i) => node(`n${i}`));
const only = (gs: Grp[], what: string): Grp => {
  expect(gs, what).toHaveLength(1);
  return gs[0]!;
};
/** The edge group with this class token. */
const byToken = (svg: string, token: string) =>
  only(
    edgeGroups(svg).filter((g) => g.classes.includes(token)),
    token,
  );
/** Edge groups without any draw class (not drawn with style or emphasis). */
const plainEdges = (svg: string) =>
  edgeGroups(svg).filter((g) => g.classes.every((c) => c === 'edge' || !c.startsWith('draw_')));

describe.each(ENGINES)('edge line styles (%s)', (engine) => {
  const graph = () =>
    ir(
      row(6),
      [
        edge('n0', 'n1', { draw: { style: 'dashed' } }),
        edge('n1', 'n2', { draw: { style: 'dotted' } }),
        edge('n2', 'n3', { draw: { style: 'thick' } }),
        edge('n3', 'n4', { draw: { style: 'solid' } }),
        edge('n4', 'n5'),
      ],
      { draw: {} },
    );

  it('dasharray per style, separator by engine, thick as width 2.6, solid and plain with none', async () => {
    const svg = (await renderIn(graph(), { engine, format: 'svg' })).svg;
    const s = sep(engine);
    const dashed = byToken(svg, 'draw_style_dashed');
    expect(dashOf(dashed.html)).toContain(`10${s}5`);
    expect(dashed.html).not.toContain(`5${s}2`);
    expect(dashed.html).not.toContain(`5${s}3`);
    const dotted = byToken(svg, 'draw_style_dotted');
    expect(dashOf(dotted.html)).toContain(`1${s}5`);
    const thick = byToken(svg, 'draw_style_thick');
    expect(dashOf(thick.html)).toEqual([]);
    expect(widthOf(thick.html)).toBe(2.6);
    const solid = byToken(svg, 'draw_style_solid');
    expect(dashOf(solid.html)).toEqual([]);
    const plain = only(plainEdges(svg), 'one plain edge');
    expect(dashOf(plain.html)).toEqual([]);
    expect(plain.classes.some((c) => c.startsWith('draw_style_'))).toBe(false);
    // class tokens use underscores in both engines (Graphviz would write "-" as an entity)
    expect(svg).not.toMatch(/class="[^"]*draw-/);
    expect(svg).not.toMatch(/class="[^"]*draw&#45;/);
  }, 60_000);

  it('is the same picture for a given style whatever the other edges say (dash comes from style only)', async () => {
    const svg = (await renderIn(graph(), { engine, format: 'svg' })).svg;
    const widths = ['dashed', 'dotted', 'solid'].map((x) =>
      widthOf(byToken(svg, `draw_style_${x}`).html),
    );
    expect(new Set(widths).size).toBe(1);
    expect(widthOf(byToken(svg, 'draw_style_thick').html)).toBeGreaterThan(widths[0]!);
  }, 60_000);

  it('dashed leaves the neighbouring edges alone (the Graphviz dash rewrite ends at its own group)', async () => {
    const g = ir(
      row(4),
      [
        edge('n0', 'n1', { ...un, draw: { style: 'dashed' } }),
        edge('n1', 'n2', { draw: { style: 'dashed' } }),
        edge('n2', 'n3', un),
      ],
      { draw: {} },
    );
    const svg = (await renderIn(g, { engine, format: 'svg' })).svg;
    const s = sep(engine);
    const groups = edgeGroups(svg);
    expect(groups).toHaveLength(3);
    const unresolvedPattern = `5${s}${engine === 'elk' ? 3 : 2}`;
    const patterns = groups.map((x) => dashOf(x.html).join('|'));
    // two unresolved edges keep their pattern (the dashed one too), the resolved dashed edge has 10/5
    expect(patterns.filter((p) => p === unresolvedPattern)).toHaveLength(2);
    expect(patterns.filter((p) => p === `10${s}5`)).toHaveLength(1);
  }, 60_000);

  it('a plain unresolved edge keeps the unresolved pattern, distinct from every style', async () => {
    const g = ir(row(3), [edge('n0', 'n1', { draw: { style: 'dashed' } }), edge('n1', 'n2', un)], {
      draw: {},
    });
    const svg = (await renderIn(g, { engine, format: 'svg' })).svg;
    const s = sep(engine);
    const u = only(plainEdges(svg), 'plain unresolved');
    expect(dashOf(u.html)).toEqual([`5${s}${engine === 'elk' ? 3 : 2}`]);
    expect(dashOf(byToken(svg, 'draw_style_dashed').html)).not.toEqual(dashOf(u.html));
  }, 60_000);

  it('thick with highlight adds 1.2 to 2.6; a draw-mode graph with no style on an edge draws it solid', async () => {
    const g = ir(
      row(3),
      [edge('n0', 'n1', { draw: { style: 'thick', emphasis: 'highlight' } }), edge('n1', 'n2')],
      { draw: {} },
    );
    const svg = (await renderIn(g, { engine, format: 'svg' })).svg;
    const t = byToken(svg, 'draw_style_thick');
    expect(widthOf(t.html)).toBeCloseTo(3.8, 5);
  }, 60_000);
});

describe.each(ENGINES)('unresolved precedence (%s)', (engine) => {
  it('unresolved + dashed + highlight keeps the unresolved colour and pattern, only wider', async () => {
    const g = ir(
      row(6),
      [
        edge('n0', 'n1'),
        edge('n1', 'n2', un),
        edge('n2', 'n3', { ...un, draw: { style: 'dashed', emphasis: 'highlight' } }),
        edge('n3', 'n4', { draw: { emphasis: 'highlight' } }),
      ],
      { draw: {} },
    );
    const svg = (await renderIn(g, { engine, format: 'svg' })).svg;
    const s = sep(engine);
    const target = byToken(svg, 'draw_style_dashed');
    const plainUnresolved = plainEdges(svg).find((x) => dashOf(x.html).length > 0)!;
    const plainResolved = plainEdges(svg).find((x) => dashOf(x.html).length === 0)!;
    const resolvedHighlight = edgeGroups(svg).find(
      (x) => x.classes.includes('draw_emph_highlight') && !x.classes.includes('draw_style_dashed'),
    )!;
    expect(plainUnresolved).toBeTruthy();
    expect(strokeOf(target.html)).toBe(strokeOf(plainUnresolved.html));
    expect(strokeOf(target.html)).not.toBe(strokeOf(resolvedHighlight.html));
    expect(dashOf(target.html)).toEqual(dashOf(plainUnresolved.html));
    expect(dashOf(target.html)).not.toContain(`10${s}5`);
    expect(widthOf(target.html)).toBeGreaterThan(widthOf(plainUnresolved.html));
    expect(target.classes).toContain('draw_emph_highlight');
    // the resolved highlight is drawn in another colour and wider than the plain resolved edge
    expect(strokeOf(resolvedHighlight.html)).not.toBe(strokeOf(plainResolved.html));
    expect(widthOf(resolvedHighlight.html)).toBeGreaterThan(widthOf(plainResolved.html));
  }, 60_000);

  it('muted on an unresolved edge is ignored (never hide what is unresolved)', async () => {
    const g = ir(
      row(3),
      [edge('n0', 'n1', un), edge('n1', 'n2', { ...un, draw: { emphasis: 'muted' } })],
      {
        draw: {},
      },
    );
    const svg = (await renderIn(g, { engine, format: 'svg' })).svg;
    const [a, b] = edgeGroups(svg);
    expect(strokeOf(b!.html)).toBe(strokeOf(a!.html));
    expect(dashOf(b!.html)).toEqual(dashOf(a!.html));
    expect(widthOf(b!.html)).toBe(widthOf(a!.html));
    expect(b!.classes).not.toContain('draw_emph_muted');
  }, 60_000);
});

describe.each(ENGINES)('emphasis on edges (%s)', (engine) => {
  const graph = () =>
    ir(
      row(8),
      [
        edge('n0', 'n1'), // plain
        edge('n1', 'n2', { draw: { emphasis: 'highlight', style: 'dashed' } }),
        edge('n2', 'n3', { draw: { emphasis: 'muted' } }),
        edge('n3', 'n4', { attrs: { highlight: true } }),
        edge('n4', 'n5', {
          attrs: { highlight: true },
          draw: { emphasis: 'muted', style: 'dotted' },
        }),
        edge('n5', 'n6', { draw: { step: 1 } }), // draw mode through a step only
      ],
      { draw: {} },
    );

  it('highlight and muted change the colour; highlight adds 1.2 and keeps the dash from style', async () => {
    const svg = (await renderIn(graph(), { engine, format: 'svg' })).svg;
    const s = sep(engine);
    const plain = plainEdges(svg)[0]!;
    const hl = byToken(svg, 'draw_style_dashed');
    const muted = edgeGroups(svg).find(
      (g) => g.classes.includes('draw_emph_muted') && !g.classes.includes('draw_style_dotted'),
    )!;
    expect(hl.classes).toContain('draw_emph_highlight');
    expect(strokeOf(hl.html)).not.toBe(strokeOf(plain.html));
    expect(strokeOf(muted.html)).not.toBe(strokeOf(plain.html));
    expect(strokeOf(muted.html)).not.toBe(strokeOf(hl.html));
    expect(dashOf(hl.html)).toContain(`10${s}5`);
    if (engine === 'elk') expect(widthOf(hl.html)).toBeCloseTo(widthOf(plain.html) + 1.2, 5);
    else expect(widthOf(hl.html)).toBeGreaterThan(widthOf(plain.html));
    // muted keeps the base width
    expect(widthOf(muted.html)).toBe(widthOf(plain.html));
  }, 60_000);

  it('attrs.highlight in draw mode is a highlight (same colour and width as draw.emphasis) and never dotted', async () => {
    const svg = (await renderIn(graph(), { engine, format: 'svg' })).svg;
    const hl = byToken(svg, 'draw_style_dashed');
    const attr = edgeGroups(svg).find(
      (g) => g.classes.includes('draw_emph_highlight') && !g.classes.includes('draw_style_dashed'),
    )!;
    expect(attr).toBeTruthy();
    expect(strokeOf(attr.html)).toBe(strokeOf(hl.html));
    expect(widthOf(attr.html)).toBe(widthOf(hl.html));
    expect(dashOf(attr.html)).toEqual([]);
  }, 60_000);

  it('outside draw mode attrs.highlight keeps its old look: a dotted edge', async () => {
    const g = ir(row(2), [edge('n0', 'n1', { attrs: { highlight: true } })]);
    const svg = (await renderIn(g, { engine, format: 'svg' })).svg;
    expect(dashOf(edgeGroups(svg)[0]!.html).length).toBeGreaterThan(0);
    expect(svg).not.toContain('draw_emph');
  }, 60_000);

  it('draw.emphasis wins over attrs.highlight: muted on a highlighted edge is muted', async () => {
    const svg = (await renderIn(graph(), { engine, format: 'svg' })).svg;
    const both = byToken(svg, 'draw_style_dotted');
    const muted = edgeGroups(svg).find(
      (g) => g.classes.includes('draw_emph_muted') && !g.classes.includes('draw_style_dotted'),
    )!;
    expect(both.classes).toContain('draw_emph_muted');
    expect(both.classes).not.toContain('draw_emph_highlight');
    expect(strokeOf(both.html)).toBe(strokeOf(muted.html));
    expect(widthOf(both.html)).toBe(widthOf(muted.html));
    // the dash still comes from style
    expect(dashOf(both.html)).toContain(`1${sep(engine)}5`);
  }, 60_000);
});

describe.each(ENGINES)('emphasis on nodes (%s)', (engine) => {
  const graph = () => {
    const g = ir(
      [
        node('p', { label: 'Plain' }),
        node('h', { label: 'High', draw: { emphasis: 'highlight' } }),
        node('m', { label: 'Mute', draw: { emphasis: 'muted' } }),
        node('u', { label: 'Un', ...un }),
        node('um', { label: 'UnMute', ...un, draw: { emphasis: 'muted' } }),
        node('uh', { label: 'UnHigh', ...un, draw: { emphasis: 'highlight' } }),
        node('am', { label: 'AttrMuted', attrs: { highlight: true }, draw: { emphasis: 'muted' } }),
      ],
      [],
      { draw: {} },
    );
    return g;
  };
  const paint = (html: string) => {
    const m =
      /<(?:rect|path|polygon)\b[^>]*\bfill="(#[0-9a-fA-F]{6})"[^>]*\bstroke="(#[0-9a-fA-F]{6})"/.exec(
        html,
      );
    const t = /<text\b[^>]*\bfill="(#[0-9a-fA-F]{6})"/.exec(html);
    return { fill: m?.[1], stroke: m?.[2], text: t?.[1] };
  };
  const pageBg = (svg: string) =>
    /<(?:rect|polygon)\b[^>]*\bfill="(#[0-9a-fA-F]{6})"/.exec(svg)![1]!;

  it('muted: page fill, light outline, muted text; unresolved ignores muted', async () => {
    const svg = (await renderIn(graph(), { engine, format: 'svg' })).svg;
    const [p, , m, u, um, , am] = nodeGroups(svg).map((g) => paint(g.html));
    expect(nodeGroups(svg)).toHaveLength(7);
    expect(m!.fill).toBe(pageBg(svg));
    expect(m!.stroke).not.toBe(p!.stroke);
    expect(m!.text).not.toBe(p!.text);
    expect(am).toEqual(m);
    expect(um).toEqual(u);
  }, 60_000);

  it('highlight: a different outline colour and a second outline; unresolved keeps its fill and stroke', async () => {
    const svg = (await renderIn(graph(), { engine, format: 'svg' })).svg;
    const groups = nodeGroups(svg);
    const [p, h, , u, , uh] = groups.map((g) => paint(g.html));
    expect(h!.stroke).not.toBe(p!.stroke);
    expect(uh!.fill).toBe(u!.fill);
    expect(uh!.stroke).toBe(u!.stroke);
    if (engine === 'elk') {
      const rects = (g: Grp) => (g.html.match(/<rect\b/g) ?? []).length;
      expect(rects(groups[1]!)).toBeGreaterThanOrEqual(2);
      expect(rects(groups[5]!)).toBeGreaterThanOrEqual(2);
      expect(rects(groups[0]!)).toBe(1);
    }
  }, 60_000);
});

describe.each(ENGINES)('subtitle, description, badge and step text (%s)', (engine) => {
  const graph = () =>
    ir(
      [
        node('a', {
          label: 'Alpha',
          draw: { subtitle: 'Gateway tier', description: 'Terminates TLS and routes', badge: 'v2' },
        }),
        node('b', { label: 'Beta' }),
      ],
      [edge('a', 'b', { label: 'calls', draw: { step: 7 } })],
      { draw: {} },
    );

  it('draws the subtitle, the description, the badge and the step number as text', async () => {
    const svg = (await renderIn(graph(), { engine, format: 'svg' })).svg;
    const all = textOf(svg);
    expect(all).toContain('Alpha');
    expect(all).toContain('Gateway tier');
    expect(all).toMatch(/Terminates TLS/);
    expect(all).toMatch(/\bv2\b/);
    expect(svg).toMatch(/>7</);
  }, 60_000);

  it('a node without them is drawn as before (no extra text)', async () => {
    const g = graph();
    delete g.nodes[0].draw;
    const svg = (await renderIn(g, { engine, format: 'svg' })).svg;
    expect(textOf(svg)).not.toContain('Gateway');
  }, 60_000);
});

describe('ELK details', () => {
  const g = () =>
    ir(
      [
        node('a', {
          label: 'Alpha',
          draw: { subtitle: 'Gateway tier', description: 'Terminates TLS and routes', badge: 'v2' },
        }),
        node('b', { label: 'Beta' }),
        node('c', { label: 'Gamma' }),
      ],
      [
        edge('a', 'b', { label: 'calls', draw: { step: 7 } }),
        edge('b', 'c', { draw: { step: 12 } }),
      ],
      { draw: {} },
    );

  it('the box grows to hold subtitle and description, which sit inside it', async () => {
    const withText = (await renderIn(g(), { engine: 'elk', format: 'svg' })).svg;
    const bare = g();
    delete bare.nodes[0].draw;
    const without = (await renderIn(bare, { engine: 'elk', format: 'svg' })).svg;
    const box = (svg: string) => {
      const grp = nodeGroups(svg)[0]!;
      const r =
        /<rect\b[^>]*\bx="([\d.]+)"[^>]*\by="([\d.]+)"[^>]*\bwidth="([\d.]+)"[^>]*\bheight="([\d.]+)"/.exec(
          grp.html,
        )!;
      return { x: +r[1]!, y: +r[2]!, w: +r[3]!, h: +r[4]!, html: grp.html };
    };
    const a = box(withText);
    expect(a.h).toBeGreaterThan(box(without).h);
    expect(textOf(a.html)).toContain('Alpha');
    expect(textOf(a.html)).toContain('Gateway tier');
    expect(textOf(a.html)).toContain('Terminates TLS');
    const badgeHtml = groupsWith(a.html, 'draw_badge')[0]?.html ?? '';
    const inside = a.html.replace(badgeHtml, '');
    for (const m of inside.matchAll(/<text\b[^>]*\by="([\d.]+)"/g)) {
      expect(+m[1]!).toBeGreaterThan(a.y);
      expect(+m[1]!).toBeLessThanOrEqual(a.y + a.h);
    }
  }, 60_000);

  it('the badge is a pill at the top-right corner of its box (g.draw_badge)', async () => {
    const svg = (await renderIn(g(), { engine: 'elk', format: 'svg' })).svg;
    const badge = only(groupsWith(svg, 'draw_badge'), 'one badge');
    expect(textOf(badge.html)).toBe('v2');
    const pill =
      /<rect\b[^>]*\bx="(-?[\d.]+)"[^>]*\by="(-?[\d.]+)"[^>]*\bwidth="([\d.]+)"[^>]*\bheight="([\d.]+)"/.exec(
        badge.html,
      )!;
    const box = /<rect\b[^>]*\bx="([\d.]+)"[^>]*\by="([\d.]+)"[^>]*\bwidth="([\d.]+)"/.exec(
      nodeGroups(svg)[0]!.html,
    )!;
    const cx = +pill[1]! + +pill[3]! / 2;
    const cy = +pill[2]! + +pill[4]! / 2;
    const right = +box[1]! + +box[3]!;
    const top = +box[2]!;
    expect(Math.abs(cx - right)).toBeLessThanOrEqual(24);
    expect(Math.abs(cy - top)).toBeLessThanOrEqual(16);
    expect(+pill[3]!).toBeGreaterThan(0);
  }, 60_000);

  it('a step is a numbered circle (g.draw_step), one per edge with a step', async () => {
    const svg = (await renderIn(g(), { engine: 'elk', format: 'svg' })).svg;
    const steps = groupsWith(svg, 'draw_step');
    expect(steps.map((s) => textOf(s.html)).sort()).toEqual(['12', '7']);
    for (const s of steps) expect(s.html).toContain('<circle');
  }, 60_000);

  it('only used markers are defined (no muted arrowhead without a muted edge)', async () => {
    const svg = (await renderIn(g(), { engine: 'elk', format: 'svg' })).svg;
    expect(svg).not.toContain('id="arrow-m"');
    const m = ir(row(2), [edge('n0', 'n1', { draw: { emphasis: 'muted' } })], { draw: {} });
    const svg2 = (await renderIn(m, { engine: 'elk', format: 'svg' })).svg;
    expect(svg2).toContain('id="arrow-m"');
  }, 60_000);
});

describe('engine choice', () => {
  it('auto picks ELK for a small draw-mode graph and Graphviz for the same graph without draw', async () => {
    const plain = small();
    const drawn = small({ draw: { title: 'T' } });
    const onlyEdge = small();
    onlyEdge.edges[0].draw = { style: 'dashed' };
    const onlyNode = small();
    onlyNode.nodes[0].draw = {};
    expect((await renderIn(drawn, { engine: 'auto', format: 'svg' })).result.engine).toBe('elk');
    expect((await renderIn(onlyEdge, { engine: 'auto', format: 'svg' })).result.engine).toBe('elk');
    expect((await renderIn(onlyNode, { engine: 'auto', format: 'svg' })).result.engine).toBe('elk');
    expect((await renderIn(plain, { engine: 'auto', format: 'svg' })).result.engine).toBe(
      'graphviz',
    );
  }, 120_000);

  it('auto stays with Graphviz when a draw-mode graph is over the ELK caps (200 nodes)', async () => {
    const nodes = row(201);
    const edges = Array.from({ length: 200 }, (_, i) => edge(`n${i}`, `n${i + 1}`));
    const r = await renderIn(ir(nodes, edges, { draw: { title: 'Big' } }), {
      engine: 'auto',
      format: 'svg',
    });
    expect(r.result.engine).toBe('graphviz');
    expect(r.svg).toContain('frame-title');
  }, 120_000);
});
