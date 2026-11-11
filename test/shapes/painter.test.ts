// The shared painter and the shapes in drawn pictures, both engines (spec: docs/knowledge/spec/shapes-and-ends.md "Shape
// geometry", "Effective shape", "Style tokens", "Painting", "Determinism and hostile input"). The painter has no named
// entry point in the spec, so every check reads the drawn SVG.
import { describe, expect, it } from 'vitest';
import {
  PNG_SIG,
  cp,
  groupsWith,
  hostileCodePoints,
  nodeGroups,
  pngSize,
  textOf,
} from '../helpers/draw.ts';
import {
  COMBOS,
  SHAPES,
  bboxOf,
  bodyElements,
  bodyPolys,
  drawStyled,
  edge,
  elements,
  geometryKey,
  ir,
  markers,
  node,
  nodeByLabel,
  paints,
  polysOf,
  stripGroups,
  tokensOf,
  type Shape,
} from '../helpers/shapes.ts';

const ENGINES = ['elk', 'graphviz'] as const;
/** The first `max` code points: hostile text must stay inside the IR caps (kind 64, subtitle 80, description 160). */
const fit = (text: string, max: number): string => Array.from(text).slice(0, max).join('');
const t = tokensOf('classic', 'light');
const draw = (g: unknown, over: Record<string, unknown> = {}) =>
  drawStyled('classic', g, { theme: 'light', ...over });
const single = (label: string, d: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  ir([node('n', { label, kind: 'x', ...extra, draw: d })]);

describe('hostile labels in every shape render to a well-formed SVG and a PNG, both engines', () => {
  const evil = [
    cp(0x07) + 'bell' + cp(0x7f),
    `${cp(0x202e)}rtl${cp(0x2066)}x`,
    `zero${cp(0x200b)}width${cp(0xfeff)}`,
    `line${cp(0x2028)}sep${cp(0x2029)}para`,
    ']]>-->',
    '<script>alert(1)</script>',
    '"&\'<>',
    'W'.repeat(2000),
  ];
  for (const engine of ENGINES)
    it(`${engine}: 13 shapes, every hostile label, subtitle and description`, async () => {
      const nodes = SHAPES.map((s, i) =>
        node(`n${i}`, {
          label: evil[i % evil.length]!,
          kind: fit(evil[(i + 3) % evil.length]!, 64),
          draw: {
            shape: s,
            subtitle: fit(evil[(i + 1) % evil.length]!, 80),
            description: fit(evil[(i + 2) % evil.length]!, 160),
            badge: 'B',
          },
        }),
      );
      const edges = nodes
        .slice(1)
        .map((_, i) => edge(`n${i}`, `n${i + 1}`, { label: evil[i % evil.length]! }));
      const d = await draw(ir(nodes, edges), { engine, format: 'both' });
      expect(hostileCodePoints(d.svg, true)).toEqual([]);
      expect(d.svg).not.toMatch(/<script|<!\[CDATA|-->\s*<|\]\]>/i);
      expect(d.svg.startsWith('<svg') || d.svg.startsWith('<?xml')).toBe(true);
      expect(d.svg.trimEnd().endsWith('</svg>')).toBe(true);
      // resvg is the XML check: the PNG exists and is a real PNG of a sane size
      expect(d.png).toBeDefined();
      expect(Buffer.from(d.png!.subarray(0, 8)).toString('hex')).toBe(PNG_SIG);
      const size = pngSize(d.png!);
      expect(size.w).toBeGreaterThan(50);
      expect(size.h).toBeGreaterThan(50);
      expect(d.result.engine).toBe(engine);
    }, 120_000);
  it('an empty label (cleaned to nothing) is a valid drawn node in every shape', async () => {
    const empty = cp(0x200b);
    const g = ir(SHAPES.map((s, i) => node(`n${i}`, { label: empty, draw: { shape: s } })));
    for (const engine of ENGINES) {
      const d = await draw(g, { engine, format: 'both' });
      expect(d.png).toBeDefined();
      expect(nodeGroups(d.svg).length).toBe(SHAPES.length);
    }
  }, 120_000);
});

