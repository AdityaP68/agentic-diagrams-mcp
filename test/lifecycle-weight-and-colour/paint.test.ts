/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec section 4 painting (W12, W13) and the W16-W19 rows: the Graph IR edge tone `warn` / `bad` is painted by both
// engines with `kit.hlStroke` / `kit.redStroke` of the style variant, the arrowhead has the same colour (markers `w`
// and `b`, written only when used, after e u h m), the class token `draw_tone_<tone>` is added, precedence is
// unresolved > highlight > muted > tone > plain, and the `line` style draws toned edges in the plain edge colour.
// Everything is read from the drawn SVG; the colours come from the style registry tokens, not from the painter.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderPng } from '../helpers/m6.ts';
import {
  dashOf,
  edge,
  edgeGroups,
  edgesWithToken,
  ir,
  node,
  strokeOf,
  widthOf,
  type Grp,
} from '../helpers/draw.ts';
import { drawStyled, markerRefs, markers, paints, tokensOf, VARIANTS } from '../helpers/shapes.ts';
import { headColours, markerIdsOf, toneMarkerIds } from './support.ts';

const ENGINES = ['elk', 'graphviz'] as const;
type Engine = (typeof ENGINES)[number];
const low = (s: string | undefined): string => (s ?? '').toLowerCase();
const un = { unresolved: true, reason: 'r' };

const row = (n: number, shape = false) =>
  Array.from({ length: n }, (_, i) => node(`n${i}`, shape ? { draw: { shape: 'box' } } : {}));
/** The one group of the list. */
const only = (gs: Grp[], what: string): Grp => {
  expect(gs, what).toHaveLength(1);
  return gs[0]!;
};
const grp = (svg: string, ...tokens: string[]): Grp =>
  only(
    edgeGroups(svg).filter((g) => tokens.every((t) => g.classes.includes(t))),
    tokens.join('+'),
  );
/** Edge groups without any draw class. */
const plainEdge = (svg: string): Grp =>
  only(
    edgeGroups(svg).filter((g) => g.classes.every((c) => c === 'edge' || !c.startsWith('draw_'))),
    'the plain edge',
  );
const head = headColours;
const sep = (e: Engine) => (e === 'elk' ? ' ' : ',');

/** n0 -> n1 warn, n1 -> n2 bad, n2 -> n3 plain, n3 -> n4 dashed + warn, n4 -> n5 thick + bad, n5 -> n6 dashed, n6 -> n7 thick. */
const sheet = (shape = false): any =>
  ir(row(8, shape), [
    edge('n0', 'n1', { draw: { tone: 'warn' } }),
    edge('n1', 'n2', { draw: { tone: 'bad' } }),
    edge('n2', 'n3'),
    edge('n3', 'n4', { draw: { style: 'dashed', tone: 'warn' } }),
    edge('n4', 'n5', { draw: { style: 'thick', tone: 'bad' } }),
    edge('n5', 'n6', { draw: { style: 'dashed' } }),
    edge('n6', 'n7', { draw: { style: 'thick' } }),
  ]);

// GUESS(G2): the arrowhead paint of a plain edge equals its own stroke in both engines (ELK marker `e`, Graphviz polygon),
// so "same colour" is asserted as the set of non-none paints of the marker or polygon.
describe.each(VARIANTS)('W16 classic %s: stroke, arrowhead and class token', (variant) => {
  const t = tokensOf('classic', variant);
  const WARN = low(t.kit.hlStroke);
  const BAD = low(t.kit.redStroke);

  for (const engine of ENGINES)
    for (const shape of [false, true])
      it(`${engine}, ${shape ? 'shape mode' : 'plain draw'}: warn is kit.hlStroke, bad is kit.redStroke`, async () => {
        const d = await drawStyled('classic', sheet(shape), {
          engine,
          theme: variant,
          format: 'svg',
        });
        const w = edgesWithToken(d.svg, 'draw_tone_warn');
        const b = edgesWithToken(d.svg, 'draw_tone_bad');
        expect(w).toHaveLength(2);
        expect(b).toHaveLength(2);
        for (const g of w) {
          expect(low(strokeOf(g.html))).toBe(WARN);
          expect(head(d.svg, g), 'warn arrowhead').toEqual([WARN]);
        }
        for (const g of b) {
          expect(low(strokeOf(g.html))).toBe(BAD);
          expect(head(d.svg, g), 'bad arrowhead').toEqual([BAD]);
        }
        // the plain edge keeps its own colour, which is neither
        const p = plainEdge(d.svg);
        expect(low(strokeOf(p.html))).not.toBe(WARN);
        expect(low(strokeOf(p.html))).not.toBe(BAD);
        expect(head(d.svg, p)).toEqual([low(strokeOf(p.html))]);
      }, 120_000);

  it('the two tone colours are different from each other and from the page (a line is read on it)', () => {
    expect(WARN).not.toBe(BAD);
    expect(WARN).not.toBe(low(t.colour.page));
    expect(BAD).not.toBe(low(t.colour.page));
  });
});

