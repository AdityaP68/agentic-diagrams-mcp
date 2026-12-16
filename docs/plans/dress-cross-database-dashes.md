# Plan: dashed foreign keys between schemas in `draw.dress`

Status: planned 2026-12-15 (queue row 53), to start after row 52. Contract:
`docs/knowledge/spec/dress-cross-database-dashes.md`. Owner defaults: `docs/loop/parked/dress-cross-database-dashes-decisions.md`.
Budget: 15k, stop and report at 21k.

## Verified facts (read only)

- `analyze_schema` puts `attrs.schema` (raw spelling, absent when unqualified) on every table node and groups tables by
  `group:schema:<lowercased>` (`src/schema/index.ts`, `groupOf`, `keyOf`). fk edges have `kind: "fk"`.
- Dress on the IR render path: `dressRequested` -> `dressMembers` with `author` (`src/graph/dress-members.ts`). Edge
  patches come from `edgeDress` (schema fk: `head`, `tail`, optional `endLabels`); `edgeDraw` merges with author keys
  winning; `baseDraw` carries the domain `legendLabels`; `build(mode, withEdges)` drops edge patches in the bare case.
- `EdgeDraw.style` already accepts `dashed`; `style:dashed` is an allowed `legendLabels` key (`src/ir/draw.ts`). No IR
  or tool change is needed.
- Ledger fixture (`test/fixtures/member-rows/ledger/schema.sql`): 3 cross-schema fks (spec section 5). Shop fixture has
  no schemas. Goldens rendered with `dress`: `schema.ledger.dressed.svg` (schema-to-dressed-er) and
  `schema.ledger.dressed-panels.svg` (row 51). No other golden or `expected/` file carries `dress`.

## Changes (only `src/graph/dress-members.ts`, plus docs)

1. `edgeDress` for schema `fk` gets a `crossSchema` flag computed from a node-id Map built once in `dressMembers`
   (X2-X4); when set, the patch has `style: 'dashed'`. `edgeDraw` already lets an author `style` win (S1); count only
   edges whose final `style` came from the patch.
2. The legend item is added inside `build` only when `withEdges` and the count is above 0, after the domain items, under
   the 24 cap (L1, L2). Keep `baseDraw` for the domain items as is.
3. Docs: one pointer line in `schema-to-dressed-er.md` section 4/5 and `member-rows.md` section 6 (schema fk row) to the
   new spec; a `docs/decisions.md` line (facts not groups; author style wins; legend words). No guide text change.
4. Goldens: `npm run snapshots:update -- --reason "dress: fk lines between schemas are dashed, legend names them"
--files <this item's test files that render the two ledger goldens>`, then `npm run gate`, then `npm run loop:commit`.

## Golden registry (one entry, no guard-list edits)

Guard lists are one registry now (`test/helpers/golden-moves.ts`, contract `docs/knowledge/spec/harness-efficiency.md`).
In the test task, append one entry, last in the array:
`{ item: 'dress-cross-database-dashes', base: 'refs/tags/lifecycle-weight-and-colour', moved:
['test/golden/schema.ledger.dressed-panels.svg', 'test/golden/schema.ledger.dressed.svg'], added: [] }`.
Both files exist at the base tag (checked 2026-12-16). No other golden is rendered with `draw.dress` on schema-qualified
tables (`schema.ledger.dressed*` are the only ledger dress goldens; shop has no schemas). The one older guard test edited is `test/lifecycle-weight-and-colour/goldens-and-surface.test.ts` (registry design, see `docs/decisions.md`).

## Conventions

- Errors: none new. No new code, path or reason string; an invalid author IR fails with today's zod paths
  (`graph.draw.legendLabels`, `edges.<i>.draw.style`).
- Hash inputs: no tool definition, schema, guide text or style token changes, so the tool-definitions sha, the
  `schema:check` output and the style spec hashes stay equal to the row-52 pins.