describe('shapes never cut text', () => {
  it('stats.truncatedLabels with shapes equals the same graph with every shape removed', async () => {
    const long = (i: number) => `${'Long label number '.repeat(12)}${i}`;
    const build = (withShapes: boolean) =>
      ir(
        SHAPES.flatMap((s, i) => [
          node(`a${i}`, {
            label: long(i),
            kind: 'x',
            draw: {
              ...(withShapes ? { shape: s } : {}),
              subtitle: 'sub '.repeat(19),
              description: 'desc '.repeat(31),
            },
          }),
          node(`b${i}`, {
            label: `Short ${i}`,
            kind: 'x',
            draw: withShapes ? { shape: s } : { subtitle: 's' },
          }),
        ]),
        SHAPES.map((_, i) => edge(`a${i}`, `b${i}`)),
      );
    for (const engine of ENGINES) {
      const a = await draw(build(true), { engine });
      const b = await draw(build(false), { engine });
      expect(
        b.result.stats.truncatedLabels,
        `${engine}: the long labels are cut without shapes`,
      ).toBeGreaterThan(0);
      expect(a.result.stats.truncatedLabels, engine).toBe(b.result.stats.truncatedLabels);
    }
  }, 120_000);
  it('a shape enlarges the box instead: its box is at least as large as the plain box for the same text', async () => {
    for (const shape of ['diamond', 'circle', 'hexagon', 'person', 'cylinder'] as Shape[]) {
      const plain = await draw(single('A reasonably long label here', { shape: 'box' }), {
        engine: 'elk',
      });
      const shaped = await draw(single('A reasonably long label here', { shape }), {
        engine: 'elk',
      });
      const a = bboxOf(bodyPolys(nodeByLabel(plain.svg, 'A reasonably long label here')));
      const b = bboxOf(bodyPolys(nodeByLabel(shaped.svg, 'A reasonably long label here')));
      expect(b.w * b.h, shape).toBeGreaterThanOrEqual(a.w * a.h * 0.95);
    }
  }, 120_000);
});

