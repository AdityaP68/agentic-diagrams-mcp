/* eslint-disable @typescript-eslint/no-explicit-any */
// Where dressing applies and what it draws (spec: docs/knowledge/spec/schema-to-dressed-er.md sections 2, 3, 4, 7;
// test list 3, 4, 5, 7, 9): parity with analyze_schema's own dressed picture, the author-wins merge, cardinality
// numbers, the analyzers read from provenance (`no-facts` otherwise), items and transform_graph, the 40-node rule and
// the draw-cap fallback, and the analyzer renders that must not move.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CARDS,
  NOTE_OVER_40,
  badgeCount,
  callTool,
  clone,
  dressed,
  edgesWith,
  endLabelList,
  endLabelsOf,
  endTokens,
  errorOf,
  expectPlainRows,
  fixtureDir,
  graphOf,
  hasCompartments,
  headerOf,
  itemOf,
  legendKeys,
  openServer,
  renderVia,
  repo,
  rowTexts,
  rowsByLabel,
  schemaIrOf,
  table,
  tableChain,
  textOf,
  transformRenderOf,
  withDraw,
  type Col,
  type Server,
} from '../helpers/schema-to-dressed-er.ts';
import { groupsWith } from '../helpers/draw.ts';

let s: Server;
let shop: any;
let shopLabels: string[];
beforeAll(async () => {
  s = await openServer();
  shop = await schemaIrOf(s, 'shop');
  shopLabels = shop.nodes.map((n: any) => n.label);
}, 120_000);
afterAll(async () => s?.close());

const NO_FACTS = { shown: false, nodes: 0, rows: 0, more: 0, reason: 'no-facts' };
const fkEdges = (g: any): any[] => g.edges.filter((e: any) => e.kind === 'fk');
const colCount = (n: any): number =>
  Object.keys(n.attrs).filter((k) => k.startsWith('col.')).length;
const byLabel = (g: any, label: string): any => g.nodes.find((n: any) => n.label === label);
const NO_DRESS_NOTE = (svg: string) => textOf(svg).includes('Corner numbers count members');
const E_ACUTE = String.fromCodePoint(0xe9);

/** The dressed graph built by hand from the spec (member-rows.md section 6, schema row; no numbers, no domains). */
function dressBySpec(g: any): any {
  const c = clone(g);
  for (const n of c.nodes) {
    if (n.kind !== 'table' || n.unresolved === true) continue;
    const rows: any[] = [];
    for (const [k, v] of Object.entries(n.attrs ?? {})) {
      if (!k.startsWith('col.')) continue;
      const name = k.slice(4);
      const flagKey = `flags.${name}`;
      const flags = Object.hasOwn(n.attrs, flagKey) ? String(n.attrs[flagKey]).split(',') : [];
      const pk = flags.includes('PK');
      const fk = flags.includes('FK');
      const uq = flags.includes('UQ');
      const key = pk && fk ? 'pk-fk' : pk ? 'pk' : uq && fk ? 'uq-fk' : fk ? 'fk' : uq ? 'uq' : '';
      const row: any = { name };
      if (v !== '(none)') row.type = String(v);
      if (key) row.key = key;
      rows.push(row);
    }
    if (rows.length > 0) n.draw = { ...(n.draw ?? {}), compartments: [{ rows }] };
  }
  const TAIL: Record<string, string> = { '0..*': 'crow-zero-many', '0..1': 'crow-zero-one' };
  const HEAD: Record<string, string> = { '1': 'crow-one', '0..1': 'crow-zero-one' };
  for (const e of c.edges) {
    if (e.kind !== 'fk') continue;
    const sc = String(e.attrs?.sourceCard ?? '');
    const tc = String(e.attrs?.targetCard ?? '');
    e.draw = {
      ...(e.draw ?? {}),
      tail: Object.hasOwn(TAIL, sc) ? TAIL[sc] : 'none',
      head: Object.hasOwn(HEAD, tc) ? HEAD[tc] : 'none',
    };
  }
  return c;
}

