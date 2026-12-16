/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec section 5 (W15, W16) and the W20 row: `densityReason` silences `lifecycle-density` (both measures) for every
// audience in render_diagram and validate_diagram, changes no other check, and never reaches the IR, the picture, the
// file names, the stats, the check items or the warnings. Without it everything is as today.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AUDIENCES,
  CAPS,
  allStrings,
  base,
  canary,
  canaryChain,
  chain,
  clone,
  countsOf,
  fan,
  openLifecycle,
  oracle,
  plain,
  sortedFindings,
  wellFormedChecks,
  type Audience,
  type Lifecycle,
} from '../helpers/lifecycle.ts';

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

const REASON = 'one engineer reference sheet';
const DENSITY = 'lifecycle-density';
const withReason = (spec: any, reason = REASON): any => ({ ...clone(spec), densityReason: reason });
const densityItems = (checks: any): any[] => checks.items.filter((i: any) => i.code === DENSITY);

/** CHAIN(n) plus parallel transitions until the transitions exceed the audience cap too: both measures fire. */
function both(audience: Audience): any {
  const s = chain(CAPS[audience].states + 1, audience);
  const extra = CAPS[audience].transitions + 1 - s.transitions.length;
  for (let i = 0; i < extra; i++)
    s.transitions.push({ from: 'p1', to: 'p2', event: `alt ${i + 1}`, by: 'system' });
  return s;
}
/** The cases of the W20 row for every audience: one measure each, then both. */
const CASES: { name: string; spec: any; paths: string[] }[] = AUDIENCES.flatMap((a) => [
  {
    name: `${a} CHAIN(${CAPS[a].states + 1})`,
    spec: chain(CAPS[a].states + 1, a),
    paths: ['states'],
  },
  {
    name: `${a} FAN(${CAPS[a].transitions - 1})`,
    spec: fan(CAPS[a].transitions - 1, a),
    paths: ['transitions'],
  },
  { name: `${a} both measures`, spec: both(a), paths: ['states', 'transitions'] },
]);

describe('W20: without densityReason, as today', () => {
  for (const c of CASES)
    it(`${c.name}: one warn per exceeded measure, through both tools`, async () => {
      const v = (await lc.validate(c.spec)).structuredContent;
      expect(densityItems(v.checks).map((i: any) => i.path)).toEqual(c.paths);
      for (const i of densityItems(v.checks)) expect(i.severity).toBe('warn');
      const r = await lc.render(c.spec, { preview: false });
      expect(r.isError).toBeFalsy();
      expect(densityItems(r.structuredContent.checks).map((i: any) => i.path)).toEqual(c.paths);
    }, 120_000);
});

describe('W15 and the W20 row: with densityReason, no lifecycle-density item at all', () => {
  for (const c of CASES)
    it(`${c.name}: validate_diagram and render_diagram report none, nothing else changes`, async () => {
      const spec = withReason(c.spec);
      const v = (await lc.validate(spec)).structuredContent;
      expect(densityItems(v.checks)).toEqual([]);
      const want = sortedFindings(oracle(spec)).filter((f) => f.code !== DENSITY);
      expect(plain(v.checks.items)).toEqual(want);
      expect(v.checks.counts).toEqual(countsOf(want));
      expect(v.checks.total).toBe(want.length);
      expect(wellFormedChecks(v.checks, 100)).toEqual([]);
      const r = await lc.render(spec, { preview: false });
      expect(r.isError, JSON.stringify(r.structuredContent).slice(0, 300)).toBeFalsy();
      expect(densityItems(r.structuredContent.checks)).toEqual([]);
      expect(r.structuredContent.checks.counts).toEqual(countsOf(want));
      expect(r.structuredContent.stats.states).toBe(c.spec.states.length);
    }, 120_000);

  it('the picture is drawn in full: nothing is dropped (external CHAIN(11) keeps its 11 state nodes)', async () => {
    const d = await lc.drawn(withReason(chain(11, 'external')));
    expect(d.sc.stats.states).toBe(11);
    expect(d.ir.nodes.filter((n: any) => n.kind === 'state')).toHaveLength(11);
  }, 120_000);

  it('a choice state does not count, as before: external CHAIN(10) plus a choice stays at zero items', async () => {
    const spec = chain(10, 'external');
    spec.states.push({ id: 'c', label: 'Route', type: 'choice' });
    spec.transitions.push(
      { from: 'p1', to: 'c', event: 'next', by: 'system' },
      { from: 'c', to: 'p2', guard: 'ok', by: 'system' },
      { from: 'c', to: 'p3', guard: 'skip', by: 'system' },
    );
    expect(densityItems((await lc.validate(spec)).structuredContent.checks)).toEqual([]);
    expect(densityItems((await lc.validate(withReason(spec))).structuredContent.checks)).toEqual(
      [],
    );
  });
});

