/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec text never reaches a check result (spec section 3, "every string in an item is a fixed code, ... or a path"):
// the CANARY spec of section 5 holds `zqx` plus the field name in every id and text field and fires every live rule.
// Run through both tools, for every audience, with and without noFinalReason; also through the density canary.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AUDIENCES,
  allStrings,
  canary,
  canaryChain,
  openLifecycle,
  oracle,
  plain,
  sortedFindings,
  wellFormedChecks,
  type Lifecycle,
} from '../helpers/lifecycle.ts';

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

const CANARY_WORD = /zqx/i;

describe('CANARY through validate_diagram', () => {
  for (const audience of AUDIENCES)
    for (const reason of [false, true])
      it(`${audience}${reason ? ', with noFinalReason' : ''}: findings fire, no spec text in the result`, async () => {
        const spec = canary(audience, { noFinalReason: reason });
        const v = await lc.validate(spec);
        expect(v.isError, JSON.stringify(v.structuredContent)).toBeFalsy();
        const sc = v.structuredContent;
        expect(JSON.stringify(sc.checks)).not.toMatch(CANARY_WORD);
        expect(JSON.stringify(sc.stats)).not.toMatch(CANARY_WORD);
        expect(JSON.stringify(sc)).not.toMatch(CANARY_WORD);
        for (const s of allStrings(sc.checks)) expect(s).not.toMatch(CANARY_WORD);
        expect(wellFormedChecks(sc.checks, 100)).toEqual([]);
        // the rules really fired (so the test is not vacuous), exactly as the rule table says
        expect(plain(sc.checks.items)).toEqual(sortedFindings(oracle(spec)));
        const codes = new Set(sc.checks.items.map((i: any) => i.code));
        for (const c of [
          'lifecycle-reachable',
          'lifecycle-no-dead-end',
          'lifecycle-deterministic',
          'lifecycle-state-names',
        ])
          expect(codes.has(c), c).toBe(true);
        expect(codes.has('lifecycle-final-marked')).toBe(!reason);
        expect(codes.has('lifecycle-trigger-stated')).toBe(audience !== 'engineer');
        expect(sc.valid).toBe(false);
      });

  it('the duplicate transition is reported by index only, related to the first', async () => {
    const v = await lc.validate(canary('business'));
    const det = v.structuredContent.checks.items.find(
      (i: any) => i.code === 'lifecycle-deterministic',
    );
    expect(det.path).toBe('transitions[1]');
    expect(det.related).toEqual(['transitions[0]']);
  });
});

describe('CANARY through render_diagram', () => {
  for (const audience of AUDIENCES)
    for (const reason of [false, true])
      it(`${audience}${reason ? ', with noFinalReason' : ''}: checks, warnings, stats and file names stay free of spec text`, async () => {
        const spec = canary(audience, { noFinalReason: reason });
        const r = await lc.render(spec, { preview: false });
        expect(r.isError, JSON.stringify(r.structuredContent ?? r).slice(0, 500)).toBeFalsy();
        const sc = r.structuredContent;
        expect(JSON.stringify(sc.checks)).not.toMatch(CANARY_WORD);
        expect(JSON.stringify(sc.stats)).not.toMatch(CANARY_WORD);
        for (const w of sc.warnings ?? []) expect(w).not.toMatch(CANARY_WORD);
        for (const f of sc.files) {
          expect(f.path.split('/').pop()).not.toMatch(CANARY_WORD);
          expect(f.path).not.toMatch(CANARY_WORD);
        }
        expect(wellFormedChecks(sc.checks, 10)).toEqual([]);
        expect(sc.checks.items.length).toBeGreaterThan(3);
        expect(sc.warnings ?? []).toContain(`${sc.checks.counts.error} check error(s): see checks`);
      });

  it('the picture is drawn although there are check errors', async () => {
    const d = await lc.drawn(canary('engineer'));
    expect(d.svg.startsWith('<svg')).toBe(true);
    expect(d.png?.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(d.sc.stats.states).toBe(3);
  });
});

describe('CANARY text and the picture', () => {
  it('engineer: guard, action and internalName are in the lowered IR (and so can be drawn)', async () => {
    const d = await lc.drawn(canary('engineer'));
    const ir = JSON.stringify(d.ir);
    expect(ir).toContain('zqxguard');
    expect(ir).toContain('zqxaction');
    expect(ir).toContain('zqxinternalname');
    const labels = d.ir.edges.map((e: any) => e.label);
    expect(labels).toContain('zqxother [zqxguard] / zqxaction (after zqxafter)');
  });
  for (const audience of ['business', 'external'] as const)
    it(`${audience}: guard, action and internalName are absent from the IR and from the picture`, async () => {
      const d = await lc.drawn(canary(audience));
      for (const word of ['zqxguard', 'zqxaction', 'zqxinternalname']) {
        expect(d.irText, `${word} in the IR`).not.toContain(word);
        expect(d.svg.toLowerCase(), `${word} in the SVG`).not.toContain(word);
      }
      const labels = d.ir.edges.map((e: any) => e.label);
      expect(labels).toContain('zqxother (zqxby, after zqxafter)');
    });
  it('ids are never built from labels or events: only the start node and the three given ids', async () => {
    const d = await lc.drawn(canary('engineer'));
    expect(d.ir.nodes.map((n: any) => n.id).sort()).toEqual(['@start', 'zqxa', 'zqxb', 'zqxc']);
    expect(d.ir.edges.every((e: any) => e.id === undefined)).toBe(true);
    expect(d.ir.meta ?? {}).toEqual({});
  });
});

describe('the density canary (external CHAIN(11) with labels `Zqx phase i`)', () => {
  it('fires density through both tools and leaks nothing', async () => {
    const spec = canaryChain();
    const v = (await lc.validate(spec)).structuredContent;
    expect(v.checks.items.map((i: any) => i.code)).toEqual(['lifecycle-density']);
    expect(JSON.stringify(v)).not.toMatch(CANARY_WORD);
    const r = await lc.render(spec, { preview: false });
    expect(r.isError).toBeFalsy();
    expect(JSON.stringify(r.structuredContent.checks)).not.toMatch(CANARY_WORD);
    expect(JSON.stringify(r.structuredContent.stats)).not.toMatch(CANARY_WORD);
    expect(r.structuredContent.stats.states).toBe(11);
  });
});