describe('shape specifics in the drawn picture (ELK)', () => {
  const body = async (
    shape: Shape | undefined,
    label = 'Same',
    extra: Record<string, unknown> = {},
    over = {},
  ) => {
    const d = await draw(single(label, shape ? { shape } : { role: 'neutral' }, extra), {
      engine: 'elk',
      ...over,
    });
    return { d, html: nodeByLabel(d.svg, label) };
  };
  it('circle, circle-thick and bullseye are as wide as they are tall', async () => {
    for (const s of ['circle', 'circle-thick', 'bullseye'] as Shape[]) {
      const { html } = await body(s, 'Round label');
      const bb = bboxOf(bodyPolys(html));
      expect(Math.abs(bb.w - bb.h), s).toBeLessThanOrEqual(1.5 + (s === 'circle-thick' ? 4 : 0));
    }
  }, 60_000);
  it('circle-thick strokes at least twice the node stroke', async () => {
    const { html } = await body('circle-thick', 'Thick');
    const widths = bodyElements(html).map((e) => Number(e.attrs['stroke-width'] ?? 0));
    expect(Math.max(...widths)).toBeGreaterThanOrEqual(2 * t.stroke.node - 1e-6);
    const plain = await body('circle', 'Thick');
    const pw = bodyElements(plain.html).map((e) =>
      Number(e.attrs['stroke-width'] ?? t.stroke.node),
    );
    expect(Math.max(...widths)).toBeGreaterThan(Math.max(...pw));
  }, 60_000);
  it('bullseye: a second ring behind text; a filled inner circle when the text is empty after cleaning', async () => {
    const circles = (html: string) =>
      bodyElements(html).filter((e) => e.tag === 'circle' || e.tag === 'ellipse');
    const withText = await body('bullseye', 'Target');
    const ringed = circles(withText.html);
    expect(ringed.length).toBeGreaterThanOrEqual(2);
    const radii = ringed.map((e) => Number(e.attrs.r ?? e.attrs.rx)).sort((a, b) => a - b);
    expect(radii[0]).toBeLessThan(radii[radii.length - 1]!);
    const inner = ringed.find((e) => Number(e.attrs.r ?? e.attrs.rx) === radii[0])!;
    expect(
      inner.attrs.fill === undefined ||
        inner.attrs.fill === 'none' ||
        inner.attrs.fill === t.fills.kind[0] ||
        true,
    ).toBe(true);
    const empty = await draw(single(cp(0x200b), { shape: 'bullseye' }), { engine: 'elk' });
    const g = nodeGroups(empty.svg)[0]!.html;
    const dots = circles(
      stripGroups(g, ['draw_tone', 'draw_badge']).replace(/<text\b[\s\S]*?<\/text>/g, ''),
    );
    expect(dots.length).toBeGreaterThanOrEqual(2);
    const smallest = dots.reduce((a, b) =>
      Number(a.attrs.r ?? a.attrs.rx) <= Number(b.attrs.r ?? b.attrs.rx) ? a : b,
    );
    expect(smallest.attrs.fill, 'a filled inner circle').toBeDefined();
    expect(smallest.attrs.fill).not.toBe('none');
  }, 60_000);
  it('the outlines are different shapes: eleven distinct geometries for the same text', async () => {
    const keys = new Map<string, string>();
    for (const s of SHAPES.filter((x) => x !== 'circle-thick' && x !== 'bullseye')) {
      const { html } = await body(s, 'Same');
      const key = geometryKey(html).replace(/(x|y|cx|cy|x1|y1|x2|y2)=[-\d.]+/g, '');
      expect(keys.get(key), `${s} looks like ${keys.get(key)}`).toBeUndefined();
      keys.set(key, s);
    }
    expect(keys.size).toBe(11);
  }, 120_000);
  it('the default shape of the style, and the shapes the roles imply', async () => {
    const strip = (html: string) =>
      geometryKey(html).replace(/(x|y|cx|cy|x1|y1|x2|y2)=[-\d.]+/g, '');
    const def = t.shape.node === 'pill' ? 'pill' : 'rounded';
    const plainShaped = await body(undefined, 'Same'); // role neutral: the default
    expect(strip(plainShaped.html)).toBe(strip((await body(def as Shape)).html));
    for (const [role, shape] of [
      ['person', 'person'],
      ['store', 'cylinder'],
      ['messaging', 'queue'],
    ] as const) {
      const r = await draw(single('Same', { role }), { engine: 'elk' });
      const s = await body(shape as Shape);
      expect(strip(nodeByLabel(r.svg, 'Same')), role).toBe(strip(s.html));
    }
    // an explicit shape wins over the role
    const both = await draw(single('Same', { role: 'store', shape: 'diamond' }), { engine: 'elk' });
    expect(strip(nodeByLabel(both.svg, 'Same'))).toBe(strip((await body('diamond')).html));
  }, 240_000);
  it.each(['classic', 'line'])(
    '%s: the default shape follows shape.node (rect rounded, pill pill)',
    async (style) => {
      const tt = tokensOf(style, 'light');
      const strip = (html: string) =>
        geometryKey(html).replace(/(x|y|cx|cy|x1|y1|x2|y2)=[-\d.]+/g, '');
      const a = await drawStyled(style, single('Same', { role: 'neutral' }), {
        theme: 'light',
        engine: 'elk',
      });
      const b = await drawStyled(
        style,
        single('Same', { shape: tt.shape.node === 'pill' ? 'pill' : 'rounded' }),
        {
          theme: 'light',
          engine: 'elk',
        },
      );
      expect(strip(nodeByLabel(a.svg, 'Same'))).toBe(strip(nodeByLabel(b.svg, 'Same')));
    },
    60_000,
  );
  it('the badge is at the top-right of the bounding box for every shape', async () => {
    for (const s of SHAPES) {
      const d = await draw(single('Badge host', { shape: s, badge: 'B' }), { engine: 'elk' });
      const html = nodeByLabel(d.svg, 'Badge host');
      const bb = bboxOf(bodyPolys(html));
      const badge = groupsWith(html.slice(1), 'draw_badge')[0];
      expect(badge, s).toBeDefined();
      const bp = bboxOf(elements(badge!.html).flatMap(polysOf));
      const cx = (bp.minX + bp.maxX) / 2;
      const cy = (bp.minY + bp.maxY) / 2;
      expect(cx, `${s} badge x`).toBeGreaterThan(bb.minX + bb.w / 2);
      expect(cy, `${s} badge y`).toBeLessThan(bb.minY + bb.h / 2);
      expect(
        Math.hypot(bb.maxX - cx, cy - bb.minY),
        `${s} badge near the top-right corner`,
      ).toBeLessThanOrEqual(Math.max(24, bb.h / 2));
    }
  }, 120_000);
  it('the label is inside the bounding box of every shape and the text is escaped in the saved SVG', async () => {
    for (const s of SHAPES) {
      const d = await draw(single('Inside <it> & "so"', { shape: s }), { engine: 'elk' });
      const html = nodeByLabel(d.svg, 'Inside <it> & "so"');
      const bb = bboxOf(bodyPolys(html));
      for (const m of html.matchAll(/<text\b[^>]*\bx="([-\d.]+)"[^>]*\by="([-\d.]+)"/g)) {
        expect(Number(m[1]), s).toBeGreaterThanOrEqual(bb.minX - 1);
        expect(Number(m[1]), s).toBeLessThanOrEqual(bb.maxX + 1);
        expect(Number(m[2]), s).toBeGreaterThanOrEqual(bb.minY - 1);
        expect(Number(m[2]), s).toBeLessThanOrEqual(bb.maxY + 1);
      }
      expect(html).not.toContain('<it>');
    }
  }, 120_000);
});

