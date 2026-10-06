# analyze_schema

SQL DDL to an ER-style Graph IR or a schema-dependency graph. Common behavior: `analyze_common.md`. Parser: own tokenizer and statement parser, no SQL dependency. Live database introspection is out of scope.

## Input

`{ path?, view? ("er" | "dependency", default "er"), respectGitignore?, render?, theme?, rankdir?, preview?, name? }`. Directory mode reads `*.sql` and `*.ddl` files (case-insensitive). Files are concatenated in relative-path order for resolution: references resolve across files.

## Dialect handling

One parser, per statement, no dialect switch. Supported: PostgreSQL (`"quoted"` identifiers, `schema.table`, `serial`, `timestamp with time zone`, `type[]`, `$$ ... $$` and `$tag$` dollar quoting, `E'..'`, `IF NOT EXISTS`, `UNLOGGED`, `INHERITS`, `PARTITION OF`, `CREATE [UNIQUE] INDEX [CONCURRENTLY] ... USING`, `ALTER TABLE [ONLY]`), MySQL/MariaDB (`` `quoted` ``, `AUTO_INCREMENT`, `UNSIGNED`, `KEY`/`UNIQUE KEY`/`FULLTEXT KEY`, `ENGINE=`, `/*! ... */`, `#` comments, backslash escapes in strings, `DELIMITER`), SQLite (`AUTOINCREMENT`, `WITHOUT ROWID`, untyped columns, `REFERENCES t` without a column list, `[bracket]` and `"quoted"` identifiers), SQL Server (`[dbo].[T]`, `IDENTITY(1,1)`, `CLUSTERED`, `ON [PRIMARY]`, `GO` batch separators, `ALTER TABLE x WITH CHECK ADD CONSTRAINT ...`, `N'..'`). Line comments (`--`, `#`), nested block comments and string literals never produce statements or tokens of their own: a `;` or `CREATE TABLE` inside a comment, string, dollar-quoted function body or `/*! */` block is ignored. UTF-16 files with a BOM are decoded.

Recognized: `CREATE [UNLOGGED] TABLE [IF NOT EXISTS] [schema.]name (...)` with columns (type, `NOT NULL`, `NULL`, `PRIMARY KEY`, `UNIQUE`, inline `REFERENCES t [(col)]`, `DEFAULT`, `CHECK`, generated and identity clauses are skipped), table constraints (`[CONSTRAINT n] PRIMARY KEY (..)`, `UNIQUE (..)`, `FOREIGN KEY [n] (..) REFERENCES t [(..)] [MATCH..] [ON DELETE a] [ON UPDATE a] [DEFERRABLE..]`, `CHECK`, MySQL `KEY`/`INDEX`), `CREATE [UNIQUE|FULLTEXT|CLUSTERED...] INDEX`, `ALTER TABLE` with `ADD [CONSTRAINT n] FOREIGN KEY | PRIMARY KEY | UNIQUE`, `ADD [COLUMN] col type ...` (also with an inline `REFERENCES`), `ADD KEY/INDEX`. Statements may appear in any order: foreign keys, `ALTER TABLE` and indexes are applied after all `CREATE TABLE` statements are read.

## Names and ids

Names are compared case-insensitively (identifiers are lowercased for matching whether quoted or not). A table's key is `schema.name` (both lowercased) or `name` when unqualified; with three parts (`db.schema.table`) the last two are used. The first definition of a key wins; later `CREATE TABLE` with the same key are counted in `unsupported["duplicate CREATE TABLE"]`.

Reference resolution (`REFERENCES`, `INHERITS`, `PARTITION OF`, and `ALTER`/`CREATE INDEX` targets): with a schema, the table in that schema, else an unqualified-defined table of that bare name; without a schema, a table in the referencing table's own schema, else an unqualified-defined one, else the only table with that bare name; several candidates give `ambiguous-table`, none give `undefined-table`.

- Table node: id `table:<key>`, `kind: "table"`, label = the schema-qualified name as first written (quotes removed), `group` = `group:schema:<lowercased schema>` (group label = schema as written) when the table is qualified.
- Unresolved table placeholder: id `unresolved:table:<lowercased referenced name as written, with schema>`, `kind: "table"`, `unresolved: true`, `reason` as above, label = name as written.

## Node attrs

Always: `columns` (count), `foreignKeys` (count of declared foreign keys), `indexes` (count of CREATE INDEX / MySQL KEY entries), `uniqueConstraints` (count of UNIQUE constraints), `file` (relative path), `line`; when present: `schema`, `primaryKey` (comma-joined column names as written), `ctas: true` (`CREATE TABLE ... AS`, no columns).

