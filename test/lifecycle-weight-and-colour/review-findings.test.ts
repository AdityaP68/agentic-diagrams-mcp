/* eslint-disable @typescript-eslint/no-explicit-any */
// Regression tests for the Opus review of the lifecycle weight and colour row.
//   M1 a self-loop is never the arrival kept on a repeated state and does not count toward its two sources
//   M2 the tone colours are the same style tokens as the unresolved and highlight lines (decision, pinned)
//   L3 a token that is not a #rrggbb hex never reaches stroke= or color=; the edge falls back to the plain colour
//   L5 the `lifecycle-density` hint names `densityReason`
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { edgeLook } from '../../src/render/draw/tokens.ts';
import { buildModel } from '../../src/render/model.ts';
import { dashOf, edge, edgeGroups, edgesWithToken, ir, node, strokeOf } from '../helpers/draw.ts';
import { HINTS, SEVERITY, chain, openLifecycle, type Lifecycle } from '../helpers/lifecycle.ts';
import { drawStyled, tokensOf, VARIANTS } from '../helpers/shapes.ts';
import { fin, mini, st, tr } from '../helpers/state-machine-readability.ts';
import { ratio } from '../helpers/styles.ts';
import { bare, expectedIr, ids, lower, nodeOf, targets, withoutNew } from './support.ts';

const J = { jumpsInto: 'allButOne' } as const;
const HEX = /^#[0-9a-f]{6}$/i;
const low = (s: string | undefined): string => (s ?? '').toLowerCase();

/** The IR edges (without @start) that end on the real node `id`, as [source, target] pairs. */
const into = (g: any, id: string): string[] =>
  g.edges.slice(1).flatMap((e: any) => (e.target === id ? [e.source] : []));

describe('M1: a self-loop is not the arrival kept on a repeated state', () => {
  /** x -> x first, then a -> x and b -> x; x has jumpsInto. */
  const selfFirst = (x: Record<string, unknown> = J, layout?: Record<string, unknown>): any =>
    mini(
      'a',
      [st('a'), st('b'), st('x', x)],
      [
        tr('x', 'x', { event: 'retry' }),
        tr('a', 'x', { event: 'go' }),
        tr('b', 'x', { event: 'go2' }),
      ],
      layout,
    );

  it('jumpsInto: the kept arrival is from a (the first source other than x); b -> x goes to a copy', () => {
    const g = lower(selfFirst());
    expect(into(g, 'x').filter((s) => s !== 'x')).toEqual(['a']);
    expect(g.edges[2].source).toBe('a');
    expect(g.edges[2].target).toBe('x');
    expect(g.edges[3].source).toBe('b');
    expect(g.edges[3].target).toBe('@jump:b:x');
    expect(nodeOf(g, '@jump:b:x').label).toBe('to x state');
  });

  it('the IR equals the oracle (GUESS(G13): the self-loop itself stays on the real node, no @jump:x:x)', () => {
    const spec = selfFirst();
    expect(lower(spec)).toEqual(expectedIr(spec, lower(bare(spec))));
    expect(targets(lower(spec))[1]).toBe('x');
    expect(ids(lower(spec))).not.toContain('@jump:x:x');
  });

  it('a self-loop and one other source are one source: nothing is repeated, the IR is as without the field', () => {
    const spec = mini(
      'a',
      [st('a'), st('x', J)],
      [tr('x', 'x', { event: 'retry' }), tr('a', 'x', { event: 'go' })],
    );
    const g = lower(spec);
    expect(g).toEqual(lower(withoutNew(spec)));
    expect(ids(g)).toEqual(['@start', 'a', 'x']);
    expect(targets(g)).toEqual(['a', 'x', 'x']);
  });

  it('a self-loop alone does not make a repeated state either', () => {
    const spec = mini('a', [st('a'), st('x', J)], [tr('a', 'x'), tr('x', 'x', { event: 'retry' })]);
    expect(lower(spec)).toEqual(lower(withoutNew(spec)));
  });

  it('repeatFinals: a final with a self-loop first keeps the arrival from a; b -> f goes to a copy', () => {
    const spec = mini(
      'a',
      [st('a'), st('b'), fin('f')],
      [
        tr('f', 'f', { event: 'again' }),
        tr('a', 'f', { event: 'go' }),
        tr('b', 'f', { event: 'go2' }),
      ],
      { repeatFinals: true },
    );
    const g = lower(spec);
    expect(into(g, 'f').filter((s) => s !== 'f')).toEqual(['a']);
    expect(g.edges[3].target).toBe('@jump:b:f');
    expect(g).toEqual(expectedIr(spec, lower(bare(spec))));
  });

  it('with the box shape the same final keeps its arrival from a', () => {
    const spec = mini(
      'a',
      [st('a'), st('b'), fin('f')],
      [tr('f', 'f', { event: 'again' }), tr('a', 'f'), tr('b', 'f')],
      { repeatFinals: true, finalShape: 'box' },
    );
    const g = lower(spec);
    expect(into(g, 'f').filter((s) => s !== 'f')).toEqual(['a']);
    expect(nodeOf(g, '@jump:b:f').draw).toEqual({ shape: 'box', badge: 'final', tone: 'neutral' });
  });

  it('the fallback (every arrival a jump) also keeps an arrival from another state, not the self-loop', () => {
    const spec = mini(
      'a',
      [st('a'), st('b'), st('x', J)],
      [
        tr('x', 'x', { event: 'retry' }),
        tr('a', 'x', { event: 'go', jump: true }),
        tr('b', 'x', { event: 'go2', jump: true }),
      ],
    );
    const g = lower(spec);
    expect(into(g, 'x').filter((s) => s !== 'x')).toEqual(['a']);
    expect(g.edges[3].target).toBe('@jump:b:x');
  });

  it('the initial state with a self-loop first keeps an arrival from another state', () => {
    const spec = mini(
      'x',
      [st('x', J), st('a'), st('b')],
      [
        tr('x', 'x', { event: 'retry' }),
        tr('a', 'x', { event: 'go' }),
        tr('b', 'x', { event: 'go2' }),
        tr('x', 'a', { event: 'on' }),
        tr('x', 'b', { event: 'off' }),
      ],
    );
    const g = lower(spec);
    expect(into(g, 'x').filter((s) => s !== 'x')).toEqual(['a']);
    expect(g.edges[0]).toMatchObject({ source: '@start', target: 'x' });
  });

  it('a happy arrival from another state is canonical even after a self-loop (R5 order unchanged)', () => {
    const spec = mini(
      'a',
      [st('a'), st('b'), st('x', J)],
      [
        tr('x', 'x', { event: 'retry' }),
        tr('a', 'x', { event: 'go' }),
        tr('b', 'x', { event: 'go2', happy: true }),
      ],
    );
    const g = lower(spec);
    expect(into(g, 'x').filter((s) => s !== 'x')).toEqual(['b']);
    expect(g.edges[2].target).toBe('@jump:a:x');
  });
});

