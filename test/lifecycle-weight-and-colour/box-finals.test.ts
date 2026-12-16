/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec section 2 (W3-W6) and the box rows of the test table (W4-W7): `layout.finalShape: "box"` lowers every final
// state and every copy of a final to a box with the badge `final` and a tone (the state's own, else `neutral`). Nothing
// else moves. Lowering is read on the in-process seam; the legend row reads a drawn picture.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { legendKeys } from '../helpers/draw.ts';
import { base, openLifecycle, type Lifecycle } from '../helpers/lifecycle.ts';
import { fin, mini, st, tr } from '../helpers/state-machine-readability.ts';
import { ids, keysOf, lazy, lower, nodeOf, patchState, withLayout } from './support.ts';

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

const BOX = { finalShape: 'box' };

describe('W4: BASE with finalShape box', () => {
  const getPlain = lazy(() => lower(base()));
  const getBoxed = lazy(() => lower(withLayout(base(), BOX)));

  it('the finals are { shape: box, badge: final, tone: neutral } and carry no other draw key', () => {
    const boxed = getBoxed();
    for (const id of ['delivered', 'cancelled']) {
      const n = nodeOf(boxed, id);
      expect(n.draw).toEqual({ shape: 'box', badge: 'final', tone: 'neutral' });
      expect(keysOf(n.draw)).toEqual(['shape', 'badge', 'tone']);
      expect(n.kind).toBe('state');
    }
  });

  it('normal states, @start, ids, node order and every edge are exactly as without the option (W5)', () => {
    const plain = getPlain();
    const boxed = getBoxed();
    expect(ids(boxed)).toEqual(ids(plain));
    expect(boxed.edges).toEqual(plain.edges);
    for (const n of plain.nodes)
      if (n.draw?.shape !== 'bullseye') expect(nodeOf(boxed, n.id)).toEqual(n);
    for (const n of plain.nodes)
      if (n.draw?.shape === 'bullseye') {
        const b = nodeOf(boxed, n.id);
        expect(b.id).toBe(n.id);
        expect(b.label).toBe(n.label);
        expect(b.kind).toBe(n.kind);
      }
    expect({ ...boxed, nodes: undefined }).toEqual({ ...plain, nodes: undefined });
  });

  it('finalShape bullseye, or absent, is today: the same IR byte for byte', () => {
    const plain = getPlain();
    const a = JSON.stringify(plain);
    expect(JSON.stringify(lower(withLayout(base(), { finalShape: 'bullseye' })))).toBe(a);
    expect(JSON.stringify(lower(withLayout(base(), { toneArrows: false })))).toBe(a);
    expect(
      JSON.stringify(lower(withLayout(base(), { finalShape: 'bullseye', toneArrows: false }))),
    ).toBe(a);
  });

  it('a choice state and a normal state keep their shapes (diamond, rounded)', () => {
    const spec = base();
    spec.states.push({ id: 'route', label: 'Route', type: 'choice' });
    spec.transitions.push(
      { from: 'paid', to: 'route', event: 'review', by: 'system' },
      { from: 'route', to: 'delivered', guard: 'ok', by: 'system' },
    );
    const g = lower(withLayout(spec, BOX));
    expect(nodeOf(g, 'route').draw.shape).toBe('diamond');
    expect(nodeOf(g, 'paid').draw.shape).toBe('rounded');
    expect(nodeOf(g, 'delivered').draw.shape).toBe('box');
  });
});

describe('W3 and the W5 test row: key order and tones of a box final', () => {
  const spec = (audience?: string): any => {
    const s = base();
    if (audience) s.audience = audience;
    s.states[3] = {
      id: 'delivered',
      label: 'Delivered',
      type: 'final',
      tone: 'good',
      description: 'handed over',
      internalName: 'DELIVERED',
    };
    s.states[4] = {
      id: 'cancelled',
      label: 'Cancelled',
      type: 'final',
      description: 'stopped early',
      internalName: 'CANCELLED',
    };
    return withLayout(s, BOX);
  };

  it('engineer: shape, badge, subtitle, description, tone in this order; own tone good', () => {
    const g = lower(spec('engineer'));
    const d = nodeOf(g, 'delivered').draw;
    expect(keysOf(d)).toEqual(['shape', 'badge', 'subtitle', 'description', 'tone']);
    expect(d).toEqual({
      shape: 'box',
      badge: 'final',
      subtitle: 'DELIVERED',
      description: 'handed over',
      tone: 'good',
    });
  });

  it('a final without tone gets neutral as the last key, after subtitle and description', () => {
    const d = nodeOf(lower(spec()), 'cancelled').draw;
    expect(keysOf(d)).toEqual(['shape', 'badge', 'subtitle', 'description', 'tone']);
    expect(d.tone).toBe('neutral');
    expect(d.subtitle).toBe('CANCELLED');
  });

  for (const audience of ['business', 'external'])
    it(`${audience}: internalName never becomes a subtitle, the rest is the same`, () => {
      const g = lower(spec(audience));
      expect(keysOf(nodeOf(g, 'delivered').draw)).toEqual([
        'shape',
        'badge',
        'description',
        'tone',
      ]);
      expect(JSON.stringify(g)).not.toContain('DELIVERED');
    });

  it('every non-neutral tone survives on a final: good, warn, bad, level-0 and level-4', () => {
    for (const tone of ['good', 'warn', 'bad', 'level-0', 'level-4']) {
      const g = lower(withLayout(patchState(base(), 'cancelled', { tone }), BOX));
      expect(nodeOf(g, 'cancelled').draw.tone, tone).toBe(tone);
      expect(nodeOf(g, 'delivered').draw.tone).toBe('neutral');
    }
  });
});

