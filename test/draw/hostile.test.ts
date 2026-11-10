/* eslint-disable @typescript-eslint/no-explicit-any */
// Hostile draw text (spec "Rendering (both engines)", "Text"): every draw text is cleaned like labels, wrapped, cut
// and XML-escaped; hostile text always yields a well-formed SVG (the PNG render is the XML check: resvg refuses
// malformed SVG) and appears only escaped. Hostile strings are built from code points.
import { describe, expect, it } from 'vitest';
import {
  PNG_SIG,
  cp,
  edge,
  edgeGroups,
  hostileCodePoints,
  ir,
  legendKeys,
  node,
  nodeGroups,
  pngSize,
  renderIn,
  textOf,
} from '../helpers/draw.ts';

const ENGINES = ['elk', 'graphviz'] as const;

/** C0, DEL, bidi controls, zero-width, BOM and the two line separators, in one run. */
const CTRL = `${cp(0)}${cp(7)}${cp(0x1b)}${cp(0x7f)}${cp(0x2066)}u${cp(0x202e)}v${cp(0x200b)}w${cp(0xfeff)}x${cp(0x2028)}y${cp(0x2029)}z`;
const MARKUP = `<script>alert(1)</script> ]]> --> <![CDATA[ &amp; "q" 'q' <!-- c --> <img src=x onerror=y>`;

function hostileGraph(): any {
  return ir(
    [
      node('a', { label: `Al${cp(0x202e)}pha<b>`, kind: 'x"><script>k</script>' }),
      node('b', { label: 'Beta', kind: 'plain' }),
      node('c', { label: 'Gamma', kind: 'plain' }),
    ],
    [
      edge('a', 'b', { id: 'e1', kind: '<script>e</script>', draw: { style: 'dashed' } }),
      edge('b', 'c', { kind: 'z', draw: { style: 'thick', step: 2 } }),
    ],
    {
      draw: {
        title: `T ${MARKUP} ${CTRL}`.slice(0, 118),
        takeaway: `K ${MARKUP} ${CTRL}`,
        notes: [
          { text: `N1 ${MARKUP} ${CTRL}` },
          { text: `N2 ${MARKUP}`, on: 'a' },
          { text: `N3 ${CTRL}`, edge: 'e1' },
        ],
      },
    },
  );
}
function withNodeText(g: any): any {
  g.nodes[1].draw = {
    subtitle: `S ${MARKUP} ${CTRL}`.slice(0, 80),
    description: `D ${MARKUP} ${CTRL}`,
    badge: `<b>&"'${cp(0x200b)}`,
  };
  return g;
}