- Entry points: `render_graph` (IR path, `dress` given) returns today's result shape; the dressed IR in process and
  the SVG carry the dashed `style` and the added legend item (the saved source is the engine's own). `analyze_schema` and every render without `dress` return today's bytes.
- May change: only the registry entry above and the two goldens. Existing tests that must stay green unchanged:
  `test/schema-to-dressed-er/*`, `test/member-rows/*`, `test/panels-for-lifecycle-and-graph/*`,
  `test/lifecycle-weight-and-colour/*` (but `goldens-and-surface.test.ts` there is edited once, see below),
  `test/harness-efficiency/guard-parity.test.ts`. If any of them asserts the old
  ledger bytes or legend keys, stop and report (do not edit it).

## Interactions checked against code (2026-12-16)

- `edgeDraw` (IR path) is `{ ...patch, ...author }` per key: an author `tone` (row 52, `EdgeDraw.tone` warn/bad) or
  `emphasis: highlight` on a cross fk keeps the dress `style: dashed`; the line is dashed in the tone or highlight colour
  (precedence highlight > muted > tone > plain, width and dash from `style`), marker of that colour. Test it (T13).
- Legend (`src/render/draw/legend.ts`): style entries appear only when resolved edges have two or more styles; the
  `style:dashed` sample is always the plain edge stroke with the dash, whatever the tones; edge tones get no legend entry.
  `legendLabels` only renames an entry by key.
- Panels (row 51) are a separate block (`src/render/draw/panels.ts`, 16 panels, 64 items) and use no legend slot, so
  they cannot fill the 24 `legendLabels` slots; only author items plus domain items can (L2 covers it). The added legend
  row can shift where panels sit in `dressed-panels`, which is why that golden moves.

## Tests (black-box, `test/dress-cross-database-dashes/`, one writer; spec rule in brackets)

- T1 Ledger via `analyze_schema` then `render_graph` with `dress: {}` (ELK and Graphviz): exactly the 3 edges whose end
  tables' `attrs.schema` differ (computed in the test from the saved IR) carry `draw_style_dashed` and the `10 5` /
  `10,5` dash; every other fk has no `draw_style_` class. [X1-X3, S3]
- T2 The dressed IR in process and the SVG: those 3 have `draw.style: "dashed"` (class `draw_style_dashed`), the others
  no `style`; the saved source beside the render is the engine's layout JSON or `.dot`, and a second render of the same
  input is byte-identical. [S4]
- T3 Without `dress`: today's bytes. `analyze_schema` ledger render: no dashed line. Shop with `dress`: no dashes, legend
  keys equal to the analyzer picture (existing render.test check still holds). [X1, W2, W3]
- T4 Author `style` wins: `solid` or `thick` on a cross edge is kept; with all three set `solid`, no legend item. [S1, L1]
- T5 Facts only: move a recon table into the ledger group (schema attr kept) -> still dashed; set its `attrs.schema` to
  `ledger` -> its lines solid; `LEDGER` vs `ledger` -> solid; schema missing, `""`, `3`, `null`, `true` on one end ->
  solid; labels rewritten to look cross-schema -> no change. [X3, X4]
- T6 `inherits` and `partition-of` across schemas, dependency view, `types` and `infra` IRs with `dress`: nothing
  dashed by dress. Unresolved fk to another schema's missing table: unresolved pattern, no `draw_style_dashed`. [X2]
- T7 Legend: ledger picture has `style:solid` and `style:dashed` entries, dashed text "foreign key to another schema";
  `legendLabels` order in the dressed IR is domain items then the dashed item; an author `style:dashed` item wins;
  `legend: "none"` -> no legend; 24 author items -> nothing added, still valid, `rows` keys as before. [L1-L3]
- T8 Over 40 tables (badge mode): dashes kept; a graph that hits the draw cap bare fallback: no dashes, no dashed
  legend item. [S2]
- T9 Hostile `attrs.schema` values (C0, bidi, zero-width, U+2028, `]]>`, 2,000 code points, `__proto__` as a value):
  well-formed SVG and PNG with both engines; the hostile strings do not appear in the SVG. Extend the
  `analyzer-invariants` fixture use where it fits. [X5]
- T10 Determinism and bounds: two renders byte-identical; shuffling nodes and edges leaves the dashed edge-id set equal;
  2,000 tables in 20 schemas with 10,000 fks dress within the existing time budget (no quadratic loop). [B1, B2]
- T11 Surface: tool count, token count and definitions sha equal to the pins in the row-52 surface test (read them,
  do not copy numbers from here); `schema:check` clean; `RowsInfo` key set unchanged. [section 5]
- T12 Goldens: the registry entry holds (the shared guard reports no problem against `refs/tags/lifecycle-weight-and-colour`);
  exactly the two ledger goldens are `M`, nothing `A` or `D`. [section 5]
- T13 A cross fk with author `tone: "bad"` and one with `emphasis: "highlight"`: both still `draw_style_dashed` with the
  dash, in the tone or highlight colour; legend still has one `style:dashed` entry. [S1, S3]

## Review

Opus review of the `dress-members.ts` diff (merge precedence, bare fallback, legend order); each finding a test.
