/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec section 6 (W17-W19) and the W21, W25 rows: no new text reaches the output (the only new tokens are fixed words
// and marker ids), copy labels are target labels, ids are built from state ids only, the caps hold (copies <= transitions,
// IR nodes <= 1 + 60 + 240), the lowering stays linear and the bytes depend only on the input.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { RAW_AMP } from '../helpers/authored-kind-fixes.ts';
import { errorOf, hostileCodePoints } from '../helpers/draw.ts';
import {
  AUDIENCES,
  allStrings,
  canary,
  cp,
  openLifecycle,
  reordered,
  type Lifecycle,
} from '../helpers/lifecycle.ts';
import { renderPng } from '../helpers/m6.ts';
import { fin, mini, st, tr } from '../helpers/state-machine-readability.ts';
import { analyse, bare, expectedIr, ids, lower, nodeOf } from './support.ts';

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

const CANARY_WORD = /zqx/i;
const DENSITY_WORD = 'zqxdensity';

/** CANARY plus every new field: a bad state with two sources and jumpsInto, a toned final, box finals, tone arrows. */
const weightedCanary = (audience: (typeof AUDIENCES)[number]): any => {
  const s = canary(audience);
  s.layout = { finalShape: 'box', toneArrows: true, repeatFinals: true };
  s.densityReason = DENSITY_WORD;
  s.states[1].jumpsInto = 'allButOne';
  s.states[1].tone = 'bad';
  s.states.push(
    { id: 'zqxd', label: 'Zqx closed', type: 'final', tone: 'warn' },
    { id: 'zqxe', label: 'Zqx dropped', type: 'final' },
  );
  s.transitions.push(
    { from: 'zqxc', to: 'zqxb', event: 'zqxevent2' },
    { from: 'zqxa', to: 'zqxd', event: 'zqxend' },
    { from: 'zqxc', to: 'zqxd', event: 'zqxend2' },
    { from: 'zqxa', to: 'zqxe', event: 'zqxdrop' },
  );
  return s;
};

const FIXED = {
  nodeShape: new Set(['circle', 'rounded', 'bullseye', 'diamond', 'pill', 'box']),
  badge: new Set(['final']),
  tone: new Set([
    'good',
    'warn',
    'bad',
    'neutral',
    'level-0',
    'level-1',
    'level-2',
    'level-3',
    'level-4',
  ]),
  edgeTone: new Set(['warn', 'bad']),
};

describe('W21: the CANARY with every new field', () => {
  for (const audience of AUDIENCES)
    it(`${audience}: the reason is nowhere; ids are state ids only; new draw tokens are fixed words`, async () => {
      const spec = weightedCanary(audience);
      const d = await lc.drawn(spec);
      // the reason: not in the IR, the picture, the result, the file names
      expect(d.irText).not.toContain(DENSITY_WORD);
      expect(d.svg).not.toContain(DENSITY_WORD);
      expect(JSON.stringify(d.sc)).not.toContain(DENSITY_WORD);
      for (const f of d.files) expect(f.path).not.toMatch(CANARY_WORD);
      for (const w of d.sc.warnings ?? []) expect(w).not.toMatch(CANARY_WORD);
      for (const x of allStrings(d.sc.checks)) expect(x).not.toMatch(CANARY_WORD);
      for (const x of allStrings(d.sc.stats)) expect(x).not.toMatch(CANARY_WORD);
      const v = await lc.validate(spec);
      expect(JSON.stringify(v.structuredContent)).not.toContain(DENSITY_WORD);
      for (const x of allStrings(v.structuredContent.checks)) expect(x).not.toMatch(CANARY_WORD);

      // the IR is valid, ids unique and built from state ids
      expect(GraphSchema.safeParse(d.ir).success).toBe(true);
      const all = ids(d.ir);
      expect(new Set(all).size).toBe(all.length);
      for (const id of all) expect(id, id).toMatch(/^(@start|@jump:zqx[a-e]:zqx[a-e]|zqx[a-e])$/);
      expect(all.filter((i) => i.startsWith('@jump:'))).toEqual(
        analyse(spec).copies.map((c) => c.id),
      );
      expect(all).toContain('@jump:zqxc:zqxb');

      // canary text only in labels and the existing text fields; fixed words everywhere else
      for (const n of d.ir.nodes) {
        expect(JSON.stringify(n.attrs ?? {})).not.toMatch(CANARY_WORD);
        expect(n.kind).not.toMatch(CANARY_WORD);
        if (n.draw?.shape !== undefined) expect(FIXED.nodeShape.has(n.draw.shape), n.id).toBe(true);
        if (n.draw?.badge !== undefined) expect(FIXED.badge.has(n.draw.badge), n.id).toBe(true);
        if (n.draw?.tone !== undefined) expect(FIXED.tone.has(n.draw.tone), n.id).toBe(true);
        if (n.id.startsWith('@jump:')) {
          const real = nodeOf(d.ir, n.id.split(':')[2]!);
          expect([real.label, `to ${real.label}`], n.id).toContain(n.label);
          expect(
            Object.keys(n.draw).every((k) => ['shape', 'badge', 'tone'].includes(k)),
            n.id,
          ).toBe(true);
        }
      }
      for (const e of d.ir.edges) {
        expect(e.kind).not.toMatch(CANARY_WORD);
        if (e.draw?.tone !== undefined) expect(FIXED.edgeTone.has(e.draw.tone)).toBe(true);
        expect(e.id).toBeUndefined();
      }
      expect(JSON.stringify(d.ir.provenance)).not.toMatch(CANARY_WORD);
      expect(JSON.stringify(d.ir.meta ?? {})).not.toMatch(CANARY_WORD);

      // the new fields did their work (the test is not vacuous) and the picture is sound
      expect(d.ir.nodes.filter((n: any) => n.draw?.shape === 'box').length).toBeGreaterThanOrEqual(
        2,
      );
      expect(d.ir.edges.some((e: any) => e.draw?.tone === 'bad')).toBe(true);
      expect(hostileCodePoints(d.svg)).toEqual([]);
      await renderPng(d.svg);
    }, 120_000);

  it('the whole IR equals the oracle, and two renders (also with every key order reversed) are byte-identical', async () => {
    const spec = weightedCanary('engineer');
    const a = await lc.drawn(spec);
    const b = await lc.drawn(spec);
    const c = await lc.drawn(reordered(spec));
    expect(a.ir).toEqual(expectedIr(spec, lower(bare(spec))));
    expect(b.svg).toBe(a.svg);
    expect(b.irText).toBe(a.irText);
    expect(c.svg).toBe(a.svg);
    expect(c.irText).toBe(a.irText);
    expect(c.names).toEqual(a.names);
  }, 240_000);
});

describe('W17: hostile labels on box finals and on their copies', () => {
  const evilFinal = '<b>end</b> & "q" ]]>';
  const spec = (label: string): any =>
    mini(
      's',
      [
        st('s', { tone: 'warn' }),
        st('a'),
        st('b', { jumpsInto: 'allButOne' }),
        fin('end', { label }),
      ],
      [tr('s', 'a'), tr('s', 'b'), tr('a', 'b'), tr('a', 'end'), tr('b', 'end')],
      { finalShape: 'box', toneArrows: true, repeatFinals: true },
    );

  it('markup is drawn escaped, ids stay clean, the PNG renders', async () => {
    const d = await lc.drawn(spec(evilFinal));
    expect(d.svg).not.toContain('<b>');
    expect(d.svg).not.toMatch(RAW_AMP);
    expect(hostileCodePoints(d.svg)).toEqual([]);
    for (const id of ids(d.ir))
      expect(id).toMatch(/^(@start|@jump:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+|[A-Za-z0-9_-]+)$/);
    const copy = d.ir.nodes.find((n: any) => n.id === '@jump:b:end');
    expect(copy.label).toBe(nodeOf(d.ir, 'end').label);
    expect(copy.draw).toEqual({ shape: 'box', badge: 'final', tone: 'neutral' });
    await renderPng(d.svg);
  }, 120_000);

  it('a 60 code point astral label on a box final: the copy label is the whole label, no broken surrogate', async () => {
    const d = await lc.drawn(spec(cp(0x1d11e).repeat(60)));
    for (const n of d.ir.nodes) expect(n.label.isWellFormed(), n.id).toBe(true);
    expect(d.ir.nodes.find((n: any) => n.id === '@jump:b:end').label).toBe(
      nodeOf(d.ir, 'end').label,
    );
    await renderPng(d.svg);
  }, 120_000);

  it('control, bidi and separator characters are still refused at the label with the new fields present', async () => {
    for (const ch of [cp(0x202e), cp(0x200b), cp(0x2028), cp(0)]) {
      const v = await lc.validate(spec(`a${ch}b`));
      expect(v.isError).toBe(true);
      expect(errorOf(v).path).toBe('states[3].label');
    }
  });

  it('ids with @ or : in labels never shape an id', async () => {
    const d = await lc.drawn(spec('@jump:a:end'));
    const all = ids(d.ir);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toEqual(['@start', 's', 'a', 'b', 'end', '@jump:a:b', '@jump:b:end']);
    expect(
      all.every((i) => /^(@start|@jump:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+|[A-Za-z0-9_-]+)$/.test(i)),
    ).toBe(true);
  }, 120_000);
});

describe('W25: bounds', () => {
  /** 60 states p1..p60, 240 transitions: each state sends to the next four (mod 60), so every state has four sources. */
  const ring = (): any => {
    const states = Array.from({ length: 60 }, (_, i) =>
      st(`p${i + 1}`, { jumpsInto: 'allButOne' }),
    );
    const transitions: any[] = [];
    for (let i = 0; i < 60; i++)
      for (let k = 1; k <= 4; k++) transitions.push(tr(`p${i + 1}`, `p${((i + k) % 60) + 1}`));
    return mini('p1', states, transitions);
  };

  it('240 transitions from 60 sources, every state jumpsInto: copies <= transitions, unique ids, the oracle IR', () => {
    const spec = ring();
    expect(spec.transitions).toHaveLength(240);
    const a = analyse(spec);
    expect(a.copies.length).toBe(180); // each of the 60 states keeps exactly one of its four arrivals
    expect(a.copies.length).toBeLessThanOrEqual(240);
    const t0 = performance.now();
    const g = lower(spec);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(5_000);
    expect(g.nodes).toHaveLength(1 + 60 + 180);
    expect(g.nodes.length).toBeLessThanOrEqual(1 + 60 + 240);
    expect(g.edges).toHaveLength(241);
    expect(new Set(ids(g)).size).toBe(g.nodes.length);
    expect(GraphSchema.safeParse(g).success).toBe(true);
    expect(g).toEqual(expectedIr(spec, lower(bare(spec))));
  });

  it('with every new field on at once the same ring is still bounded and the lowering is deterministic', () => {
    const spec = ring();
    spec.layout = { finalShape: 'box', toneArrows: true };
    spec.states.forEach(
      (s: any, i: number) => (s.tone = i % 3 === 0 ? 'bad' : i % 3 === 1 ? 'warn' : 'good'),
    );
    spec.densityReason = 'a ring on purpose';
    const a = lower(spec);
    const b = lower(spec);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.nodes.length).toBeLessThanOrEqual(1 + 60 + 240);
    expect(a.edges.filter((e: any) => e.draw?.tone !== undefined).length).toBe(160);
    expect(a).toEqual(expectedIr(spec, lower(bare(spec))));
  });

  // GUESS(G7): 241 nodes may be over the ELK render cap; the only accepted refusal is LIMIT_EXCEEDED (as for 297 nodes today)
  it('render_diagram on the ring: a picture within the render time budget, or the existing size refusal, nothing else', async () => {
    const r = await lc.render(ring(), { preview: false });
    if (r.isError) expect(errorOf(r).code).toBe('LIMIT_EXCEEDED');
    else {
      expect(r.structuredContent.stats.jumps).toBe(180);
      expect(r.structuredContent.stats.states).toBe(60);
    }
  }, 240_000);
});
