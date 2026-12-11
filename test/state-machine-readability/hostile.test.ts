/* eslint-disable @typescript-eslint/no-explicit-any */
// R22 (hostile text) and the caps of section 6. The lifecycle CANARY with `layout: { spine: true, repeatFinals: true }`
// and one jump leaks nothing into ids, checks, warnings, stats or file names; copy labels hold only the target label
// (or `to ` + it); hostile labels are refused where they are refused today, markup is drawn escaped, long astral labels
// stay whole. Caps: copies <= transitions, a 60-state spine, both inside the render time budget.
import { existsSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RAW_AMP } from '../helpers/authored-kind-fixes.ts';
import { errorOf, hostileCodePoints } from '../helpers/draw.ts';
import {
  AUDIENCES,
  allStrings,
  canary,
  chain,
  cp,
  openLifecycle,
  type Lifecycle,
} from '../helpers/lifecycle.ts';
import { renderPng } from '../helpers/m6.ts';
import { GraphSchema } from '../../src/ir/schema.ts';
import { lowerLifecycle } from '../../src/diagrams/lifecycle-lower.ts';
import { parseLifecycle } from '../../src/diagrams/lifecycle.ts';
import {
  analyse,
  checkProblems,
  expectedIr,
  expectedNewStats,
  fin,
  mini,
  st,
  strip,
  tr,
} from '../helpers/state-machine-readability.ts';

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

const CANARY_WORD = /zqx/i;

/** CANARY plus the new fields: jump on transition 2 (zqxa -> zqxb, carries guard, action, after and by). */
const readableCanary = (audience: (typeof AUDIENCES)[number], happy = false): any => {
  const s = canary(audience);
  s.layout = { spine: true, repeatFinals: true };
  s.transitions[2].jump = true;
  if (happy) s.transitions[0].happy = true;
  return s;
};

describe('R22: the CANARY with layout and a jump', () => {
  for (const audience of AUDIENCES)
    for (const happy of [false, true])
      it(`${audience}${happy ? ', with a happy edge' : ''}: no spec text in checks, warnings, stats or file names`, async () => {
        const spec = readableCanary(audience, happy);
        const v = await lc.validate(spec);
        expect(v.isError, JSON.stringify(v.structuredContent).slice(0, 300)).toBeFalsy();
        for (const x of allStrings(v.structuredContent)) expect(x).not.toMatch(CANARY_WORD);
        expect(checkProblems(v.structuredContent.checks)).toEqual([]);
        const r = await lc.render(spec, { preview: false });
        expect(r.isError, JSON.stringify(r.structuredContent).slice(0, 300)).toBeFalsy();
        const sc = r.structuredContent;
        for (const x of allStrings(sc.checks)) expect(x).not.toMatch(CANARY_WORD);
        for (const x of allStrings(sc.stats)) expect(x).not.toMatch(CANARY_WORD);
        for (const w of sc.warnings ?? []) expect(w).not.toMatch(CANARY_WORD);
        for (const f of sc.files) expect(f.path).not.toMatch(CANARY_WORD);
        expect(sc.stats).toMatchObject(expectedNewStats(spec));
        // the rule fired (not vacuous): no happy edge leaves initial in the first variant
        const codes = sc.checks.items.map((i: any) => i.code);
        if (!happy)
          expect(v.structuredContent.checks.items.map((i: any) => i.code)).toContain(
            'lifecycle-spine-empty',
          );
        else expect(codes).not.toContain('lifecycle-spine-empty');
      }, 120_000);

  it('ids are the state ids, @start and @jump:<from>:<to> only; the copy label is "to " + the target label', async () => {
    const spec = readableCanary('engineer');
    const d = await lc.drawn(spec);
    expect(d.ir.nodes.map((n: any) => n.id)).toEqual([
      '@start',
      'zqxa',
      'zqxb',
      'zqxc',
      '@jump:zqxa:zqxb',
    ]);
    const copy = d.ir.nodes[4];
    expect(copy).toEqual({
      id: '@jump:zqxa:zqxb',
      label: 'to Zqx waiting',
      kind: 'state',
      draw: { shape: 'pill' },
    });
    for (const word of [
      'zqxevent',
      'zqxother',
      'zqxguard',
      'zqxaction',
      'zqxafter',
      'zqxby',
      'zqxlabel',
      'zqxdescription',
      'zqxinternalname',
    ])
      expect(JSON.stringify(copy), word).not.toContain(word);
    expect(d.ir.edges.every((e: any) => e.id === undefined)).toBe(true);
    const plain = await lc.drawn(strip(spec));
    expect(d.ir).toEqual(expectedIr(spec, plain.ir));
  }, 120_000);
});