describe.each(ENGINES)('W12 width and dash stay those of the style (%s)', (engine) => {
  it('dashed + warn dashes like dashed alone; thick + bad is as wide as thick alone; tone alone is solid', async () => {
    const d = await drawStyled('classic', sheet(), { engine, theme: 'light', format: 'svg' });
    const dashedTone = grp(d.svg, 'draw_style_dashed', 'draw_tone_warn');
    const dashedOnly = edgeGroups(d.svg).find(
      (g) =>
        g.classes.includes('draw_style_dashed') &&
        !g.classes.some((c) => c.startsWith('draw_tone_')),
    )!;
    expect(dashOf(dashedTone.html)).toEqual(dashOf(dashedOnly.html));
    expect(dashOf(dashedTone.html)).toContain(`10${sep(engine)}5`);
    const thickTone = grp(d.svg, 'draw_style_thick', 'draw_tone_bad');
    const thickOnly = edgeGroups(d.svg).find(
      (g) =>
        g.classes.includes('draw_style_thick') &&
        !g.classes.some((c) => c.startsWith('draw_tone_')),
    )!;
    expect(widthOf(thickTone.html)).toBe(widthOf(thickOnly.html));
    expect(widthOf(thickTone.html)).toBe(2.6);
    const toneOnly = edgeGroups(d.svg).find(
      (g) =>
        g.classes.includes('draw_tone_warn') && !g.classes.some((c) => c.startsWith('draw_style_')),
    )!;
    expect(toneOnly).toBeDefined();
    expect(dashOf(toneOnly.html)).toEqual([]);
    expect(widthOf(toneOnly.html)).toBe(widthOf(plainEdge(d.svg).html));
  }, 120_000);

  it('class tokens use underscores in both engines', async () => {
    const d = await drawStyled('classic', sheet(), { engine, theme: 'light', format: 'svg' });
    expect(d.svg).toMatch(/class="[^"]*\bdraw_tone_warn\b/);
    expect(d.svg).toMatch(/class="[^"]*\bdraw_tone_bad\b/);
    expect(d.svg).not.toMatch(/class="[^"]*draw[-]tone/);
    expect(d.svg).not.toMatch(/class="[^"]*draw&#45;tone/);
  }, 60_000);
});

// GUESS(G6): the saved DOT has one edge per line as `n<i> -> n<j> [...]` in edge order with a `color="#rrggbb"` attribute on
// toned edges (compared lower case); the other edge lines are not asserted.
describe('W12: Graphviz colours the edge with color= in the plain draw mode', () => {
  it('the saved DOT names the tone colour on the toned edges', async () => {
    const t = tokensOf('classic', 'light');
    const d = await drawStyled('classic', sheet(), { engine: 'graphviz', theme: 'light' });
    const src = readFileSync(d.result.files.find((f) => f.kind === 'source')!.path, 'utf8');
    const lines = src.split('\n').filter((l) => /n\d+"?\s*->\s*"?n\d+/.test(l));
    expect(lines).toHaveLength(7);
    const colour = (l: string) => /\bcolor\s*=\s*"?(#[0-9a-fA-F]{6})"?/.exec(l)?.[1]?.toLowerCase();
    expect([0, 3].map((i) => colour(lines[i]!))).toEqual([
      low(t.kit.hlStroke),
      low(t.kit.hlStroke),
    ]);
    expect([1, 4].map((i) => colour(lines[i]!))).toEqual([
      low(t.kit.redStroke),
      low(t.kit.redStroke),
    ]);
  }, 60_000);
});

