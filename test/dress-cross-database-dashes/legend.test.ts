/* eslint-disable @typescript-eslint/no-explicit-any */
// The legend words of the dashed lines (spec rules L1-L3, S2, B3; plan tests T7 and T8): one legendLabels item
// `style:dashed` after the domain items, the 24-item cap, author words win, `legend: "none"`, the over-40 case and the
// draw-cap bare fallback.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LEGEND_KEYS } from '../helpers/authored-kind-fixes.ts';
import { openServer, tableChain } from '../helpers/schema-to-dressed-er.ts';
import {
  DASH_WORDS,
  crossIndexes,
  dashedIndexes,
  dashedLabels,
  dressIn,
  dressed,
  expectedDashed,
  graphOf,
  ledgerIr,
  legendEntryText,
  legendKeys,
  legendOf,
  renderVia,
  solidAll,
  tbl,
  withUniqueLabels,
  fk,
  type Server,
} from './support.ts';

let s: Server;
let ledger: any;
beforeAll(async () => {
  s = await openServer();
  ledger = await ledgerIr(s);
}, 120_000);
afterAll(async () => s?.close());

const DOMAIN_ITEMS = [
  { key: 'role:person', label: 'ledger' },
  { key: 'role:frontend', label: 'recon' },
];
const DASH_ITEM = { key: 'style:dashed', label: DASH_WORDS };
const sample = (k: number): { key: string; label: string }[] =>
  LEGEND_KEYS.filter(
    (key) => key !== 'role:person' && key !== 'role:frontend' && key !== 'style:dashed',
  )
    .slice(0, k)
    .map((key, i) => ({ key, label: `author ${i}` }));
describe('T7 (L1): the dashed words are one legendLabels item after the domain items', () => {
  it('the dressed ledger: domain items first, then style:dashed with the words; three edges dashed', () => {
    const d = dressIn(dressed(ledger, {}));
    expect(legendOf(d)).toStrictEqual([...DOMAIN_ITEMS, DASH_ITEM]);
    expect(dashedIndexes(d)).toEqual(crossIndexes(ledger));
    expect(dashedIndexes(d)).toHaveLength(3);
  });

  it('with author items first, the dashed item still follows the domain items', () => {
    const d = dressIn(dressed(ledger, {}, { legendLabels: sample(3) }));
    const items = legendOf(d);
    expect(items.slice(0, 3)).toStrictEqual(sample(3));
    expect(items.slice(3)).toStrictEqual([...DOMAIN_ITEMS, DASH_ITEM]);
  });

  it('a graph with one schema (no domain items, no cross line): no dashed item, no style', () => {
    const one = dressIn(
      dressed(
        graphOf(
          [tbl('a', 'x', { label: 'a' }), tbl('b', 'X', { label: 'b' })],
          [fk('b', 'a', '0..*', '1')],
        ),
        {},
      ),
    );
    expect(legendOf(one).some((x) => x.key === 'style:dashed')).toBe(false);
    expect(dashedIndexes(one)).toEqual([]);
  });

  it('two schemas and a dashed line but no domain fill (domains: false): the dashed item is the only item', () => {
    const d = dressIn(dressed(ledger, { domains: false }));
    expect(legendOf(d)).toStrictEqual([DASH_ITEM]);
  });

  for (const engine of ['elk', 'graphviz'] as const)
    it(`${engine}: the ledger picture has style:solid and style:dashed entries and the dashed one says "${DASH_WORDS}"`, async () => {
      const r = await renderVia(s, dressed(ledger, {}), { engine });
      const keys = legendKeys(r.svg);
      expect(keys).toContain('style:solid');
      expect(keys).toContain('style:dashed');
      expect(keys.indexOf('style:solid')).toBeLessThan(keys.indexOf('style:dashed'));
      expect(legendEntryText(r.svg, 'style:dashed')).toContain(DASH_WORDS);
      expect(legendEntryText(r.svg, 'style:solid')).not.toContain(DASH_WORDS);
      expect(legendEntryText(r.svg, 'role:person')).toContain('ledger');
      expect(r.sc.stats.truncatedLabels).toBe(0);
    }, 180_000);

  it('an author style:dashed item wins: nothing is added, the author words are drawn', async () => {
    const author = { key: 'style:dashed', label: 'another store' };
    const d = dressIn(dressed(ledger, {}, { legendLabels: [author] }));
    expect(legendOf(d).filter((x) => x.key === 'style:dashed')).toStrictEqual([author]);
    const r = await renderVia(s, dressed(ledger, {}, { legendLabels: [author] }));
    expect(legendEntryText(r.svg, 'style:dashed')).toContain('another store');
    expect(r.svg).not.toContain(DASH_WORDS);
    expect(dashedLabels(r.svg, 'elk')).toEqual(expectedDashed(ledger));
  }, 120_000);
});