describe('test 3: render_graph of the saved shop IR with dress draws what analyze_schema draws', () => {
  let analyzed: { svg: string; rows: any };
  let viaRender: Awaited<ReturnType<typeof renderVia>>;
  beforeAll(async () => {
    const r = await callTool(s, 'analyze_schema', {
      path: join(fixtureDir, 'shop'),
      render: 'svg',
      preview: false,
    });
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    const f = r.structuredContent.render.files.find((x: any) => x.kind === 'svg');
    analyzed = { svg: readFileSync(f.path, 'utf8'), rows: r.structuredContent.render.rows };
    viaRender = await renderVia(s, dressed(shop, {}), { engine: 'elk' });
  }, 240_000);

  it('the same rows (key marks, names, types) in every table', () => {
    const want = rowsByLabel(analyzed.svg, shopLabels);
    expect(Object.values(want).flat().length).toBeGreaterThan(0);
    expect(rowsByLabel(viaRender.svg, shopLabels)).toEqual(want);
    expect(viaRender.svg).toContain('>PK<');
    expect(viaRender.svg).toContain('>FK<');
  });
  it('the same crow-foot ends on the same number of edges, no end labels without numbers', () => {
    expect(endTokens(viaRender.svg)).toEqual(endTokens(analyzed.svg));
    expect(edgesWith(viaRender.svg, /^draw_head_crow-/)).toBe(fkEdges(shop).length);
    expect(endLabelsOf(viaRender.svg)).toHaveLength(0);
  });
  it('the same legend entries (data-key), and the same rows info', () => {
    expect(legendKeys(viaRender.svg)).toEqual(legendKeys(analyzed.svg));
    expect(viaRender.rows).toEqual(analyzed.rows);
    expectPlainRows(viaRender.rows);
    expect(viaRender.rows).toMatchObject({ shown: true, nodes: 5 });
  });
  it('W1: auto engine choice still draws the rows (the dressed graph is in draw mode)', async () => {
    const r = await renderVia(s, dressed(shop, {}), { engine: 'auto' });
    expect(rowsByLabel(r.svg, shopLabels)).toEqual(rowsByLabel(analyzed.svg, shopLabels));
  }, 120_000);
});