// GUESS(G3): a precedence edge (highlight, unresolved, muted plus tone) is judged by the same stroke, dash, width and
// arrowhead as the reference edge without the tone; whether the class token draw_tone_* is also added there is not asserted.
describe.each(ENGINES)('W17 precedence: unresolved > highlight > muted > tone (%s)', (engine) => {
  const g = (shape: boolean) =>
    ir(row(10, shape), [
      edge('n0', 'n1'), // 0 plain
      edge('n1', 'n2', { draw: { emphasis: 'highlight' } }), // 1 highlight
      edge('n2', 'n3', { draw: { emphasis: 'highlight', tone: 'warn' } }), // 2 highlight + tone
      edge('n3', 'n4', un), // 3 unresolved
      edge('n4', 'n5', { ...un, draw: { tone: 'bad' } }), // 4 unresolved + tone
      edge('n5', 'n6', { draw: { emphasis: 'muted' } }), // 5 muted
      edge('n6', 'n7', { draw: { emphasis: 'muted', tone: 'warn' } }), // 6 muted + tone
      edge('n7', 'n8', { draw: { tone: 'bad' } }), // 7 tone alone
      edge('n8', 'n9', { ...un, draw: { emphasis: 'highlight', tone: 'warn' } }), // 8 unresolved + highlight + tone
    ]);
  for (const shape of [false, true])
    it(`${shape ? 'shape mode' : 'plain draw'}: the higher look wins, stroke, dash, width and arrowhead`, async () => {
      const d = await drawStyled('classic', g(shape), { engine, theme: 'light', format: 'svg' });
      const groups = edgeGroups(d.svg);
      expect(groups).toHaveLength(9);
      const at = (i: number): Grp => groups[i]!;
      const look = (x: Grp) => ({
        stroke: low(strokeOf(x.html)),
        dash: dashOf(x.html),
        width: widthOf(x.html),
        head: head(d.svg, x),
      });
      expect(look(at(2))).toEqual(look(at(1)));
      expect(look(at(4))).toEqual(look(at(3)));
      expect(look(at(6))).toEqual(look(at(5)));
      expect(look(at(8)).stroke).toBe(look(at(3)).stroke);
      expect(look(at(8)).dash).toEqual(look(at(3)).dash);
      // the tone alone differs from the plain edge, from highlight and from muted (the precedence tests are not vacuous)
      expect(look(at(7)).stroke).not.toBe(look(at(0)).stroke);
      expect(look(at(7)).head).toEqual([look(at(7)).stroke]);
      expect(look(at(7)).stroke).not.toBe(look(at(5)).stroke);
      // a highlighted, unresolved or muted edge keeps its own marker key, never the tone key
      for (const i of [2, 4, 6, 8]) {
        const ref = markerRefs(at(i).html).end;
        if (ref !== undefined) expect(ref, `edge ${i}`).not.toMatch(/-[wb]$/);
      }
    }, 120_000);
});

// GUESS(G4): W13 holds for both engines (the spec names edgeLook, shared by the ELK painter and dot.ts), so the line style
// is also drawn with Graphviz here; the arrowhead is asserted to equal the plain edge's arrowhead colour, not its marker id.
describe('W18: the line style draws toned edges in the plain edge colour', () => {
  for (const engine of ENGINES)
    for (const variant of VARIANTS)
      it(`${engine} line ${variant}: stroke and arrowhead equal the plain edge; the class token is there`, async () => {
        const d = await drawStyled('line', sheet(), { engine, theme: variant, format: 'svg' });
        const p = plainEdge(d.svg);
        const ink = low(strokeOf(p.html));
        for (const tone of ['warn', 'bad'])
          for (const g of edgesWithToken(d.svg, `draw_tone_${tone}`)) {
            expect(low(strokeOf(g.html)), `${tone} stroke`).toBe(ink);
            expect(head(d.svg, g), `${tone} arrowhead`).toEqual(head(d.svg, p));
          }
        expect(edgesWithToken(d.svg, 'draw_tone_warn')).toHaveLength(2);
        expect(edgesWithToken(d.svg, 'draw_tone_bad')).toHaveLength(2);
      }, 120_000);
});