describe('T7 (L2): the 24-item cap', () => {
  it('21 author items + 2 domain items: the dashed item is the 24th and is added', async () => {
    const author = sample(21);
    const d = dressIn(dressed(ledger, {}, { legendLabels: author }));
    expect(legendOf(d)).toHaveLength(24);
    expect(legendOf(d)[23]).toStrictEqual(DASH_ITEM);
    const r = await renderVia(s, dressed(ledger, {}, { legendLabels: author }));
    expect(legendEntryText(r.svg, 'style:dashed')).toContain(DASH_WORDS);
  }, 120_000);

  it('22 author items + 2 domain items = 24: the dashed item is not added, no result field says so, the entry keeps its words', async () => {
    const author = sample(22);
    const d = dressIn(dressed(ledger, {}, { legendLabels: author }));
    expect(legendOf(d)).toHaveLength(24);
    expect(legendOf(d).some((x) => x.key === 'style:dashed')).toBe(false);
    expect(dashedIndexes(d)).toHaveLength(3);
    const r = await renderVia(s, dressed(ledger, {}, { legendLabels: author }));
    expect(dashedLabels(r.svg, 'elk')).toEqual(expectedDashed(ledger));
    expect(legendKeys(r.svg)).toContain('style:dashed');
    expect(r.svg).not.toContain(DASH_WORDS);
    // the same graph with its cross lines turned solid by the author has the same result keys
    const quiet = await renderVia(s, dressed(solidAll(ledger), {}, { legendLabels: author }));
    expect(Object.keys(r.rows).sort()).toEqual(Object.keys(quiet.rows).sort());
    expect(Object.keys(r.sc).sort()).toEqual(Object.keys(quiet.sc).sort());
    expect(Object.keys(r.sc.stats).sort()).toEqual(Object.keys(quiet.sc.stats).sort());
  }, 180_000);

  it('24 author items: both domain labels are dropped as before, the dashed item is not added, the result is valid', async () => {
    const author = sample(24);
    expect(author).toHaveLength(24);
    const d = dressIn(dressed(ledger, {}, { legendLabels: author }));
    expect(legendOf(d)).toStrictEqual(author);
    expect(d.rows.domainLabelsDropped).toBe(2);
    expect(dashedIndexes(d)).toHaveLength(3);
    const r = await renderVia(s, dressed(ledger, {}, { legendLabels: author }));
    expect(dashedLabels(r.svg, 'elk')).toEqual(expectedDashed(ledger));
    const quiet = await renderVia(s, dressed(solidAll(ledger), {}, { legendLabels: author }));
    expect(Object.keys(r.rows).sort()).toEqual(Object.keys(quiet.rows).sort());
    expect(r.rows.domainLabelsDropped).toBe(quiet.rows.domainLabelsDropped);
  }, 180_000);
});

describe('T7 (L3): the entry is drawn only under the existing legend rule', () => {
  it('legend: "none" draws no legend; the lines stay dashed; no dashed words in the picture', async () => {
    const r = await renderVia(s, dressed(ledger, {}, { legend: 'none' }));
    expect(legendKeys(r.svg)).toEqual([]);
    expect(dashedLabels(r.svg, 'elk')).toEqual(expectedDashed(ledger));
    expect(r.svg).not.toContain(DASH_WORDS);
  }, 120_000);

  it('only dashed lines (no solid resolved line): one style, so no style entries and no words, lines still dashed', async () => {
    const g = graphOf(
      [tbl('a', 'ledger', { label: 'a' }), tbl('b', 'recon', { label: 'b' })],
      [fk('b', 'a', '0..*', '1', { label: 'EDGE00000' })],
    );
    const r = await renderVia(s, dressed(g, {}));
    expect(dashedLabels(r.svg, 'elk')).toEqual(['EDGE00000']);
    expect(legendKeys(r.svg)).not.toContain('style:dashed');
    expect(r.svg).not.toContain(DASH_WORDS);
  }, 120_000);

  it('a legend label that is fixed text is never cut and never counted: truncatedLabels is 0 with the dashed item', async () => {
    const r = await renderVia(s, dressed(ledger, {}));
    expect(r.sc.stats.truncatedLabels).toBe(0);
    expect([...DASH_WORDS].length).toBeLessThanOrEqual(60);
  }, 120_000);
});