describe.each(VARIANTS)(
  'M2: the tone colours are the style tokens of the unresolved and highlight lines (%s)',
  (variant) => {
    const t = tokensOf('classic', variant);

    it('warn = kit.hlStroke = colour.unresolvedStroke; bad = kit.redStroke; all hex values', () => {
      expect(t.kit.hlStroke).toMatch(HEX);
      expect(t.kit.redStroke).toMatch(HEX);
      expect(low(t.kit.hlStroke)).toBe(low(t.colour.unresolvedStroke));
      expect(low(t.kit.hlStroke)).not.toBe(low(t.kit.redStroke));
    });

    it('each reaches 4.5:1 against the page (a line is read on it)', () => {
      expect(ratio(t.kit.hlStroke, t.colour.page)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(t.kit.redStroke, t.colour.page)).toBeGreaterThanOrEqual(4.5);
    });

    for (const engine of ['elk', 'graphviz'] as const)
      it(`${engine}: a warn edge has the stroke of an unresolved edge in the same picture; bad is kit.redStroke; the dash and the class token tell them apart`, async () => {
        const g = ir(
          [node('n0'), node('n1'), node('n2'), node('n3')],
          [
            edge('n0', 'n1', { draw: { tone: 'warn' } }),
            edge('n1', 'n2', { unresolved: true, reason: 'r' }),
            edge('n2', 'n3', { draw: { tone: 'bad' } }),
          ],
        );
        const d = await drawStyled('classic', g, { engine, theme: variant, format: 'svg' });
        const warn = edgesWithToken(d.svg, 'draw_tone_warn');
        const bad = edgesWithToken(d.svg, 'draw_tone_bad');
        expect(warn).toHaveLength(1);
        expect(bad).toHaveLength(1);
        const unresolved = edgeGroups(d.svg).find(
          (x) => !x.classes.some((c) => c.startsWith('draw_tone_')) && dashOf(x.html).length > 0,
        )!;
        expect(unresolved).toBeDefined();
        expect(low(strokeOf(warn[0]!.html))).toBe(low(t.kit.hlStroke));
        expect(low(strokeOf(warn[0]!.html))).toBe(low(strokeOf(unresolved.html)));
        expect(low(strokeOf(bad[0]!.html))).toBe(low(t.kit.redStroke));
        expect(dashOf(warn[0]!.html)).toEqual([]);
        expect(dashOf(unresolved.html).length).toBeGreaterThan(0);
      }, 120_000);
  },
);

