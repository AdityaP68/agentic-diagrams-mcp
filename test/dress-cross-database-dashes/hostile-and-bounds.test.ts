/* eslint-disable @typescript-eslint/no-explicit-any */
// Untrusted input, determinism and bounds (spec rules X3, X5, B1, B2; plan tests T9 and T10). The schema strings of a
// saved IR are hostile: they are only compared, and no part of them is written anywhere by this feature.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PNG_SIG, cp, hostileCodePoints } from '../helpers/draw.ts';
import { renderPng } from '../helpers/m6.ts';
import { openServer, svgIds } from '../helpers/schema-to-dressed-er.ts';
import {
  DASH_WORDS,
  clone,
  crossIndexes,
  dashedCount,
  dashedIndexes,
  dashedLabels,
  dressIn,
  dressed,
  expectedDashed,
  fk,
  graphOf,
  ledgerIr,
  legendOf,
  manyTables,
  pair,
  renderVia,
  shuffled,
  tbl,
  type Engine,
  type Server,
} from './support.ts';

let s: Server;
beforeAll(async () => {
  s = await openServer();
}, 60_000);
afterAll(async () => s?.close());

const MARK = 'ZZHOSTILE';
/** Hostile schema values, each carrying the marker (built from code points: a write hook rewrites escapes). */
const HOSTILE: Array<[string, string]> = [
  ['C0 controls', `${MARK}${cp(0x01, 0x07, 0x1b)}c0`],
  ['DEL', `${MARK}${cp(0x7f)}del`],
  ['bidi overrides', `${MARK}${cp(0x202e, 0x2066, 0x2069)}bidi`],
  ['zero-width', `${MARK}${cp(0x200b, 0x200d, 0xfeff)}zw`],
  ['line and paragraph separators', `${MARK}${cp(0x2028, 0x2029)}sep`],
  ['CDATA end and comment end', `${MARK}]]>-->`],
  ['markup', `${MARK}<script>alert(1)</script>"><x onload=1>`],
  ['quotes and ampersands', `${MARK}'"&amp;&#0;`],
  // the schema attr is capped at 2,000 UTF-16 units: this is 1,989 units of the cap with the marker and a letter below
  ['near the 2,000 cap', `${MARK}${cp(0x1f600).repeat(990)}`],
  ['__proto__', `${MARK}__proto__`],
];