describe.each(ENGINES)('W19 and the marker rules (%s)', (engine) => {
  const draw = (g: unknown) => drawStyled('classic', g, { engine, theme: 'light', format: 'svg' });

  it('an IR without any edge tone writes no tone marker, in either mode', async () => {
    for (const shape of [false, true]) {
      const g = ir(
        row(5, shape),
        [
          edge('n0', 'n1'),
          edge('n1', 'n2', { draw: { emphasis: 'highlight' } }),
          edge('n2', 'n3', un),
          edge('n3', 'n4', { draw: { emphasis: 'muted', head: 'open' } }),
        ],
        { draw: { title: 'No tones' } },
      );
      const d = await draw(g);
      expect(toneMarkerIds(d.svg)).toEqual([]);
      expect(d.svg).not.toMatch(/draw_tone_/);
    }
  }, 120_000);

  it('only the used tone paint key is written: warn alone gives w, bad alone gives b', async () => {
    const one = (tone: string) =>
      ir(row(3, true), [edge('n0', 'n1', { draw: { tone } }), edge('n1', 'n2')]);
    // Graphviz in shape mode is laid out only and painted by the same painter: the same markers
    expect(toneMarkerIds((await draw(one('warn'))).svg)).toEqual(['arrow-w']);
    expect(toneMarkerIds((await draw(one('bad'))).svg)).toEqual(['arrow-b']);
  }, 120_000);

  // GUESS(G5): in shape mode both engines write the legacy markers in the order e u h m w b (spec W12: keys w, b after
  // e u h m); an unresolved edge uses `u` and a muted edge `m`, as the existing end-marker tests say.
  it('arrow markers come in the order e u h m w b, each once, after nothing else', async () => {
    const g = ir(row(7, true), [
      edge('n0', 'n1'),
      edge('n1', 'n2', un),
      edge('n2', 'n3', { draw: { emphasis: 'highlight' } }),
      edge('n3', 'n4', { draw: { emphasis: 'muted' } }),
      edge('n4', 'n5', { draw: { tone: 'warn' } }),
      edge('n5', 'n6', { draw: { tone: 'bad' } }),
    ]);
    const d = await draw(g);
    expect(markerIdsOf(d.svg).filter((i) => i.startsWith('arrow-'))).toEqual([
      'arrow-e',
      'arrow-u',
      'arrow-h',
      'arrow-m',
      'arrow-w',
      'arrow-b',
    ]);
    // each marker is painted in the colour of its key
    const t = tokensOf('classic', 'light');
    const byId = new Map(markers(d.svg).map((m) => [m.id, m]));
    expect(
      [...new Set(paints(byId.get('arrow-w')!.html).map(low))].filter((c) => c !== 'none'),
    ).toEqual([low(t.kit.hlStroke)]);
    expect(
      [...new Set(paints(byId.get('arrow-b')!.html).map(low))].filter((c) => c !== 'none'),
    ).toEqual([low(t.kit.redStroke)]);
  }, 120_000);

  it('end markers of a toned edge: end-<end>-w and end-<end>-b, sorted with the other end markers', async () => {
    const g = ir(row(4, true), [
      edge('n0', 'n1', { draw: { head: 'open' } }),
      edge('n1', 'n2', { draw: { head: 'open', tone: 'warn' } }),
      edge('n2', 'n3', { draw: { head: 'open', tone: 'bad' } }),
    ]);
    const d = await draw(g);
    const ends = markerIdsOf(d.svg).filter((i) => i.startsWith('end-'));
    expect(ends).toEqual(['end-open-b', 'end-open-e', 'end-open-w']);
    const t = tokensOf('classic', 'light');
    const byId = new Map(markers(d.svg).map((m) => [m.id, m]));
    const colours = (id: string) =>
      [...new Set(paints(byId.get(id)!.html).map(low))].filter((c) => c !== 'none');
    expect(colours('end-open-w')).toEqual([low(t.kit.hlStroke)]);
    expect(colours('end-open-b')).toEqual([low(t.kit.redStroke)]);
    const warn = edgesWithToken(d.svg, 'draw_tone_warn')[0]!;
    expect(markerRefs(warn.html).end).toBe('end-open-w');
  }, 120_000);

  it('a tail end on a toned edge is toned too', async () => {
    const g = ir(row(2, true), [
      edge('n0', 'n1', { draw: { tail: 'circle', head: 'diamond', tone: 'bad' } }),
    ]);
    const d = await draw(g);
    const refs = markerRefs(edgeGroups(d.svg)[0]!.html);
    expect(refs.end).toBe('end-diamond-b');
    expect(refs.start).toBe('end-circle-b');
  }, 60_000);

  it('the toned picture is deterministic, key-order independent and renders to PNG', async () => {
    const a = await draw(sheet(true));
    const b = await draw(sheet(true));
    expect(b.svg).toBe(a.svg);
    const rev = JSON.parse(JSON.stringify(sheet(true)));
    rev.edges.forEach((e: any) => {
      if (e.draw) e.draw = Object.fromEntries(Object.entries(e.draw).reverse());
    });
    expect((await draw(rev)).svg).toBe(a.svg);
    await renderPng(a.svg);
  }, 240_000);
});
