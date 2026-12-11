# Dressed ER from analyzer IR (`graph.draw.dress`)

An agent that runs `analyze_schema` and then wants a title, notes, subtitles or emphasis must send the IR through `render_graph`, which today draws plain boxes (`member-rows.md` section 7: render_graph never dresses; decision 2026-11-11 keeps that as the way to get the undressed picture). This feature adds one opt-in field of the Graph IR `draw` block that asks any IR render to build the member rows and line ends from the analyzer facts already in the IR, plus two extras: cardinality numbers at line ends and one fill per domain (group). No new tool input. Builds on `draw.md`, `shapes-and-ends.md` (role fills, legend), `member-rows.md` (dress, facts, rows, caps) and `authored-kind-fixes.md` section 3 (`legendLabels`). Plan: `docs/plans/schema-to-dressed-er.md`.

## 1. IR field

```text
graph.draw += { dress?: { numbers?: boolean, domains?: boolean } }   (strict object)
```

- D1 `dress: {}` is valid and means rows and ends only. `numbers` absent = `false`. `domains` absent = `true`. Parsed output equals the input (no defaults filled in).
- D2 Wrong type (`dress: true`, `dress: "rows"`, `numbers: "yes"`, `domains: 1`), unknown key (including `__proto__`, `constructor`, `prototype`) inside `dress`: `INVALID_INPUT` at the field's path (`graph.draw.dress`, `graph.draw.dress.numbers`, `graph.draw.dress.<key>`).
- D3 `dress` counts 0 draw items and 0 draw text bytes (graph `draw` already counts 1). The JSON Schema export (`schema:check`) lists it. `docs/knowledge/ir-schema.md` is not changed.
- D4 File names: two graphs that differ only in `dress` (absent, `{}`, `numbers` true or false, `domains` true or false) get different render file names. Graphs without `dress` keep their names.
- D5 `transform_graph` keeps `graph.draw.dress` with the graph draw (as `title`). `export_mermaid`: existing draw warning, output unchanged. `query_graph`, `validate_diagram`: accepted.

## 2. Where it applies

- W1 `render_graph` (single `graph` or `graphFile`, and every `items[i]`) and `transform_graph` with `render: true` dress a graph that has `graph.draw.dress`, after validation and limits, before layout. The analyzer is read from `provenance.analyzer`: `schema`, `infra` or `types` use the tables of `member-rows.md` section 6; any other analyzer, or no provenance: nothing is dressed and the result reports `rows: { shown: false, nodes: 0, rows: 0, more: 0, reason: "no-facts" }`.
- W2 Without `dress`, every tool output is byte-identical to today (all existing goldens, file names, `test/readable/other-tools-unchanged.test.ts` hashes, and the `render_graph`-of-saved-IR escape hatch).
- W3 `analyze_schema`, `analyze_infra`, `analyze_types` renders are unchanged: they never read `dress` (their IR has no graph `draw`), never add numbers or domain fills. `schema.shop.rows.svg` and `infra.compose-ports.rows.svg` do not move.
- W4 The 40-node rule of `member-rows.md` (rows up to 40 boxes, else count badges plus the note; `draw-cap` fallback) applies unchanged, with N = number of nodes of the graph being rendered (after `transform_graph` operations). There is no `collapsed` case on this path.
- W5 Result: `render_graph` single results and each `items[i]` result, and `transform_graph` render results, gain `rows` (RowsInfo of `member-rows.md`, plus the counts of section 5) only when `dress` is present; `truncatedLabels` as today.
- W6 The source saved beside the render is the dressed graph (as for analyzer renders). Dressing a graph that is already dressed changes nothing (rule M1), so rendering the saved `.json` source again gives the same picture bytes.

## 3. Merge: what the author gave wins

- M1 Per node: dress adds `compartments` only when the node `draw` has no `compartments` key; adds `badge` only when it has no `badge`. Per edge: dress sets `head`, `tail`, `endLabels.head`, `endLabels.tail` only where that key is absent. Every other key the author gave (`subtitle`, `emphasis`, `style`, `shape`, `role`, `tone`, ...) is kept as given. (The analyzer render path keeps its own merge; its IR has no `draw`.)
- M2 A node with author `compartments` still counts in `rows.nodes` and its rows in `rows.rows` as drawn (author rows), and is not re-capped.

## 4. Cardinality numbers (`numbers: true`)

