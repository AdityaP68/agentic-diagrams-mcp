/* eslint-disable @typescript-eslint/no-explicit-any */
// Regression tests for the independent review of guide-and-validate-text (three LOW findings): the panel dry run polls
// a real clock before each panel, no cut goes unreported (as many paths as the painter's cut count), and the
// validate/render oracle holds on every theme.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Panel } from '../../src/diagrams/panels.ts';
import { attachPanels, panelTextCuts } from '../../src/render/draw/panels.ts';
import { THEMES } from '../../src/render/theme.ts';
import { ROWS, cutsOf, okContent } from '../helpers/guide-and-validate-text.ts';
import { openTools, type Tools } from '../helpers/side-panels.ts';

const HOST =
  '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400" viewBox="0 0 300 400" role="img">' +
  '<title>Host</title><rect width="300" height="400" fill="#ffffff"/></svg>\n';
const W = (n: number): string => 'W'.repeat(n);
const two = [
  { kind: 'notes', items: [W(200)] },
  { kind: 'notes', items: [W(200)] },
] as unknown as Panel[];

describe('L1: the panel dry run polls a real clock before each panel', () => {
  it('stops after the first panel when the clock says so', () => {
    let calls = 0;
    const r = panelTextCuts(two, () => ++calls > 1);
    expect(r.complete).toBe(false);
    expect(r.paths).toEqual(['panels[0].items[0]']);
  });
  it('an expired clock before the first panel gives no paths', () => {
    const r = panelTextCuts(two, () => true);
    expect(r).toEqual({ paths: [], complete: false });
  });
  it('without a stop, both panels are laid', () => {
    expect(panelTextCuts(two)).toEqual({
      paths: ['panels[0].items[0]', 'panels[1].items[0]'],
      complete: true,
    });
  });
});

// short words, wide letters and spaces: some texts fit, some are cut
const word = fc
  .array(fc.constantFrom('W', 'i', ' ', 'x', 'm'), { minLength: 0, maxLength: 5 })
  .map((a) => `a${a.join('')}`);
const text = (max: number) =>
  fc.oneof(
    word,
    fc.integer({ min: 1, max }).map((n) => W(n)),
  ) as fc.Arbitrary<string>;
const colour = fc.option(fc.constantFrom('red', 'blue', 'green'), { nil: undefined });
const title = fc.option(text(60), { nil: undefined });
const panel: fc.Arbitrary<any> = fc.oneof(
  fc.record({
    kind: fc.constant('notes'),
    title,
    items: fc.array(text(200), { minLength: 1, maxLength: 16 }),
    numbered: fc.option(fc.boolean(), { nil: undefined }),
  }),
  fc.record({
    kind: fc.constant('keyvalue'),
    title,
    items: fc.array(fc.record({ key: text(40), value: text(120), color: colour }), {
      minLength: 1,
      maxLength: 16,
    }),
  }),
  fc
    .tuple(
      title,
      fc.array(text(40), { minLength: 1, maxLength: 4 }),
      fc.array(fc.array(text(80), { minLength: 4, maxLength: 4 }), { minLength: 1, maxLength: 6 }),
    )
    .map(([t, columns, rows]) => ({
      kind: 'table',
      title: t,
      columns,
      rows: rows.map((r) => r.slice(0, columns.length)),
    })),
  fc.record({
    kind: fc.constant('checklist'),
    title,
    items: fc.array(fc.record({ text: text(120) }), { minLength: 1, maxLength: 16 }),
  }),
  fc.record({
    kind: fc.constant('legend'),
    title,
    items: fc.array(fc.record({ label: text(60), color: fc.constant('blue') }), {
      minLength: 1,
      maxLength: 12,
    }),
  }),
);
const clean = (p: any): Panel => JSON.parse(JSON.stringify(p));

describe('L2: every painter cut has a reported path', () => {
  it('as many paths as the painter counts cuts, on every theme', () => {
    fc.assert(
      fc.property(fc.array(panel, { minLength: 1, maxLength: 6 }), (ps) => {
        const panels = ps.map(clean);
        const n = panelTextCuts(panels).paths.length;
        for (const theme of Object.keys(THEMES) as (keyof typeof THEMES)[])
          expect(attachPanels(HOST, panels, theme).cuts).toBe(n);
      }),
      { numRuns: 200 },
    );
  });
  it('numbered notes of 16 long items: every item is named', () => {
    const p = [{ kind: 'notes', numbered: true, items: Array.from({ length: 16 }, () => W(200)) }];
    const r = panelTextCuts(p as unknown as Panel[]);
    expect(r.paths).toHaveLength(16);
    expect(attachPanels(HOST, p as unknown as Panel[], 'light').cuts).toBe(16);
  });
});

describe('L3: the oracle holds on every theme', () => {
  let t: Tools;
  beforeAll(async () => {
    t = await openTools();
  }, 60_000);
  afterAll(async () => t?.close());
  for (const theme of ['light', 'dark'])
    for (const row of ROWS.filter((r) =>
      ['T7', 'T8', 'T9', 'T10', 'T11', 'T12', 'T13'].includes(r.t),
    ))
      it(`${row.t} on ${theme}: truncatedLabels = number of text-cut items`, async () => {
        const spec = row.spec();
        const v = okContent(await t.validate(row.kind, spec));
        const r = okContent(await t.render(row.kind, spec, { preview: false, theme }));
        expect(r.stats.truncatedLabels).toBe(cutsOf(v.checks).length);
      }, 240_000);
});