describe.each(ENGINES)('hostile draw text (%s)', (engine) => {
  it('renders to SVG and PNG, with no control characters and nothing unescaped', async () => {
    // control: the same graph with harmless text renders (so a failure below is about the hostile text)
    const calm = ir([node('a'), node('b')], [edge('a', 'b')], {
      draw: { title: 'Calm', takeaway: 'Calm' },
    });
    const ok = await renderIn(calm, { engine });
    expect(ok.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);

    const r = await renderIn(withNodeText(hostileGraph()), { engine });
    expect(r.png, 'PNG').toBeTruthy();
    expect(r.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
    const { w, h } = pngSize(r.png!);
    expect(w).toBeGreaterThan(0);
    expect(h).toBeGreaterThan(0);

    expect(r.svg).not.toMatch(/<script/i);
    expect(r.svg).not.toContain('<img');
    expect(r.svg).not.toContain('<b>');
    expect(r.svg).not.toContain(']]>');
    expect(r.svg).not.toContain('-->');
    expect(r.svg).not.toContain('<![CDATA[');
    expect(r.svg).not.toContain('onerror=y>');
    expect(hostileCodePoints(r.svg)).toEqual([]);
    // the text is there, escaped
    expect(r.svg).toContain('&lt;script&gt;');
    expect(r.svg).toContain(']]&gt;');
  }, 90_000);

  it('hostile text appears only escaped in each place: title, takeaway, notes, subtitle, description, badge', async () => {
    const r = await renderIn(withNodeText(hostileGraph()), { engine, format: 'svg' });
    for (const name of ['frame-title', 'frame-takeaway', 'frame-notes']) {
      const html = new RegExp(`<g\\b[^>]*class="${name}"[^>]*>`).exec(r.svg);
      expect(html, name).toBeTruthy();
    }
    // every `<` in the document starts a tag we know: no stray element from text
    const tags = new Set([...r.svg.matchAll(/<\/?([a-zA-Z][\w:-]*)/g)].map((m) => m[1]!));
    for (const t of tags)
      expect(
        [
          'svg',
          'g',
          'rect',
          'path',
          'text',
          'tspan',
          'title',
          'defs',
          'marker',
          'a',
          'polygon',
          'circle',
          'line',
          'pattern',
          'style',
          'ellipse',
          'polyline',
          'use',
          'clipPath',
          'linearGradient',
          'stop',
          'desc',
        ],
        `unexpected element <${t}>`,
      ).toContain(t);
  }, 60_000);

  it('the nodes and edges drawn are exactly the input (no text becomes structure)', async () => {
    const g = withNodeText(hostileGraph());
    g.nodes[1].draw.subtitle = 'x"]; evil -> a; "';
    g.nodes[1].draw.description = '\\N \\G \\l "] ; n9 [label="';
    const r = await renderIn(g, { engine, format: 'svg' });
    expect(nodeGroups(r.svg)).toHaveLength(3);
    expect(edgeGroups(r.svg)).toHaveLength(2);
    expect(r.svg).not.toMatch(/<title>evil/);
    expect(r.svg).not.toMatch(/<title>n9/);
  }, 60_000);

  it('kind text never reaches an attribute: legend keys are positions, labels are escaped text', async () => {
    const r = await renderIn(hostileGraph(), { engine, format: 'svg' });
    const keys = legendKeys(r.svg);
    expect(keys.filter((k) => k.startsWith('kind:'))).toEqual(['kind:0', 'kind:1']);
    expect(r.svg).not.toContain('x"><script');
    expect(r.svg).not.toMatch(/data-key="[^"]*[<>&'][^"]*"/);
    expect(keys.every((k) => /^[a-z:0-9]+$/.test(k))).toBe(true);
    // the style entries carry the edge kinds as text, cleaned and escaped
    expect(keys).toContain('style:dashed');
    expect(keys).toContain('style:thick');
    expect(r.svg).toContain('&lt;script&gt;e&lt;/script&gt;');
  }, 60_000);

  it('a text of only invisible characters is not drawn and does not break the render', async () => {
    const g = ir([node('a'), node('b')], [edge('a', 'b')], {
      draw: { title: cp(0x200b, 0x202e), takeaway: cp(0x2028), notes: [{ text: cp(0, 0x7f) }] },
    });
    g.nodes[0].draw = { subtitle: cp(0xfeff), description: cp(0x2029), badge: cp(0x200b) };
    const r = await renderIn(g, { engine });
    expect(r.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
    expect(hostileCodePoints(r.svg)).toEqual([]);
    expect(r.result.stats.truncatedLabels).toBe(6);
  }, 60_000);

  it('a hostile target label and hostile ids are safe in a note', async () => {
    const g = ir(
      [
        node('<script>', { label: `L${cp(0x202e)}${MARKUP}`, group: 'g1' }),
        node('b', { label: 'B' }),
      ],
      [edge('<script>', 'b', { id: 'e1' })],
      {
        groups: [{ id: 'g1', label: `G${cp(0x200b)}<script>` }],
        draw: {
          notes: [
            { text: 'on node', on: '<script>' },
            { text: 'on group', on: 'g1' },
            { text: 'on edge', edge: 'e1' },
          ],
        },
      },
    );
    const r = await renderIn(g, { engine });
    expect(r.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
    expect(r.svg).not.toMatch(/<script/i);
    expect(hostileCodePoints(r.svg)).toEqual([]);
    expect(textOf(r.svg)).toContain('on node');
  }, 60_000);
});

describe.each(ENGINES)('characters the labels cleaner may not know yet (%s)', (engine) => {
  it('U+061C, U+2060 to U+2064 and C1 controls do not survive into the SVG', async () => {
    const extra = `${cp(0x061c)}${cp(0x2060, 0x2061, 0x2062, 0x2063, 0x2064)}${cp(0x80, 0x85, 0x9b, 0x9f)}`;
    const g = ir([node('a'), node('b')], [edge('a', 'b')], {
      draw: { title: `Ti${extra}tle`, takeaway: `Ta${extra}ke`, notes: [{ text: `No${extra}te` }] },
    });
    g.nodes[0].draw = {
      subtitle: `Su${extra}b`,
      description: `De${extra}sc`,
      badge: Array.from(extra).slice(0, 8).join(''),
    };
    const r = await renderIn(g, { engine });
    expect(r.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
    expect(hostileCodePoints(r.svg, true)).toEqual([]);
  }, 60_000);
});

describe.each(ENGINES)('non-characters, specials and tag characters (%s)', (engine) => {
  it('U+FFFE, U+FFFF, U+FFF9 to U+FFFB and the tag block do not survive into the SVG', async () => {
    const extra = `${cp(0xfffe, 0xffff, 0xfff9, 0xfffa, 0xfffb)}${cp(0xe0001, 0xe0041, 0xe007f)}`;
    const g = ir([node('a'), node('b')], [edge('a', 'b')], {
      draw: { title: `Ti${extra}tle`, takeaway: `Ta${extra}ke`, notes: [{ text: `No${extra}te` }] },
    });
    g.nodes[0].draw = {
      subtitle: `Su${extra}b`,
      description: `De${extra}sc`,
      badge: `B${cp(0xfffe, 0xe0041)}`,
    };
    const r = await renderIn(g, { engine });
    expect(r.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
    const bad = [...r.svg].filter((ch) => {
      const c = ch.codePointAt(0)!;
      return (
        c === 0xfffe ||
        c === 0xffff ||
        (c >= 0xfff9 && c <= 0xfffb) ||
        (c >= 0xe0000 && c <= 0xe007f)
      );
    });
    expect(bad).toEqual([]);
    expect(textOf(r.svg)).toMatch(/Ti\s?tle/); // the title text stays; only the characters go
  }, 60_000);
});
