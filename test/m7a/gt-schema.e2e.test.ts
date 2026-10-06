// analyze_schema over real stdio, written black-box from docs/knowledge/spec/analyze_schema.md and
// analyze_common.md. Every expectation below is derived by hand from the fixture text (comment blocks
// explain it); nothing is taken from the tool's own output.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  attrCI,
  callTool,
  closeAll,
  closeServer,
  collapse,
  edgeById,
  expectAbsent,
  expectCommonInvariants,
  expectEdgesExact,
  expectErrorCode,
  expectFailSafe,
  expectGroupsExact,
  expectNodesExact,
  expectOk,
  expectServerValidates,
  expectValidIr,
  haveSandboxExec,
  HOSTILE_RE,
  lineOf,
  makeEnv,
  nodeById,
  noSpaces,
  parseErrorCodes,
  readIr,
  registerCommonTests,
  startServer,
  type EdgeTriple,
  type Env,
  type J,
} from '../helpers/m7a-gt-a.ts';

const nl = (lines: string[]) => `${lines.join('\n')}\n`;
const lower = (a: unknown[]) => a.map((x) => String(x).toLowerCase());

// =====================================================================================================
// Fixture 1: PostgreSQL (pg.sql). Hand derivation.
//
// Tables (key -> node id; label = name as first written, quotes removed; group = group:schema:shop):
//   shop.customers   table:shop.customers     label shop.customers   cols id,email,note            = 3
//   shop."Orders"    table:shop.orders        label shop.Orders      cols id,customer_id,
//                     alt_customer_id,parent_order,total,status,created,tags                          = 8
//   shop.order_items table:shop.order_items   cols order_id,line,sku                                 = 3
//   shop.shipments   table:shop.shipments     cols id,order_id,item_line,warehouse_id                = 4
//   early / late / cyc_a / cyc_b / cyc_c      unqualified, no group; cols 1 / 2 / 2 / 2 / 2          = 9
//   total columns = 3+8+3+4+1+2+2+2+2 = 27 ; tables = 9
// Placeholder: unresolved:table:warehouses (undefined-table).
//
// Foreign keys, per table in declaration order (inline, then table-level, then ALTER):
//   shop.orders:  :0 customer_id -> shop.customers(id) inline ON DELETE CASCADE
//                 :1 alt_customer_id -> shop.customers(id) inline
//                 :2 fk_parent parent_order -> shop.Orders(id) (self) ON DELETE SET NULL
//   shop.order_items: :0 fk_items_order (ALTER ... ADD CONSTRAINT, written BEFORE nothing it needs: the
//                 target is defined earlier but the ALTER comes after) order_id -> shop.Orders(id) ON UPDATE RESTRICT
//   shop.shipments: :0 warehouse_id -> warehouses(id) inline, UNRESOLVED (undefined-table)
//                 :1 fk_ship_item (order_id,item_line) -> shop.order_items(order_id,line)
//   early:0 -> late (forward reference), cyc_a:0 -> cyc_b, cyc_b:0 -> cyc_a, cyc_c:0 -> cyc_a
//   10 edges; foreignKeys = { total 10, resolved 9, unresolved 1 }
// Indexes: idx_cust_email (UNIQUE, on customers), idx_orders_cust (on shop.Orders) -> indexes = 2
// Ignored by construction: comments with `;` and CREATE TABLE ghost1/2/4, strings with ghost3/5/6/7,
//   $$ and $body$ function bodies (inner_fake, inner_fake2).
// Unsupported: CREATE SCHEMA 1, CREATE FUNCTION 2, CREATE VIEW 1, INSERT 1, COMMENT 1.
// Statements (after splitting): schema, 5 shop tables (customers, Orders, order_items, shipments = 4 CREATE
//   TABLEs) -> counted line by line below = 18.
// Dependency order (self refs and unresolved links ignored): level 0 = late, shop.customers (sorted by
//   key); level 1 = early, shop.orders; level 2 = shop.order_items; level 3 = shop.shipments; then the
//   tables on or after the cycle sorted by key: cyc_a, cyc_b, cyc_c. Cycles: [[cyc_a, cyc_b]].
// =====================================================================================================
const PG_LINES = [
  '-- Header: CREATE TABLE ghost1 (id int); a comment with ; semicolons',
  '/* block comment /* nested */ CREATE TABLE ghost2 (id int); still a comment */',
  'CREATE SCHEMA IF NOT EXISTS shop;',
  'CREATE TABLE IF NOT EXISTS shop.customers (',
  '  id serial PRIMARY KEY,',
  '  email varchar(255) NOT NULL,',
  "  note text DEFAULT 'DEFMARK_ONE; CREATE TABLE ghost3 (x int);', -- COMMENTMARK_ONE; CREATE TABLE ghost4 (x int);",
  '  CONSTRAINT uq_customers_email UNIQUE (email)',
  ');',
  'CREATE TABLE shop."Orders" (',
  '  id bigint,',
  '  customer_id integer NOT NULL REFERENCES shop.customers (id) ON DELETE CASCADE,',
  '  alt_customer_id integer REFERENCES shop.customers (id),',
  '  parent_order bigint,',
  '  total numeric(10,2) DEFAULT 0.00 CHECK (total >= 0),',
  "  status varchar(10) DEFAULT 'DEFMARK_TWO' CHECK (status <> 'CHKMARK'),",
  '  created timestamp with time zone DEFAULT now(),',
  '  tags text[],',
  '  PRIMARY KEY (id),',
  '  CONSTRAINT fk_parent FOREIGN KEY (parent_order) REFERENCES shop."Orders"(id) ON DELETE SET NULL',
  ');',
  'CREATE TABLE shop.order_items (',
  '  order_id bigint,',
  '  line int,',
  '  sku text UNIQUE,',
  '  PRIMARY KEY (order_id, line)',
  ');',
  'CREATE TABLE shop.shipments (',
  '  id int primary key,',
  '  order_id bigint NOT NULL,',
  '  item_line int NOT NULL,',
  '  warehouse_id int REFERENCES warehouses(id),',
  '  CONSTRAINT fk_ship_item FOREIGN KEY (order_id, item_line) REFERENCES shop.order_items (order_id, line)',
  ');',
  'ALTER TABLE ONLY shop.order_items ADD CONSTRAINT fk_items_order FOREIGN KEY (order_id) REFERENCES shop."Orders" (id) ON UPDATE RESTRICT;',
  'CREATE UNIQUE INDEX CONCURRENTLY idx_cust_email ON shop.customers USING btree (email);',
  'CREATE INDEX idx_orders_cust ON shop."Orders" (customer_id);',
  'CREATE TABLE early (late_id int REFERENCES late (id));',
  'CREATE TABLE late (id int PRIMARY KEY, name text);',
  'CREATE TABLE cyc_a (id int PRIMARY KEY, b_id int REFERENCES cyc_b (id));',
  'CREATE TABLE cyc_b (id int PRIMARY KEY, a_id int REFERENCES cyc_a (id));',
  'CREATE TABLE cyc_c (id int PRIMARY KEY, a_id int REFERENCES cyc_a (id));',
  'CREATE FUNCTION shop.f() RETURNS void AS $$ BEGIN CREATE TABLE inner_fake (id int); END; $$ LANGUAGE plpgsql;',
  'CREATE FUNCTION shop.g() RETURNS trigger AS $body$ BEGIN RETURN NEW; -- ; CREATE TABLE inner_fake2 (id int);',
  'END; $body$ LANGUAGE plpgsql;',
  'CREATE VIEW shop.v AS SELECT c.id FROM shop.customers c;',
  String.raw`INSERT INTO shop.customers (email) VALUES ('it''s; CREATE TABLE ghost5 (x int);'), (E'a\'b; CREATE TABLE ghost6 (x int);');`,
  "COMMENT ON TABLE shop.customers IS 'CMTMARK; CREATE TABLE ghost7 (x int);';",
];
const PG = nl(PG_LINES);
const PG_STATEMENTS = 18;
const SECRET_MARKERS = [
  'DEFMARK',
  'COMMENTMARK',
  'CMTMARK',
  'CHKMARK',
  'ghost',
  'inner_fake',
  'CREATE TABLE ghost',
];

