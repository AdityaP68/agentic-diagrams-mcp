/* eslint-disable @typescript-eslint/no-explicit-any */
// The frame (spec "Frame"): title, takeaway, nested body, legend and notes, top to bottom, around either engine's
// picture; the cut counter (stats.truncatedLabels) for every draw text; text contrast per theme.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { contrast } from '../helpers/m5-svg.ts';
import { setRenderStyle } from '../../src/render/style.ts';
import {
  PNG_SIG,
  bodyRoot,
  cp,
  edge,
  frameGroup,
  groupsWith,
  ir,
  node,
  outerRoot,
  pngSize,
  renderIn,
  small,
  textOf,
} from '../helpers/draw.ts';

const ENGINES = ['elk', 'graphviz'] as const;

/** A graph with every part of the frame: title, takeaway, an unresolved item (legend) and three notes. */
function framed(): any {
  return ir(
    [
      node('a', { label: 'Alpha' }),
      node('b', { label: 'Beta' }),
      node('x', { label: 'Missing', unresolved: true, reason: 'r' }),
    ],
    [edge('a', 'b', { id: 'e1' }), edge('b', 'x', { unresolved: true, reason: 'r' })],
    {
      draw: {
        title: 'Order flow',
        takeaway: 'Beta feeds an unresolved dependency',
        notes: [
          { text: 'zeta first note', on: 'a' },
          { text: 'alpha second note', edge: 'e1' },
          { text: 'third whole picture note' },
        ],
      },
    },
  );
}

