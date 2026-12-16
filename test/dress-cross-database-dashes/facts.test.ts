/* eslint-disable @typescript-eslint/no-explicit-any */
// Which lines are cross-schema (spec rules X1-X4; plan tests T5 and T6): only facts count (own `attrs.schema` of both
// tables, compared with toLowerCase), never groups, labels or ids; only resolved `fk` edges of a schema IR.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fk,
  graphOf,
  openServer,
  schemaIrOf,
  table,
  type Server,
} from '../helpers/schema-to-dressed-er.ts';
import { schemaOf } from '../helpers/member-rows.ts';
import {
  DASH_WORDS,
  clone,
  dashedCount,
  dashedIndexes,
  dressIn,
  expectedIndexes,
  legendOf,
  dashedLabels,
  dressed,
  expectedDashed,
  isCrossSchema,
  marksOf,
  pair,
  renderVia,
  shuffled,
  tbl,
  withUniqueLabels,
} from './support.ts';

let s: Server;
beforeAll(async () => {
  s = await openServer();
}, 60_000);
afterAll(async () => s?.close());

/** Dashed lines and whether the dashed words are drawn, for a one-edge picture. */
async function drawn(g: any, engine = 'elk'): Promise<{ dashed: number; words: boolean }> {
  const r = await renderVia(s, dressed(g, {}), { engine });
  return { dashed: dashedCount(r.svg), words: r.svg.includes(DASH_WORDS) };
}

describe('T5 (X3): the schema attr of both ends decides, compared lower-cased', () => {
  it('base case: two schemas give one dashed line, the same schema none', async () => {
    expect(await drawn(pair('ledger', 'recon'))).toEqual({ dashed: 1, words: false });
    expect(await drawn(pair('ledger', 'ledger'))).toEqual({ dashed: 0, words: false });
  }, 120_000);

  it('LEDGER and ledger are the same schema (the analyzer norm): solid; Recon and ledger still cross', async () => {
    expect((await drawn(pair('ledger', 'LEDGER'))).dashed).toBe(0);
    expect((await drawn(pair('LeDgEr', 'lEdGeR'))).dashed).toBe(0);
    expect((await drawn(pair('ledger', 'Recon'))).dashed).toBe(1);
  }, 120_000);

  const BAD: Array<[string, unknown]> = [
    ['missing', undefined],
    ['empty string', ''],
    ['number', 3],
    ['null', null],
    ['true', true],
    ['false', false],
  ];
  for (const [name, value] of BAD)
    it(`schema ${name} on one end (either end): not cross-schema, solid`, async () => {
      expect((await drawn(pair(value, 'recon'))).dashed, 'target end').toBe(0);
      expect((await drawn(pair('ledger', value))).dashed, 'source end').toBe(0);
    }, 120_000);

  it('both ends without a schema, or both empty: solid', async () => {
    expect((await drawn(pair(undefined, undefined))).dashed).toBe(0);
    expect((await drawn(pair('', ''))).dashed).toBe(0);
  }, 120_000);

  it('ids and labels that name schemas are not facts: tables without a schema attr stay solid whatever they are called', async () => {
    const g = pair(
      undefined,
      undefined,
      { id: 'ledger.a', label: 'ledger.a' },
      { id: 'recon.b', label: 'recon.b' },
    );
    g.edges[0].source = 'recon.b';
    g.edges[0].target = 'ledger.a';
    expect((await drawn(g)).dashed).toBe(0);
  }, 120_000);

  it('graphviz agrees with ELK on the base case and on a solid case', async () => {
    expect((await drawn(pair('ledger', 'recon'), 'graphviz')).dashed).toBe(1);
    expect((await drawn(pair('ledger', 'LEDGER'), 'graphviz')).dashed).toBe(0);
  }, 120_000);
});

