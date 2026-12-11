/* eslint-disable @typescript-eslint/no-explicit-any */
// Domain fills (spec: docs/knowledge/spec/schema-to-dressed-er.md section 5, rules F1-F6; test list 6): one role fill
// per top-level group holding a dressed node, only with 2 or more such groups, numbered in group input order, legend
// words from the group labels through legendLabels (author items win, 24-item cap), author role/tone kept.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LEGEND_KEYS } from '../helpers/authored-kind-fixes.ts';
import { cp, legendEntryText } from '../helpers/draw.ts';
import { fillAttr } from '../helpers/shapes.ts';
import {
  DOMAIN_ROLES,
  T,
  clone,
  domainsGraph,
  dressed,
  fillsOf,
  graphOf,
  hasRoleFill,
  legendKeys,
  loneSurrogates,
  openServer,
  renderVia,
  roleFillAttr,
  roleKeys,
  schemaIrOf,
  table,
  type Server,
} from '../helpers/schema-to-dressed-er.ts';

let s: Server;
let ledger: any;
const LEDGER = 'group:schema:ledger';
const RECON = 'group:schema:recon';
const inGroup = (g: any, group: string): string[] =>
  g.nodes.filter((n: any) => n.group === group).map((n: any) => n.label);
const byLabel = (g: any, label: string): any => g.nodes.find((n: any) => n.label === label);

beforeAll(async () => {
  s = await openServer();
  ledger = await schemaIrOf(s, 'ledger');
}, 120_000);
afterAll(async () => s?.close());

describe('the ledger fixture (two schemas)', () => {
  it('has the two schema groups in the order ledger, recon, and tables in both', () => {
    expect(ledger.groups.map((g: any) => [g.id, g.label])).toEqual([
      [LEDGER, 'ledger'],
      [RECON, 'recon'],
    ]);
    expect(inGroup(ledger, LEDGER).length).toBeGreaterThanOrEqual(5);
    expect(inGroup(ledger, RECON).length).toBeGreaterThanOrEqual(4);
  });
});

describe('F1-F3, F5: two schemas give two fills and two legend entries worded by schema label', () => {
  for (const dress of [{}, { domains: true }, { numbers: true }])
    it(`dress ${JSON.stringify(dress)}: ledger tables take slot 1 (person), recon tables slot 2 (frontend)`, async () => {
      const r = await renderVia(s, dressed(ledger, dress));
      for (const label of inGroup(ledger, LEDGER))
        expect(hasRoleFill(r.svg, label, 'person'), label).toBe(true);
      for (const label of inGroup(ledger, RECON))
        expect(hasRoleFill(r.svg, label, 'frontend'), label).toBe(true);
      expect(roleKeys(r.svg)).toEqual(['role:person', 'role:frontend']);
      expect(legendEntryText(r.svg, 'role:person')).toContain('ledger');
      expect(legendEntryText(r.svg, 'role:frontend')).toContain('recon');
      expect(r.rows.domainsUnfilled).toBeUndefined();
      expect(r.rows.domainLabelsDropped).toBeUndefined();
    }, 120_000);

  it('domains: false: no fill, no role entry', async () => {
    const off = await renderVia(s, dressed(ledger, { domains: false }));
    const on = await renderVia(s, dressed(ledger, {}));
    expect(roleKeys(off.svg)).toEqual([]);
    expect(off.svg).not.toBe(on.svg);
    for (const label of inGroup(ledger, RECON))
      expect(hasRoleFill(off.svg, label, 'frontend'), label).toBe(false);
  }, 120_000);
});