describe('W4 and the W6 test row: copies of finals are boxes, copies of other states stay pills', () => {
  /** s -> a, s -> b, b -> end, a -> end (end is final, two sources), plus a jump into the normal state m. */
  const spec = (
    endExtra: Record<string, unknown> = {},
    layout: Record<string, unknown> = {},
  ): any =>
    mini(
      's',
      [st('s'), st('a'), st('b'), st('m', { tone: 'warn' }), fin('end', endExtra)],
      [
        tr('s', 'a'),
        tr('s', 'b'),
        tr('s', 'm'),
        tr('a', 'm', { jump: true }),
        tr('b', 'end'),
        tr('a', 'end'),
        tr('m', 'end'),
      ],
      { repeatFinals: true, finalShape: 'box', ...layout },
    );

  it('a copy of a final without tone: { shape: box, badge: final, tone: neutral }, label = target label', () => {
    const g = lower(spec());
    const copies = g.nodes.filter((n: any) => n.id.startsWith('@jump:') && n.id.endsWith(':end'));
    expect(copies.map((n: any) => n.id)).toEqual(['@jump:a:end', '@jump:m:end']);
    for (const c of copies) {
      expect(c).toEqual({
        id: c.id,
        label: nodeOf(g, 'end').label,
        kind: 'state',
        draw: { shape: 'box', badge: 'final', tone: 'neutral' },
      });
      expect(keysOf(c.draw)).toEqual(['shape', 'badge', 'tone']);
    }
  });

  it('a copy of a final with tone good keeps the target tone; no subtitle or description', () => {
    const g = lower(spec({ tone: 'good', description: 'all settled', internalName: 'END' }));
    expect(nodeOf(g, '@jump:a:end').draw).toEqual({ shape: 'box', badge: 'final', tone: 'good' });
    expect(nodeOf(g, 'end').draw.description).toBe('all settled');
    expect(nodeOf(g, 'end').draw.tone).toBe('good');
  });

  it('a jump copy of a normal state stays a pill with the target tone (R8 unchanged)', () => {
    const g = lower(spec());
    expect(nodeOf(g, '@jump:a:m')).toEqual({
      id: '@jump:a:m',
      label: 'to m state',
      kind: 'state',
      draw: { shape: 'pill', tone: 'warn' },
    });
  });

  it('without finalShape the same spec has bullseye copies and the same ids, targets and order (W5)', () => {
    const boxed = lower(spec());
    const plain = lower(spec({}, { finalShape: 'bullseye' }));
    expect(ids(boxed)).toEqual(ids(plain));
    expect(boxed.edges).toEqual(plain.edges);
    expect(nodeOf(plain, '@jump:a:end').draw).toEqual({ shape: 'bullseye', badge: 'final' });
  });
});

describe('W6 and the W7 test row: neutral has no letter and no legend entry', () => {
  it('box finals only, legend auto: no tone:neutral legend key and no neutral tone mark', async () => {
    const spec = withLayout(base(), BOX);
    const d = await lc.drawn(spec);
    expect(legendKeys(d.svg)).not.toContain('tone:neutral');
    expect(d.svg).not.toContain('data-tone="neutral"');
    expect(d.svg).not.toMatch(/draw_tone_neutral/);
    expect(d.sc.stats).toMatchObject({ states: 5, finals: 2 });
    const plain = await lc.drawn(base());
    expect(legendKeys(d.svg)).toEqual(legendKeys(plain.svg));
  }, 120_000);

  it('a final with tone good keeps its mark and its legend entry', async () => {
    const spec = withLayout(patchState(base(), 'delivered', { tone: 'good' }), BOX);
    const d = await lc.drawn(spec);
    expect(legendKeys(d.svg)).toContain('tone:good');
    expect(d.svg).toContain('data-tone="good"');
    expect(d.svg).not.toContain('data-tone="neutral"');
  }, 120_000);

  it('a box final is drawn: the picture differs from the bullseye picture and is a valid SVG', async () => {
    const a = await lc.drawn(withLayout(base(), BOX));
    const b = await lc.drawn(base());
    expect(a.svg.startsWith('<svg')).toBe(true);
    expect(a.svg).not.toBe(b.svg);
    expect(a.ir.nodes.filter((n: any) => n.draw?.shape === 'box')).toHaveLength(2);
    expect(a.ir.nodes.filter((n: any) => n.draw?.shape === 'bullseye')).toHaveLength(0);
  }, 120_000);
});