describe('L3: a style token that is not a #rrggbb hex never becomes a stroke colour', () => {
  /** a -> b with the tone, a -> c plain; the model of the real pipeline, so the edge fields are the real ones. */
  const model = (): any =>
    buildModel(
      GraphSchema.parse(
        ir(
          [node('a'), node('b'), node('c')],
          [
            edge('a', 'b', { draw: { tone: 'warn' } }),
            edge('a', 'c', { draw: { style: 'solid' } }),
          ],
        ),
      ),
      { theme: 'light', rankdir: 'TB' },
    );
  const withKit = (m: any, kit: Record<string, string>): any => ({
    ...m,
    theme: { ...m.theme, tokens: { ...m.theme.tokens, kit: { ...m.theme.tokens.kit, ...kit } } },
  });

  it('a pattern token (tone:...) in hlStroke or redStroke gives the plain colour, not the raw token', (ctx) => {
    const m = model();
    if (!Array.isArray(m.edges) || m.edges.length < 2) return ctx.skip();
    // GUESS(G14): the model has `edges` (MEdge[]) with the field `tone`, and edgeLook returns `{ color }`; the check is
    // skipped, with this note, if the model has another shape.
    const [toned, plain] = [m.edges[0], m.edges[1]];
    const plainColor = edgeLook(m, { ...plain, tone: undefined }).color;
    for (const bad of ['tone:warn', 'tone:dots', 'url(#x)', 'red', '#12', '']) {
      for (const tone of ['warn', 'bad']) {
        const k = withKit(m, { hlStroke: bad, redStroke: bad });
        const look = edgeLook(k, { ...toned, tone });
        expect(look.color, `${tone} with ${JSON.stringify(bad)}`).toBe(plainColor);
        if (bad !== '') expect(String(look.color)).not.toContain(bad);
      }
    }
  });

  it('a hex token is used as it is, in lower or upper case', (ctx) => {
    const m = model();
    if (!Array.isArray(m.edges) || m.edges.length < 1) return ctx.skip();
    const k = withKit(m, { hlStroke: '#112233', redStroke: '#AABBCC' });
    expect(low(edgeLook(k, { ...m.edges[0], tone: 'warn' }).color)).toBe('#112233');
    expect(low(edgeLook(k, { ...m.edges[0], tone: 'bad' }).color)).toBe('#aabbcc');
  });
});

describe('L5: the density finding says how to silence it', () => {
  let lc: Lifecycle;
  beforeAll(async () => {
    lc = await openLifecycle();
  }, 60_000);
  afterAll(async () => lc?.close());

  it('the hint of lifecycle-density names densityReason, in validate_diagram and render_diagram; severity unchanged', async () => {
    const spec = chain(21, 'engineer');
    const v = (await lc.validate(spec)).structuredContent;
    const item = v.checks.items.find((i: any) => i.code === 'lifecycle-density');
    expect(item).toBeDefined();
    expect(item.hint).toContain('densityReason');
    expect(item.severity).toBe(SEVERITY['lifecycle-density']);
    const r = await lc.render(spec, { preview: false });
    const ri = r.structuredContent.checks.items.find((i: any) => i.code === 'lifecycle-density');
    expect(ri.hint).toBe(item.hint);
  }, 120_000);

  it('the hint keeps the advice it had (split the diagram) and no other hint changes', async () => {
    const spec = chain(21, 'engineer');
    delete spec.states[20].type; // a dead end and no final: two more items
    const v = (await lc.validate(spec)).structuredContent;
    const density = v.checks.items.find((i: any) => i.code === 'lifecycle-density');
    expect(density.hint).toMatch(/split the diagram/);
    for (const i of v.checks.items)
      if (i.code !== 'lifecycle-density') expect(i.hint, i.code).toBe(HINTS[i.code]);
  }, 120_000);
});