describe('T5 (X4): groups, labels and ids are never read', () => {
  const grouped = (ga: string, gb: string, schemaA: string, schemaB: string): any =>
    graphOf(
      [tbl('a', schemaA, { label: 'a', group: ga }), tbl('b', schemaB, { label: 'b', group: gb })],
      [fk('b', 'a', '0..*', '1', { label: 'ref' })],
      ga === gb
        ? [{ id: ga, label: ga }]
        : [
            { id: ga, label: ga },
            { id: gb, label: gb },
          ],
    );

  it('two tables of different schemas moved into one group (schema attrs kept): still dashed', async () => {
    expect((await drawn(grouped('g1', 'g2', 'ledger', 'recon'))).dashed).toBe(1);
    expect((await drawn(grouped('g1', 'g1', 'ledger', 'recon'))).dashed).toBe(1);
  }, 120_000);

  it('two tables of the same schema in different groups: solid', async () => {
    expect((await drawn(grouped('g1', 'g2', 'ledger', 'ledger'))).dashed).toBe(0);
  }, 120_000);

  it('group ids and labels that look like schema groups do not make a line cross-schema', async () => {
    const g = grouped('group:schema:ledger', 'group:schema:recon', 'same', 'same');
    g.groups[0].label = 'ledger';
    g.groups[1].label = 'recon';
    expect((await drawn(g)).dashed).toBe(0);
  }, 120_000);

  it('node labels and the edge label rewritten to look cross-schema change nothing; the same words on a cross edge change nothing either', async () => {
    const solid = pair('ledger', 'ledger', { label: 'ledger.a' }, { label: 'recon.b' });
    solid.edges[0].label = 'recon.b -> ledger.a (another schema)';
    expect((await drawn(solid)).dashed).toBe(0);
    const cross = pair('ledger', 'recon', { label: 'same.x' }, { label: 'same.y' });
    cross.edges[0].label = 'same -> same';
    expect((await drawn(cross)).dashed).toBe(1);
  }, 120_000);

  it('changing the schema attr of a table moves its lines (the ledger recon.statements to ledger: its two lines turn solid)', async () => {
    const ledger = withUniqueLabels(await schemaIrOf(s, 'ledger'));
    const before = await renderVia(s, dressed(ledger, {}));
    expect(dashedLabels(before.svg, 'elk')).toEqual(expectedDashed(ledger));
    const moved = clone(ledger);
    const statements = moved.nodes.find((n: any) => n.label === 'recon.statements');
    statements.attrs.schema = 'ledger';
    const after = await renderVia(s, dressed(moved, {}));
    // matches -> entry_lines, and now also statement_lines -> statements (statements left the recon schema)
    expect(expectedDashed(moved)).toHaveLength(2);
    expect(dashedLabels(after.svg, 'elk')).toEqual(expectedDashed(moved));
  }, 180_000);
});