describe('test 4: the author wins (M1, M2) and dressing twice changes nothing (W6)', () => {
  const ordersToCustomers = (g: any): any =>
    fkEdges(g).find(
      (e: any) =>
        byLabel(g, 'orders').id === e.source &&
        byLabel(g, 'customers').id === e.target &&
        e.attrs?.columns === 'customer_id',
    );
  it('the fixture has the edge and the tables the test edits', () => {
    expect(ordersToCustomers(shop), 'orders.customer_id -> customers').toBeDefined();
    expect(byLabel(shop, 'products')).toBeDefined();
  });

  it('author subtitle and emphasis kept, own compartments kept and counted, own head and end label kept', async () => {
    const g = clone(shop);
    byLabel(g, 'orders').draw = { subtitle: 'placed by customers', emphasis: 'highlight' };
    byLabel(g, 'products').draw = {
      compartments: [{ rows: [{ name: 'only_this', key: 'pk' }] }],
    };
    const e = ordersToCustomers(g);
    e.draw = { head: 'diamond', endLabels: { head: 'many' } };
    const r = await renderVia(s, dressed(g, { numbers: true }));

    // node: subtitle drawn, emphasis drawn, rows still added from the facts
    const orders = headerOf(r.svg, 'orders');
    expect(textOf(orders)).toContain('placed by customers');
    expect(legendKeys(r.svg)).toContain('emphasis:highlight');
    expect(rowTexts(orders).length).toBe(colCount(byLabel(shop, 'orders')));
    // node with its own compartments: drawn as given, not the column rows
    expect(rowTexts(headerOf(r.svg, 'products'))).toEqual([['PK', 'only_this']]);
    // M2: counted as drawn
    const otherRows = shop.nodes
      .filter((n: any) => n.label !== 'products')
      .reduce((a: number, n: any) => a + colCount(n), 0);
    expect(r.rows).toMatchObject({ shown: true, nodes: 5, rows: otherRows + 1 });
    // edge: own head kept, the missing tail added from sourceCard, own head label kept, tail label added (numbers)
    expect(edgesWith(r.svg, /^draw_head_diamond$/)).toBe(1);
    expect(legendKeys(r.svg)).toContain('end:diamond');
    expect(edgesWith(r.svg, /^draw_head_crow-/)).toBe(fkEdges(shop).length - 1);
    expect(edgesWith(r.svg, /^draw_tail_crow-/)).toBe(fkEdges(shop).length);
    const labels = endLabelsOf(r.svg);
    expect(labels.filter((l) => l.end === 'head' && l.text === 'many')).toHaveLength(1);
    const heads = labels.filter((l) => l.end === 'head').map((l) => l.text);
    const wantHeads = fkEdges(shop)
      .filter((x: any) => x !== ordersToCustomers(shop))
      .map((x: any) => x.attrs.targetCard)
      .concat('many');
    expect(heads.sort()).toEqual(wantHeads.sort());
    expect(labels.filter((l) => l.end === 'tail')).toHaveLength(fkEdges(shop).length);
  }, 120_000);

  it('W6/M1: a graph already dressed (by the spec rules) and dressed again draws the same bytes and rows', async () => {
    const once = await renderVia(s, dressed(shop, {}));
    const handDressed = dressBySpec(shop);
    const twice = await renderVia(s, dressed(handDressed, {}));
    expect(twice.svg).toBe(once.svg);
    expect(twice.rows).toEqual(once.rows);
  }, 120_000);

  it('W6: the source saved beside the render is the dressed graph (differs from the undressed one)', async () => {
    const plain = await renderVia(s, withDraw(shop, {}));
    const dressedR = await renderVia(s, dressed(shop, {}));
    expect(plain.source, 'a source file is saved').toBeDefined();
    expect(dressedR.source, 'a source file is saved').toBeDefined();
    expect(dressedR.source).not.toBe(plain.source);
  }, 120_000);
});

describe('test 5: cardinality numbers (N1-N4)', () => {
  it('numbers: true puts the cards on fk edges (tail sourceCard, head targetCard) next to the crow ends', async () => {
    const r = await renderVia(s, dressed(shop, { numbers: true }));
    const fks = fkEdges(shop);
    for (const e of fks) {
      expect(CARDS).toContain(e.attrs.sourceCard);
      expect(CARDS).toContain(e.attrs.targetCard);
    }
    const want = [
      ...fks.map((e: any) => `head:${e.attrs.targetCard}`),
      ...fks.map((e: any) => `tail:${e.attrs.sourceCard}`),
    ].sort();
    expect(endLabelList(r.svg)).toEqual(want);
    expect(edgesWith(r.svg, /^draw_head_crow-/)).toBe(fks.length);
    expect(edgesWith(r.svg, /^draw_tail_crow-/)).toBe(fks.length);
    // N4: end labels have no legend entry
    expect(legendKeys(r.svg)).toEqual(legendKeys((await renderVia(s, dressed(shop, {}))).svg));
  }, 120_000);

  it('numbers absent or false: no end label on schema edges', async () => {
    for (const dress of [{}, { numbers: false }]) {
      const r = await renderVia(s, dressed(shop, dress));
      expect(endLabelsOf(r.svg), JSON.stringify(dress)).toHaveLength(0);
    }
  }, 120_000);

  it('a targetCard outside the vocabulary: no head label, no head end, unknownCards 1', async () => {
    const g = clone(shop);
    const odd = fkEdges(g)[0];
    odd.attrs.targetCard = '2..*';
    const r = await renderVia(s, dressed(g, { numbers: true }));
    expect(r.rows.unknownCards).toBe(1);
    const fks = fkEdges(shop);
    expect(edgesWith(r.svg, /^draw_head_crow-/)).toBe(fks.length - 1);
    expect(edgesWith(r.svg, /^draw_tail_crow-/)).toBe(fks.length);
    const labels = endLabelsOf(r.svg);
    expect(labels.filter((l) => l.end === 'head')).toHaveLength(fks.length - 1);
    expect(labels.filter((l) => l.end === 'tail')).toHaveLength(fks.length);
    expect(labels.map((l) => l.text)).not.toContain('2..*');
    // without numbers the unknown card is still counted (member-rows.md 5.4)
    const plain = await renderVia(s, dressed(g, {}));
    expect(plain.rows.unknownCards).toBe(1);
  }, 120_000);
});