const S = 'group:schema:shop';
const PG_NODES = {
  'table:shop.customers': { kind: 'table', label: 'shop.customers', group: S },
  'table:shop.orders': { kind: 'table', label: 'shop.Orders', group: S },
  'table:shop.order_items': { kind: 'table', label: 'shop.order_items', group: S },
  'table:shop.shipments': { kind: 'table', label: 'shop.shipments', group: S },
  'table:early': { kind: 'table', label: 'early', group: undefined },
  'table:late': { kind: 'table', label: 'late', group: undefined },
  'table:cyc_a': { kind: 'table', label: 'cyc_a', group: undefined },
  'table:cyc_b': { kind: 'table', label: 'cyc_b', group: undefined },
  'table:cyc_c': { kind: 'table', label: 'cyc_c', group: undefined },
  'unresolved:table:warehouses': {
    kind: 'table',
    label: 'warehouses',
    group: undefined,
    unresolved: true,
    reason: 'undefined-table',
  },
};
const PG_FK_EDGES: EdgeTriple[] = [
  ['table:shop.orders', 'table:shop.customers', 'fk'],
  ['table:shop.orders', 'table:shop.customers', 'fk'],
  ['table:shop.orders', 'table:shop.orders', 'fk'],
  ['table:shop.order_items', 'table:shop.orders', 'fk'],
  ['table:shop.shipments', 'unresolved:table:warehouses', 'fk'],
  ['table:shop.shipments', 'table:shop.order_items', 'fk'],
  ['table:early', 'table:late', 'fk'],
  ['table:cyc_a', 'table:cyc_b', 'fk'],
  ['table:cyc_b', 'table:cyc_a', 'fk'],
  ['table:cyc_c', 'table:cyc_a', 'fk'],
];
const PG_DEP_ORDER = [
  'late',
  'shop.customers',
  'early',
  'shop.orders',
  'shop.order_items',
  'shop.shipments',
  'cyc_a',
  'cyc_b',
  'cyc_c',
];

// ---- Fixture 2: MySQL -------------------------------------------------------------------------------
// ¬ stands for a backtick. users(id,email,bio) posts(id,user_id,reviewer_id) comments(id,post_id,kind).
// FKs: posts:0 fk_posts_user user_id->users(id) CASCADE / NO ACTION ; posts:1 fk_posts_rev reviewer_id->users(id);
// comments:0 (ALTER) fk_c_post post_id -> posts(id) ON DELETE RESTRICT. Hidden: `/*! ... */` table, `#` comment,
// strings with `;` and CREATE TABLE, the DELIMITER // trigger body (CREATE TRIGGER unsupported 1).
const MYSQL = nl(
  [
    '# hash comment; CREATE TABLE ghost_hash (id int);',
    '/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;',
    '/*! CREATE TABLE hidden_in_conditional (id int); */',
    'CREATE TABLE ¬users¬ (',
    '  ¬id¬ int(11) unsigned NOT NULL AUTO_INCREMENT,',
    "  ¬email¬ varchar(255) NOT NULL DEFAULT 'DEFMARK_MY; CREATE TABLE inner1 (x int);',",
    "  ¬bio¬ text COMMENT 'CMTMARK_MY; it\\'s; CREATE TABLE inner2 (x int);',",
    '  PRIMARY KEY (¬id¬),',
    '  UNIQUE KEY ¬uq_email¬ (¬email¬)',
    ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;',
    'CREATE TABLE ¬posts¬ (',
    '  ¬id¬ int NOT NULL AUTO_INCREMENT,',
    '  ¬user_id¬ int(11) unsigned NOT NULL,',
    '  ¬reviewer_id¬ int(11) unsigned DEFAULT NULL,',
    '  PRIMARY KEY (¬id¬),',
    '  KEY ¬fk_user¬ (¬user_id¬),',
    '  CONSTRAINT ¬fk_posts_user¬ FOREIGN KEY (¬user_id¬) REFERENCES ¬users¬ (¬id¬) ON DELETE CASCADE ON UPDATE NO ACTION,',
    '  CONSTRAINT ¬fk_posts_rev¬ FOREIGN KEY (¬reviewer_id¬) REFERENCES ¬users¬ (¬id¬)',
    ') ENGINE=InnoDB;',
    "CREATE TABLE ¬comments¬ (¬id¬ int, ¬post_id¬ int, ¬kind¬ enum('a','b'), FULLTEXT KEY ¬ft¬ (¬kind¬)) ENGINE=MyISAM;",
    'ALTER TABLE ¬comments¬ ADD CONSTRAINT ¬fk_c_post¬ FOREIGN KEY (¬post_id¬) REFERENCES ¬posts¬ (¬id¬) ON DELETE RESTRICT;',
    'DELIMITER //',
    'CREATE TRIGGER trg_users BEFORE INSERT ON ¬users¬ FOR EACH ROW BEGIN SET NEW.email = LOWER(NEW.email); SELECT 1; END//',
    'DELIMITER ;',
  ].map((l) => l.replaceAll('¬', '`')),
);

// ---- Fixture 3: SQLite ------------------------------------------------------------------------------
// artists(ArtistId PK, Name) albums(AlbumId PK, Title NN, ArtistId NN FK, Extra FK untyped, [Weird Col] blob)
// tracks(TrackId PK, AlbumId FK, untyped). FKs: albums:0 inline `REFERENCES artists` (no column list: refs the
// target primary key ArtistId), albums:1 FOREIGN KEY (Extra) REFERENCES [artists] ("ArtistId"), tracks:0 -> albums.
// One index: idx_albums_artist on albums(ArtistId). 4 statements; comments and `;` in a block comment ignored.
const SQLITE = nl([
  '-- ghost: CREATE TABLE ghostlite (x int);',
  '/* ; CREATE TABLE ghostlite2 (x int); */',
  'CREATE TABLE artists (',
  '  ArtistId INTEGER PRIMARY KEY AUTOINCREMENT,',
  '  Name TEXT',
  ');',
  'CREATE TABLE albums (',
  '  AlbumId INTEGER PRIMARY KEY AUTOINCREMENT,',
  '  Title TEXT NOT NULL,',
  '  ArtistId INTEGER NOT NULL REFERENCES artists,',
  '  Extra,',
  '  [Weird Col] BLOB,',
  '  FOREIGN KEY (Extra) REFERENCES [artists] ("ArtistId")',
  ');',
  'CREATE TABLE "tracks" (',
  '  TrackId INTEGER PRIMARY KEY,',
  '  AlbumId INTEGER,',
  '  untyped,',
  '  FOREIGN KEY (AlbumId) REFERENCES albums (AlbumId)',
  ') WITHOUT ROWID;',
  'CREATE INDEX idx_albums_artist ON albums (ArtistId);',
]);

// ---- Fixture 4: SQL Server (GO is the only statement separator) -----------------------------------------
// dbo.Customers(CustomerId PK, Name) dbo.Orders(OrderId PK, CustomerId FK NN) reporting.Facts(FactId, OrderId FK, ThingId FK)
// [db1].[dbo].[Things](ThingId PK) (3 parts: the last two are the key dbo.things).
// FKs: dbo.orders:0 fk_orders_customers via ALTER ... WITH CHECK ADD CONSTRAINT (CASCADE); reporting.facts:0 -> dbo.orders,
// :1 -> dbo.things. ALTER TABLE ... CHECK CONSTRAINT is unsupported ("ALTER TABLE CHECK": 1). One clustered index.
const MSSQL = nl([
  '/*',
  'GO',
  'CREATE TABLE ghost_go (id int)',
  '*/',
  'CREATE TABLE [dbo].[Customers] (',
  '    [CustomerId] INT IDENTITY(1,1) NOT NULL,',
  "    [Name] NVARCHAR(100) NOT NULL DEFAULT (N'DEFMARK_MS; CREATE TABLE inner3 (x int);'),",
  '    CONSTRAINT [PK_Customers] PRIMARY KEY CLUSTERED ([CustomerId] ASC)',
  ') ON [PRIMARY]',
  'GO',
  'CREATE TABLE [dbo].[Orders] (',
  '    [OrderId] INT IDENTITY(1,1) NOT NULL,',
  '    [CustomerId] INT NOT NULL,',
  '    CONSTRAINT [PK_Orders] PRIMARY KEY CLUSTERED ([OrderId])',
  ') ON [PRIMARY]',
  'GO',
  'CREATE TABLE [db1].[dbo].[Things] ([ThingId] INT PRIMARY KEY)',
  'GO',
  'ALTER TABLE [dbo].[Orders] WITH CHECK ADD CONSTRAINT [FK_Orders_Customers] FOREIGN KEY ([CustomerId]) REFERENCES [dbo].[Customers] ([CustomerId]) ON DELETE CASCADE',
  'GO',
  'ALTER TABLE [dbo].[Orders] CHECK CONSTRAINT [FK_Orders_Customers]',
  'GO',
  'CREATE CLUSTERED INDEX [IX_Orders_Customer] ON [dbo].[Orders] ([CustomerId])',
  'GO',
  'CREATE TABLE [reporting].[Facts] ([FactId] INT, [OrderId] INT NULL REFERENCES [dbo].[Orders]([OrderId]), [ThingId] INT NULL REFERENCES [db1].[dbo].[Things]([ThingId]))',
  'GO',
]);