describe('T9 (X5): hostile attrs.schema values never reach the picture', () => {
  for (const [name, value] of HOSTILE)
    it(`${name}: a cross line is dashed, the SVG is clean in both engines and the PNG decodes`, async () => {
      expect(`${value}a`.length).toBeLessThanOrEqual(2000);
      const g = pair(`${value}a`, `${value}b`);
      for (const engine of ['elk', 'graphviz'] as const) {
        const r = await renderVia(s, dressed(g, {}), { engine, format: 'both' });
        expect(dashedCount(r.svg), engine).toBe(1);
        expect(r.svg, engine).not.toContain(MARK);
        expect(r.svg, engine).not.toContain('<script');
        expect(hostileCodePoints(r.svg), engine).toEqual([]);
        const ids = svgIds(r.svg);
        expect(new Set(ids).size, 'unique SVG ids').toBe(ids.length);
        expect(r.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
        await renderPng(r.svg);
        expect(JSON.stringify(r.sc.stats)).not.toContain(MARK);
        expect(JSON.stringify(r.rows)).not.toContain(MARK);
      }
    }, 240_000);

  it('the dressed IR (edge draws and legend items) holds no part of any schema string', () => {
    const nodes = HOSTILE.map(([, v], i) => tbl(`t${i}`, v, { label: `T${i}` }));
    const edges = nodes.slice(1).map((n: any, i: number) => fk(n.id, nodes[i].id, '0..*', '1'));
    const d = dressIn(dressed(graphOf(nodes, edges), {}));
    expect(dashedIndexes(d)).toHaveLength(edges.length);
    const written = JSON.stringify({
      draw: d.graph.draw,
      edges: d.graph.edges.map((e: any) => e.draw),
    });
    expect(written).not.toContain(MARK);
    expect(legendOf(d).filter((x) => x.key === 'style:dashed')).toStrictEqual([
      { key: 'style:dashed', label: DASH_WORDS },
    ]);
  });

  it('the same hostile string on both ends is the same schema: solid, nothing written', async () => {
    for (const [name, value] of HOSTILE) {
      const d = dressIn(dressed(pair(value, value), {}));
      expect(dashedIndexes(d), name).toEqual([]);
    }
    const r = await renderVia(s, dressed(pair(HOSTILE[2]![1], HOSTILE[2]![1]), {}));
    expect(dashedCount(r.svg)).toBe(0);
    expect(r.svg).not.toContain(MARK);
  }, 120_000);

  it('a prototype name as a schema value is only a value: lines to it are dashed, nothing is polluted', async () => {
    for (const v of ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty']) {
      const d = dressIn(dressed(pair(v, 'ledger'), {}));
      expect(dashedIndexes(d), v).toEqual([0]);
      expect(dashedIndexes(dressIn(dressed(pair(v, v.toUpperCase()), {}))), `${v} cases`).toEqual(
        [],
      );
    }
    expect(Object.hasOwn(Object.prototype, 'style')).toBe(false);
    expect(({} as any).style).toBeUndefined();
  });
});

describe('T9 (X3): the comparison is toLowerCase, never locale or folding', () => {
  const CASES: Array<[string, string, string, boolean]> = [
    ['dotless i against I (a Turkish locale would equate them)', 'I', cp(0x131), true],
    [
      'capital dotted I against i plus combining dot (toLowerCase equates them)',
      cp(0x130),
      `i${cp(0x307)}`,
      false,
    ],
    ['sharp s against SS (no case folding)', cp(0xdf), 'SS', true],
    ['mixed case', 'LeDgEr', 'lEdGeR', false],
    [
      'non-ASCII case pair',
      cp(0xc9, 0x43, 0x4f, 0x4c, 0x45),
      cp(0xe9, 0x63, 0x6f, 0x6c, 0x65),
      false,
    ],
    [
      '2,000 code points that differ in the last one',
      `${'x'.repeat(1999)}a`,
      `${'x'.repeat(1999)}b`,
      true,
    ],
    [
      '2,000 code points that differ only in case',
      `${'x'.repeat(1999)}a`,
      `${'X'.repeat(1999)}A`,
      false,
    ],
    ['leading and trailing space are part of the name', 'ledger', ' ledger', true],
  ];
  for (const [name, a, b, cross] of CASES)
    it(`${name}: ${cross ? 'cross-schema (dashed)' : 'same schema (solid)'}`, () => {
      expect(a.toLowerCase() === b.toLowerCase(), 'the case table itself').toBe(!cross);
      const d = dressIn(dressed(pair(a, b), {}));
      expect(dashedIndexes(d)).toEqual(cross ? [0] : []);
    });
});

describe('T10 (B2): determinism', () => {
  for (const engine of ['elk', 'graphviz'] as const)
    it(`${engine}: two renders of the dressed ledger give the same SVG, PNG, names and rows`, async () => {
      const ledger = await ledgerIr(s);
      const run = () =>
        renderVia(s, dressed(ledger, { numbers: true }), { engine, format: 'both' });
      const [a, b] = [await run(), await run()];
      expect(b.svg).toBe(a.svg);
      expect(b.png!.equals(a.png!)).toBe(true);
      expect(b.names).toEqual(a.names);
      expect(b.rows).toEqual(a.rows);
      expect(dashedLabels(a.svg, engine as Engine)).toEqual(expectedDashed(ledger));
    }, 240_000);

  it('in process: dressing twice gives the same IR; shuffling nodes and edges leaves the dashed edge set equal', async () => {
    const ledger = await ledgerIr(s);
    const [x, y] = [dressIn(dressed(ledger, {})), dressIn(dressed(ledger, {}))];
    expect(JSON.stringify(y.graph)).toBe(JSON.stringify(x.graph));
    const want = new Set(expectedDashed(ledger));
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const g = clone(ledger);
      g.nodes = shuffled(g.nodes, seed);
      g.edges = shuffled(g.edges, seed * 7);
      const d = dressIn(dressed(g, {}));
      expect(new Set(dashedIndexes(d).map((i) => d.graph.edges[i].label))).toEqual(want);
      expect(legendOf(d).filter((i) => i.key === 'style:dashed')).toHaveLength(1);
    }
  });

  it('reordering the groups changes the domain fills but not which lines are dashed', async () => {
    const ledger = await ledgerIr(s);
    const g = clone(ledger);
    g.groups = [...g.groups].reverse();
    const [a, b] = [dressIn(dressed(ledger, {})), dressIn(dressed(g, {}))];
    expect(dashedIndexes(b)).toEqual(dashedIndexes(a));
    expect(legendOf(b).filter((i) => i.key === 'style:dashed')).toStrictEqual(
      legendOf(a).filter((i) => i.key === 'style:dashed'),
    );
    expect(legendOf(b)[0]).not.toStrictEqual(legendOf(a)[0]);
    expect(legendOf(b).at(-1)).toStrictEqual({ key: 'style:dashed', label: DASH_WORDS });
  });
});