- N1 Schema `fk` edges: `endLabels.tail` = `sourceCard`, `endLabels.head` = `targetCard`, each only when the value is exactly `1`, `0..1` or `0..*`. Crow ends are drawn as well (both, not either). Unknown values: no label, no end, `rows.unknownCards` + 1 (as `member-rows.md` 5.4).
- N2 Types `association` edges already get `endLabels.head` from `targetCard` with or without `numbers` (`member-rows.md` section 6); `numbers` adds nothing more for types. Infra: no numbers.
- N3 Numbers are drawn also in the over-40 and draw-cap cases (they are edge marks, like the ends).
- N4 Placement, halo, cleaning, cut (24 code points) and legend as `member-rows.md` section 3 (end labels have no legend entry). With `numbers` false or absent no end label is added on schema edges.

## 5. Domain fills (`domains`, default on)

- F1 A domain is a top-level group (a group with no `parent`); a node belongs to the domain of its group's top-level ancestor. Only dressed nodes (selected by the section 6 table of `member-rows.md`) count; unresolved nodes are never filled.
- F2 Fills are applied only when at least 2 domains hold a dressed node. One domain (for example a single-schema DDL) or none: nothing changes, no legend entry added.
- F3 Domains are numbered in the order their groups appear in `graph.groups` (input order, not sorted), counting only domains that hold a dressed node. Domain 1..6 gets `draw.role` = `person`, `frontend`, `service`, `workflow`, `messaging`, `store` (role slots 1..6 of `shapes-and-ends.md`, so six distinct fills in every style and variant) plus `draw.shape` = `box`. Domain 7 and later: no fill, `rows.domainsUnfilled` = number of such domains.
- F4 A node whose author `draw` already has `role` or `tone` keeps it and gets no domain role or shape; it is not counted in `domainsUnfilled`. `emphasis: "muted"` wins over the fill as in `shapes-and-ends.md` (fill precedence unchanged).
- F5 Legend words: for each filled domain dress adds `graph.draw.legendLabels` item `{ key: "role:<that role>", label: <group label, or group id when the group has no label> }`, cut to 60 code points on a code point boundary (counted in `truncatedLabels` when cut, as L4 of `authored-kind-fixes.md`). An author item with the same key wins. When adding would make more than 24 items, the remaining domain labels are not added and `rows.domainLabelsDropped` = how many (their legend entries keep the generated role words). `legend: "none"`: fills are applied, no legend.
- F6 Fill choice depends only on the group order and which nodes are dressed: never on node order inside a group, call order, time or locale.

## 6. Untrusted input

- U1 The IR given to `render_graph` is hostile. Rows come only from attr keys `col.<name>` and `flags.<name>`, values only from those attrs (`member-rows.md` section 6); attr lookups with `Object.hasOwn`; a key `__proto__`/`constructor`/`prototype` after `col.` is a row name like any other text, never an object lookup. Flags are split on `,` and matched exactly (`PK`, `FK`, `UQ`); anything else gives no key mark.
- U2 Every dressed text (row name, type, end label, legend label from a group label) is cleaned, cut and escaped like labels. Hostile text (C0, DEL, bidi, zero-width, U+2028/9, `]]>`, `-->`, `<script>`, 2,000 code points) in `col.` keys and values, `flags.`, `sourceCard`/`targetCard` values and group labels renders to a well-formed SVG and a PNG with both engines.
- U3 Through `analyze_schema` the facts are names only (column names and types rebuilt by the parser; defaults, checks, literals and comments elided): the invariants harness canaries (DDL defaults, check bodies, string literals, comments) are absent from the SVG, `rows` and the saved source of a `render_graph` + `dress` render of the analyzer's IR.

## 7. Caps and bounds

- C1 The caps of `member-rows.md` hold: 40 rows per node then `+N more`; 40-node threshold; the graph-wide draw caps (20,000 items, 200,000 text bytes) checked on the dressed graph, falling back to badges (`reason: "draw-cap"`) rather than failing. The input itself is checked against the caps before dressing as today.
- C2 Dress is O(nodes x attrs + edges + groups) once per graph, inside the call's time budget (for `items`, inside the item's remaining budget). Group ancestry walks are bounded by the group count (the IR forbids cycles).

## 8. Determinism

- R1 Same input, same bytes (SVG, PNG, file names, `rows`) on every run, both engines, light and dark. Numbers are fixed vocabulary strings; no locale, time or randomness.

## 9. Test list (black box)