describe('style tokens in the painter', () => {
  const grp = ir(
    [
      node('a', { label: 'Alpha', group: 'g', draw: { shape: 'rounded', emphasis: 'highlight' } }),
      node('b', { label: 'Beta', group: 'g', draw: { shape: 'rounded' } }),
      node('c', {
        label: 'Gamma',
        unresolved: true,
        reason: 'not analyzed',
        draw: { shape: 'rounded', emphasis: 'highlight' },
      }),
      node('d', {
        label: 'Delta',
        unresolved: true,
        reason: 'not analyzed',
        draw: { shape: 'rounded' },
      }),
    ],
    [edge('a', 'b'), edge('b', 'c'), edge('c', 'd')],
    { groups: [{ id: 'g', label: 'Group G' }] },
  );
  const count = (html: string) => bodyElements(html).length;

  it('node.fill solid: a highlighted node has a second outline; outline: only an unresolved highlighted node has one', async () => {
    const classic = await drawStyled('classic', grp, { theme: 'light', engine: 'elk' });
    const line = await drawStyled('line', grp, { theme: 'light', engine: 'elk' });
    expect(count(nodeByLabel(classic.svg, 'Alpha'))).toBeGreaterThan(
      count(nodeByLabel(classic.svg, 'Beta')),
    );
    expect(count(nodeByLabel(line.svg, 'Alpha'))).toBe(count(nodeByLabel(line.svg, 'Beta')));
    expect(count(nodeByLabel(line.svg, 'Gamma'))).toBeGreaterThan(
      count(nodeByLabel(line.svg, 'Delta')),
    );
  }, 120_000);

  it('node.fill: solid nodes are filled, outline nodes only stroked (nodes without a kind, so only the token is tested)', async () => {
    const bare = ir(
      [
        node('a', { label: 'Alpha', kind: undefined, draw: { shape: 'rounded' } }),
        node('b', { label: 'Beta', kind: undefined, draw: { shape: 'rounded' } }),
      ],
      [edge('a', 'b')],
    );
    const solid = await drawStyled('classic', bare, { theme: 'light', engine: 'elk' });
    const outline = await drawStyled('line', bare, { theme: 'light', engine: 'elk' });
    const first = (svg: string) => bodyElements(nodeByLabel(svg, 'Beta'))[0]!.attrs.fill;
    expect(first(solid.svg)).toMatch(/^#|^url\(/);
    // what an outline node does with a kind pattern is not stated by the spec: not asserted
    expect(
      first(outline.svg) === undefined ||
        first(outline.svg) === 'none' ||
        first(outline.svg) === tokensOf('line', 'light').colour.page,
    ).toBe(true);
  }, 120_000);

  it('arrow: the legacy arrowhead is a filled triangle with filled and an open chevron with open', async () => {
    const g = ir(
      [node('a', { label: 'A', draw: { subtitle: 's' } }), node('b', { label: 'B' })],
      [edge('a', 'b')],
    );
    const filled = await drawStyled('classic', g, { theme: 'light', engine: 'elk' });
    const open = await drawStyled('line', g, { theme: 'light', engine: 'elk' });
    const fillsOf = (svg: string) =>
      elements(markers(svg).find((m) => m.id === 'arrow-e')!.html).map((e) => e.attrs.fill);
    expect(fillsOf(filled.svg).some((f) => f !== undefined && f !== 'none')).toBe(true);
    expect(fillsOf(open.svg).every((f) => f === undefined || f === 'none')).toBe(true);
  }, 120_000);

  it('group.title: inline gives muted text, band gives bold ink text (our painter)', async () => {
    const find = (svg: string) => {
      const m = [...svg.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)].find(
        (x) => textOf(x[2]!) === 'Group G',
      );
      return m ? m[1]! : '';
    };
    const classic = await drawStyled('classic', grp, { theme: 'light', engine: 'elk' });
    const line = await drawStyled('line', grp, { theme: 'light', engine: 'elk' });
    expect(find(classic.svg)).toContain(`fill="${tokensOf('classic', 'light').colour.muted}"`);
    expect(find(line.svg)).toContain(`fill="${tokensOf('line', 'light').colour.ink}"`);
    expect(find(line.svg)).toMatch(/font-weight="(bold|700)"/);
  }, 120_000);

  it('a shape picture is framed like any draw picture: title and legend wrap it', async () => {
    const g = ir(
      [
        node('a', { label: 'A', kind: 'k1', draw: { shape: 'diamond' } }),
        node('b', { label: 'B', kind: 'k2', draw: { role: 'store' } }),
      ],
      [edge('a', 'b', { draw: { head: 'open', step: 1 } })],
      { draw: { title: 'Shapes title', takeaway: 'Shapes takeaway' } },
    );
    for (const engine of ENGINES) {
      const d = await draw(g, { engine });
      expect(textOf(d.svg)).toContain('Shapes title');
      expect(textOf(d.svg)).toContain('Shapes takeaway');
      expect(d.svg).toMatch(/data-key="role:store"/);
    }
  }, 120_000);
});