describe('T10 (B1): no quadratic loop', () => {
  // GUESS(G6): render_graph cannot take 2,000 tables (the engines stop at 200 nodes and 500 edges for ELK, 1,000 nodes
  // and 2,000 edges for Graphviz), so the large case is timed at the dress step in process, against the same graph with
  // one schema (nothing to dash), and a render-sized case goes through the server.
  const TABLES = 2000;
  const FKS = 10_000;

  it('2,000 tables in 20 schemas with 10,000 fks: dressed in a few seconds, the dashed set is the oracle', () => {
    const cross = manyTables(TABLES, 20, FKS);
    const same = manyTables(TABLES, 1, FKS);
    const t0 = Date.now();
    const base = dressIn(dressed(same, {}));
    const baseMs = Date.now() - t0;
    expect(dashedIndexes(base)).toEqual([]);
    const t1 = Date.now();
    const d = dressIn(dressed(cross, {}));
    const ms = Date.now() - t1;
    expect(d.rows?.reason, 'still inside the draw caps (badges, no fallback)').not.toBe('draw-cap');
    expect(dashedIndexes(d)).toEqual(crossIndexes(cross));
    expect(dashedIndexes(d).length).toBeGreaterThan(FKS / 2);
    expect(legendOf(d).filter((i) => i.key === 'style:dashed')).toHaveLength(1);
    expect(ms, `dress took ${ms} ms, the one-schema twin ${baseMs} ms`).toBeLessThan(
      Math.max(4 * baseMs, 1000) + 2000,
    );
    expect(ms).toBeLessThan(20_000);
  }, 120_000);

  it('doubling the lines about doubles the dress time (no per-line scan of the lines or the tables)', () => {
    const time = (n: number): number => {
      const g = manyTables(TABLES, 20, n);
      const t = Date.now();
      dressIn(dressed(g, {}));
      return Date.now() - t;
    };
    time(1000); // warm up
    const small = Math.max(time(3000), 50);
    const large = time(12_000);
    // 4 times the lines: a linear pass is near 4, a scan per line is near 16 or more
    expect(large, `3,000 lines ${small} ms, 12,000 lines ${large} ms`).toBeLessThan(small * 10);
  }, 120_000);

  it('a render-sized case through the server (150 tables, 10 schemas, 450 fks, ELK): dashed set equals the oracle', async () => {
    const g = manyTables(150, 10, 450);
    const t = Date.now();
    const r = await renderVia(s, dressed(g, {}), { engine: 'elk' });
    expect(Date.now() - t).toBeLessThan(120_000);
    expect(r.rows).toMatchObject({ shown: false, nodes: 150, reason: 'over-40' });
    expect(dashedLabels(r.svg, 'elk')).toEqual(expectedDashed(g));
  }, 240_000);
});