// =====================================================================================================

describe('analyze_schema ground truth', () => {
  let env: Env;
  let client: Client;
  let n = 0;
  const dirWith = (files: Record<string, string | Buffer>) => env.mk(`s${n++}`, files);
  const analyze = (path: string, extra: Record<string, unknown> = {}, timeout?: number) =>
    callTool(client, 'analyze_schema', { path, ...extra }, timeout);
  const analyzeOk = async (files: Record<string, string | Buffer>, extra = {}) => {
    const dir = dirWith(files);
    const sc = expectOk(await analyze(dir, extra));
    const f = readIr(sc);
    expectValidIr(f.ir);
    expectCommonInvariants(sc, f.ir, { analyzedPath: dir, absPaths: [env.base] });
    return { sc, ...f, dir };
  };

  beforeAll(async () => {
    env = makeEnv('m7a-schema');
    client = await startServer({ outDir: env.newOutDir(), roots: [env.repoDir] });
  }, 60_000);
  afterAll(async () => {
    await closeAll();
    env?.cleanup();
  });

  // ---- PostgreSQL, view er --------------------------------------------------------------------------
  describe('PostgreSQL hand fixture, view "er"', () => {
    let sc: J;
    let ir: J;
    let text: string;
    beforeAll(async () => {
      const r = await analyzeOk({ 'pg.sql': PG });
      sc = r.sc;
      ir = r.ir;
      text = r.text;
    });

    it('has exactly the hand-derived nodes, groups and unresolved placeholder', () => {
      expectNodesExact(ir, PG_NODES);
      expectGroupsExact(ir, { [S]: { label: 'shop' } });
      expect(sc.counts).toEqual({ nodes: 10, edges: 10, groups: 1 });
      expect(sc.analyzer).toBeDefined();
    });

    it('has exactly the hand-derived foreign-key edges (precision 1.0, recall 1.0)', () => {
      expectEdgesExact(ir, PG_FK_EDGES);
      // order and ids: table order, then declaration order (inline, table-level, ALTER)
      expect(ir.edges.map((e: J) => e.id)).toEqual([
        'fk:shop.orders:0',
        'fk:shop.orders:1',
        'fk:shop.orders:2',
        'fk:shop.order_items:0',
        'fk:shop.shipments:0',
        'fk:shop.shipments:1',
        'fk:early:0',
        'fk:cyc_a:0',
        'fk:cyc_b:0',
        'fk:cyc_c:0',
      ]);
    });

    it('labels and attributes every edge as specified', () => {
      const e0 = edgeById(ir, 'fk:shop.orders:0');
      expect(e0.source).toBe('table:shop.orders');
      expect(e0.target).toBe('table:shop.customers');
      expect(noSpaces(e0.label)).toBe('customer_id->id');
      expect(e0.attrs).toMatchObject({
        columns: 'customer_id',
        refColumns: 'id',
        onDelete: 'CASCADE',
        inline: true,
      });
      expect(e0.attrs.constraint).toBeUndefined();
      expect(e0.attrs.onUpdate).toBeUndefined();
      const e1 = edgeById(ir, 'fk:shop.orders:1');
      expect(noSpaces(e1.label)).toBe('alt_customer_id->id');
      expect(e1.attrs.inline).toBe(true);
      const e2 = edgeById(ir, 'fk:shop.orders:2');
      expect(e2.attrs).toMatchObject({
        columns: 'parent_order',
        refColumns: 'id',
        constraint: 'fk_parent',
        onDelete: 'SET NULL',
      });
      expect(e2.attrs.inline).toBeFalsy();
      const e3 = edgeById(ir, 'fk:shop.order_items:0');
      expect(e3.attrs).toMatchObject({
        columns: 'order_id',
        constraint: 'fk_items_order',
        onUpdate: 'RESTRICT',
      });
      expect(e3.attrs.onDelete).toBeUndefined();
      const e4 = edgeById(ir, 'fk:shop.shipments:0');
      expect(e4.unresolved).toBe(true);
      expect(e4.reason).toBe('undefined-table');
      expect(noSpaces(e4.label)).toBe('warehouse_id->id');
      const e5 = edgeById(ir, 'fk:shop.shipments:1');
      expect(noSpaces(e5.label)).toBe('order_id,item_line->order_id,line');
      expect(noSpaces(e5.attrs.columns)).toBe('order_id,item_line');
      expect(noSpaces(e5.attrs.refColumns)).toBe('order_id,line');
      expect(e5.attrs.constraint).toBe('fk_ship_item');
      for (const e of ir.edges)
        if (e.id !== 'fk:shop.shipments:0') expect(e.unresolved).toBeFalsy();
    });

    it('reports the primaryKey attr for table-level and inline PRIMARY KEY (comma-joined, as written)', () => {
      const pk = (id: string) => nodeById(ir, id).attrs.primaryKey;
      expect(pk('table:shop.orders')).toBe('id'); // PRIMARY KEY (id)
      expect(noSpaces(pk('table:shop.order_items'))).toBe('order_id,line'); // composite
      expect(pk('table:shop.customers'), 'inline `id serial PRIMARY KEY`').toBe('id');
      expect(pk('table:shop.shipments'), 'inline `id int primary key`').toBe('id');
      expect(pk('table:late'), 'inline PRIMARY KEY').toBe('id');
      expect(pk('table:early'), 'no primary key: attr absent').toBeUndefined();
    });

    it('reports node attrs: counts, file, line, schema', () => {
      const cust = nodeById(ir, 'table:shop.customers').attrs;
      expect(cust).toMatchObject({
        columns: 3,
        foreignKeys: 0,
        indexes: 1,
        uniqueConstraints: 1,
        file: 'pg.sql',
        line: lineOf(PG, 'CREATE TABLE IF NOT EXISTS shop.customers'),
        schema: 'shop',
      });
      expect(nodeById(ir, 'table:shop.orders').attrs).toMatchObject({
        columns: 8,
        foreignKeys: 3,
        indexes: 1,
        uniqueConstraints: 0,
        schema: 'shop',
        line: lineOf(PG, 'CREATE TABLE shop."Orders"'),
      });
      const items = nodeById(ir, 'table:shop.order_items').attrs;
      expect(items).toMatchObject({ columns: 3, foreignKeys: 1, schema: 'shop' });
      expect(nodeById(ir, 'table:shop.shipments').attrs).toMatchObject({
        columns: 4,
        foreignKeys: 2,
      });
      for (const id of ['early', 'late', 'cyc_a', 'cyc_b', 'cyc_c']) {
        const a = nodeById(ir, `table:${id}`).attrs;
        expect(a.schema).toBeUndefined();
        expect(a.file).toBe('pg.sql');
      }
      expect(nodeById(ir, 'table:early').attrs).toMatchObject({
        columns: 1,
        foreignKeys: 1,
        indexes: 0,
      });
      expect(nodeById(ir, 'table:late').attrs).toMatchObject({ columns: 2, foreignKeys: 0 });
    });

    it('reports per-column types and flags in declaration order (and nothing else) for view er', () => {
      const a = nodeById(ir, 'table:shop.customers').attrs;
      const keys = Object.keys(a).filter((k) => !k.startsWith('unique.'));
      expect(keys.sort()).toEqual(
        [
          'columns',
          'foreignKeys',
          'indexes',
          'uniqueConstraints',
          'file',
          'line',
          'schema',
          'primaryKey',
          'col.id',
          'flags.id',
          'col.email',
          'flags.email',
          'col.note',
          'index.idx_cust_email',
        ].sort(),
      );
      expect(a['col.id']).toBe('serial');
      expect(a['flags.id']).toBe('PK,NN');
      expect(a['col.email']).toBe('varchar(255)');
      expect(a['flags.email']).toBe('UQ,NN');
      expect(a['col.note']).toBe('text');
      expect(a['index.idx_cust_email']).toBe('email (unique)');
      const uniq = Object.entries(a).filter(([k]) => k.startsWith('unique.'));
      expect(uniq.map(([, v]) => v)).toEqual(['email']);
      // column order is declaration order
      expect(Object.keys(a).filter((k) => k.startsWith('col.'))).toEqual([
        'col.id',
        'col.email',
        'col.note',
      ]);

      const o = nodeById(ir, 'table:shop.orders').attrs;
      const col = (c: string) => [attrCI(o, `col.${c}`), attrCI(o, `flags.${c}`)];
      expect(col('id')).toEqual(['bigint', 'PK,NN']);
      expect(col('customer_id')).toEqual(['integer', 'FK,NN']);
      expect(col('alt_customer_id')).toEqual(['integer', 'FK']);
      expect(col('parent_order')).toEqual(['bigint', 'FK']);
      expect(col('total')).toEqual(['numeric(10,2)', undefined]);
      expect(col('status')).toEqual(['varchar(10)', undefined]);
      expect(col('created')).toEqual(['timestamp with time zone', undefined]);
      expect(col('tags')).toEqual(['text[]', undefined]);
      expect(o['index.idx_orders_cust']).toBe('customer_id');

      const it2 = nodeById(ir, 'table:shop.order_items').attrs;
      expect(attrCI(it2, 'flags.order_id')).toBe('PK,FK,NN');
      expect(attrCI(it2, 'flags.line')).toBe('PK,NN');
      expect(attrCI(it2, 'flags.sku')).toBe('UQ'); // inline UNIQUE
      const sh = nodeById(ir, 'table:shop.shipments').attrs;
      expect(attrCI(sh, 'flags.id')).toBe('PK,NN');
      expect(attrCI(sh, 'flags.order_id')).toBe('FK,NN');
      expect(attrCI(sh, 'flags.item_line')).toBe('FK,NN');
      expect(attrCI(sh, 'flags.warehouse_id')).toBe('FK');
    });

    it('reports the specified summary fields', () => {
      expect(sc.view).toBe('er');
      expect(sc.tables).toBe(9);
      expect(sc.columns).toBe(27);
      expect(sc.foreignKeys).toEqual({ total: 10, resolved: 9, unresolved: 1 });
      expect(sc.indexes).toBe(2);
      expect(sc.schemas).toEqual(['shop']);
      expect(sc.statements).toBe(PG_STATEMENTS);
      expect(lower(sc.dependencyOrder)).toEqual(PG_DEP_ORDER);
      expect(sc.cycles.map((c: unknown[]) => lower(c))).toEqual([['cyc_a', 'cyc_b']]);
      expect(sc.selfReferences).toBe(1);
    });

    it('counts unsupported statement kinds and unresolved items exactly', () => {
      expect(sc.unsupported).toEqual({
        'CREATE SCHEMA': 1,
        'CREATE FUNCTION': 2,
        'CREATE VIEW': 1,
        INSERT: 1,
        COMMENT: 1,
      });
      expect(sc.unresolved).toEqual({ nodes: 1, edges: 1, byReason: { 'undefined-table': 2 } });
      expect(sc.parseErrors).toEqual({ count: 0, items: [] });
      expect(sc.truncated).toEqual([]);
      expect(sc.files.analyzed).toBe(1);
      expect(sc.files.skipped).toMatchObject({
        ignored: 0,
        secret: 0,
        symlink: 0,
        special: 0,
        hostileName: 0,
        binary: 0,
        tooLarge: 0,
        unreadable: 0,
        unclassified: 0,
      });
    });

    it('never captures defaults, comments, string literals, check expressions or function bodies', () => {
      expectAbsent({ ir: text, result: JSON.stringify(sc) }, SECRET_MARKERS);
      expect(text).not.toContain('0.00');
      expect(text).not.toContain('now()');
      expect(ir.nodes.some((n: J) => /ghost|inner_fake/.test(n.id))).toBe(false);
    });

    it('produces an IR the server itself validates', async () => {
      await expectServerValidates(client, ir);
    });
  });

  // ---- PostgreSQL, view dependency -------------------------------------------------------------------
  it('view "dependency": one depends-on edge per ordered pair, same nodes without column attrs', async () => {
    const { sc, ir, text } = await analyzeOk({ 'pg.sql': PG }, { view: 'dependency' });
    expectNodesExact(ir, PG_NODES);
    expectGroupsExact(ir, { [S]: { label: 'shop' } });
    const pairs: EdgeTriple[] = [
      ['table:shop.orders', 'table:shop.customers', 'depends-on'], // 2 foreign keys collapsed
      ['table:shop.orders', 'table:shop.orders', 'depends-on'], // self reference
      ['table:shop.order_items', 'table:shop.orders', 'depends-on'],
      ['table:shop.shipments', 'unresolved:table:warehouses', 'depends-on'],
      ['table:shop.shipments', 'table:shop.order_items', 'depends-on'],
      ['table:early', 'table:late', 'depends-on'],
      ['table:cyc_a', 'table:cyc_b', 'depends-on'],
      ['table:cyc_b', 'table:cyc_a', 'depends-on'],
      ['table:cyc_c', 'table:cyc_a', 'depends-on'],
    ];
    expectEdgesExact(ir, pairs);
    const ref = (s: string, t: string) =>
      ir.edges.find((e: J) => e.source === s && e.target === t).attrs;
    expect(ref('table:shop.orders', 'table:shop.customers')).toMatchObject({ references: 2 });
    expect(ref('table:shop.orders', 'table:shop.orders')).toMatchObject({
      references: 1,
      self: true,
    });
    expect(ref('table:early', 'table:late')).toMatchObject({ references: 1 });
    expect(ref('table:early', 'table:late').self).toBeFalsy();
    for (const e of ir.edges) {
      expect(e.id, 'dependency edges have no ids').toBeUndefined();
      expect(e.label, 'dependency edges have no labels').toBeUndefined();
    }
    for (const nd of ir.nodes) {
      for (const k of Object.keys(nd.attrs ?? {}))
        expect(k).not.toMatch(/^(col|flags|index|unique)\./);
      if (nd.kind === 'table' && !nd.unresolved) expect(typeof nd.attrs.columns).toBe('number');
    }
    expect(sc.view).toBe('dependency');
    expect(lower(sc.dependencyOrder)).toEqual(PG_DEP_ORDER);
    expect(sc.cycles.map((c: unknown[]) => lower(c))).toEqual([['cyc_a', 'cyc_b']]);
    expect(sc.selfReferences).toBe(1);
    expect(sc.tables).toBe(9);
    expect(sc.foreignKeys).toEqual({ total: 10, resolved: 9, unresolved: 1 });
    expectAbsent({ ir: text }, SECRET_MARKERS);
  });

  // ---- other dialects ----------------------------------------------------------------------------------
  describe('MySQL hand fixture', () => {
    it('matches the hand-derived graph', async () => {
      const { sc, ir, text } = await analyzeOk({ 'mysql.sql': MYSQL });
      expectNodesExact(ir, {
        'table:users': { kind: 'table', label: 'users', group: undefined },
        'table:posts': { kind: 'table', label: 'posts', group: undefined },
        'table:comments': { kind: 'table', label: 'comments', group: undefined },
      });
      expect(sc.counts.groups).toBe(0);
      expectEdgesExact(ir, [
        ['table:posts', 'table:users', 'fk'],
        ['table:posts', 'table:users', 'fk'],
        ['table:comments', 'table:posts', 'fk'],
      ]);
      const e0 = edgeById(ir, 'fk:posts:0');
      expect(e0.attrs).toMatchObject({
        columns: 'user_id',
        refColumns: 'id',
        constraint: 'fk_posts_user',
        onDelete: 'CASCADE',
        onUpdate: 'NO ACTION',
      });
      expect(noSpaces(e0.label)).toBe('user_id->id');
      expect(edgeById(ir, 'fk:posts:1').attrs).toMatchObject({
        columns: 'reviewer_id',
        constraint: 'fk_posts_rev',
      });
      expect(edgeById(ir, 'fk:comments:0').attrs).toMatchObject({
        columns: 'post_id',
        onDelete: 'RESTRICT',
        constraint: 'fk_c_post',
      });
      const users = nodeById(ir, 'table:users').attrs;
      expect(users).toMatchObject({ columns: 3, foreignKeys: 0, file: 'mysql.sql' });
      expect(users.primaryKey).toBe('id');
      expect(attrCI(users, 'col.id')).toBe('int(11) unsigned');
      expect(attrCI(users, 'flags.id')).toBe('PK,NN');
      expect(attrCI(users, 'col.email')).toBe('varchar(255)');
      expect(attrCI(users, 'flags.email')).toBe('UQ,NN');
      expect(attrCI(users, 'col.bio')).toBe('text');
      const posts = nodeById(ir, 'table:posts').attrs;
      expect(posts).toMatchObject({ columns: 3, foreignKeys: 2, indexes: 1 });
      expect(posts.primaryKey).toBe('id');
      expect(attrCI(posts, 'col.user_id')).toBe('int(11) unsigned');
      expect(attrCI(posts, 'flags.user_id')).toBe('FK,NN');
      expect(attrCI(posts, 'flags.reviewer_id')).toBe('FK');
      expect(attrCI(posts, 'col.reviewer_id')).toBe('int(11) unsigned');
      const comments = nodeById(ir, 'table:comments').attrs;
      expect(attrCI(comments, 'col.kind')).toBe('enum(…)');
      expect(comments.foreignKeys).toBe(1);
      expect(sc.tables).toBe(3);
      expect(sc.columns).toBe(9);
      expect(sc.foreignKeys).toEqual({ total: 3, resolved: 3, unresolved: 0 });
      expect(sc.schemas).toEqual([]);
      expect(lower(sc.dependencyOrder)).toEqual(['users', 'posts', 'comments']);
      expect(sc.cycles).toEqual([]);
      expect(sc.selfReferences).toBe(0);
      expect(sc.unsupported['CREATE TRIGGER']).toBe(1);
      expect(sc.unresolved.byReason).toEqual({});
      expect(sc.parseErrors.count).toBe(0);
      expectAbsent({ ir: text, result: JSON.stringify(sc) }, [
        'DEFMARK',
        'CMTMARK',
        'ghost_hash',
        'hidden_in_conditional',
        'inner1',
        'inner2',
        'trg_users',
        'LOWER(',
        'utf8mb4',
        'InnoDB',
      ]);
    });
  });

  describe('SQLite hand fixture', () => {
    it('matches the hand-derived graph', async () => {
      const { sc, ir, text } = await analyzeOk({ 'lite.sql': SQLITE });
      expectNodesExact(ir, {
        'table:artists': { kind: 'table', label: 'artists' },
        'table:albums': { kind: 'table', label: 'albums' },
        'table:tracks': { kind: 'table', label: 'tracks' },
      });
      expectEdgesExact(ir, [
        ['table:albums', 'table:artists', 'fk'],
        ['table:albums', 'table:artists', 'fk'],
        ['table:tracks', 'table:albums', 'fk'],
      ]);
      expect(edgeById(ir, 'fk:albums:0').attrs.inline).toBe(true);
      const tl = edgeById(ir, 'fk:albums:1');
      expect(lower([noSpaces(tl.label), tl.attrs.columns, tl.attrs.refColumns])).toEqual([
        'extra->artistid',
        'extra',
        'artistid',
      ]);
      expect(tl.attrs.inline).toBeFalsy();
      const albums = nodeById(ir, 'table:albums').attrs;
      expect(albums).toMatchObject({ columns: 5, foreignKeys: 2, indexes: 1 });
      expect(attrCI(albums, 'col.AlbumId')).toBe('integer');
      expect(attrCI(albums, 'flags.AlbumId')).toBe('PK,NN');
      expect(attrCI(albums, 'col.Title')).toBe('text');
      expect(attrCI(albums, 'flags.Title')).toBe('NN');
      expect(attrCI(albums, 'flags.ArtistId')).toBe('FK,NN');
      expect(attrCI(albums, 'col.Extra')).toBe('(none)');
      expect(attrCI(albums, 'flags.Extra')).toBe('FK');
      expect(attrCI(albums, 'col.Weird Col')).toBe('blob');
      expect(attrCI(albums, 'index.idx_albums_artist')?.toString().toLowerCase()).toBe('artistid');
      const tracks = nodeById(ir, 'table:tracks').attrs;
      expect(tracks).toMatchObject({ columns: 3, foreignKeys: 1 });
      expect(attrCI(tracks, 'col.untyped')).toBe('(none)');
      expect(attrCI(tracks, 'flags.AlbumId')).toBe('FK');
      expect(attrCI(tracks, 'flags.TrackId')).toBe('PK,NN');
      expect(nodeById(ir, 'table:artists').attrs).toMatchObject({ columns: 2, foreignKeys: 0 });
      expect(sc.tables).toBe(3);
      expect(sc.columns).toBe(10);
      expect(sc.indexes).toBe(1);
      expect(sc.foreignKeys).toEqual({ total: 3, resolved: 3, unresolved: 0 });
      expect(sc.statements).toBe(4);
      expect(sc.unsupported).toEqual({});
      expect(lower(sc.dependencyOrder)).toEqual(['artists', 'albums', 'tracks']);
      expect(sc.schemas).toEqual([]);
      expectAbsent({ ir: text }, ['ghostlite']);
    });
  });

  it('REFERENCES without a column list uses the primary key columns of the target (label and refColumns)', async () => {
    const { ir } = await analyzeOk({ 'lite.sql': SQLITE });
    // artists: inline `ArtistId INTEGER PRIMARY KEY AUTOINCREMENT`; albums: table-level key on albums via inline too
    const inline = edgeById(ir, 'fk:albums:0');
    expect(lower([noSpaces(inline.label)])).toEqual(['artistid->artistid']);
    expect(lower([inline.attrs.columns, inline.attrs.refColumns])).toEqual([
      'artistid',
      'artistid',
    ]);
    expect(lower([noSpaces(edgeById(ir, 'fk:tracks:0').label)])).toEqual(['albumid->albumid']);
    expect(String(nodeById(ir, 'table:albums').attrs.primaryKey).toLowerCase()).toBe('albumid');
    expect(String(nodeById(ir, 'table:artists').attrs.primaryKey).toLowerCase()).toBe('artistid');
  });

  describe('SQL Server hand fixture', () => {
    it('matches the hand-derived graph (GO separators, [brackets], ALTER ... WITH CHECK ADD, 3-part name)', async () => {
      const { sc, ir, text } = await analyzeOk({ 'mssql.sql': MSSQL });
      expectNodesExact(ir, {
        'table:dbo.customers': { kind: 'table', label: 'dbo.Customers', group: 'group:schema:dbo' },
        'table:dbo.orders': { kind: 'table', label: 'dbo.Orders', group: 'group:schema:dbo' },
        'table:dbo.things': { kind: 'table', group: 'group:schema:dbo' },
        'table:reporting.facts': {
          kind: 'table',
          label: 'reporting.Facts',
          group: 'group:schema:reporting',
        },
      });
      expectGroupsExact(ir, {
        'group:schema:dbo': { label: 'dbo' },
        'group:schema:reporting': { label: 'reporting' },
      });
      expectEdgesExact(ir, [
        ['table:dbo.orders', 'table:dbo.customers', 'fk'],
        ['table:reporting.facts', 'table:dbo.orders', 'fk'],
        ['table:reporting.facts', 'table:dbo.things', 'fk'],
      ]);
      expect(ir.edges.map((e: J) => e.id).sort()).toEqual([
        'fk:dbo.orders:0',
        'fk:reporting.facts:0',
        'fk:reporting.facts:1',
      ]);
      expect(edgeById(ir, 'fk:dbo.orders:0').attrs).toMatchObject({
        columns: 'CustomerId',
        constraint: 'FK_Orders_Customers',
        onDelete: 'CASCADE',
      });
      const cust = nodeById(ir, 'table:dbo.customers').attrs;
      expect(cust).toMatchObject({ columns: 2, schema: 'dbo' });
      expect(cust.primaryKey, 'PRIMARY KEY CLUSTERED ([CustomerId] ASC)').toBe('CustomerId');
      expect(attrCI(cust, 'col.CustomerId')).toBe('int');
      expect(attrCI(cust, 'flags.CustomerId')).toBe('PK,NN');
      expect(attrCI(cust, 'col.Name')).toBe('nvarchar(100)');
      expect(attrCI(cust, 'flags.Name')).toBe('NN');
      const orders = nodeById(ir, 'table:dbo.orders').attrs;
      expect(orders).toMatchObject({ columns: 2, foreignKeys: 1, indexes: 1 });
      expect(attrCI(orders, 'flags.CustomerId')).toBe('FK,NN');
      expect(attrCI(nodeById(ir, 'table:reporting.facts').attrs, 'flags.OrderId')).toBe('FK');
      expect(sc.tables).toBe(4);
      expect(sc.columns).toBe(8);
      expect(sc.indexes).toBe(1);
      expect(sc.schemas).toEqual(['dbo', 'reporting']);
      expect(sc.foreignKeys).toEqual({ total: 3, resolved: 3, unresolved: 0 });
      expect(sc.unsupported).toEqual({ 'ALTER TABLE CHECK': 1 });
      expect(lower(sc.dependencyOrder)).toEqual([
        'dbo.customers',
        'dbo.things',
        'dbo.orders',
        'reporting.facts',
      ]);
      expect(sc.parseErrors.count).toBe(0);
      expectAbsent({ ir: text, result: JSON.stringify(sc) }, [
        'ghost_go',
        'DEFMARK',
        'inner3',
        'IDENTITY',
        'CLUSTERED',
      ]);
    });
  });

  // ---- more of the spec ----------------------------------------------------------------------------------
  it('resolves references: own schema, then unqualified-defined, then the only bare-name match; ambiguous and undefined otherwise', async () => {
    // Derivation: item exists in s1 and s2; solo only in s9; root_t is unqualified.
    //  other.amb      REFERENCES item      -> no other.item, no unqualified item, two candidates -> ambiguous-table
    //  s2.child       REFERENCES item      -> own schema s2.item
    //  other.lone     REFERENCES solo      -> the only table called solo: s9.solo
    //  other.rt       REFERENCES root_t    -> unqualified-defined root_t
    //  other.q        s1.item resolves ; s3.item is undefined-table
    const sql = nl([
      'CREATE TABLE s1.item (id int PRIMARY KEY);',
      'CREATE TABLE s2.item (id int PRIMARY KEY);',
      'CREATE TABLE s9.solo (id int PRIMARY KEY);',
      'CREATE TABLE root_t (id int PRIMARY KEY);',
      'CREATE TABLE other.amb (item_id int REFERENCES item(id));',
      'CREATE TABLE s2.child (item_id int REFERENCES item(id));',
      'CREATE TABLE other.lone (sid int REFERENCES solo(id));',
      'CREATE TABLE other.rt (rid int REFERENCES root_t(id));',
      'CREATE TABLE other.q (iid int REFERENCES s1.item(id), mid int REFERENCES s3.item(id));',
    ]);
    const { sc, ir } = await analyzeOk({ 'r.sql': sql });
    expectEdgesExact(ir, [
      ['table:other.amb', 'unresolved:table:item', 'fk'],
      ['table:s2.child', 'table:s2.item', 'fk'],
      ['table:other.lone', 'table:s9.solo', 'fk'],
      ['table:other.rt', 'table:root_t', 'fk'],
      ['table:other.q', 'table:s1.item', 'fk'],
      ['table:other.q', 'unresolved:table:s3.item', 'fk'],
    ]);
    expect(nodeById(ir, 'unresolved:table:item')).toMatchObject({
      unresolved: true,
      reason: 'ambiguous-table',
      label: 'item',
      kind: 'table',
    });
    expect(nodeById(ir, 'unresolved:table:s3.item')).toMatchObject({
      unresolved: true,
      reason: 'undefined-table',
      label: 's3.item',
    });
    expect(edgeById(ir, 'fk:other.amb:0')).toMatchObject({
      unresolved: true,
      reason: 'ambiguous-table',
    });
    expect(edgeById(ir, 'fk:other.q:1')).toMatchObject({
      unresolved: true,
      reason: 'undefined-table',
    });
    expect(edgeById(ir, 'fk:other.q:0').unresolved).toBeFalsy();
    expect(sc.unresolved).toEqual({
      nodes: 2,
      edges: 2,
      byReason: { 'ambiguous-table': 2, 'undefined-table': 2 },
    });
    expect(sc.foreignKeys).toEqual({ total: 6, resolved: 4, unresolved: 2 });
    expect(sc.schemas).toEqual(['other', 's1', 's2', 's3', 's9'].filter((s) => s !== 's3'));
  });

  it('resolves references across files (concatenated in relative-path order) and counts duplicates', async () => {
    const { sc, ir } = await analyzeOk({
      'b/child.sql': 'CREATE TABLE child (pid int REFERENCES parent(id));\n',
      'a/parent.sql':
        'CREATE TABLE parent (id int PRIMARY KEY);\nCREATE TABLE PARENT (other int, more int);\n',
      'c/upper.DDL': 'CREATE TABLE third (cid int REFERENCES child(pid));\n',
      'notes.txt': 'CREATE TABLE ignored_ext (id int);\n',
    });
    expectNodesExact(ir, {
      'table:parent': { kind: 'table', label: 'parent' },
      'table:child': { kind: 'table', label: 'child' },
      'table:third': { kind: 'table', label: 'third' },
    });
    expectEdgesExact(ir, [
      ['table:child', 'table:parent', 'fk'],
      ['table:third', 'table:child', 'fk'],
    ]);
    expect(nodeById(ir, 'table:parent').attrs).toMatchObject({
      file: 'a/parent.sql',
      line: 1,
      columns: 1,
    });
    expect(nodeById(ir, 'table:child').attrs.file).toBe('b/child.sql');
    expect(nodeById(ir, 'table:third').attrs.file).toBe('c/upper.DDL');
    expect(sc.unsupported).toEqual({ 'duplicate CREATE TABLE': 1 });
    expect(sc.files.analyzed).toBe(3);
  });

  it('models INHERITS and PARTITION OF as inherits / partition-of edges (not foreign keys)', async () => {
    const sql = nl([
      'CREATE TABLE parent_a (id int PRIMARY KEY);',
      'CREATE TABLE parent_b (id int);',
      'CREATE TABLE child (extra int) INHERITS (parent_a, parent_b);',
      'CREATE TABLE part_root (id int, ts date) PARTITION BY RANGE (ts);',
      "CREATE TABLE part_2024 PARTITION OF part_root FOR VALUES FROM ('2024-01-01') TO ('2025-01-01');",
    ]);
    const er = await analyzeOk({ 'i.sql': sql });
    expectEdgesExact(er.ir, [
      ['table:child', 'table:parent_a', 'inherits'],
      ['table:child', 'table:parent_b', 'inherits'],
      ['table:part_2024', 'table:part_root', 'partition-of'],
    ]);
    expect(er.ir.edges.map((e: J) => e.id)).toEqual([
      'inherits:child:0',
      'inherits:child:1',
      'partition-of:part_2024:0',
    ]);
    expect(er.ir.edges.every((e: J) => e.label === undefined)).toBe(true);
    expect(er.sc.foreignKeys).toEqual({ total: 0, resolved: 0, unresolved: 0 });
    expectAbsent({ ir: er.text }, ['2024-01-01']);
    const dep = await analyzeOk({ 'i.sql': sql }, { view: 'dependency' });
    expectEdgesExact(dep.ir, [
      ['table:child', 'table:parent_a', 'depends-on'],
      ['table:child', 'table:parent_b', 'depends-on'],
      ['table:part_2024', 'table:part_root', 'depends-on'],
    ]);
    expect(lower(dep.sc.dependencyOrder)).toEqual([
      'parent_a',
      'parent_b',
      'part_root',
      'child',
      'part_2024',
    ]);
  });

  it('counts every unsupported statement kind once under its own key', async () => {
    const stmts = [
      'CREATE TABLE base (id int PRIMARY KEY)',
      'CREATE VIEW v1 AS SELECT * FROM base',
      'CREATE MATERIALIZED VIEW mv1 AS SELECT 1',
      'CREATE SEQUENCE seq1',
      "CREATE TYPE mood AS ENUM ('sad','ok')",
      'CREATE TRIGGER trg BEFORE INSERT ON base FOR EACH ROW EXECUTE FUNCTION f()',
      'CREATE TEMPORARY TABLE tmp1 (x int)',
      'GRANT SELECT ON base TO bob',
      'SET search_path = public',
      'UPDATE base SET id = 2',
      'DELETE FROM base WHERE id = 3',
      'INSERT INTO base VALUES (1)',
      'DROP TABLE nothing',
      'ALTER TABLE base DROP COLUMN id',
      'ALTER TABLE base OWNER TO bob',
      'ALTER SEQUENCE seq1 RESTART',
      "COMMENT ON TABLE base IS 'x'",
      'CREATE SCHEMA s1',
      'CREATE FUNCTION fn() RETURNS int AS $$ SELECT 1; SELECT 2; $$ LANGUAGE sql',
      'CREATE UNIQUE INDEX ix ON ghosttable (a)',
      'ALTER TABLE ghosttable ADD CONSTRAINT fk1 FOREIGN KEY (a) REFERENCES base(id)',
    ];
    const { sc, ir } = await analyzeOk({ 'u.sql': `${stmts.join(';\n')};\n` });
    expect(sc.unsupported).toEqual({
      'CREATE VIEW': 1,
      'CREATE MATERIALIZED VIEW': 1,
      'CREATE SEQUENCE': 1,
      'CREATE TYPE': 1,
      'CREATE TRIGGER': 1,
      'CREATE TEMPORARY TABLE': 1,
      GRANT: 1,
      SET: 1,
      UPDATE: 1,
      DELETE: 1,
      INSERT: 1,
      'DROP TABLE': 1,
      'ALTER TABLE DROP': 1,
      'ALTER TABLE OWNER': 1,
      'ALTER SEQUENCE': 1,
      COMMENT: 1,
      'CREATE SCHEMA': 1,
      'CREATE FUNCTION': 1,
      'CREATE INDEX (table not found)': 1,
      'ALTER TABLE ADD FK (table not found)': 1,
    });
    expect(sc.statements).toBe(stmts.length);
    expect(sc.tables).toBe(1);
    expect(ir.nodes.filter((nd: J) => !nd.unresolved).map((nd: J) => nd.id)).toEqual([
      'table:base',
    ]);
  });

  it('counts an unrecognized statement as (unrecognized) and keeps the rest', async () => {
    const { sc, ir } = await analyzeOk({
      'x.sql': 'FROBNICATE the widget;\nCREATE TABLE keep (id int);\n',
    });
    expect(sc.unsupported['(unrecognized)']).toBe(1);
    expect(ir.nodes.map((nd: J) => nd.id)).toEqual(['table:keep']);
  });

  it('handles CREATE TABLE AS, a column defined twice, and UTF-16 files with a BOM', async () => {
    const utf16 = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from('CREATE TABLE wide (id int PRIMARY KEY);\n', 'utf16le'),
    ]);
    const { sc, ir } = await analyzeOk({
      'a.sql':
        'CREATE TABLE ctas_t AS SELECT 1 AS x;\nCREATE TABLE twice (a int, a text, b int);\n',
      'w.sql': utf16,
    });
    expect(nodeById(ir, 'table:ctas_t').attrs).toMatchObject({ ctas: true, columns: 0 });
    const twice = nodeById(ir, 'table:twice').attrs;
    expect(attrCI(twice, 'col.a')).toBe('int');
    expect(twice.columns).toBe(2);
    expect(nodeById(ir, 'table:wide').attrs).toMatchObject({ columns: 1, file: 'w.sql' });
    expect(sc.files.skipped.binary).toBe(0);
  });

  it('caps per-table column attrs at 500 (truncated maxColumns)', async () => {
    const cols = Array.from({ length: 600 }, (_, i) => `c${i} int`).join(', ');
    const { sc, ir } = await analyzeOk({ 'wide.sql': `CREATE TABLE wide (${cols});\n` });
    const a = nodeById(ir, 'table:wide').attrs;
    expect(Object.keys(a).filter((k) => k.startsWith('col.')).length).toBeLessThanOrEqual(500);
    expect(sc.truncated).toContain('maxColumns');
  });

  // ---- hostile inputs ------------------------------------------------------------------------------------
  describe('hostile inputs fail safe', () => {
    const alive = async () => {
      expect((await client.listTools()).tools.length).toBeGreaterThan(0);
    };

    it('unbalanced parentheses: SQL_UNBALANCED_PARENS, the table is not created, other tables survive', async () => {
      const sql = nl([
        'CREATE TABLE good (id int PRIMARY KEY);',
        'CREATE TABLE bad (id int, name varchar(10;',
        'CREATE INDEX ibad ON good (id;',
      ]);
      const { sc, ir } = await analyzeOk({ 'bad.sql': sql });
      expect(sc.parseErrors.count).toBeGreaterThanOrEqual(1);
      expect(parseErrorCodes(sc)).toContain('SQL_UNBALANCED_PARENS');
      for (const it2 of sc.parseErrors.items) expect(it2.file).toBe('bad.sql');
      const ids = ir.nodes.map((nd: J) => nd.id);
      expect(ids).toContain('table:good');
      expect(ids).not.toContain('table:bad');
      expect(JSON.stringify(sc.parseErrors)).not.toContain('varchar');
    });

    it('an extra closing parenthesis is an unbalanced CREATE TABLE too: error counted, table not created', async () => {
      const { sc, ir } = await analyzeOk({
        'x.sql': 'CREATE TABLE good (id int PRIMARY KEY);\nCREATE TABLE bad2 (id int));\n',
      });
      expect(parseErrorCodes(sc)).toContain('SQL_UNBALANCED_PARENS');
      const ids = ir.nodes.map((nd: J) => nd.id);
      expect(ids).toContain('table:good');
      expect(ids).not.toContain('table:bad2');
    });

    it('100,000 opening parentheses finish quickly and fail safe', async () => {
      const dir = dirWith({
        'deep.sql': `CREATE TABLE ok (id int);\nCREATE TABLE deep (id int CHECK (${'('.repeat(100_000)});\n`,
      });
      const r = await analyze(dir);
      expect(r.ms).toBeLessThan(20_000);
      expectFailSafe(r, ['SQL_UNBALANCED_PARENS'], ['LIMIT_EXCEEDED', 'TIMEOUT', 'INVALID_INPUT']);
      await alive();
    });

    it('binary garbage in a .sql file is skipped as binary; NUL-free garbage does not crash', async () => {
      let seed = 12345;
      const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff);
      const garbage = Buffer.alloc(4096);
      for (let i = 0; i < garbage.length; i++) garbage[i] = rnd() & 0xff;
      garbage[10] = 0;
      const dir = dirWith({ 'good.sql': 'CREATE TABLE good (id int);\n', 'garbage.sql': garbage });
      const sc = expectOk(await analyze(dir));
      expect(sc.files.skipped.binary).toBe(1);
      expect(readIr(sc).ir.nodes.map((nd: J) => nd.id)).toEqual(['table:good']);
      const high = Buffer.alloc(2048);
      for (let i = 0; i < high.length; i++) high[i] = 0x80 + (rnd() % 0x7f);
      const dir2 = dirWith({ 'good.sql': 'CREATE TABLE good (id int);\n', 'high.sql': high });
      const r2 = await analyze(dir2);
      expect(r2.ms).toBeLessThan(20_000);
      const sc2 = expectOk(r2);
      expect(readIr(sc2).ir.nodes.map((nd: J) => nd.id)).toEqual(['table:good']);
      await alive();
    });

    it('a 1.9 MB file of repeated statements finishes within 20 s (INSERT x N counted exactly)', async () => {
      const line = "INSERT INTO t VALUES (1,'a;b');\n";
      const count = Math.floor(1_900_000 / line.length);
      const dir = dirWith({ 'rep.sql': line.repeat(count) });
      const r = await analyze(dir);
      expect(r.ms).toBeLessThan(20_000);
      const sc = expectOk(r);
      expect(sc.unsupported).toEqual({ INSERT: count });
      expect(sc.counts.nodes).toBe(0);
      expect(sc.parseErrors.count).toBe(0);
    }, 60_000);

    it('a 1.9 MB file of CREATE TABLEs is capped at maxNodes (truncated) within 20 s', async () => {
      const lines: string[] = [];
      let bytes = 0;
      for (let i = 0; bytes < 1_900_000; i++) {
        const l = `CREATE TABLE t${i} (id int PRIMARY KEY, name varchar(20));\n`;
        lines.push(l);
        bytes += l.length;
      }
      const dir = dirWith({ 'many.sql': lines.join('') });
      const r = await analyze(dir);
      expect(r.ms).toBeLessThan(20_000);
      const sc = expectOk(r);
      expect(sc.counts.nodes).toBeLessThanOrEqual(2000);
      expect(sc.truncated).toContain('maxNodes');
      expectValidIr(readIr(sc).ir);
    }, 60_000);

    it('the same table repeated 60,000 times is one table plus duplicate counts', async () => {
      const line = 'CREATE TABLE dup (id int);\n';
      const count = 60_000;
      const dir = dirWith({ 'dup.sql': line.repeat(count) });
      const r = await analyze(dir);
      expect(r.ms).toBeLessThan(20_000);
      const sc = expectOk(r);
      expect(sc.counts.nodes).toBe(1);
      expect(sc.unsupported['duplicate CREATE TABLE']).toBe(count - 1);
    }, 60_000);

    it('hostile characters in table names are written as \\u{hex} in ids, never raw', async () => {
      const NL = String.fromCodePoint(0x0a);
      const RLO = String.fromCodePoint(0x202e);
      const ZWSP = String.fromCodePoint(0x200b);
      const LS = String.fromCodePoint(0x2028);
      const BEL = String.fromCodePoint(0x07);
      const ZWJ = String.fromCodePoint(0x200d);
      const names: [string, RegExp][] = [
        [`a${NL}b`, /^table:a\\u\{0*a\}b$/i],
        [`x${RLO}y`, /^table:x\\u\{0*202e\}y$/i],
        [`z${ZWSP}w`, /^table:z\\u\{0*200b\}w$/i],
        [`l${LS}s`, /^table:l\\u\{0*2028\}s$/i],
        [`c${BEL}d`, /^table:c\\u\{0*7\}d$/i],
        [`j${ZWJ}k`, /^table:j\\u\{0*200d\}k$/i],
      ];
      const sql = `${names.map(([nm]) => `CREATE TABLE "${nm}" (id int);`).join('\n')}\nCREATE TABLE refs (x int REFERENCES "a${NL}b"(id));\n`;
      const { sc, ir } = await analyzeOk({ 'h.sql': sql });
      const ids: string[] = ir.nodes.map((nd: J) => nd.id);
      for (const [, re] of names)
        expect(
          ids.filter((i) => re.test(i)),
          `${re}`,
        ).toHaveLength(1);
      expect(ids).toContain('table:refs');
      expect(ir.nodes).toHaveLength(7);
      const hostile = HOSTILE_RE;
      for (const id of ids)
        expect(hostile.test(id), `raw hostile char in id ${JSON.stringify(id)}`).toBe(false);
      for (const e of ir.edges) {
        expect(hostile.test(e.source)).toBe(false);
        expect(hostile.test(e.target)).toBe(false);
      }
      // the foreign key to the newline-named table resolves to its escaped id
      expect(ir.edges).toHaveLength(1);
      expect(ir.edges[0].source).toBe('table:refs');
      expect(ir.edges[0].target).toMatch(/^table:a\\u\{0*a\}b$/i);
      expect(ir.edges[0].unresolved).toBeFalsy();
      expect(sc.unresolved.nodes).toBe(0);
    });

    it('no raw hostile characters appear anywhere in the IR or the result (spec: "every hostile character in a name")', async () => {
      const NL = String.fromCodePoint(0x0a);
      const RLO = String.fromCodePoint(0x202e);
      const ZWSP = String.fromCodePoint(0x200b);
      const sql = `CREATE TABLE "a${NL}b" (id int);\nCREATE TABLE "x${RLO}y${ZWSP}z" (id int);\n`;
      const { sc, ir, text } = await analyzeOk({ 'h2.sql': sql });
      const strings: string[] = [];
      const walk = (v: unknown) => {
        if (typeof v === 'string') strings.push(v);
        else if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object')
          Object.entries(v).forEach(([k, x]) => (strings.push(k), walk(x)));
      };
      walk(ir);
      walk(sc);
      for (const s2 of strings)
        expect(HOSTILE_RE.test(s2), `raw hostile char in ${JSON.stringify(s2)}`).toBe(false);
      expect(HOSTILE_RE.test(text)).toBe(false);
    });

    it('a table named a:b cannot inject into ids: it stays one distinct table', async () => {
      const sql = nl([
        'CREATE TABLE "a:b" (id int PRIMARY KEY);',
        'CREATE TABLE a (id int PRIMARY KEY);',
        'CREATE TABLE "x" (id int PRIMARY KEY);',
        'CREATE TABLE "table:x" (id int PRIMARY KEY);',
        'CREATE TABLE c (ab int REFERENCES "a:b"(id), a1 int REFERENCES a(id), tx int REFERENCES "table:x"(id));',
      ]);
      const { ir } = await analyzeOk({ 'inj.sql': sql });
      expect(ir.nodes).toHaveLength(5);
      const byLabel = new Map<string, J>(ir.nodes.map((nd: J) => [nd.label, nd]));
      expect([...byLabel.keys()].sort()).toEqual(['a', 'a:b', 'c', 'table:x', 'x']);
      const ids = new Set(ir.nodes.map((nd: J) => nd.id));
      expect(ids.size).toBe(5);
      for (const nd of ir.nodes) expect(nd.id.startsWith('table:')).toBe(true);
      expect(ir.edges).toHaveLength(3);
      const target = (lbl: string) => byLabel.get(lbl)!.id;
      const edgesFromC = ir.edges.map((e: J) => e.target).sort();
      expect(edgesFromC).toEqual([target('a'), target('a:b'), target('table:x')].sort());
      for (const e of ir.edges) {
        expect(e.source).toBe(target('c'));
        expect(e.unresolved).toBeFalsy();
      }
    });

    it('very long names: ids are bounded, end in ~<8 hex>, stay unique, and labels are capped at 200 code points', async () => {
      const base = 'L'.repeat(300);
      const sql = `CREATE TABLE ${base}A (id int);\nCREATE TABLE ${base}B (id int);\n`;
      const { ir } = await analyzeOk({ 'long.sql': sql });
      expect(ir.nodes).toHaveLength(2);
      const ids = ir.nodes.map((nd: J) => nd.id as string);
      expect(new Set(ids).size).toBe(2);
      for (const id of ids) {
        expect(id).toMatch(/~[0-9a-f]{8}$/);
        expect(id.length).toBeLessThanOrEqual(512);
      }
      for (const nd of ir.nodes) expect([...nd.label].length).toBeLessThanOrEqual(200);
    });
  });

  // ---- single-file error mapping -----------------------------------------------------------------------------
  it('maps single-file failures to structured errors', async () => {
    const dir = dirWith({ 'ok.sql': 'CREATE TABLE ok (id int);\n' });
    const sc = expectOk(await analyze(join(dir, 'ok.sql')));
    expect(sc.root).toBe('ok.sql');
    expectErrorCode(await analyze(join(dir, 'nope.sql')), 'NOT_FOUND');
    const empty = dirWith({});
    const e = expectOk(await analyze(empty));
    expect(e.counts).toEqual({ nodes: 0, edges: 0, groups: 0 });
    expect(e.files.analyzed).toBe(0);
    mkdirSync(join(empty, 'sub'));
    writeFileSync(join(empty, 'sub', 'x.sql'), 'CREATE TABLE x (id int);\n');
    expect(readIr(expectOk(await analyze(empty))).ir.nodes[0].attrs.file).toBe('sub/x.sql');
    expect(readFileSync(join(empty, 'sub', 'x.sql'), 'utf8')).toContain('CREATE TABLE x');
  });

  // ---- sandbox-exec ----------------------------------------------------------------------------------------------
  it.skipIf(!haveSandboxExec)(
    'works under macOS sandbox-exec with ALL network denied (render svg)',
    async () => {
      const e2 = makeEnv('m7a-schema-sbx');
      try {
        const dir = e2.mk('proj', { 'pg.sql': PG });
        const out = e2.newOutDir();
        const c = await startServer({ outDir: out, roots: [e2.repoDir], sandbox: true });
        const r = await callTool(c, 'analyze_schema', { path: dir, render: 'svg' }, 90_000);
        const sc = expectOk(r);
        const ir = readIr(sc).ir;
        expectEdgesExact(ir, PG_FK_EDGES);
        expect(sc.render.error).toBeUndefined();
        expect(sc.render.files.length).toBeGreaterThan(0);
        const svg = sc.render.files.find((f: J) => f.kind === 'svg');
        expect(svg).toBeDefined();
        expect(svg.bytes).toBeGreaterThan(0);
        expect(collapse(readFileSync(svg.path, 'utf8'))).toContain('<svg');
        await closeServer(c);
      } finally {
        e2.cleanup();
      }
    },
    120_000,
  );
});

registerCommonTests({
  tool: 'analyze_schema',
  stem: 'schema',
  fixture: { 'pg.sql': PG },
  primary: 'pg.sql',
  leak: {
    name: 'leak.sql',
    content: 'CREATE TABLE leaked_table_zz (id int);\n',
    marker: 'leaked_table_zz',
  },
  binaryName: 'bin.sql',
  big: { name: 'big.sql', make: (bytes) => `-- ${'x'.repeat(bytes - 4)}\n` },
});