describe('test 7 / W1: the analyzer comes from provenance', () => {
  const asProvenance = (g: any, analyzer: string | undefined): any => {
    const c = clone(g);
    if (analyzer === undefined) delete c.provenance;
    else c.provenance = { analyzer, version: '0.1.0' };
    return c;
  };
  for (const analyzer of ['imports', 'calls', undefined])
    it(`provenance ${analyzer ?? 'absent'}: rows reason no-facts, picture equal to the graph without dress`, async () => {
      const g = asProvenance(shop, analyzer);
      for (const extra of [{}, { title: 'Shop' }]) {
        const withDress = await renderVia(s, dressed(withDraw(g, extra), { numbers: true }));
        const without = await renderVia(s, withDraw(g, extra));
        expect(withDress.rows).toEqual(NO_FACTS);
        expect(withDress.svg).toBe(without.svg);
        expect(hasCompartments(withDress.svg)).toBe(false);
        expect(withDress.names).not.toEqual(without.names);
      }
    }, 120_000);

  it('types: classes get field and method compartments, the association its multiplicity with or without numbers', async () => {
    const g = graphOf(
      [
        {
          id: 'c:Repo',
          label: 'Repo',
          kind: 'class',
          attrs: { 'field:+name': 'string', 'field:-id': 'number', 'method:+save': '' },
        },
        { id: 'c:Store', label: 'Store', kind: 'class', attrs: { 'field:-items': 'Repo[]' } },
        { id: 'i:Saver', label: 'Saver', kind: 'interface', attrs: { 'method:+save': '' } },
      ],
      [
        { source: 'c:Store', target: 'c:Repo', kind: 'association', attrs: { targetCard: '0..*' } },
        { source: 'c:Repo', target: 'i:Saver', kind: 'implements' },
      ],
      [],
      'types',
    );
    const r = await renderVia(s, dressed(g, {}));
    expect(r.rows).toMatchObject({ shown: true, nodes: 3 });
    expectPlainRows(r.rows);
    const repoRows = rowTexts(headerOf(r.svg, 'Repo')).map((x) => x.join(' '));
    expect(repoRows.some((x) => x.includes('name') && x.includes('string'))).toBe(true);
    expect(repoRows.some((x) => x.includes('save'))).toBe(true);
    expect(endLabelList(r.svg)).toEqual(['head:0..*']);
    expect(edgesWith(r.svg, /^draw_head_triangle-hollow$/)).toBe(1);
    expect(textOf(r.svg)).toContain(`${String.fromCodePoint(0xab)}interface`);
    // N2: numbers adds nothing more for types
    const withNumbers = await renderVia(s, dressed(g, { numbers: true }));
    expect(withNumbers.svg).toBe(r.svg);
  }, 120_000);

  it('infra: a compose service gets its ports compartment; numbers adds nothing', async () => {
    const WEB = 'compose:docker-compose.yml:service:web';
    const DB = 'compose:docker-compose.yml:service:db';
    const g = graphOf(
      [
        { id: WEB, label: 'web', kind: 'service', attrs: { ports: '80:80,443' } },
        { id: DB, label: 'db', kind: 'service', attrs: {} },
      ],
      [{ source: WEB, target: DB, kind: 'depends_on' }],
      [],
      'infra',
    );
    const r = await renderVia(s, dressed(g, {}));
    expect(r.rows).toMatchObject({ shown: true, rows: 2 });
    expect(rowTexts(headerOf(r.svg, 'web'))).toEqual([['80:80'], ['443']]);
    expect(textOf(headerOf(r.svg, 'web'))).toContain('ports');
    expect(endLabelsOf(r.svg)).toHaveLength(0);
    const withNumbers = await renderVia(s, dressed(g, { numbers: true }));
    expect(withNumbers.svg).toBe(r.svg);
  }, 120_000);

  it('render_graph items: each item is dressed (or not) on its own and reports its own rows', async () => {
    const noFacts = asProvenance(shop, 'imports');
    const r = await callTool(s, 'render_graph', {
      items: [
        { graph: dressed(shop, { numbers: true }), name: 'dressed' },
        { graph: shop, name: 'plain' },
        { graph: dressed(noFacts, {}), name: 'nofacts' },
      ],
      engine: 'elk',
      format: 'svg',
    });
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    const results = r.structuredContent.results;
    expect(results.map((x: any) => x.ok)).toEqual([true, true, true]);
    const [a, b, c] = results.map(itemOf);
    const single = await renderVia(s, dressed(shop, { numbers: true }));
    expect(a!.rows).toEqual(single.rows);
    expect(a!.svg).toBe(single.svg);
    expect(endLabelsOf(a!.svg).length).toBe(2 * fkEdges(shop).length);
    expect(b!.rows).toBeUndefined();
    expect(hasCompartments(b!.svg)).toBe(false);
    expect(c!.rows).toEqual(NO_FACTS);
  }, 240_000);

  it('transform_graph (filter, render) dresses the result and reports rows; N counts the nodes after the operations', async () => {
    const g = dressed(tableChain(41), { numbers: true });
    const run = async (operations: unknown[]) => {
      const r = await callTool(s, 'transform_graph', {
        graph: g,
        operations,
        render: true,
        engine: 'elk',
        format: 'svg',
        preview: false,
      });
      expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
      return transformRenderOf(r.structuredContent);
    };
    const forty = await run([{ op: 'filter', exclude: ['t40'] }]);
    expect(forty.rows).toMatchObject({ shown: true, nodes: 40 });
    expect(forty.rows.reason).toBeUndefined();
    expect(hasCompartments(forty.svg)).toBe(true);
    expect(endLabelsOf(forty.svg).length).toBe(2 * 39);
    const all = await run([{ op: 'filter', hideExternals: true }]);
    expect(all.rows).toMatchObject({ shown: false, nodes: 41, reason: 'over-40' });
    expect(hasCompartments(all.svg)).toBe(false);
  }, 240_000);

  it('transform_graph render without dress: no rows key', async () => {
    const r = await callTool(s, 'transform_graph', {
      graph: shop,
      operations: [{ op: 'filter', hideExternals: true }],
      render: true,
      engine: 'elk',
      format: 'svg',
      preview: false,
    });
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    expect(r.structuredContent.render.rows).toBeUndefined();
  }, 120_000);
});