describe('T8 (S2): over 40 tables and the draw-cap fallback', () => {
  /** n tables in a chain over three schemas (blocks of n/3), so two lines cross, and a unique label per line. */
  const chainOver = (n: number): any => {
    const g = tableChain(n);
    g.nodes.forEach((node: any, i: number) => {
      node.attrs.schema = `s${Math.floor((i * 3) / n)}`;
    });
    return withUniqueLabels(g);
  };

  it('45 tables (badges, ends still drawn): the cross lines are dashed, the legend names them', async () => {
    const g = chainOver(45);
    expect(crossIndexes(g)).toHaveLength(2);
    const r = await renderVia(s, dressed(g, {}));
    expect(r.rows).toMatchObject({ shown: false, nodes: 45, reason: 'over-40' });
    expect(dashedLabels(r.svg, 'elk')).toEqual(expectedDashed(g));
    expect(legendEntryText(r.svg, 'style:dashed')).toContain(DASH_WORDS);
  }, 180_000);

  it('45 tables with numbers: the dashes and the numbers are both drawn', async () => {
    const g = chainOver(45);
    const r = await renderVia(s, dressed(g, { numbers: true }));
    expect(r.rows).toMatchObject({ reason: 'over-40' });
    expect(dashedLabels(r.svg, 'elk')).toEqual(expectedDashed(g));
    expect(r.svg).toContain('data-end=');
  }, 180_000);

  it('graphviz, 45 tables: the same dashed set', async () => {
    const g = chainOver(45);
    const r = await renderVia(s, dressed(g, {}), { engine: 'graphviz' });
    expect(dashedLabels(r.svg, 'graphviz')).toEqual(expectedDashed(g));
  }, 180_000);

  /** Two tables in two schemas and `edges` parallel fks between them, a unique label per line. */
  const many = (edges: number, authorStyle?: string): any => {
    const g = graphOf(
      [tbl('a', 'ledger', { label: 'a' }), tbl('b', 'recon', { label: 'b' })],
      Array.from({ length: edges }, (_, i) =>
        fk('b', 'a', '0..*', '1', {
          label: `EDGE${String(i).padStart(5, '0')}`,
          ...(authorStyle ? { draw: { style: authorStyle } } : {}),
        }),
      ),
    );
    return g;
  };
  const falls = (g: any): boolean => dressIn(dressed(g, {})).rows?.reason === 'draw-cap';
  /** Largest edge count whose dressed graph (author solid, so nothing dashed) stays below the draw cap. */
  const boundary = (): number => {
    let lo = 1000;
    // the input holds one author draw per line plus the graph draw: 19,998 lines stay inside the input cap
    let hi = 19_998;
    expect(falls(many(lo, 'solid'))).toBe(false);
    expect(falls(many(hi, 'solid'))).toBe(true);
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (falls(many(mid, 'solid'))) hi = mid;
      else lo = mid;
    }
    return lo;
  };

  it('B3: the legend item counts as one draw item, the style key counts as none (a boundary found by bisection)', () => {
    const e = boundary();
    // with the author's solid on every line nothing is dashed and no item is added: at the boundary
    expect(falls(many(e, 'solid'))).toBe(false);
    // without the author style dress dashes every line (the key adds no draw item: the edge dress object already exists)
    // and adds one legend item: one more item than the solid twin
    const below = dressIn(dressed(many(e - 1), {}));
    expect(below.rows?.reason, 'one edge fewer: the dashed legend item fits').not.toBe('draw-cap');
    expect(dashedIndexes(below)).toHaveLength(e - 1);
    expect(legendOf(below).some((x) => x.key === 'style:dashed')).toBe(true);
    const at = dressIn(dressed(many(e), {}));
    expect(at.rows?.reason, 'the boundary count: the legend item makes it one too many').toBe(
      'draw-cap',
    );
  }, 180_000);

  it('the draw-cap bare fallback drops every dash and the dashed legend item (the graph comes back as it came)', () => {
    const g = dressed(many(20_000), {});
    const parsed = dressIn(g);
    expect(parsed.rows).toMatchObject({ shown: false, reason: 'draw-cap' });
    expect(dashedIndexes(parsed)).toEqual([]);
    expect(legendOf(parsed).some((x) => x.key === 'style:dashed')).toBe(false);
    expect(JSON.stringify(parsed.graph.draw ?? {})).not.toContain(DASH_WORDS);
  }, 180_000);

  it('a graph that fits (small) keeps its dashes: control for the fallback tests', () => {
    const d = dressIn(dressed(many(3), {}));
    expect(d.rows?.reason).toBeUndefined();
    expect(dashedIndexes(d)).toHaveLength(3);
  });
});
