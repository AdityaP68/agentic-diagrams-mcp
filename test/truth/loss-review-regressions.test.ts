// Regression tests for the review of the `loss-is-unresolved` work: a name whose import did not resolve is never a
// builtin, one external scope per language, MySQL index forms versus columns called key/index, and the
// "unparsed" node sharing the group of its table. Black-box over real stdio; expectations come from the fixtures.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeRepo, type Fixture } from '../helpers/m4-fixtures.ts';
import {
  callTool,
  closeAll,
  closeServer,
  expectOk,
  startServer,
  type J,
} from '../helpers/m7a-gt-a.ts';

afterAll(closeAll);

function irOf(sc: J): J {
  const p: string = sc.graphFile?.path ?? sc.ir?.path;
  expect(p, 'result names the saved IR').toBeTruthy();
  return JSON.parse(readFileSync(p, 'utf8'));
}
const byReasonOf = (sc: J): Record<string, number> =>
  (sc.summary?.unresolved ?? sc.unresolved)?.byReason ?? {};

// ---- types: a base whose import did not resolve is not a builtin -------------------------------------
describe('analyze_types: platform names are external only when nothing in the file could have supplied them', () => {
  let fx: Fixture;
  let c: Client;
  const ir: Record<string, J> = {};
  const dirs = ['pyimp', 'pymiss', 'pystar', 'pyok', 'tsimp', 'java', 'mixed'];
  beforeAll(async () => {
    fx = makeRepo({
      'pyimp/errors.py': 'class Other: pass\n',
      'pyimp/a.py': 'from .errors import AppError\nclass A(AppError): pass\n',
      'pymiss/b.py': 'from .missing import NotFoundError\nclass B(NotFoundError): pass\n',
      'pystar/c.py': 'from thirdparty import *\nclass C(ValidationError): pass\n',
      'pyok/d.py': 'class E2(ValueError): pass\nclass Q(Zork): pass\n',
      'tsimp/i.ts': "import { Iterable } from './nope';\nclass I implements Iterable<number> {}\n",
      'java/pkg/Error.java': 'package pkg;\nclass Error {}\n',
      'java/pkg/U.java': 'package pkg;\nclass U extends Error {}\n',
      'mixed/p.py': 'class PyT(TypeError): pass\n',
      'mixed/t.ts': 'class TsT extends TypeError {}\n',
    });
    c = await startServer({ outDir: fx.outDir, roots: [fx.base] });
    for (const d of dirs)
      ir[d] = irOf(expectOk(await callTool(c, 'analyze_types', { path: join(fx.root, d) })));
  }, 120_000);
  afterAll(() => closeServer(c));

  const targetOf = (d: string, label: string): J[] =>
    ir[d].nodes.filter((n: J) => n.label === label);
  const reasons = (d: string, label: string): unknown[] =>
    ir[d].edges
      .filter((e: J) => ir[d].nodes.find((n: J) => n.id === e.target)?.label === label)
      .map((e: J) => e.reason);

  it('Python: a name imported from a module that lacks it is not a builtin', () => {
    expect(reasons('pyimp', 'AppError')).toEqual(['not-found']);
    expect(ir.pyimp.nodes.some((n: J) => String(n.id).startsWith('ext:python-builtins'))).toBe(
      false,
    );
  });

  it('Python: a name imported from a module that does not exist is not a builtin', () => {
    expect(reasons('pymiss', 'NotFoundError')).not.toContain('external-package');
    expect(ir.pymiss.nodes.some((n: J) => String(n.id).startsWith('ext:python-builtins'))).toBe(
      false,
    );
  });

  it('Python: a star import does not turn an unknown name ending in Error into a builtin', () => {
    expect(reasons('pystar', 'ValidationError')).not.toEqual([]);
    expect(String(targetOf('pystar', 'ValidationError')[0]?.id)).not.toContain('python-builtins');
  });

  it('TypeScript: an import that did not resolve wins over a global type of the same name', () => {
    expect(
      targetOf('tsimp', 'Iterable').every((n: J) => !String(n.id).startsWith('ext:js-globals')),
    ).toBe(true);
    expect(reasons('tsimp', 'Iterable')).not.toContain(undefined);
  });

  it('guards: a real builtin exception stays external, an unknown name stays not-found', () => {
    expect(reasons('pyok', 'ValueError')).toEqual(['external-package']);
    expect(reasons('pyok', 'Zork')).toEqual(['not-found']);
  });

  it('guard: a project class named Error in the same Java package still resolves to the project class', () => {
    const u = ir.java.edges.filter((e: J) => String(e.source).endsWith('#U'));
    expect(u.length).toBe(1);
    expect(u[0].unresolved).not.toBe(true);
    expect(String(u[0].target)).toMatch(/Error\.java#Error$/);
  });

  it('Python TypeError and TypeScript TypeError are different external nodes', () => {
    const ids = ir.mixed.nodes
      .filter((n: J) => n.label === 'TypeError')
      .map((n: J) => String(n.id));
    expect(ids.sort()).toEqual(
      ['ext:js-globals#TypeError', 'ext:python-builtins#TypeError'].sort(),
    );
  });
});

// ---- schema: KEY/INDEX forms and columns called key or index ---------------------------------------------
describe('analyze_schema: index definitions versus columns named key or index', () => {
  let fx: Fixture;
  let c: Client;
  let sc: J;
  let ir: J;
  const table = (name: string): J => ir.nodes.find((n: J) => n.id === `table:${name}`);
  beforeAll(async () => {
    fx = makeRepo({
      'idx.sql': [
        'CREATE TABLE k1 (id int, c int, KEY idx USING BTREE (c));',
        'CREATE TABLE k2 (id int, c int, INDEX idx USING HASH (c));',
        'CREATE TABLE k3 (id int, c int, KEY idx (c));',
        'CREATE TABLE k4 (id int, c text, FULLTEXT KEY ft (c));',
        'CREATE TABLE k5 (id int, g int, SPATIAL INDEX sp (g));',
        'CREATE TABLE k6 (id int, c int, KEY `q idx` (c));',
        'CREATE TABLE k7 (id int, c int, INDEX idx (c) USING BTREE);',
        'CREATE TABLE k8 (id int, c int, KEY (c));',
        "CREATE TABLE k9 (id int, c int, KEY idx (c) COMMENT 'x');",
        '',
      ].join('\n'),
      'cols.sql': [
        'CREATE TABLE c1 (id int, key varchar(64) NOT NULL);',
        'CREATE TABLE c2 (key text PRIMARY KEY);',
        'CREATE TABLE c3 (id int, index int NOT NULL);',
        'CREATE TABLE c4 (id int, key numeric(10,2));',
        'CREATE TABLE c5 (id int, key int);',
        'CREATE TABLE c6 (id int, fulltext tsvector NOT NULL);',
        '',
      ].join('\n'),
    });
    c = await startServer({ outDir: fx.outDir, roots: [fx.base] });
    sc = expectOk(await callTool(c, 'analyze_schema', { path: fx.root }));
    ir = irOf(sc);
  }, 60_000);
  afterAll(() => closeServer(c));

  it.each([
    ['k1', 'index.idx', 'c'],
    ['k2', 'index.idx', 'c'],
    ['k3', 'index.idx', 'c'],
    ['k4', 'index.ft', 'c'],
    ['k5', 'index.sp', 'g'],
    ['k6', 'index.q idx', 'c'],
    ['k7', 'index.idx', 'c'],
    ['k8', 'index.#1', 'c'],
    ['k9', 'index.idx', 'c'],
  ])('%s parses as an index (%s)', (t, attr, cols) => {
    const n = table(t);
    expect(n.attrs.indexes).toBe(1);
    expect(n.attrs[attr]).toBe(cols);
    expect(n.attrs.columns).toBe(2);
  });

  it.each([
    ['c1', 'key', 'varchar(64)'],
    ['c2', 'key', 'text'],
    ['c3', 'index', 'int'],
    ['c4', 'key', 'numeric(10,2)'],
    ['c5', 'key', 'int'],
    ['c6', 'fulltext', 'tsvector'],
  ])('%s: a column named key, index or fulltext is a column with its type', (t, name, type) => {
    const n = table(t);
    expect(n.attrs[`col.${name}`]).toBe(type);
    expect(n.attrs.indexes).toBe(0);
  });

  it('none of these is reported as an unparsed column', () => {
    expect(byReasonOf(sc)['column-not-parsed']).toBeUndefined();
    expect(sc.parseErrors?.count ?? 0).toBe(0);
  });
});

// ---- schema: the unparsed node sits in its table's group ---------------------------------------------------
describe('analyze_schema: the unparsed item shares the schema group of its table', () => {
  let fx: Fixture;
  let c: Client;
  beforeAll(async () => {
    fx = makeRepo({
      's.sql': 'CREATE TABLE app.t (id int, 123 456);\nCREATE TABLE plain (id int, 123 456);\n',
    });
    c = await startServer({ outDir: fx.outDir, roots: [fx.base] });
  }, 60_000);
  afterAll(() => closeServer(c));

  it('has the same group as the table (none when the table has none)', async () => {
    const ir = irOf(expectOk(await callTool(c, 'analyze_schema', { path: fx.root })));
    const get = (id: string): J => ir.nodes.find((n: J) => n.id === id);
    const unparsedIds = ir.nodes.filter((n: J) => n.kind === 'unparsed').map((n: J) => n.id);
    expect(unparsedIds.length).toBe(2);
    const tables = ir.nodes.filter((n: J) => n.kind === 'table');
    expect(tables.length).toBe(2);
    const withGroup = tables.find((n: J) => n.group !== undefined);
    expect(withGroup, 'one table is in a schema group').toBeDefined();
    for (const e of ir.edges.filter((e: J) => e.kind === 'unparsed'))
      expect(get(e.target).group, `${e.source} -> ${e.target}`).toBe(get(e.source).group);
  });
});