describe('test 9 / W4: over 40 tables with dress', () => {
  it('badges with the member count and the note instead of rows; crow ends and numbers still drawn', async () => {
    const g = tableChain(41);
    const r = await renderVia(s, dressed(g, { numbers: true }));
    expect(r.rows).toMatchObject({ shown: false, nodes: 41, reason: 'over-40' });
    expectPlainRows(r.rows);
    expect(hasCompartments(r.svg)).toBe(false);
    expect(badgeCount(r.svg)).toBe(41);
    const badgeTexts = groupsWith(r.svg, 'draw_badge')
      .map((b) => textOf(b.html))
      .sort();
    expect(badgeTexts).toEqual(['1', ...Array.from({ length: 40 }, () => '2')]);
    expect(NO_DRESS_NOTE(r.svg)).toBe(true);
    expect(textOf(r.svg)).toContain(NOTE_OVER_40);
    expect(edgesWith(r.svg, /^draw_head_crow-one$/)).toBe(40);
    expect(edgesWith(r.svg, /^draw_tail_crow-zero-many$/)).toBe(40);
    expect(endLabelList(r.svg)).toEqual(
      [
        ...Array.from({ length: 40 }, () => 'head:1'),
        ...Array.from({ length: 40 }, () => 'tail:0..*'),
      ].sort(),
    );
  }, 120_000);

  it('40 tables: rows, no badges, no note', async () => {
    const r = await renderVia(s, dressed(tableChain(40), {}));
    expect(r.rows).toMatchObject({ shown: true, nodes: 40 });
    expect(badgeCount(r.svg)).toBe(0);
    expect(NO_DRESS_NOTE(r.svg)).toBe(false);
  }, 120_000);
});

