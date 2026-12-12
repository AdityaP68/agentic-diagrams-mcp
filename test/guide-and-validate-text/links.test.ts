/* eslint-disable @typescript-eslint/no-explicit-any */
// Process link pairs in validate (contract: docs/knowledge/spec/guide-and-validate-text.md rule 2; T1-T5). With
// `layout`, validate_diagram reports `bands`, `links` and `linkFlows` (flow index of link n at n - 1), the same
// numbers render_diagram draws; without it the stats keys stay as today; checks never depend on layout.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chain, okContent } from '../helpers/guide-and-validate-text.ts';
import { lowerBoth, oneLaneClash, chainSpec, withLayout } from '../helpers/png-scale.ts';
import { openTools, type Tools } from '../helpers/side-panels.ts';

const STATS = ['boundaryEvents', 'columns', 'flows', 'lanes', 'nodes'];
const WITH_LAYOUT = [...STATS, 'bands', 'links', 'linkFlows'].sort();

let t: Tools;
beforeAll(async () => {
  t = await openTools();
}, 60_000);
afterAll(async () => t?.close());

const validated = async (spec: unknown): Promise<any> =>
  okContent(await t.validate('process', spec));
const rendered = async (spec: unknown): Promise<any> =>
  okContent(await t.render('process', spec, { preview: false }));

/** Rule 2.2 shape of the stats of a spec with `layout` (empty = kept). */
function linkProblems(stats: any, flows: number): string[] {
  const p: string[] = [];
  if (JSON.stringify(Object.keys(stats).sort()) !== JSON.stringify(WITH_LAYOUT))
    p.push(`keys ${Object.keys(stats).sort()}`);
  if (Object.hasOwn(stats, 'crossings')) p.push('crossings key');
  if (!Number.isInteger(stats.links) || stats.links < 0 || stats.links > 30)
    p.push(`links ${stats.links}`);
  if (!Array.isArray(stats.linkFlows)) return [...p, 'linkFlows is not an array'];
  if (stats.linkFlows.length !== stats.links) p.push('linkFlows length is not links');
  if (new Set(stats.linkFlows).size !== stats.linkFlows.length) p.push('linkFlows repeats');
  for (const f of stats.linkFlows)
    if (!Number.isInteger(f) || f < 0 || f >= flows) p.push(`flow index ${f}`);
  if (stats.bands === 1 && (stats.links !== 0 || stats.linkFlows.length !== 0))
    p.push('one band with links');
  return p;
}

describe('rule 2.1: without layout the stats keys stay (T1)', () => {
  it('CHAIN(10): exactly the five keys, columns 12', async () => {
    const sc = await validated(chain(10));
    expect(Object.keys(sc.stats).sort()).toEqual(STATS);
    expect(sc.stats.columns).toBe(12);
    expect(sc.stats.flows).toBe(11);
  }, 60_000);
  it('no links, linkFlows or crossings key without layout, also for a long chain', async () => {
    const sc = await validated(chain(22));
    expect(Object.keys(sc.stats).sort()).toEqual(STATS);
  }, 60_000);
});

describe('rule 2.2, 2.3: with layout (T2-T4)', () => {
  const cases: [string, number, number, number, number, number[]][] = [
    ['T2', 10, 4, 2, 1, [5]],
    ['T3', 10, 2, 4, 3, [2, 5, 8]],
    ['T4', 3, 6, 1, 0, []],
  ];
  for (const [name, c, a, bands, links, linkFlows] of cases)
    it(`${name} CHAIN(${c}, ${a}): bands ${bands}, links ${links}, linkFlows [${linkFlows}]`, async () => {
      const sc = await validated(chain(c, a));
      expect(Object.keys(sc.stats).sort()).toEqual(WITH_LAYOUT);
      expect(sc.stats.bands).toBe(bands);
      expect(sc.stats.links).toBe(links);
      expect(sc.stats.linkFlows).toEqual(linkFlows);
      expect(sc.stats.columns).toBe(c + 2);
      expect(linkProblems(sc.stats, c + 1)).toEqual([]);
    }, 60_000);

  it('a flow that finds no free cell stays direct and takes no number (png-scale one-lane clash)', async () => {
    // contract png-scale 3.4 and the helper's note: flow 3 is link 1, flow 7 stays direct, flow 8 is link 2
    const sc = await validated(oneLaneClash());
    expect(sc.stats.bands).toBe(2);
    expect(sc.stats.links).toBe(2);
    expect(sc.stats.linkFlows).toEqual([3, 8]);
  }, 60_000);
});