// GUESS(G12): `lifecycle-density` is dropped from validate and render results for every audience, so the counts and total of
// the checks object also lose its items (the other items keep their order).
describe('W15: no other check changes', () => {
  it('density beside a dead end and a missing final: those two stay, only density goes', async () => {
    const spec = chain(21, 'engineer');
    delete spec.states[20].type;
    const without = (await lc.validate(spec)).structuredContent.checks;
    const withIt = (await lc.validate(withReason(spec))).structuredContent.checks;
    const codes = (c: any): string[] => c.items.map((i: any) => i.code);
    expect(codes(without)).toContain(DENSITY);
    expect(codes(without)).toContain('lifecycle-no-dead-end');
    expect(codes(without)).toContain('lifecycle-final-marked');
    expect(withIt.items).toEqual(without.items.filter((i: any) => i.code !== DENSITY));
    expect(withIt.total).toBe(without.total - 1);
    expect(withIt.counts.warn).toBe(without.counts.warn - 1);
    expect(withIt.counts.error).toBe(without.counts.error);
  });

  it('together with noFinalReason: both reasons silence their own rule and nothing else', async () => {
    const spec = chain(21, 'engineer');
    delete spec.states[20].type;
    spec.noFinalReason = 'a running process';
    const v = (await lc.validate(withReason(spec))).structuredContent.checks;
    expect(v.items.map((i: any) => i.code)).toEqual(['lifecycle-no-dead-end']);
  });

  it('a spec within the caps is unaffected by the field: same checks, same stats', async () => {
    const a = (await lc.validate(base())).structuredContent;
    const b = (await lc.validate(withReason(base()))).structuredContent;
    expect(b).toEqual(a);
  });
});

describe('W16: densityReason never reaches the output', () => {
  const WORD = 'zqxdensity';
  it('a dense spec with the reason: not in the saved IR, the picture, the result or any file name', async () => {
    const spec = withReason(chain(21, 'engineer'), WORD);
    const d = await lc.drawn(spec);
    expect(d.irText).not.toContain(WORD);
    expect(d.svg).not.toContain(WORD);
    expect(JSON.stringify(d.sc)).not.toContain(WORD);
    for (const s of allStrings(d.sc)) expect(s).not.toContain(WORD);
    for (const f of d.files) expect(f.path).not.toContain(WORD);
    for (const w of d.sc.warnings ?? []) expect(w).not.toContain(WORD);
    expect(d.ir.meta ?? {}).toEqual({});
    expect(JSON.stringify(d.ir.provenance)).not.toContain(WORD);
    const v = await lc.validate(spec);
    expect(JSON.stringify(v.structuredContent)).not.toContain(WORD);
  }, 120_000);

  it('the picture, the saved IR and the file names are those of the spec without the field', async () => {
    const a = await lc.drawn(base());
    const b = await lc.drawn(withReason(base(), WORD));
    expect(b.svg).toBe(a.svg);
    expect(b.irText).toBe(a.irText);
    expect(b.names).toEqual(a.names);
    expect(b.sc.stats).toMatchObject({
      states: a.sc.stats.states,
      transitions: a.sc.stats.transitions,
    });
    expect(Object.keys(b.sc.stats).sort()).toEqual(Object.keys(a.sc.stats).sort());
    const c = await lc.drawn(chain(21, 'engineer'));
    const e = await lc.drawn(withReason(chain(21, 'engineer'), WORD));
    expect(e.svg).toBe(c.svg);
    expect(e.names).toEqual(c.names);
  }, 240_000);

  it('the density canary (external CHAIN(11), labels "Zqx phase i") with a reason: no item, no spec text anywhere', async () => {
    const spec = withReason(canaryChain(), WORD);
    const v = (await lc.validate(spec)).structuredContent;
    expect(v.checks.items).toEqual([]);
    expect(JSON.stringify(v)).not.toMatch(/zqx/i);
    const r = await lc.render(spec, { preview: false });
    expect(r.isError).toBeFalsy();
    expect(JSON.stringify(r.structuredContent.checks)).not.toMatch(/zqx/i);
    expect(JSON.stringify(r.structuredContent.stats)).not.toMatch(/zqx/i);
    for (const f of r.structuredContent.files) expect(f.path).not.toMatch(/zqx/i);
  }, 120_000);

  it('the CANARY with the reason: findings are exactly the rule table minus density; no canary word in any result', async () => {
    for (const audience of AUDIENCES) {
      const spec = withReason(canary(audience), WORD);
      const v = (await lc.validate(spec)).structuredContent;
      expect(plain(v.checks.items)).toEqual(
        sortedFindings(oracle(spec)).filter((f) => f.code !== DENSITY),
      );
      expect(JSON.stringify(v)).not.toMatch(/zqx/i);
    }
  });
});
