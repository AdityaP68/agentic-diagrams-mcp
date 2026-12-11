/* eslint-disable @typescript-eslint/no-explicit-any */
// Untrusted input, invariants and determinism (spec: docs/knowledge/spec/schema-to-dressed-er.md sections 6 and 8;
// test list 8 and 10). The IR given to render_graph is hostile: rows only from `col.`/`flags.` attrs with exact flag
// matching and no object lookups; every dressed text cleaned and escaped in both engines with a PNG; the analyzer's
// canaries never reach the dressed render. The analyzer invariants harness (test/harness/analyzer-invariants.test.ts)
// keeps its fixtures inline, so the render_graph + dress case lives here: valid IR, unique ids, no file text,
// determinism.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { PNG_SIG, cp, hostileCodePoints } from '../helpers/draw.ts';
import { renderPng } from '../helpers/m6.ts';
import { openWorkspace, type Workspace } from '../helpers/readable-fixtures.ts';
import {
  CANARY,
  CARDS,
  dressed,
  endLabelsOf,
  expectPlainRows,
  fk,
  graphOf,
  headerOf,
  loneSurrogates,
  openServer,
  renderVia,
  rowTexts,
  schemaIrOf,
  svgIds,
  table,
  textOf,
  type Rendered,
  type Server,
} from '../helpers/schema-to-dressed-er.ts';
import { readFileSync } from 'node:fs';

const ENGINES = ['elk', 'graphviz'] as const;

let s: Server;
beforeAll(async () => {
  s = await openServer();
}, 60_000);
afterAll(async () => s?.close());

describe('U1: rows come from col./flags. attrs only, flags matched exactly, no object lookups', () => {
  it('flag words outside PK, FK, UQ give no key mark; __proto__, constructor, prototype after col. are row names', async () => {
    const g = graphOf([
      table(
        'k',
        [
          ['a_pkx', 'int', 'PKX'],
          ['b_lower', 'int', 'pk,fk'],
          ['c_space', 'int', ' FK'],
          ['d_xxfk', 'int', 'XX,FK'],
          ['__proto__', 'int', 'PK'],
          ['constructor', 'int'],
          ['prototype', 'int', 'UQ'],
          ['toString', 'int'],
          ['hasOwnProperty', 'int'],
          ['e_none', '(none)', 'FK,PK'],
        ],
        { label: 'K' },
      ),
    ]);
    // non-row attrs are never rows
    g.nodes[0].attrs['colx.zz'] = 'int';
    g.nodes[0].attrs['flagsonly'] = 'PK';
    g.nodes[0].attrs['field:+f'] = 'string';
    const r = await renderVia(s, dressed(g, {}));
    const rows = rowTexts(headerOf(r.svg, 'K')).map((row) => row.filter((c) => c !== ''));
    expect(rows).toEqual([
      ['a_pkx', 'int'],
      ['b_lower', 'int'],
      ['c_space', 'int'],
      ['FK', 'd_xxfk', 'int'],
      ['PK', '__proto__', 'int'],
      ['constructor', 'int'],
      ['UQ', 'prototype', 'int'],
      ['toString', 'int'],
      ['hasOwnProperty', 'int'],
      ['PK FK', 'e_none'],
    ]);
    expect(r.rows).toMatchObject({ shown: true, nodes: 1, rows: 10 });
  }, 120_000);
});