describe('T6 (X1, X2): only resolved fk lines of a schema IR', () => {
  const SQL = `
CREATE SCHEMA a;
CREATE SCHEMA b;
CREATE TABLE a.parent (id INT PRIMARY KEY);
CREATE TABLE b.kid (extra INT) INHERITS (a.parent);
CREATE TABLE a.events (id INT, d DATE) PARTITION BY RANGE (d);
CREATE TABLE b.events_2020 PARTITION OF a.events FOR VALUES FROM ('2020-01-01') TO ('2021-01-01');
CREATE TABLE b.child (id INT PRIMARY KEY, pid INT NOT NULL REFERENCES a.parent (id));
CREATE TABLE b.lost (id INT PRIMARY KEY, gid INT NOT NULL REFERENCES a.ghost (id));
`;
  const asSaved = (view?: string): any => {
    const g = clone(schemaOf(SQL, view ? { view } : {}).graph);
    g.provenance = { analyzer: 'schema', version: '0.1.0' };
    return withUniqueLabels(g);
  };

  it('the fixture has what the tests below need: inherits, partition-of, a resolved cross fk, an unresolved cross fk', () => {
    const g = asSaved();
    const kinds = g.edges.map((e: any) => e.kind);
    expect(kinds).toContain('inherits');
    expect(kinds).toContain('partition-of');
    const cross = g.edges.filter((e: any) => isCrossSchema(g, e));
    expect(cross).toHaveLength(1);
    expect(cross[0].kind).toBe('fk');
    const lost = g.edges.find((e: any) => e.unresolved === true);
    expect(lost?.kind).toBe('fk');
  });

  for (const engine of ['elk', 'graphviz'] as const)
    it(`${engine}: inherits, partition-of and an unresolved fk across schemas are not dashed; the resolved fk is`, async () => {
      const g = asSaved();
      const r = await renderVia(s, dressed(g, {}), { engine });
      expect(dashedLabels(r.svg, engine)).toEqual(expectedDashed(g));
      expect(dashedLabels(r.svg, engine)).toHaveLength(1);
      expect(dashedCount(r.svg)).toBe(1);
    }, 180_000);

  it('an unresolved fk across schemas keeps the unresolved look: no draw_style_dashed class', async () => {
    const g = asSaved();
    const lost = g.edges.find((e: any) => e.unresolved === true);
    const r = await renderVia(s, dressed(g, {}));
    const m = marksOf(r.svg).find((x) => x.label === lost.label)!;
    expect(m).toBeDefined();
    expect(m.classes).not.toContain('draw_style_dashed');
    expect(m.classes).not.toContain('draw_style_solid');
  }, 120_000);

  it('the dependency view (depends-on lines across schemas): nothing dashed by dress', async () => {
    const g = asSaved('dependency');
    expect(g.edges.length).toBeGreaterThan(0);
    expect(g.edges.every((e: any) => e.kind !== 'fk')).toBe(true);
    const r = await renderVia(s, dressed(g, {}));
    expect(dashedCount(r.svg)).toBe(0);
    expect(r.svg).not.toContain(DASH_WORDS);
  }, 120_000);

  it('a types IR and an infra IR whose nodes and edges look like cross-schema tables and fks: nothing dashed', async () => {
    for (const analyzer of ['types', 'infra', 'imports', 'calls', undefined]) {
      const g = graphOf(
        [tbl('a', 'ledger', { label: 'a' }), tbl('b', 'recon', { label: 'b' })],
        [fk('b', 'a', '0..*', '1', { label: 'ref' })],
        [],
        analyzer ?? 'schema',
      );
      // graphOf falls back to the schema provenance for `undefined`: remove it for the no-provenance case
      if (analyzer === undefined) delete g.provenance;
      expect(g.provenance?.analyzer).toBe(analyzer);
      const r = await renderVia(s, dressed(g, {}));
      expect(dashedCount(r.svg), String(analyzer)).toBe(0);
      expect(r.svg, String(analyzer)).not.toContain(DASH_WORDS);
    }
  }, 240_000);

  it('a types IR: classes in two schemas joined by an association and an implements line: nothing dashed', async () => {
    const g = graphOf(
      [
        { id: 'c:A', label: 'A', kind: 'class', attrs: { schema: 'x', 'field:+id': 'number' } },
        { id: 'c:B', label: 'B', kind: 'class', attrs: { schema: 'y', 'field:+id': 'number' } },
      ],
      [{ source: 'c:A', target: 'c:B', kind: 'association', attrs: {} }],
      [],
      'types',
    );
    const r = await renderVia(s, dressed(g, {}));
    expect(dashedCount(r.svg)).toBe(0);
  }, 120_000);

  it('endpoints that are not tables: an fk edge between two non-table nodes of different schemas is solid', async () => {
    const mk = (id: string, schema: string): any => ({
      ...table(id, [['id', 'bigint', 'PK']], { label: id }),
      kind: 'view',
      attrs: { schema },
    });
    const g = graphOf([mk('a', 'ledger'), mk('b', 'recon')], [fk('b', 'a', '0..*', '1')]);
    const r = await renderVia(s, dressed(g, {}));
    expect(dashedCount(r.svg)).toBe(0);
  }, 120_000);
});