1. IR: D1 valid forms parse unchanged; each D2 rejection at its exact path; D3 a graph at 20,000 draw items stays valid with `dress` added.
2. File names: D4 pairs differ; existing goldens and `other-tools-unchanged` hashes stay (W2).
3. `render_graph` of the shop fixture's saved schema IR with `draw: { dress: {} }`: PK/FK rows and crow ends equal to the `analyze_schema` picture's rows and ends (same `data-key` legend entries, same row texts); without `dress`: today's bytes.
4. Merge M1: author `subtitle`, `emphasis`, a node with its own `compartments`, an edge with its own `head` and `endLabels` are kept; rendering the saved dressed `.json` source again gives identical SVG bytes (W6).
5. Numbers N1-N4: `numbers: true` puts `1`/`0..1`/`0..*` end labels on fk edges (`data-end` head/tail); absent puts none; an edge with `targetCard: "2..*"` gets no head label or end and `unknownCards: 1`; numbers present in the over-40 case.
6. Domains F1-F6: two schemas → two fills and two legend entries worded by schema label; one schema → bytes as with `domains: false`; `domains: false` → no fill; 7 groups → `domainsUnfilled: 1`; author role kept; nested groups take the top-level fill; 23 author `legendLabels` + 2 domains → `domainLabelsDropped: 1`; reordering `groups` swaps the fills, reordering nodes does not.
7. W1: provenance `imports` or none with `dress` → `rows.reason: "no-facts"`, picture equal to the same graph without `dress` except the file name; `items` batch dresses per item; `transform_graph` (filter, render) dresses and reports `rows`.
8. Hostile U1-U2 in every dressed text, both engines, PNG renders; U3 canaries absent.
9. Over 40 tables with `dress`: badges and the note, ends still drawn.
10. Determinism: same call twice, identical bytes and `rows`.
11. Golden `schema.ledger.dressed.svg`: the ledger fixture (two schemas) through `analyze_schema` then `render_graph` with title, takeaway, two notes, subtitles and `dress: { numbers: true }`.
12. Tool-definition budget test green (`npm run tools:cost` at most 9,400).

## 10. Clarifications (2026-12-11, after the red tests)

- K1 (W6) The saved render source is the engine's (`.dot` or the ELK layout `.json`), not Graph IR; no extra IR file is saved. W6 means idempotence: a graph dressed by hand exactly as this spec dresses it, rendered with `dress: {}`, gives the same SVG and `rows` as dressing once; and the saved source of a dressed render differs from the undressed one.
- K2 (D4) Intended: the file-name hash covers the raw `dress` value, so absent, `{}`, `numbers` true/false and `domains` true/false give six distinct names even when two of them draw the same picture.
- K3 (D2) Paths have no `graph.` prefix. Wrong type: `draw.dress` or `draw.dress.<field>`. Unknown key (including `__proto__`, `constructor`, `prototype`): exactly `draw.dress.<key>`, as L2 of `authored-kind-fixes.md` does for `legendLabels` items.
- K4 (F2, F3) A domain takes a slot (and counts toward the 2 of F2) when it holds a dressed node, even if every such node keeps an author `role` or `tone` (F4). Its `legendLabels` item is still added (no effect when the entry is not drawn, L3). Slot numbering therefore never depends on author roles.
- K5 (N1) `unknownCards` counts a value outside the vocabulary on a schema fk edge whether `numbers` is on or off (the ends read the same facts; `member-rows.md` 5.4).
- K6 (W5) `rows` is at `structuredContent.rows` (single `render_graph`), `results[i].rows` (items), `structuredContent.render.rows` (`transform_graph`).
- K7 (C1) The `draw-cap` fallback is case 3 of `member-rows.md` in full: badges plus the corner-numbers note (or `noteDropped: true` at 30 notes).
- K8 Schema compartments have no title (only compose has `ports`).
- K9 (F5) A cut group label adds at least 1 to `truncatedLabels` (the group title may be cut too); tests assert `>= 1`, not an exact count.
- K10 (D3, W1) `dress` is a graph draw field, so a graph whose only draw is `dress` is in draw mode like any graph with a `draw`: with other provenance it draws exactly as the same graph with `draw: {}` (draw-mode painter, not the plain one) and reports `rows.reason: "no-facts"`.
- K11 (M2, W4) Over 40 boxes or at the draw cap, a node whose rows come from the author (its own `compartments`) keeps them and gets no corner badge; its rows already show. The facts' `skipped` and `rejectedPorts` of such a node are not counted.
- K12 (C1) When even badges without line ends break a draw cap and the graph is drawn as it came, `rows` has no `domainsUnfilled` or `domainLabelsDropped` (no fill is drawn) and no label cut is added to `truncatedLabels`.
- K13 (C2) The dress step spends the call's time budget: the render gets what is left after dressing (for `items`, after parsing, validating and dressing the item); nothing left is the usual `TIMEOUT` (an item failure in a batch, `render.status: "skipped"` in `transform_graph`).