describe('R22 (C5): invariants of the CANARY variant', () => {
  for (const audience of AUDIENCES)
    it(`${audience}: the saved IR parses, ids are unique, two renders are byte-identical, canary text only in labels`, async () => {
      const spec = readableCanary(audience, true);
      const a = await lc.drawn(spec);
      const b = await lc.drawn(spec);
      expect(GraphSchema.safeParse(a.ir).success).toBe(true);
      const ids = a.ir.nodes.map((n: any) => n.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(b.irText).toBe(a.irText);
      expect(b.svg).toBe(a.svg);
      expect(b.names).toEqual(a.names);
      // outside labels and draw text, only the given state ids carry the canary word
      const stateIds = new Set(['zqxa', 'zqxb', 'zqxc']);
      for (const n of a.ir.nodes) {
        for (const part of String(n.id).split(/[@:]/))
          if (part) expect(stateIds.has(part) || !/zqx/i.test(part), n.id).toBe(true);
        expect(JSON.stringify(n.attrs ?? {})).not.toMatch(CANARY_WORD);
      }
      for (const e of a.ir.edges) expect(e.kind).not.toMatch(CANARY_WORD);
      expect(JSON.stringify(a.ir.provenance)).not.toMatch(CANARY_WORD);
      expect(JSON.stringify(a.ir.meta ?? {})).not.toMatch(CANARY_WORD);
    }, 120_000);
});

describe('R22: hostile labels', () => {
  const REFUSED: [string, string][] = [
    ['bidi override', cp(0x202e)],
    ['zero-width space', cp(0x200b)],
    ['line separator', cp(0x2028)],
    ['NUL', cp(0)],
  ];
  /** A spec whose state m is reached only by a non-fallback jump (so it gets a copy) and is a final copy too. */
  const hostileSpec = (mLabel: string, endLabel = 'Done'): any =>
    mini(
      's',
      [st('s'), st('a'), st('m', { label: mLabel }), fin('end', { label: endLabel })],
      [tr('s', 'a'), tr('s', 'm'), tr('a', 'm', { jump: true }), tr('m', 'end'), tr('a', 'end')],
      { spine: true, repeatFinals: true },
    );

  it('control, bidi, zero-width and separator characters in a jump target label are still refused at the label', async () => {
    for (const [what, ch] of REFUSED) {
      const v = await lc.validate(hostileSpec(`a${ch}b`));
      expect(v.isError, `accepted ${what}`).toBe(true);
      expect(errorOf(v).path, what).toBe('states[2].label');
      const f = await lc.validate(hostileSpec('Fine', `a${ch}b`));
      expect(f.isError, `final accepted ${what}`).toBe(true);
      expect(errorOf(f).path, what).toBe('states[3].label');
    }
  });

  it('markup in target labels is drawn escaped; ids stay clean; the SVG renders a PNG', async () => {
    const mLabel = '<script>x</script> & ]]>';
    const endLabel = '<b>end</b> & "q"';
    const spec = hostileSpec(mLabel, endLabel);
    const d = await lc.drawn(spec);
    expect(d.svg).not.toContain('<script');
    expect(d.svg).not.toContain('<b>');
    expect(d.svg).not.toMatch(RAW_AMP);
    expect(hostileCodePoints(d.svg)).toEqual([]);
    const ids = d.ir.nodes.map((n: any) => n.id);
    expect(ids).toEqual(['@start', 's', 'a', 'm', 'end', '@jump:a:m', '@jump:a:end']);
    for (const id of ids)
      expect(id).toMatch(/^(@start|@jump:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+|[A-Za-z0-9_-]+)$/);
    expect(d.ir.nodes[5].label).toBe(`to ${d.ir.nodes[3].label}`);
    expect(d.ir.nodes[6].label).toBe(d.ir.nodes[4].label);
    await renderPng(d.svg);
  }, 120_000);

  it('a 60 code point astral label: the copy label is "to " + all of it, no broken surrogate', async () => {
    const long = cp(0x1f600).repeat(60);
    const spec = hostileSpec(long, cp(0x1d11e).repeat(60));
    const d = await lc.drawn(spec);
    const copy = d.ir.nodes.find((n: any) => n.id === '@jump:a:m');
    expect(copy.label).toBe(`to ${d.ir.nodes[3].label}`);
    expect(copy.label.isWellFormed()).toBe(true);
    for (const n of d.ir.nodes) expect(n.label.isWellFormed(), n.id).toBe(true);
    expect(hostileCodePoints(d.svg)).toEqual([]);
    await renderPng(d.svg);
  }, 120_000);

  it('labels with @ and : never shape an id', async () => {
    const spec = hostileSpec('@jump:a:end', '@start');
    const d = await lc.drawn(spec);
    const ids = d.ir.nodes.map((n: any) => n.id);
    expect(ids).toEqual(['@start', 's', 'a', 'm', 'end', '@jump:a:m', '@jump:a:end']);
    expect(new Set(ids).size).toBe(ids.length);
  }, 120_000);
});

/** In-process lowering (the seam render_diagram saves); throws on a refused spec. */
const lower = (spec: unknown): any => {
  const p = parseLifecycle(spec);
  if (!p.ok) throw new Error(`refused: ${JSON.stringify(p.issues).slice(0, 400)}`);
  return JSON.parse(JSON.stringify(lowerLifecycle(p.spec)));
};
const outCount = (out: string): number =>
  existsSync(out) ? readdirSync(out, { recursive: true }).length : 0;

/** 60 states p1..p60; `count` jump transitions with distinct pairs into p1 (initial), then p2, p3, ... */
const jumpy = (count: number): any => {
  const states = Array.from({ length: 60 }, (_, i) => st(`p${i + 1}`));
  const transitions: any[] = [];
  for (let t = 1; transitions.length < count; t++)
    for (let f = 1; f <= 60 && transitions.length < count; f++)
      if (f !== t) transitions.push(tr(`p${f}`, `p${t}`, { jump: true }));
  return mini('p1', states, transitions, { spine: true, repeatFinals: true });
};

describe('caps (section 6)', () => {
  it('240 jump transitions over 60 states on the lowering seam: 236 copies, 297 nodes <= 1 + 60 + 240, unique ids, the oracle IR', () => {
    const spec = jumpy(240);
    expect(spec.transitions).toHaveLength(240);
    const a = analyse(spec);
    expect(a.copies.length).toBe(240 - 4); // p2..p5 each keep one fallback arrival
    const got = lower(spec);
    expect(got.nodes.length).toBe(1 + 60 + 236);
    expect(got.nodes.length).toBeLessThanOrEqual(1 + 60 + 240);
    expect(new Set(got.nodes.map((n: any) => n.id)).size).toBe(got.nodes.length);
    expect(got).toEqual(expectedIr(spec, lower(strip(spec))));
  });

  it('render_diagram refuses that 297-node picture with LIMIT_EXCEEDED (the ELK render cap), nothing written', async () => {
    const before = outCount(lc.server.out);
    const r = await lc.render(jumpy(240), { preview: false });
    expect(r.isError).toBe(true);
    expect(errorOf(r).code).toBe('LIMIT_EXCEEDED');
    expect(outCount(lc.server.out)).toBe(before);
  }, 240_000);

  it('a rendered cap case under the ELK cap: 131 jumps give 129 copies, 190 nodes, the oracle IR, unique ids', async () => {
    const spec = jumpy(131);
    const a = analyse(spec);
    expect(a.copies.length).toBe(129); // p2 and p3 keep one fallback arrival each
    const d = await lc.drawn(spec);
    expect(d.ir.nodes.length).toBe(190);
    expect(new Set(d.ir.nodes.map((n: any) => n.id)).size).toBe(d.ir.nodes.length);
    expect(d.sc.stats.jumps).toBe(129);
    expect(d.ir).toEqual(expectedIr(spec, lower(strip(spec))));
    expect(d.sc.checks.counts.info).toBeGreaterThanOrEqual(2); // the two jump fallbacks
  }, 240_000);

  it('a 60-state happy chain: spine 60 states, 60 spine edges (seam and render)', async () => {
    const spec = chain(60);
    for (const t of spec.transitions) t.happy = true;
    spec.layout = { spine: true };
    expect(analyse(spec).spineStates).toHaveLength(60);
    expect(lower(spec).edges.filter((e: any) => e.draw?.spine === true)).toHaveLength(60);
    const d = await lc.drawn(spec);
    expect(d.sc.stats.spine).toBe(60);
    expect(d.ir.edges.filter((e: any) => e.draw?.spine === true)).toHaveLength(60);
  }, 240_000);
});