describe('F2: fewer than 2 domains with a dressed node changes nothing', () => {
  it('one schema: the same bytes as with domains: false', async () => {
    const one = clone(ledger);
    one.groups = one.groups.filter((g: any) => g.id === LEDGER);
    for (const n of one.nodes) n.group = LEDGER;
    const on = await renderVia(s, dressed(one, {}));
    const off = await renderVia(s, dressed(one, { domains: false }));
    expect(on.svg).toBe(off.svg);
    expect(roleKeys(on.svg)).toEqual([]);
  }, 120_000);
  it('no groups: the same bytes as with domains: false', async () => {
    const shop = await schemaIrOf(s, 'shop');
    const on = await renderVia(s, dressed(shop, {}));
    const off = await renderVia(s, dressed(shop, { domains: false }));
    expect(on.svg).toBe(off.svg);
  }, 120_000);
  it('a second group holding only an undressed node (not a table, or unresolved) is not a domain', async () => {
    const g = graphOf(
      [
        table('a', [['id', 'int', 'PK']], { group: 'g1', label: 'A' }),
        table('b', [['id', 'int', 'PK']], { group: 'g1', label: 'B' }),
        { id: 'n', label: 'N', kind: 'note', group: 'g2', attrs: { 'col.x': 'int' } },
        table('u', [['id', 'int', 'PK']], {
          group: 'g3',
          label: 'U',
          unresolved: true,
          reason: 'missing-table',
        }),
      ],
      [],
      [
        { id: 'g1', label: 'one' },
        { id: 'g2', label: 'two' },
        { id: 'g3', label: 'three' },
      ],
    );
    const on = await renderVia(s, dressed(g, {}));
    const off = await renderVia(s, dressed(g, { domains: false }));
    expect(on.svg).toBe(off.svg);
  }, 120_000);
});

describe('F3: order, six slots, the seventh domain unfilled and counted', () => {
  const ids = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7'];
  const labels = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven'];
  it('7 groups: domains 1..6 take person, frontend, service, workflow, messaging, store; the 7th none; domainsUnfilled 1', async () => {
    const g = domainsGraph(ids, labels);
    const r = await renderVia(s, dressed(g, {}));
    const off = await renderVia(s, dressed(g, { domains: false }));
    expect(r.rows.domainsUnfilled).toBe(1);
    DOMAIN_ROLES.forEach((role, i) =>
      expect(hasRoleFill(r.svg, `Table${i}`, role), `Table${i} ${role}`).toBe(true),
    );
    const headerFills = DOMAIN_ROLES.map((role) => roleFillAttr(role));
    expect(new Set(headerFills).size, 'six distinct fills').toBe(6);
    expect(fillsOf(r.svg, 'Table6')).toEqual(fillsOf(off.svg, 'Table6'));
    expect(roleKeys(r.svg)).toEqual(DOMAIN_ROLES.map((role) => `role:${role}`));
    DOMAIN_ROLES.forEach((role, i) =>
      expect(legendEntryText(r.svg, `role:${role}`)).toContain(labels[i]!),
    );
  }, 120_000);
  it('6 groups: every domain filled, no domainsUnfilled', async () => {
    const r = await renderVia(s, dressed(domainsGraph(ids.slice(0, 6), labels), {}));
    expect(r.rows.domainsUnfilled).toBeUndefined();
    expect(roleKeys(r.svg)).toHaveLength(6);
  }, 120_000);
  it('a group without a dressed node does not take a slot: the next groups start at slot 1', async () => {
    const g = domainsGraph(['g1', 'g2'], ['First', 'Second']);
    g.groups.unshift({ id: 'empty', label: 'Empty' });
    g.nodes.push({ id: 'free', label: 'Free', kind: 'note', group: 'empty', attrs: {} });
    const r = await renderVia(s, dressed(g, {}));
    expect(hasRoleFill(r.svg, 'Table0', 'person')).toBe(true);
    expect(hasRoleFill(r.svg, 'Table1', 'frontend')).toBe(true);
    expect(legendEntryText(r.svg, 'role:person')).toContain('First');
  }, 120_000);
  it('nested groups take the fill of their top-level ancestor', async () => {
    const g = graphOf(
      [
        table('a', [['id', 'int', 'PK']], { group: 'inner', label: 'Inner' }),
        table('b', [['id', 'int', 'PK']], { group: 'top', label: 'Top' }),
        table('c', [['id', 'int', 'PK']], { group: 'other', label: 'Other' }),
      ],
      [],
      [
        { id: 'top', label: 'top' },
        { id: 'inner', label: 'inner', parent: 'top' },
        { id: 'other', label: 'other' },
      ],
    );
    const r = await renderVia(s, dressed(g, {}));
    expect(hasRoleFill(r.svg, 'Inner', 'person')).toBe(true);
    expect(hasRoleFill(r.svg, 'Top', 'person')).toBe(true);
    expect(hasRoleFill(r.svg, 'Other', 'frontend')).toBe(true);
    expect(roleKeys(r.svg)).toEqual(['role:person', 'role:frontend']);
  }, 120_000);
});