describe.each(ENGINES)('frame layout (%s)', (engine) => {
  it('draws title, takeaway, body, legend and notes from top to bottom', async () => {
    const r = await renderIn(framed(), { engine, format: 'svg' });
    const at = (needle: string) => r.svg.indexOf(needle);
    const idx = [
      at('class="frame-title"'),
      at('class="frame-takeaway"'),
      at('class="frame-body"'),
      at('class="frame-legend"'),
      at('class="frame-notes"'),
    ];
    expect(
      idx.every((i) => i >= 0),
      JSON.stringify(idx),
    ).toBe(true);
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
    expect(textOf(frameGroup(r.svg, 'frame-title')!)).toContain('Order flow');
    expect(textOf(frameGroup(r.svg, 'frame-takeaway')!)).toContain('unresolved dependency');
  }, 60_000);

  it('nests the engine picture with its viewBox unchanged and an outer size of max(body width, 400)', async () => {
    // same picture without any frame content: the engine picture alone
    const alone = small({ draw: {} });
    alone.nodes.forEach((n: any) => (n.kind = 'file'));
    const framedSmall = small({ draw: { title: 'Titled' } });
    const a = await renderIn(alone, { engine, format: 'svg' });
    const b = await renderIn(framedSmall, { engine, format: 'svg' });
    const body = bodyRoot(b.svg)!;
    expect(body).toBeTruthy();
    expect(body.viewBox).toBe(outerRoot(a.svg).viewBox);
    const outer = outerRoot(b.svg);
    expect(outer.width).toBe(Math.max(Math.ceil(body.width), 400));
    expect(outer.viewBox).toBe(`0 0 ${outer.width} ${outer.height}`);
    expect(outer.height).toBeGreaterThan(body.height);
  }, 60_000);

  it('a wide picture is never narrower than its body; a small one is 400 wide', async () => {
    const wide = ir(
      Array.from({ length: 8 }, (_, i) => node(`n${i}`, { label: `Service number ${i}` })),
      [],
      { draw: { title: 'Wide' } },
    );
    const r = await renderIn(wide, { engine, rankdir: 'LR', format: 'svg' });
    const outer = outerRoot(r.svg);
    const body = bodyRoot(r.svg)!;
    expect(outer.width).toBeGreaterThanOrEqual(body.width);
    expect(outer.width).toBeGreaterThanOrEqual(400);
    const tiny = await renderIn(ir([node('a')], [], { draw: { title: 'Tiny' } }), {
      engine,
      format: 'svg',
    });
    expect(outerRoot(tiny.svg).width).toBe(Math.max(Math.ceil(bodyRoot(tiny.svg)!.width), 400));
    expect(outerRoot(tiny.svg).width).toBe(400);
  }, 120_000);

  it('has a full background rect before everything else, and the PNG keeps the outer proportions', async () => {
    const r = await renderIn(framed(), { engine });
    const outer = outerRoot(r.svg);
    const rect = /<rect\b[^>]*>/.exec(r.svg)![0];
    expect(rect).toMatch(/fill="#[0-9a-fA-F]{6}"/);
    expect(r.svg.indexOf(rect)).toBeLessThan(r.svg.indexOf('class="frame-title"'));
    expect(Number(/width="([\d.]+)"/.exec(rect)![1])).toBe(outer.width);
    expect(Number(/height="([\d.]+)"/.exec(rect)![1])).toBe(outer.height);
    expect(r.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
    const { w, h } = pngSize(r.png!);
    expect(w / h).toBeCloseTo(outer.width / outer.height, 1);
  }, 60_000);

  it('numbers notes in input order, starts a targeted note with its target label, and shows edges as source → target', async () => {
    const r = await renderIn(framed(), { engine, format: 'svg' });
    const notes = textOf(frameGroup(r.svg, 'frame-notes')!);
    const p1 = notes.indexOf('zeta first note');
    const p2 = notes.indexOf('alpha second note');
    const p3 = notes.indexOf('third whole picture note');
    expect(p1).toBeGreaterThanOrEqual(0);
    expect(p1).toBeLessThan(p2);
    expect(p2).toBeLessThan(p3);
    expect(notes).toMatch(/1\.\s*Alpha\b[^]*zeta first note/);
    expect(notes).toMatch(/2\.\s*Alpha\s*→\s*Beta\b[^]*alpha second note/);
    expect(notes).toMatch(/3\.\s*third whole picture note/);
    expect(notes.indexOf('Alpha')).toBeLessThan(p1);
  }, 60_000);

  it('cuts a long target label to 40 characters', async () => {
    const longLabel = `Target ${'abcdefghij '.repeat(8)}end`;
    const g = ir([node('a', { label: longLabel }), node('b')], [], {
      draw: { notes: [{ text: 'about it', on: 'a' }] },
    });
    const r = await renderIn(g, { engine, format: 'svg' });
    const notes = textOf(frameGroup(r.svg, 'frame-notes')!);
    expect(notes).toContain('Target abcdefghij');
    expect(notes).not.toContain(longLabel);
    expect(notes).not.toContain('abcdefghij abcdefghij abcdefghij abcdefghij abcdefghij');
    expect(notes).toContain('about it');
  }, 60_000);

  it('draws a group note with the group label', async () => {
    const g = ir([node('a', { group: 'g' }), node('b', { group: 'g' })], [edge('a', 'b')], {
      groups: [{ id: 'g', label: 'Billing core' }],
      draw: { notes: [{ text: 'owned by team X', on: 'g' }] },
    });
    const r = await renderIn(g, { engine, format: 'svg' });
    expect(textOf(frameGroup(r.svg, 'frame-notes')!)).toMatch(
      /1\.\s*Billing core\b[^]*owned by team X/,
    );
  }, 60_000);

  it('without a title, takeaway, notes or legend entry the output is the engine picture alone', async () => {
    const plain = await renderIn(small(), { engine, format: 'svg' });
    for (const variant of [
      small({ draw: {} }),
      (() => {
        const g = small({ draw: {} });
        g.nodes[0].draw = {};
        g.edges[0].draw = {};
        return g;
      })(),
      (() => {
        const g = small();
        g.nodes[0].draw = { subtitle: 'only a subtitle' };
        return g;
      })(),
    ]) {
      const r = await renderIn(variant, { engine, format: 'svg' });
      expect(r.svg).not.toContain('frame-body');
      expect(r.svg).not.toContain('frame-title');
      expect(r.svg).not.toContain('legend-entry');
    }
    // and a bare draw: {} draws exactly what a graph without draw draws
    const bare = await renderIn(small({ draw: {} }), { engine, format: 'svg' });
    expect(bare.svg).toBe(plain.svg);
  }, 120_000);
});

describe('legend alone is enough for a frame', () => {
  it('an unresolved node adds the frame even without any text', async () => {
    const g = ir(
      [node('a'), node('x', { unresolved: true, reason: 'r' })],
      [edge('a', 'x', { unresolved: true, reason: 'r' })],
      { draw: {} },
    );
    const r = await renderIn(g, { engine: 'elk', format: 'svg' });
    expect(r.svg).toContain('class="frame-legend"');
    expect(r.svg).toContain('class="frame-body"');
  }, 60_000);
});

// ---- the cut counter ---------------------------------------------------------------------------------------------

const W9 = 'WWWWWWWWW ';
const long = (n: number) =>
  W9.repeat(Math.ceil(n / W9.length))
    .slice(0, n)
    .trim();

describe.each(ENGINES)('truncatedLabels counts draw text cuts (%s)', (engine) => {
  const count = async (raw: unknown) =>
    (await renderIn(raw, { engine, format: 'svg' })).result.stats.truncatedLabels;

  /** A draw-mode graph where `patch` puts one text in place; the control puts a short text there. */
  const cases: [string, (g: any, t: string) => void, string][] = [
    ['title', (g, t) => (g.draw = { ...g.draw, title: t }), long(119)],
    ['takeaway', (g, t) => (g.draw = { ...g.draw, takeaway: t }), long(199)],
    ['note text', (g, t) => (g.draw = { ...g.draw, notes: [{ text: t }] }), long(199)],
    ['subtitle', (g, t) => (g.nodes[0].draw = { subtitle: t }), 'W'.repeat(80)],
    ['description', (g, t) => (g.nodes[0].draw = { description: t }), long(159)],
    ['badge', (g, t) => (g.nodes[0].draw = { badge: t }), 'W'.repeat(8)],
  ];

  it.each(cases)(
    '%s: a text that does not fit adds exactly 1',
    async (_n, put, text) => {
      const control = small({ draw: {} });
      put(control, 'ok');
      const cut = small({ draw: {} });
      put(cut, text);
      const before = await count(control);
      expect(before).toBe(0);
      expect(await count(cut)).toBe(1);
    },
    60_000,
  );

  it.each([
    ['title', (g: any, t: string) => (g.draw = { title: t })],
    ['subtitle', (g: any, t: string) => (g.nodes[0].draw = { subtitle: t })],
    ['description', (g: any, t: string) => (g.nodes[0].draw = { description: t })],
    ['note text', (g: any, t: string) => (g.draw = { notes: [{ text: t }] })],
  ] as [string, (g: any, t: string) => void][])(
    '%s: a text that is empty after cleaning adds exactly 1 and is not drawn',
    async (_n, put) => {
      const empty = cp(0x200b, 0x200b, 0xfeff, 0x202e);
      const g = small({ draw: { takeaway: 'kept' } });
      put(g, empty);
      const control = small({ draw: { takeaway: 'kept' } });
      put(control, 'ok');
      expect(await count(control)).toBe(0);
      const r = await renderIn(g, { engine, format: 'svg' });
      expect(r.result.stats.truncatedLabels).toBe(1);
      const title = frameGroup(r.svg, 'frame-title');
      if (title) expect(textOf(title)).toBe('');
    },
    60_000,
  );

  it('every cut text counts once: three cut texts add 3', async () => {
    const g = small({ draw: { title: long(119), takeaway: long(199) } });
    g.nodes[0].draw = { subtitle: 'W'.repeat(80) };
    expect(await count(g)).toBe(3);
  }, 60_000);

  it('text that fits is not counted, including a title that needs both lines', async () => {
    const g = small({
      draw: { title: 'A title long enough to take a second line in the band', takeaway: 'ok' },
    });
    g.nodes[0].draw = { subtitle: 'short', description: 'two short lines', badge: 'new' };
    expect(await count(g)).toBe(0);
  }, 60_000);
});

// ---- contrast ----------------------------------------------------------------------------------------------------

describe('frame and badge text contrast', () => {
  const styled = (style: 'classic' | 'line', fn: () => Promise<void>) => async () => {
    setRenderStyle(style);
    try {
      await fn();
    } finally {
      setRenderStyle('classic');
    }
  };
  afterAll(() => setRenderStyle('classic'));

  function graph(): any {
    const g = framed();
    g.nodes[0].draw = { badge: 'v2', subtitle: 'entry point', description: 'receives requests' };
    g.edges[0].draw = { step: 1, style: 'dashed' };
    g.edges.push(edge('a', 'b', { kind: 'call' }));
    return g;
  }
  /** Text fills in a group; when its texts carry none, the fill set on the group itself (inherited). */
  const fills = (html: string) => {
    const own = [...html.matchAll(/<text\b[^>]*\bfill="(#[0-9a-fA-F]{6})"/g)].map((m) => m[1]!);
    if (own.length) return own;
    const g = /^<g\b[^>]*\bfill="(#[0-9a-fA-F]{6})"/.exec(html)?.[1];
    return g ? [g] : [];
  };

  for (const [label, style, theme] of [
    ['light', 'classic', 'light'],
    ['dark', 'classic', 'dark'],
    ['line-light', 'line', 'light'],
    ['line-dark', 'line', 'dark'],
  ] as const) {
    it(
      `is at least 4.5:1 in ${label}`,
      styled(style, async () => {
        const r = await renderIn(graph(), { engine: 'elk', theme, format: 'svg' });
        const bg = /<rect\b[^>]*\bfill="(#[0-9a-fA-F]{6})"/.exec(r.svg)![1]!;
        let seen = 0;
        for (const name of ['frame-title', 'frame-takeaway', 'frame-legend', 'frame-notes']) {
          const html = frameGroup(r.svg, name);
          expect(html, name).toBeTruthy();
          for (const f of fills(html!)) {
            seen++;
            expect(contrast(f, bg), `${name} ${f} on ${bg}`).toBeGreaterThanOrEqual(4.5);
          }
        }
        expect(seen).toBeGreaterThanOrEqual(4);
        // badge: text on the pill
        const badge = groupsWith(r.svg, 'draw_badge')[0];
        expect(badge, 'badge group').toBeTruthy();
        const pill = /<rect\b[^>]*\bfill="(#[0-9a-fA-F]{6})"/.exec(badge!.html)?.[1] ?? bg;
        const text = fills(badge!.html);
        expect(text.length).toBeGreaterThan(0);
        for (const f of text) expect(contrast(f, pill)).toBeGreaterThanOrEqual(4.5);
      }),
      60_000,
    );
  }
});

beforeAll(() => setRenderStyle('classic'));