describe('U2: hostile text in every dressed text, both engines, PNG', () => {
  const PARTS = [
    cp(1),
    cp(0x7f),
    cp(0x202e),
    cp(0x200b),
    cp(0x2028),
    cp(0x2029),
    ']]>',
    '-->',
    '<script>',
  ];
  const LONG = PARTS.join('v').repeat(400).slice(0, 2000); // BMP only: 2,000 code points
  /** The hostile graph, or (`plain`) the same structure with every hostile piece replaced by `p`. */
  const build = (plain: boolean): any => {
    const h = (x: string) => (plain ? 'p' : x);
    const cols: [string, string, string?][] = PARTS.map((p, i) => [
      `n${i}${h(p)}x`,
      `t${h(p)}y`,
      i === 0 ? `PK,${h(cp(0x202e))}FK,${h('<script>')}` : undefined,
    ]);
    cols.push([`long${'w'.repeat(116)}`, plain ? 'p'.repeat(2000) : LONG]);
    const a = table('a', cols as any, { label: 'Alpha', group: 'g1' });
    const b = table('b', [['id', 'int', 'PK,NN']], { label: 'Beta', group: 'g2' });
    const c = table('c', [['id', 'int', 'PK,NN']], { label: 'Gamma', group: 'g2' });
    return graphOf(
      [a, b, c],
      [
        fk('a', 'b', `0..*${h(cp(0x200b))}`, h('<script>'), { id: 'e1' }),
        fk('c', 'b', '0..1', `1${h(cp(0x2028))}`, { id: 'e2' }),
        fk('a', 'c', '0..*', '1', { id: 'e3' }),
      ],
      [
        { id: 'g1', label: `${h('<script>')}${h(cp(0x202e))}]]>${h('-->')}${h(cp(0x200b))}books` },
        { id: 'g2', label: `${h(cp(1))}recon${h(cp(0x2029))}` },
      ],
    );
  };
  const count = (hay: string, needle: string) => hay.split(needle).length - 1;

  for (const engine of ENGINES)
    it(`${engine}: well-formed SVG, no hostile code point, cards only from the vocabulary, PNG renders`, async () => {
      const plain = await renderVia(s, dressed(build(true), { numbers: true }), { engine });
      const r = await renderVia(s, dressed(build(false), { numbers: true }), {
        engine,
        format: 'both',
      });
      expect(hostileCodePoints(r.svg)).toEqual([]);
      expect(loneSurrogates(r.svg)).toBe(0);
      expect(r.svg).not.toContain('<script');
      expect(count(r.svg, ']]>')).toBe(count(plain.svg, ']]>'));
      expect(count(r.svg, '-->')).toBe(count(plain.svg, '-->'));
      expect(r.svg).toContain('&lt;script');
      // the hostile cards: 0..*+ZW, <script>, 1+LS are unknown; the valid ones are drawn
      expect(r.rows.unknownCards).toBe(3);
      for (const l of endLabelsOf(r.svg)) expect(CARDS as readonly string[]).toContain(l.text);
      expect(
        endLabelsOf(r.svg)
          .map((l) => `${l.end}:${l.text}`)
          .sort(),
      ).toEqual(['head:1', 'tail:0..*', 'tail:0..1']);
      // the hostile flags give PK only: the bidi-prefixed FK is not the exact word
      expect(textOf(headerOf(r.svg, 'Alpha'))).toContain('PK');
      expect(textOf(headerOf(r.svg, 'Alpha'))).not.toContain('PK FK');
      expectPlainRows(r.rows);
      expect(JSON.stringify(r.sc)).not.toContain('<script');
      expect(r.png, 'format both writes a PNG').toBeDefined();
      expect(r.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
      await renderPng(r.svg);
    }, 180_000);
});

describe('U3 and the invariants: the ledger through analyze_schema, then render_graph with dress', () => {
  let ir: any;
  const DRAW = {
    title: 'Ledger and reconciliation',
    notes: [{ text: 'Every entry balances.' }],
    dress: { numbers: true },
  };
  beforeAll(async () => {
    ir = await schemaIrOf(s, 'ledger');
  }, 120_000);

  const run = (engine: string, theme: string): Promise<Rendered> =>
    renderVia(s, dressed(ir, DRAW.dress, { title: DRAW.title, notes: DRAW.notes }), {
      engine,
      theme,
      format: 'both',
    });
  const filesText = (r: Rendered): string =>
    r.files.map((f: any) => readFileSync(f.path).toString('latin1')).join('\n');

  it('the saved analyzer IR holds no canary and is a valid IR with unique ids', () => {
    const text = JSON.stringify(ir);
    expect(text).not.toContain(CANARY);
    const g = GraphSchema.parse(ir);
    const ids = [...g.nodes.map((n) => n.id), ...g.groups.map((x) => x.id)];
    expect(new Set(ids).size).toBe(ids.length);
    expect(g.provenance?.analyzer).toBe('schema');
  });

  for (const [engine, theme] of [
    ['elk', 'light'],
    ['graphviz', 'dark'],
  ] as const)
    it(`${engine} ${theme}: no canary in the SVG, rows, result or saved source; unique SVG ids; same bytes twice (R1)`, async () => {
      const a = await run(engine, theme);
      expect(a.rows).toMatchObject({ shown: true, nodes: 11 });
      expectPlainRows(a.rows);
      expect(a.svg).not.toContain(CANARY);
      expect(JSON.stringify(a.rows)).not.toContain(CANARY);
      expect(JSON.stringify(a.sc)).not.toContain(CANARY);
      expect(a.source, 'a source is saved beside the render').toBeDefined();
      expect(filesText(a)).not.toContain(CANARY);
      const ids = svgIds(a.svg);
      expect(new Set(ids).size, 'SVG ids are unique').toBe(ids.length);
      expect(hostileCodePoints(a.svg)).toEqual([]);

      const b = await run(engine, theme);
      expect(b.svg).toBe(a.svg);
      expect(b.png!.equals(a.png!)).toBe(true);
      expect(b.names).toEqual(a.names);
      expect(b.rows).toEqual(a.rows);
      expect(b.source).toBe(a.source);
    }, 240_000);
});

describe('U2/U3 through analyze_schema: hostile identifiers and canaries in a DDL', () => {
  let ws: Workspace;
  beforeAll(async () => {
    ws = await openWorkspace();
  }, 60_000);
  afterAll(async () => ws?.close());

  it('renders a clean SVG and a PNG with dress, and no canary anywhere', async () => {
    const bidi = cp(0x202e);
    const zw = cp(0x200b);
    const ls = cp(0x2028);
    const ddl = [
      `-- ${CANARY}_c1`,
      `CREATE TABLE "s${bidi}a"."t${zw}1" ("c${ls}1" INT PRIMARY KEY, "x<script>" TEXT DEFAULT '${CANARY}_d1' CHECK ("x<script>" <> '${CANARY}_k1'), "y]]>" VARCHAR(10) NOT NULL UNIQUE); /* ${CANARY}_c2 */`,
      `CREATE TABLE other.t2 (id INT PRIMARY KEY, t1_ref INT NOT NULL REFERENCES "s${bidi}a"."t${zw}1" ("c${ls}1"), note TEXT DEFAULT '${CANARY}_d2');`,
      `CREATE TABLE other.t3 (id INT PRIMARY KEY, t2_id INT REFERENCES other.t2 (id));`,
      '',
    ].join('\n');
    const root = ws.tree('hostile-ddl', { 'schema.sql': ddl });
    const analyzed = await ws.run('analyze_schema', { path: root, render: 'none' });
    expect(analyzed.isError, JSON.stringify(analyzed.structuredContent?.error)).toBeFalsy();
    const irText = readFileSync(analyzed.structuredContent.ir.path, 'utf8');
    expect(irText).not.toContain(CANARY);
    for (const engine of ENGINES) {
      const r = await ws.run('render_graph', {
        graph: dressed(JSON.parse(irText), { numbers: true }),
        engine,
        format: 'both',
        preview: false,
      });
      expect(r.isError, JSON.stringify(r.structuredContent?.error)).toBeFalsy();
      const sc = r.structuredContent;
      expect(sc.rows, `${engine}: rows reported`).toBeDefined();
      expect(JSON.stringify(sc)).not.toContain(CANARY);
      const svg = readFileSync(sc.files.find((f: any) => f.kind === 'svg').path, 'utf8');
      expect(svg).not.toContain(CANARY);
      expect(hostileCodePoints(svg)).toEqual([]);
      expect(svg).not.toContain('<script');
      for (const f of sc.files)
        expect(readFileSync(f.path).toString('latin1'), f.kind).not.toContain(CANARY);
      await renderPng(svg);
    }
  }, 240_000);
});
