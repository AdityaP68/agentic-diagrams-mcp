/* eslint-disable @typescript-eslint/no-explicit-any */
// Side panels, section 8: the three acceptance fixtures (the retest specs plus invented panel content) and their new
// light goldens. The goldens stay red until created with
// `npm run snapshots:update -- --reason "side panels: ..."` (never by hand).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { drawDiagram } from '../../src/diagrams/index.ts';
import { expectGolden } from '../helpers/golden.ts';
import { renderPng } from '../helpers/m6.ts';
import {
  accessRules,
  accessRulesPanels,
  card07,
  cardPanels,
  dispute04,
  disputePanels,
  nestedHost,
  openTools,
  panelBoxes,
  placementProblems,
  textsOf,
  validate,
  type Tools,
} from '../helpers/side-panels.ts';

const without = (s: any): any => {
  const c = structuredClone(s);
  delete c.panels;
  return c;
};

describe('the fixtures are the host spec plus the panels section 8 names', () => {
  it('card authorization: the 07 retest spec + latency table, response codes and a legend', () => {
    const s = cardPanels();
    expect(without(s)).toStrictEqual(card07());
    expect(s.panels.map((p: any) => p.kind)).toEqual(['table', 'keyvalue', 'legend']);
    const [tbl, codes, leg] = s.panels;
    expect(tbl.columns).toEqual(['#', 'Step', 'ms']);
    expect(tbl.align).toEqual(['left', 'left', 'right']);
    expect(tbl.rows).toHaveLength(9);
    expect(tbl.rows.some((r: string[]) => r[0] === '')).toBe(true);
    expect(tbl.rows.at(-1)[1]).toMatch(/total/i);
    const total = tbl.rows.slice(0, -1).reduce((a: number, r: string[]) => a + Number(r[2]), 0);
    expect(Number(tbl.rows.at(-1)[2])).toBe(total);
    expect(total).toBeLessThan(300);
    expect(codes.items).toHaveLength(8);
    expect(codes.items[0]).toMatchObject({ key: '00', color: 'green' });
    for (const it of codes.items.slice(1)) expect(['red', 'orange']).toContain(it.color);
    const byLabel = new Map(leg.items.map((i: any) => [i.label, i]));
    expect(byLabel.get('approve path')).toMatchObject({ color: 'green', line: 'thick' });
    expect(byLabel.get('decline')).toMatchObject({ color: 'red', line: 'solid' });
    expect(byLabel.get('timeout')).toMatchObject({ color: 'orange', line: 'dashed' });
    // the legend describes arrows the host draws (eye check 2026-12-11): purple is the idempotent retry, solid
    expect(byLabel.get('idempotent retry')).toMatchObject({ color: 'purple', line: 'solid' });
    expect(byLabel.has('request') && byLabel.has('reply')).toBe(true);
    expect(validate('sequence', s).issues).toEqual([]);
  });

  it('access rules: the matrix fixture + a 5 x 11 duty-rules table and a 4-item reading guide', () => {
    const s = accessRulesPanels();
    expect(without(s)).toStrictEqual(accessRules());
    expect(s.panels.map((p: any) => p.kind)).toEqual(['table', 'notes']);
    expect(s.panels[0].columns).toEqual([
      'Rule',
      'Forbidden combination',
      'How the system prevents it',
      'Audit evidence',
      'Q3 test',
    ]);
    expect(s.panels[0].rows).toHaveLength(11);
    expect(s.panels[1].items).toHaveLength(4);
    for (const p of s.panels) expect(p.side).toBeUndefined();
    expect(validate('comparison-matrix', s).issues).toEqual([]);
  });

  it('dispute: the 04 retest spec + a 6-item evidence checklist (mixed states) and 4 numbered rules', () => {
    const s = disputePanels();
    expect(without(s)).toStrictEqual(dispute04());
    expect(s.panels.map((p: any) => p.kind)).toEqual(['checklist', 'notes']);
    const states = new Set(s.panels[0].items.map((i: any) => i.state ?? 'open'));
    expect(s.panels[0].items).toHaveLength(6);
    expect(states.size).toBeGreaterThanOrEqual(3);
    expect(s.panels[1]).toMatchObject({ numbered: true });
    expect(s.panels[1].items).toHaveLength(4);
    for (const p of s.panels) expect(p.side).toBeUndefined();
    expect(validate('process', s).issues).toEqual([]);
  });
});

describe('acceptance pictures and goldens (light)', () => {
  it('sequence.card-authorization-panels.light.svg: three boxes in a right column beside the lifelines', async () => {
    const s = cardPanels();
    const d = drawDiagram('sequence', s, 'light');
    expect(placementProblems(d.svg, s.panels)).toEqual([]);
    const h = nestedHost(d.svg)!;
    for (const b of panelBoxes(d.svg)) expect(b.x).toBeCloseTo(h.width + 8, 1);
    expect(textsOf(panelBoxes(d.svg)[0]!.html)).toContain('290');
    await renderPng(d.svg);
    expectGolden('sequence.card-authorization-panels.light.svg', d.svg);
  });

  it('comparison-matrix.access-rules-panels.light.svg: a duty-rules table and a reading note below the grid', async () => {
    const s = accessRulesPanels();
    const d = drawDiagram('comparison-matrix', s, 'light');
    expect(placementProblems(d.svg, s.panels)).toEqual([]);
    const h = nestedHost(d.svg)!;
    for (const b of panelBoxes(d.svg)) expect(b.y).toBeGreaterThanOrEqual(h.height + 8 - 0.01);
    await renderPng(d.svg);
    expectGolden('comparison-matrix.access-rules-panels.light.svg', d.svg);
  });

  describe('process', () => {
    let t: Tools;
    beforeAll(async () => {
      t = await openTools();
    }, 60_000);
    afterAll(async () => t?.close());

    it('process.dispute-panels.light.svg: an evidence checklist and a rules note below the lanes', async () => {
      const s = disputePanels();
      const d = await t.drawn('process', s, { theme: 'light' });
      expect(d.sc.stats.panels).toBe(2);
      expect(placementProblems(d.svg, s.panels)).toEqual([]);
      const h = nestedHost(d.svg)!;
      for (const b of panelBoxes(d.svg)) expect(b.y).toBeGreaterThanOrEqual(h.height + 8 - 0.01);
      await renderPng(d.svg);
      expectGolden('process.dispute-panels.light.svg', d.svg);
    }, 240_000);
  });
});