describe('F4: what the author gave wins', () => {
  it('a node with its own role or tone keeps it; muted wins over the fill; the others still get the domain fill', async () => {
    const g = clone(ledger);
    const [first, second, third] = inGroup(ledger, LEDGER);
    byLabel(g, first!).draw = { role: 'messaging' };
    byLabel(g, second!).draw = { tone: 'good' };
    byLabel(g, third!).draw = { emphasis: 'muted' };
    const r = await renderVia(s, dressed(g, {}));
    expect(hasRoleFill(r.svg, first!, 'messaging')).toBe(true);
    expect(hasRoleFill(r.svg, first!, 'person')).toBe(false);
    expect(fillsOf(r.svg, second!)).toContain(fillAttr(T.fills.tone.good));
    expect(hasRoleFill(r.svg, second!, 'person')).toBe(false);
    expect(hasRoleFill(r.svg, third!, 'person')).toBe(false);
    for (const label of inGroup(ledger, LEDGER).slice(3))
      expect(hasRoleFill(r.svg, label, 'person'), label).toBe(true);
    // the author's role keeps its generated legend words
    expect(legendEntryText(r.svg, 'role:messaging')).toContain('messaging');
    expect(legendEntryText(r.svg, 'role:messaging')).not.toContain('ledger');
    expect(legendEntryText(r.svg, 'role:person')).toContain('ledger');
  }, 120_000);
  it('a seventh domain whose only node has an author tone is not counted in domainsUnfilled', async () => {
    const g = domainsGraph(['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7']);
    g.nodes[6].draw = { tone: 'warn' };
    const r = await renderVia(s, dressed(g, {}));
    expect(r.rows.domainsUnfilled).toBeUndefined();
  }, 120_000);
  it('K4: a domain whose dressed nodes all keep an author role or tone still takes a slot and counts toward the 2', async () => {
    // slot 1 goes to d1 although its only table keeps the author role: d2 and d3 take slots 2 and 3
    const three = domainsGraph(['d1', 'd2', 'd3'], ['One', 'Two', 'Three']);
    three.nodes[0].draw = { role: 'workflow' };
    const r = await renderVia(s, dressed(three, {}));
    expect(hasRoleFill(r.svg, 'Table0', 'workflow')).toBe(true);
    expect(hasRoleFill(r.svg, 'Table0', 'person')).toBe(false);
    expect(hasRoleFill(r.svg, 'Table1', 'frontend')).toBe(true);
    expect(hasRoleFill(r.svg, 'Table2', 'service')).toBe(true);
    // two domains, one of them all author-toned: still 2 domains, so the other is filled (slot 2)
    const two = domainsGraph(['d1', 'd2'], ['One', 'Two']);
    two.nodes[0].draw = { tone: 'good' };
    const t = await renderVia(s, dressed(two, {}));
    expect(hasRoleFill(t.svg, 'Table1', 'frontend')).toBe(true);
    expect(fillsOf(t.svg, 'Table0')).toContain(fillAttr(T.fills.tone.good));
  }, 120_000);
});