describe('C1: caps', () => {
  /** 40 tables of 10 columns whose names and types are long two-byte text: about 256,000 bytes of rows when dressed. */
  const heavy = (): any => {
    const nodes = Array.from({ length: 40 }, (_, i) =>
      table(
        `h${i}`,
        Array.from({ length: 10 }, (_, c): Col => [
          `${String(c).padStart(2, '0')}${E_ACUTE.repeat(118)}`,
          E_ACUTE.repeat(200),
        ]),
      ),
    );
    return graphOf(nodes);
  };
  it('a dressed graph over the draw text cap falls back to badges (reason draw-cap) instead of failing', async () => {
    const r = await renderVia(s, dressed(heavy(), {}));
    expect(r.rows).toMatchObject({ shown: false, nodes: 40, reason: 'draw-cap' });
    expectPlainRows(r.rows);
    expect(hasCompartments(r.svg)).toBe(false);
    expect(badgeCount(r.svg)).toBe(40);
    expect(NO_DRESS_NOTE(r.svg)).toBe(true);
  }, 180_000);

  it('a box holds at most 40 rows then "+N more" (columns minus rows drawn)', async () => {
    const cols: Col[] = Array.from({ length: 45 }, (_, i) => [`c${i}`, 'int']);
    const g = graphOf([table('wide', cols)]);
    const r = await renderVia(s, dressed(g, {}));
    expect(rowTexts(headerOf(r.svg, 'wide'))).toHaveLength(40);
    expect(textOf(headerOf(r.svg, 'wide'))).toContain('+5 more');
    expect(r.rows).toMatchObject({ shown: true, nodes: 1, rows: 40, more: 5 });
  }, 120_000);

  it('the input is checked against the caps before dressing: LIMIT_EXCEEDED as today', async () => {
    const nodes = Array.from({ length: 1300 }, (_, i) =>
      table(`n${i}`, [['id', 'int', 'PK']], { draw: { description: 'd'.repeat(160) } }),
    );
    const r = await callTool(s, 'render_graph', {
      graph: dressed(graphOf(nodes), {}),
      engine: 'graphviz',
      format: 'svg',
      preview: false,
    });
    expect(r.isError).toBe(true);
    expect(errorOf(r).code).toBe('LIMIT_EXCEEDED');
    expect(errorOf(r).message).toContain('draw text bytes');
  }, 120_000);
});

describe('W3: analyzer renders do not move', () => {
  const analyzerSvg = async (tool: string, dir: string): Promise<string> => {
    const r = await callTool(
      s,
      tool,
      { path: join(fixtureDir, dir), render: 'svg', preview: false },
      240_000,
    );
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    const f = r.structuredContent.render.files.find((x: any) => x.kind === 'svg');
    return readFileSync(f.path, 'utf8');
  };
  const golden = (name: string) => readFileSync(join(repo, 'test/golden', name), 'utf8');
  it('schema.shop.rows.svg and infra.compose-ports.rows.svg keep their bytes', async () => {
    expect(await analyzerSvg('analyze_schema', 'shop')).toBe(golden('schema.shop.rows.svg'));
    expect(await analyzerSvg('analyze_infra', 'compose')).toBe(
      golden('infra.compose-ports.rows.svg'),
    );
  }, 300_000);
  it('analyze_schema on two schemas: no domain fills and no numbers', async () => {
    const svg = await analyzerSvg('analyze_schema', 'ledger');
    expect(legendKeys(svg).filter((k) => k.startsWith('role:'))).toEqual([]);
    expect(endLabelsOf(svg)).toHaveLength(0);
    expect(hasCompartments(svg)).toBe(true);
  }, 300_000);
});