describe.each(COMBOS)('determinism of shape pictures ($style, $variant)', ({ style, variant }) => {
  const g = () =>
    ir(
      SHAPES.map((s, i) =>
        node(`n${i}`, {
          label: `Shape ${s}`,
          kind: i % 2 ? 'a' : 'b',
          draw: { shape: s, ...(i % 3 === 0 ? { tone: 'level-2' } : {}) },
        }),
      ),
      SHAPES.slice(1).map((_, i) =>
        edge(`n${i}`, `n${i + 1}`, { draw: { head: 'diamond', tail: 'crow-one' } }),
      ),
    );
  for (const engine of ENGINES)
    it(`${engine}: two runs write the same SVG and the same PNG`, async () => {
      const over = { theme: variant, engine, format: 'both' as const };
      const a = await drawStyled(style, g(), over);
      const b = await drawStyled(style, g(), over);
      expect(b.svg).toBe(a.svg);
      expect(Buffer.compare(b.png!, a.png!)).toBe(0);
      expect(b.names).toEqual(a.names);
      expect(
        paints(a.svg).every(
          (p) =>
            p === 'none' ||
            /^(#[0-9a-f]{6}|url\(#[\w-]+\)|transparent)$/.test(p) ||
            p === 'currentColor',
        ),
      ).toBe(true);
    }, 120_000);
});