describe('rule 2.4: validate and render agree (T5)', () => {
  for (const [c, a] of [
    [10, 4],
    [10, 2],
    [3, 6],
  ] as const)
    it(`CHAIN(${c}, ${a}): render stats.bands and stats.links equal validate's`, async () => {
      const v = await validated(chain(c, a));
      const r = await rendered(chain(c, a));
      expect(r.stats.bands).toBe(v.stats.bands);
      expect(r.stats.links).toBe(v.stats.links);
    }, 240_000);
  it('the one-lane clash: render links equal validate links', async () => {
    const v = await validated(oneLaneClash());
    const r = await rendered(oneLaneClash());
    expect([r.stats.bands, r.stats.links]).toEqual([v.stats.bands, v.stats.links]);
  }, 240_000);
  it('render stats keep their keys (no linkFlows added to render)', async () => {
    const r = await rendered(chain(10, 2));
    expect(Object.hasOwn(r.stats, 'linkFlows')).toBe(false);
  }, 240_000);
});

describe('rule 2.5: checks are the same with and without layout', () => {
  for (const [c, a] of [
    [10, 4],
    [10, 2],
    [3, 6],
  ] as const)
    it(`CHAIN(${c}, ${a})`, async () => {
      const plain = await validated(chain(c));
      const wrapped = await validated(chain(c, a));
      expect(wrapped.checks).toEqual(plain.checks);
      expect(wrapped.valid).toBe(plain.valid);
    }, 60_000);
});

describe('property: validate linkFlows are the lowering`s link flows', () => {
  it('generated chains (C 2..24, L 1..6, maxAspect in [1, 6]) match lowerProcess wrap.links and wrap.linkFlow', async () => {
    const cases = fc.sample(
      fc.record({
        C: fc.integer({ min: 2, max: 24 }),
        L: fc.integer({ min: 1, max: 6 }),
        a: fc.oneof(
          fc.constantFrom(1, 1.5, 2, 2.5, 3, 6),
          fc.double({ min: 1, max: 6, noNaN: true }),
        ),
      }),
      { seed: 20261211, numRuns: 30 },
    );
    for (const { C, L, a } of cases) {
      const raw = withLayout(chainSpec(C, L), a);
      const { wrapped } = await lowerBoth(raw);
      const sc = await validated(raw);
      const at = `C ${C} L ${L} a ${a}`;
      expect(linkProblems(sc.stats, raw.flows.length), at).toEqual([]);
      expect(sc.stats.bands, at).toBe(wrapped.wrap.bands);
      expect(sc.stats.links, at).toBe(wrapped.wrap.links);
      expect(sc.stats.linkFlows, at).toEqual(wrapped.wrap.linkFlow);
    }
  }, 240_000);

  it('same bytes twice, and with reordered keys', async () => {
    const raw = chain(10, 2);
    const a = JSON.stringify((await t.validate('process', raw)).structuredContent);
    const b = JSON.stringify((await t.validate('process', raw)).structuredContent);
    const flipped = {
      layout: raw.layout,
      flows: raw.flows.map((f: any) => ({ to: f.to, from: f.from })),
      nodes: raw.nodes,
      lanes: raw.lanes,
      title: raw.title,
    };
    const c = JSON.stringify((await t.validate('process', flipped)).structuredContent);
    expect(b).toBe(a);
    expect(c).toBe(a);
  }, 60_000);
});