describe('F5: legend words', () => {
  it('an author legendLabels item with the same key wins', async () => {
    const r = await renderVia(
      s,
      dressed(ledger, {}, { legendLabels: [{ key: 'role:person', label: 'Books' }] }),
    );
    expect(legendEntryText(r.svg, 'role:person')).toContain('Books');
    expect(legendEntryText(r.svg, 'role:person')).not.toContain('ledger');
    expect(legendEntryText(r.svg, 'role:frontend')).toContain('recon');
  }, 120_000);
  it('23 author items + 2 domains: the second domain label is dropped and counted, its entry keeps the role word', async () => {
    const keys = LEGEND_KEYS.filter((k) => k !== 'role:person' && k !== 'role:frontend').slice(
      0,
      23,
    );
    expect(keys).toHaveLength(23);
    const items = keys.map((key, i) => ({ key, label: `author ${i}` }));
    const r = await renderVia(s, dressed(ledger, {}, { legendLabels: items }));
    expect(r.rows.domainLabelsDropped).toBe(1);
    expect(legendEntryText(r.svg, 'role:person')).toContain('ledger');
    expect(legendEntryText(r.svg, 'role:frontend')).toContain('frontend');
    expect(legendEntryText(r.svg, 'role:frontend')).not.toContain('recon');
    expect(hasRoleFill(r.svg, inGroup(ledger, RECON)[0]!, 'frontend')).toBe(true);
  }, 120_000);
  it('legend: "none": fills applied, no legend', async () => {
    const r = await renderVia(s, dressed(ledger, {}, { legend: 'none' }));
    expect(hasRoleFill(r.svg, inGroup(ledger, LEDGER)[0]!, 'person')).toBe(true);
    expect(hasRoleFill(r.svg, inGroup(ledger, RECON)[0]!, 'frontend')).toBe(true);
    expect(legendKeys(r.svg)).toEqual([]);
  }, 120_000);
  it('a group without a label is named by its id', async () => {
    const r = await renderVia(s, dressed(domainsGraph(['alpha', 'beta']), {}));
    expect(legendEntryText(r.svg, 'role:person')).toContain('alpha');
    expect(legendEntryText(r.svg, 'role:frontend')).toContain('beta');
  }, 120_000);
  it('a long group label is cut to 60 code points on a code point boundary and counted in truncatedLabels', async () => {
    const long = `${'L'.repeat(60)}TAILWORD`;
    const r = await renderVia(s, dressed(domainsGraph(['a', 'b'], [long, 'short']), {}));
    expect(legendEntryText(r.svg, 'role:person')).not.toContain('TAILWORD');
    expect(r.sc.stats.truncatedLabels).toBeGreaterThanOrEqual(1);
    const emoji = cp(0x1f600);
    const e = await renderVia(s, dressed(domainsGraph(['a', 'b'], [emoji.repeat(70), 'x']), {}));
    expect(loneSurrogates(e.svg)).toBe(0);
    expect(legendEntryText(e.svg, 'role:person')).toContain(emoji);
    expect([...legendEntryText(e.svg, 'role:person')].length).toBeLessThanOrEqual(61);
  }, 120_000);
});

describe('F6: fills depend on group order and dressed nodes only', () => {
  it('reordering groups swaps the fills and the legend words', async () => {
    const swapped = clone(ledger);
    swapped.groups.reverse();
    const r = await renderVia(s, dressed(swapped, {}));
    for (const label of inGroup(ledger, LEDGER))
      expect(hasRoleFill(r.svg, label, 'frontend'), label).toBe(true);
    for (const label of inGroup(ledger, RECON))
      expect(hasRoleFill(r.svg, label, 'person'), label).toBe(true);
    expect(legendEntryText(r.svg, 'role:person')).toContain('recon');
  }, 120_000);
  it('reordering nodes does not change any fill', async () => {
    const reordered = clone(ledger);
    reordered.nodes.reverse();
    const a = await renderVia(s, dressed(ledger, {}));
    const b = await renderVia(s, dressed(reordered, {}));
    const fillSet = (svg: string, label: string) => [...new Set(fillsOf(svg, label))].sort();
    for (const n of ledger.nodes)
      expect(fillSet(b.svg, n.label), n.label).toEqual(fillSet(a.svg, n.label));
    expect(roleKeys(b.svg)).toEqual(roleKeys(a.svg));
  }, 120_000);
});
