# Dress: dashed foreign keys between schemas

Inside `graph.draw.dress` (`schema-to-dressed-er.md`), a foreign-key line from a table in one schema to a table in
another is drawn dashed, and the legend names the dash. Source: third retest, brief 08 ("cross-database references
drawn solid", `work/excalidraw-trial/COMPARISON-3.md`). Plan: `docs/plans/dress-cross-database-dashes.md`.
No new IR field, no tool input, no result field: it reuses `EdgeDraw.style: "dashed"` (`draw.md`) and
`draw.legendLabels` (`authored-kind-fixes.md` section 3).

"Database" here means the schema qualifier the analyzer reads (`ledger.postings`, `recon.matches`): `analyze_schema`
knows schemas, not servers or catalogs. Words on the picture say "schema".

## 1. When a line is cross-schema

- X1 Only on the IR render path with `dress` present and `provenance.analyzer` = `schema` (W1). The `analyze_schema`
  render, and `render_graph` without `dress`, are unchanged (W2, W3).
- X2 Only edges with `kind` = `fk`, not `unresolved`. `inherits`, `partition-of`, `unparsed`, `depends-on` (dependency
  view) and every edge of `types` and `infra` graphs: never dashed by dress.
- X3 Both endpoints are nodes of `kind` = `table` and each has an own `attrs.schema` (read with `Object.hasOwn`) that is
  a non-empty string. The edge is cross-schema when `a.toLowerCase() !== b.toLowerCase()` (the analyzer's own `norm`;
  `toLowerCase`, never `toLocale*`). Missing, empty or non-string `schema` on either end: not cross-schema.
  Known limit: an unqualified table (no `attrs.schema`, the database's default schema) is never treated as another
  schema, so a line between it and a qualified table stays solid.
- X4 Facts only: node `group`, `label`, `id`, edge `label` and group labels are never read for this. Regrouping tables
  into author domains does not change which lines are dashed; changing `attrs.schema` does.
- X5 The schema strings are compared only; no part of them is written anywhere by this feature.

## 2. Style and merge

- S1 A cross-schema edge gets `draw.style` = `"dashed"` when its author `draw` has no `style` key (M1 extended to
  `style`: the author's key wins, including `"solid"`, which is the per-line opt-out). Ends, end labels and numbers are
  as today.
- S2 Dashed lines are edge marks like the crow ends: drawn in the rows and the over-40 (corner numbers) cases; not in the
  draw-cap bare fallback, which drops all edge dress.
- S3 Rendering is the existing `style: dashed` path (`10 5` ELK, `10,5` Graphviz, class `draw_style_dashed`); an
  unresolved edge keeps the unresolved pattern (never reached: X2).
- S4 The dressed IR in process (what the renderer receives) and the rendered SVG carry the `style`; the saved source
  beside the render is the engine's own layout JSON or `.dot`, not the dressed IR. Rendering the same input again gives
  the same bytes.

## 3. Legend

- L1 When dress dashed at least one edge (S1, not author styles) and the drawn graph keeps the dashes (S2), dress adds
  one `graph.draw.legendLabels` item `{ key: "style:dashed", label: "foreign key to another schema" }`, after the domain
  items of F5. An author item with key `style:dashed` wins (nothing added).
- L2 When the list already has 24 items after the domain items, the item is not added; the dashed legend entry keeps its
  generated words. No result field reports this (owner default D3).
- L3 The entry is drawn only under the existing rule (resolved edges have two or more effective styles); with
  `legend: "none"` no legend. The label is fixed text: never cut, never counted in `truncatedLabels`.

## 4. Bounds and determinism

- B1 One `Map` from node id to node, built once; one pass over edges. O(nodes + edges); no `find` in the edge loop.
- B2 Which edges are dashed depends only on each edge and its two endpoint nodes: not on node or edge order, time, or
  locale. The legend item position depends only on the domain items before it.
- B3 Draw caps: the `style` key adds no draw item to an fk edge that dress already dresses; the legend item counts as one
  item and its label bytes count (C4). The existing `overCap` fallbacks apply unchanged.

## 5. Unchanged surface

- Tool count, definition tokens and tool definitions byte-identical to the `lifecycle-weight-and-colour` pins. `schema/graph-ir.schema.json` unchanged
  (`schema:check`). `RowsInfo` keys unchanged. Always-loaded docs and syntax guides unchanged.
- Goldens: exactly `test/golden/schema.ledger.dressed.svg` and `test/golden/schema.ledger.dressed-panels.svg` move
  (the ledger fixture has 3 cross-schema fks: `recon.statements -> ledger.accounts`,
  `recon.statements -> ledger.currencies`, `recon.matches -> ledger.entry_lines`). None added. `schema.shop.rows.svg`
  (no schemas) and every analyzer render stay.
  Recorded as one entry in `test/helpers/golden-moves.ts` (item `dress-cross-database-dashes`, base
  `refs/tags/lifecycle-weight-and-colour`, both files `moved`, `added` empty); one older guard test changed, `test/lifecycle-weight-and-colour/goldens-and-surface.test.ts` (it now reads its golden
  changes at its own tag and keeps a working-tree check through `allowedSince`; a consequence of the registry design).
- Interactions: an author `tone` or `emphasis` on a cross fk keeps the dress dash (per-key merge, S1) and colours the
  line; the `style:dashed` legend sample stays the plain edge stroke. `draw.panels` use no legend slot, so panels
  cannot make L2 drop the item; only author plus domain items can fill the 24 slots.