Only in view `er`: for each column in declaration order `col.<name>` = normalized type and, when any flag applies, `flags.<name>` = comma-joined subset of `PK,FK,UQ,NN` in that order (`PK` implies `NN`; `UQ` from an inline UNIQUE, a single-column UNIQUE constraint or a single-column unique index; `FK` when the column takes part in any foreign key); `index.<name or #n>` = comma-joined columns (` (unique)` appended for unique indexes), `unique.<n>` = comma-joined columns of the n-th UNIQUE constraint. Types are lowercased with single spaces: `varchar(255)`, `numeric(10,2)`, `timestamp with time zone`, `integer[]`, `int(11) unsigned`, `double precision`; string literals inside a type list (`enum('a','b')`) are replaced: `enum(…)`; a column without a type has `(none)`. At most 500 columns per table get attrs (`truncated` contains `maxColumns`). Defaults, comments and check expressions are never captured. A column defined twice keeps its first definition.

## Edges, view "er"

One edge per foreign key, in table order then declaration order (inline, table-level, then `ALTER`): `source` = referencing table, `target` = referenced table (or placeholder), `kind: "fk"`, id `fk:<child key>:<n>` (n counts that table's links from 0), label `cols -> refcols` (`cols` alone when the reference has no column list and the target has no primary key; when the reference has no column list the target's primary key columns are used), attrs `columns`, `refColumns` (when known), `constraint` (when named), `onDelete`, `onUpdate` (upper case: `CASCADE`, `RESTRICT`, `NO ACTION`, `SET NULL`, `SET DEFAULT`, when given), `inline` (true for column-level `REFERENCES`). Unresolved targets: edge and placeholder node both `unresolved`, same reason. `INHERITS (a,b)` gives edges `kind: "inherits"` and `PARTITION OF p` gives `kind: "partition-of"` (ids `<kind>:<child key>:<n>`, no label).

## Edges, view "dependency"

Same nodes (without `col.*`, `flags.*`, `index.*`, `unique.*` attrs). One edge per ordered pair (child, parent) over foreign keys, `INHERITS` and `PARTITION OF`: `kind: "depends-on"`, attrs `references` (how many links collapsed into it), `self: true` for a self-reference. No labels or ids.

## Reasons (unresolved)

`undefined-table` (referenced table not defined in the analyzed files), `ambiguous-table` (several schemas define the bare name).

## Summary fields

`view`; `tables`, `columns` (totals over defined tables); `foreignKeys: { total, resolved, unresolved }` (foreign keys only, inheritance links excluded); `indexes` (total); `schemas` (sorted, as written); `statements` (statements seen, after splitting); `dependencyOrder`: display names of defined tables, parents before children, level by level (tables with no dependencies sorted by key, then the tables that depend only on those, ...); tables on or after a cycle follow, sorted by key; `cycles`: strongly connected components of size > 1, each sorted by key, list sorted by first element; `selfReferences`: count of self-referencing links (resolved ones only). Self-references and unresolved links do not take part in the order.

`unsupported` keys: statement kinds not turned into entities, upper case: `CREATE VIEW`, `CREATE FUNCTION`, `CREATE MATERIALIZED VIEW`, `CREATE SCHEMA`, `CREATE SEQUENCE`, `CREATE TYPE`, `CREATE TRIGGER`, `CREATE TEMPORARY TABLE` (also `#temp` tables and `CREATE VIRTUAL/EXTERNAL/FOREIGN TABLE`), `CREATE TABLE LIKE`, `CREATE TABLE AS`, `INSERT`, `UPDATE`, `DELETE`, `SET`, `GRANT`, `COMMENT`, `DROP <OBJECT>` (for example `DROP TABLE`), `ALTER <OBJECT>` for non-table `ALTER`, `ALTER TABLE <ACTION>` for other table alterations (`ALTER TABLE DROP`, `ALTER TABLE CHECK`, `ALTER TABLE OWNER`, ...), `ALTER TABLE ADD CHECK`, `ALTER TABLE ADD FK|PK|UNIQUE|COLUMN|INDEX (table not found)`, `CREATE INDEX (table not found)`, `(unrecognized)` for anything else. Each statement is counted once under its kind.

`parseErrors` codes: `SQL_UNBALANCED_PARENS` (a CREATE TABLE or INDEX whose parentheses do not balance: the table is not created), `SQL_BAD_COLUMN_DEFINITION` (an item that is not a column or constraint; the rest of the table is kept), `SQL_NO_TABLE_NAME`, `SQL_UNEXPECTED_TOKEN`, `SQL_BAD_FOREIGN_KEY`, `SQL_BAD_ALTER`, `SQL_INDEX_WITHOUT_ON`, `SQL_INDEX_WITHOUT_TABLE`. Parse errors never stop the analysis of other statements.
