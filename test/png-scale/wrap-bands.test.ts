// Band count (contract: docs/knowledge/spec/png-scale.md section 3.2): K, the estimate and the smallest k whose
// estimated width is at most maxAspect x estimated height, else K with the target "not met". The table rows are
// checked against the independent oracle first, then against lowerProcess (`wrap.bands`, `wrap.met`) on specs with
// exactly C placement columns and L lanes, then against validate_diagram stats.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { okContent, openProcess, type Process } from '../helpers/process.ts';
import {
  BAND_TABLE,
  chainSpec,
  chooseBands,
  disputeWrap,
  lowerBoth,
  withLayout,
} from '../helpers/png-scale.ts';

describe('the oracle reproduces the contract table', () => {
  for (const [C, L, a, bands, met] of BAND_TABLE)
    it(`C ${C}, L ${L}, a ${a}: ${bands} band(s), met ${met}`, () => {
      const r = chooseBands(C, L, a);
      expect([r.bands, r.met]).toEqual([bands, met]);
    });
  it('K is at most 8, keeps 2 columns per band and fits 24 canvas rows', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 24 }),
        fc.integer({ min: 1, max: 12 }),
        fc.double({ min: 1, max: 6, noNaN: true }),
        (C, L, a) => {
          const { bands, K } = chooseBands(C, L, a);
          expect(K).toBeLessThanOrEqual(8);
          expect(bands).toBeGreaterThanOrEqual(1);
          expect(bands).toBeLessThanOrEqual(K);
          if (bands >= 2) {
            expect(Math.floor(C / bands)).toBeGreaterThanOrEqual(2);
            expect(bands * L + bands - 1).toBeLessThanOrEqual(24);
            expect(Math.ceil(C / bands) + 2).toBeLessThanOrEqual(14);
          }
        },
      ),
      { seed: 20261211, numRuns: 400 },
    );
  });
});

describe('lowerProcess chooses the band count of the table', () => {
  for (const [C, L, a, bands, met] of BAND_TABLE)
    it(`C ${C}, L ${L}, maxAspect ${a}: ${bands} band(s), met ${met}`, async () => {
      const raw = withLayout(chainSpec(C, L), a);
      const { wrapped, base } = await lowerBoth(raw);
      expect(base.columns).toBe(C);
      expect(wrapped.columns).toBe(C);
      expect(wrapped.wrap).toBeDefined();
      expect([wrapped.wrap.bands, wrapped.wrap.met]).toEqual([bands, met]);
    });

  it('the 04 dispute process: 2.5 -> 2, 2 -> 3, 1.5 -> 3, 1 -> 3 (not met), 6 -> 2', async () => {
    for (const [a, bands, met] of [
      [2.5, 2, true],
      [2, 3, true],
      [1.5, 3, true],
      [1, 3, false],
      [6, 2, true],
    ] as const) {
      const { wrapped } = await lowerBoth(withLayout(disputeWrap(), a));
      expect([wrapped.wrap.bands, wrapped.wrap.met], `maxAspect ${a}`).toEqual([bands, met]);
    }
  });

  it('without layout there is no wrap key', async () => {
    const { base } = await lowerBoth(chainSpec(24, 6));
    expect(Object.hasOwn(base, 'wrap')).toBe(false);
    expect(Object.keys(base).sort()).toEqual(['boxNode', 'canvas', 'columns']);
  });

  it('property: generated chains (C 1..24, L 1..12, any maxAspect in [1, 6]) match the oracle', async () => {
    const cases = fc.sample(
      fc.record({
        C: fc.integer({ min: 1, max: 24 }),
        L: fc.integer({ min: 1, max: 12 }),
        a: fc.oneof(
          fc.constantFrom(1, 1.5, 2, 2.5, 3, 6),
          fc.double({ min: 1, max: 6, noNaN: true }),
        ),
      }),
      { seed: 20261211, numRuns: 60 },
    );
    for (const { C, L, a } of cases) {
      const { wrapped } = await lowerBoth(withLayout(chainSpec(C, L), a));
      const want = chooseBands(C, L, a);
      expect([wrapped.wrap.bands, wrapped.wrap.met], `C ${C} L ${L} a ${a}`).toEqual([
        want.bands,
        want.met,
      ]);
    }
  });
});

describe('validate_diagram reports bands only when layout is given', () => {
  let pr: Process;
  beforeAll(async () => {
    pr = await openProcess();
  }, 60_000);
  afterAll(async () => pr?.close());

  const STATS = ['boundaryEvents', 'columns', 'flows', 'lanes', 'nodes'];
  it('no layout: the stats keys of today', async () => {
    const sc = okContent(await pr.validate(chainSpec(24, 6)));
    expect(Object.keys(sc.stats).sort()).toEqual(STATS);
  });
  for (const [C, L, a, bands] of BAND_TABLE)
    it(`C ${C}, L ${L}, maxAspect ${a}: stats.bands ${bands}`, async () => {
      const sc = okContent(await pr.validate(withLayout(chainSpec(C, L), a)));
      expect(Object.keys(sc.stats).sort()).toEqual(
        [...STATS, 'bands', 'links', 'linkFlows'].sort(),
      );
      expect(sc.stats.bands).toBe(bands);
      expect(sc.stats.columns).toBe(C);
    });
  it('checks and codes do not change with layout', async () => {
    const plain = okContent(await pr.validate(chainSpec(24, 6)));
    const wrapped = okContent(await pr.validate(withLayout(chainSpec(24, 6), 1)));
    expect(wrapped.checks).toEqual(plain.checks);
    expect(wrapped.valid).toBe(plain.valid);
  });
});