describe('T5/T10 (B2): which lines are dashed depends only on each line and its two tables', () => {
  // GUESS(G4): fast-check is available (fast-check 4.10.2 in package.json). The in-process property runs many cases;
  // the drawn property is one server render per run, so it runs few.
  const schemaArb = fc.constantFrom<unknown>(
    'ledger',
    'LEDGER',
    'recon',
    'Recon',
    'audit',
    '',
    undefined,
    3,
    null,
    true,
  );
  const kindArb = fc.constantFrom('fk', 'fk', 'fk', 'inherits', 'unresolved-fk');
  const graphArb = fc
    .record({
      schemas: fc.array(schemaArb, { minLength: 3, maxLength: 7 }),
      lines: fc.array(fc.tuple(fc.nat(6), fc.nat(6), kindArb), { minLength: 1, maxLength: 10 }),
      seed: fc.integer({ min: 0, max: 1000 }),
    })
    .map(({ schemas, lines, seed }) => {
      const nodes = schemas.map((sc, i) => tbl(`t${i}`, sc, { label: `T${i}` }));
      const edges = lines.flatMap(([from, to, kind]) => {
        const a = nodes[from % nodes.length]!;
        const b = nodes[to % nodes.length]!;
        if (a.id === b.id) return [];
        const e: any = fk(a.id, b.id, '0..*', '1');
        if (kind === 'inherits') e.kind = 'inherits';
        if (kind === 'unresolved-fk') {
          e.unresolved = true;
          e.reason = 'target table not found';
        }
        return [e];
      });
      return { g: withUniqueLabels(graphOf(nodes, edges)), seed };
    })
    .filter(({ g }) => g.edges.length > 0);

  it('in process: the dressed IR has style "dashed" on exactly the edges of the rule X3 oracle, in any order', () => {
    fc.assert(
      fc.property(graphArb, ({ g, seed }) => {
        const d = dressIn(dressed(g, {}));
        expect(dashedIndexes(d)).toEqual(expectedIndexes(g));
        for (const [i, e] of d.graph.edges.entries())
          if (!expectedIndexes(g).includes(i)) expect(e.draw?.style, `edge ${i}`).toBeUndefined();
        const permuted = clone(g);
        permuted.nodes = shuffled(permuted.nodes, seed);
        permuted.edges = shuffled(permuted.edges, seed + 1);
        const p = dressIn(dressed(permuted, {}));
        const byLabel = (x: any, idx: number[]): string[] =>
          idx.map((i) => x.graph.edges[i].label as string).sort();
        expect(byLabel(p, dashedIndexes(p))).toEqual(byLabel(d, dashedIndexes(d)));
        const hasDash = dashedIndexes(d).length > 0;
        expect(legendOf(p).some((x) => x.key === 'style:dashed')).toBe(hasDash);
        expect(legendOf(d).some((x) => x.key === 'style:dashed')).toBe(hasDash);
      }),
      { numRuns: 150 },
    );
  });

  it('drawn: the dashed edge groups of a render equal the oracle, in any node and edge order', async () => {
    await fc.assert(
      fc.asyncProperty(graphArb, async ({ g, seed }) => {
        const permuted = clone(g);
        permuted.nodes = shuffled(permuted.nodes, seed);
        permuted.edges = shuffled(permuted.edges, seed + 1);
        const want = expectedDashed(g);
        const [one, two] = [
          await renderVia(s, dressed(g, {})),
          await renderVia(s, dressed(permuted, {})),
        ];
        expect(dashedLabels(one.svg, 'elk')).toEqual(want);
        expect(dashedLabels(two.svg, 'elk')).toEqual(want);
      }),
      { numRuns: 8 },
    );
  }, 240_000);
});
