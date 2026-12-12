# Member rows, cardinality facts and end labels

Class, table and compose-service boxes show their members as rows inside compartments; foreign-key and association lines show their cardinality. Additive fields of the Graph IR `draw` block (version stays 1), three additive analyzer facts, one dress step and the shared painter. Builds on `draw.md`, `shapes-and-ends.md` (painter, `Laid`, ends, shape mode) and `readable-code-graphs.md` (`detail`, the readable pass). Plan: `docs/plans/member-rows.md`.

## 1. IR fields (all optional, strict objects)

```text
node.draw += { compartments?: Compartment[] (<= 4) }
Compartment = { title?: Text<=40, rows: Row[] (<= 200), more?: integer 1..1000000000 }
Row         = { name: Text<=200, type?: Text<=200, vis?: Vis, key?: Key }
Vis         = public | private | protected | package
Key         = pk | fk | pk-fk | uq | uq-fk
edge.draw += { endLabels?: { head?: Text<=24, tail?: Text<=24 } }
```

- `Text<=N` as in `draw.md` (1 to N code points, any characters, cleaned when drawn). `rows: []` is allowed (an empty compartment). `endLabels: {}` is allowed and draws nothing.
- Wrong type, unknown key (including `__proto__`, `constructor`, `prototype` inside a row, compartment or `endLabels`), an enum value outside the lists (`Public`, `PK`, `+`, `""`), more than 4 compartments, more than 200 rows, `more` of 0, negative, fractional or over 10^9: `INVALID_INPUT` at the field's path (for example `nodes[2].draw.compartments[1].rows[7].vis`).
- `compartments` together with a `draw.shape` other than `box` or `rounded`: `INVALID_INPUT` at `nodes[i].draw.compartments`. A role that implies a shape (`person`, `store`, `messaging`) together with `compartments` and no `shape`: the effective shape is `box` (rows win over the role's shape; the role still gives the fill and legend entry).
- **Caps** (the two graph-wide caps of `draw.md`, unchanged values): every compartment and every row is 1 draw item; `title`, `name`, `type`, `endLabels.head`, `endLabels.tail` count toward draw text bytes. Checked on the raw input before validation, `LIMIT_EXCEEDED` as today.
- **Shape mode:** a graph is also in shape mode when any node `draw` has `compartments` or any edge `draw` has `endLabels` (so both engines use the shared painter; Graphviz lays out only, read-back as in `shapes-and-ends.md`).
- **File names:** two graphs that differ only in any of these fields (one row's `key`, one `more`, one end label) get different render file names. Hash tuples in fixed field order, appended only when present: compartment `[title|null, more|null, rows]`, row `[name, type|null, vis|null, key|null]`, endLabels `[head|null, tail|null]`. Graphs without the fields keep their names.
- `transform_graph`: the fields travel with their node or edge; removed or merged ones count in `droppedDraw` as today. `export_mermaid`: output unchanged (existing draw warning). `query_graph`, `validate_diagram`: accepted.
- JSON Schema (`schema:check`) lists the new objects; `ir-schema.md` names them in its one draw line; the `render_graph` input description names `compartments` and `endLabels` (the tool-definition budget test stays at or under 9,400).

## 2. Painting a node with compartments (both engines, shared painter)

Top to bottom inside the box:

1. **Header band**: the node's fill (all fill rules of `shapes-and-ends.md`), the label, subtitle, description and badge exactly as a node without compartments.
2. Per compartment, in input order: a **divider** (`<line class="row-divider">`, full box width, `colour.outline`, `stroke.node` width), then the **compartment body** on `colour.page` (`<g class="compartment" data-index="i">`): optional title (muted, 1 line), the rows, then the `more` row.
3. An empty compartment (no title, no rows, no `more`) is a band 8 px high.

Rows (`<g class="row">`, one `<text>` per cell), columns left to right, each column present in a node only when at least one row of that node uses it:

| column | content                                                           | colour         |
| ------ | ----------------------------------------------------------------- | -------------- |
| key    | `PK`, `FK`, `PK FK`, `UQ`, `UQ FK` from `key` (fixed words), bold | `colour.ink`   |
| vis    | `+` public, `-` private, `#` protected, `~` package               | `colour.ink`   |
| name   | `name`, cleaned like labels                                       | `colour.ink`   |
| type   | `type`, cleaned, then cut to 80 code points with `…`              | `colour.muted` |

- The `more` row reads `+N more` (N in decimal digits, no separators), muted, in the name column.
- Font: the style's node font at the subtitle size; row height = that line height + 4 px; body padding 4 px top and bottom; columns separated by 8 px.
- **Text fit:** box width = max(header width, widest row) up to 480 px, snapped to `layout.grid`; height = header + every compartment, snapped. A row wider than the box after that is cut at the end of the type cell (then the name cell) with `…`. Each type cut at 80 code points, each width cut and each cell empty after cleaning adds 1 to `stats.truncatedLabels`. Rows are never dropped by the painter: every row of the IR is drawn.
- Unresolved node with compartments: header band in the unresolved fill and dash; bodies stay `colour.page`.
- **Contrast:** row text sits on `colour.page` only (ink and muted against page are already gated in every style and variant); the header band uses the existing node pairs. No `GRANDFATHERED` entry may be added. Removing the page body (rows on a kind fill) must fail the contrast test.
- Hostile text (C0, DEL, bidi, zero-width, U+2028/9, `]]>`, `-->`, `<script>`, 200 code points) in every row cell, compartment title and end label renders to a well-formed SVG and a PNG with both engines.

## 3. End labels

- `head` is drawn near the target end, `tail` near the source end: anchor at 18 px along the route from its end (measured on the polyline, or the flattened Bezier for Graphviz routes; on a route shorter than 40 px, at a third of its length), offset 10 px to the left of the direction of travel from source to target; text centred on the anchor; a `colour.page` halo (`paint-order: stroke`, width 3) under the text; edge font size; `colour.ink` (unresolved edges: the unresolved colour).
- Element `<g class="end-label" data-end="head|tail">`. Cleaning, cut (24 code points never exceeded after cleaning; empty after cleaning counts 1) and escaping as for edge labels.
- End labels never move layout; overlap with other text is accepted (Graphviz and ELK place labels independently).
- Painted after the nodes and nudged clear of boxes and other labels: `end-label-layer.md`.

## 4. Legend (draw mode)

New key `vis`, after the `end:*` entries and before `kind:*`, when at least one drawn row has `vis` other than `public`: label lists the glyphs drawn, in the order `+ public`, `- private`, `# protected`, `~ package`, joined by `, `. Key marks and end labels have no legend entry (the words are on the picture). The 12-entry cap applies.

## 5. Analyzer facts (additive attrs; nothing else in the saved IR changes)

### 5.1 `analyze_types`: `targetCard` on `association` edges

- Per field folded into the edge, classify its type text (the analyzer's cleaned type reference) by identifier tokens (regex of `collectTypeNames`) and two fixed marks:
  - `0..*` when the text contains `[]`, or its first identifier chain (after a leading `readonly`) is one of: `Array ReadonlyArray List ArrayList LinkedList Set HashSet TreeSet SortedSet Collection Iterable Sequence MutableSequence Map HashMap TreeMap Dict Mapping Record Vec Stream Iterator list set frozenset tuple dict Tuple Deque deque`;
  - else `0..1` when the first chain is `Optional`, or any identifier token is `null`, `undefined` or `None` (unions);
  - else no class.
- The edge gets `targetCard` only when every field folded into it has the same class; otherwise (or with no class) the attr is absent. Never on `extends`, `implements`, `uses` or unresolved targets that are not types. No `sourceCard` on types (not a fact of the code).

### 5.2 `analyze_schema` (ER view): `sourceCard` and `targetCard` on `fk` edges

Source = child table, target = parent table. FK columns are resolved case-insensitively in the child.

- `targetCard`: `1` when every FK column is NOT NULL (flag `NN`, which a PK column has), else `0..1`.
- `sourceCard`: `0..1` when the FK column set equals (as a case-insensitive set) the child's primary key or one unique constraint or unique index; else `0..*`.
- Any FK column not found in the child: neither attr. Unresolved targets keep both attrs (they are facts of the child). `inherits`, `partition-of`, `unparsed` and the dependency view: no cards.

### 5.3 `analyze_infra` compose: the port cut is reported

- `ports` holds whole items only: items are added in file order while the count is at most 20 and the joined string (comma separated) stays at most 500 characters; an item is never cut.
- When items were left out: node attr `portsTruncated: N` (number left out) and the result's `truncated` gains `ports`. Absent otherwise (so IR bytes without such input are unchanged).

### 5.4 Vocabulary

Card values are exactly `1`, `0..1`, `0..*`. Any other value is ignored by dress (no label, no end) and counted in `render.rows.unknownCards`.

## 6. Dress (`src/graph/dress-members.ts`, pure, IR only)

`dressMembers(graph, analyzer, { threshold: 40, rowsPerNode: 40 }) -> { graph, rows: RowsInfo }`. Runs on the render copy only; the saved IR is written before it. Reads fixed positions only:

| analyzer | node selection                                                   | rows from                                                                                                                                                                                                                  |
| -------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types`  | resolved nodes of kind `class`, `abstract`, `interface`, `enum`  | attr keys `field:` and `method:` followed by one visibility character (`+ - # ~`), the rest of the key is `name`, the attr value is `type` (`''` = no type); `membersTruncated`                                            |
| `schema` | resolved nodes of kind `table` with at least one `col.` attr     | attr keys `col.<name>`: `name`, value is `type` (`(none)` = no type); `key` from the own attr `flags.<name>` (contains `PK` and `FK` → `pk-fk`; `PK` → `pk`; `UQ` and `FK` → `uq-fk`; `FK` → `fk`; `UQ` → `uq`); `columns` |
| `infra`  | resolved nodes of kind `service` whose id starts with `compose:` | attr `ports` split on `,`; `portsTruncated`                                                                                                                                                                                |

- Row order is the attr key order of the node (the analyzers emit declaration order). Attr lookups use `Object.hasOwn`; nothing is indexed with a file-derived string on a plain object.
- A key with an unknown visibility character, or a port item outside the grammar below, gives no row and adds 1 to `rows.skipped` (types) or `rows.rejectedPorts` (compose); rejected ports also count in `more`.
- Port grammar (whole item, at most 40 characters): `[ipv4 ":"] [published] ":" target ["/" proto]` or `target ["/" proto]`; `ipv4` four groups of 1 to 3 digits; `published`, `target` 1 to 5 digits with an optional `-` range of 1 to 5 digits; `published` may be empty; `proto` `tcp|udp|sctp`. Interpolations (`${...}`) and anything else are rejected: no file text that is not a port number reaches the picture.
- Compartments: types `class`, `abstract`: two (fields, methods), both always present; `interface`, `enum`: one (all members), omitted when empty. Schema: one (columns). Compose: one, `title: "ports"`, omitted when no item and no `portsTruncated`.
- **Row cap per node:** at most 40 rows over all compartments, taken in order; the rest adds to `more` of the last compartment, plus `membersTruncated` (types), `columns` minus rows drawn (schema, so the analyzer's 500-column cut shows), or `portsTruncated` plus rejected ports (compose).
- Types header: `subtitle` `«interface»`, `«abstract»` or `«enumeration»` for those kinds (fixed words; guillemets built with `String.fromCodePoint`).
- **Edges, types:** `extends` → `head: triangle-hollow`; `implements` → `head: triangle-hollow`, `style: dashed`; `association` → `head: open`, plus `endLabels.head` = `targetCard` when present; `uses` → `head: open`, `style: dashed`. **Edges, schema `fk`:** `tail` from `sourceCard` (`0..*` → `crow-zero-many`, `0..1` → `crow-zero-one`), `head` from `targetCard` (`1` → `crow-one`, `0..1` → `crow-zero-one`); missing card → that end `none`. No end labels on schema (crow feet carry it). Compose: no edge changes. Unresolved edges keep their colour and dash (precedence table of `draw.md`).
- Existing `draw` objects are merged, never replaced (`{ ...old, ...new }` for node and edge `draw`).

### When rows are shown

N = number of nodes in the graph being drawn (types: after hiding and the readable pass).

1. Types with `render.readable.collapsed` present: no compartments, no badges, no edge ends or end labels (merged lines keep only counts). `rows.reason: "collapsed"`.
2. N <= 40: compartments as above. `rows.shown: true`.
3. N > 40: no compartments; every selected node gets `draw.badge` = its member count (rows it would have had plus its `more`) in decimal digits, `9999999+` above that; the graph gets the note `Corner numbers count members; rows are drawn up to 40 boxes.` Edge ends and end labels are still applied. `rows.reason: "over-40"`.
4. The dressed graph would exceed a draw cap: fall back to 3 for every node; `rows.reason: "draw-cap"`.

`RowsInfo = { shown: boolean, nodes, rows, more, skipped?, rejectedPorts?, unknownCards?, noteDropped?, reason?: "collapsed"|"over-40"|"draw-cap" }` (`nodes` = selected nodes, `rows` = rows drawn; optional counts only when above 0; `noteDropped: true` only when the corner-numbers note could not be added because the graph already has 30 notes). Only numbers and fixed words.

## 7. Where it applies

- `analyze_types` render with `detail: "readable"` (default): readable pass, readable dress, then `dressMembers`. `detail: "full"`: byte-identical to today (no rows, no ends). `render.rows` present only under `readable`.
- `analyze_schema` and `analyze_infra` renders: always dressed (owner decision O2: analyzer renders may change by default). `render.rows` present when the analyzer is `schema` or `infra`. The dependency view and infra graphs without compose services get `rows: { shown: false, nodes: 0, rows: 0, more: 0 }` and are otherwise unchanged in bytes when nothing was selected and no edge was dressed (no draw key is added).
- Render summaries of these three tools gain `truncatedLabels` when above 0.
- `render_graph`, `transform_graph`, `analyze_imports`, `analyze_calls`, the other pipeline tools: no dress; bytes unchanged. Exception: `render_graph` and `transform_graph` (with a render) dress a graph that asks for it with `graph.draw.dress` (author keys win; `schema-to-dressed-er.md`). A user IR with `compartments` or `endLabels` is drawn as given (no 40-node threshold; caps only).
- No new tool input.

## 8. Determinism and hostile input

- Same input, same bytes (SVG, PNG, file names, `render.rows`) every run, both engines, light and dark, under packing. Column widths come from the existing text measure; numbers through the existing formatter; no locale, time or randomness.
- No row, title, end label, badge or note contains text that is not either an identifier-derived member name, a cleaned type reference, a DDL column name or type (string literals elided by the parser), a grammar-checked port, a fixed word or a number. Values, defaults, comments, env values, images and commands never appear.
- Dress cost: O(nodes x attrs) once per render, inside the call's time budget; rows per node capped before any text is built.

## 9. Test list (black box)

1. IR: valid compartments and end labels parse unchanged; every rejection of section 1 at its exact path; `compartments` with `shape: "diamond"` rejected; caps count rows and row text (20,001 items, 200,001 bytes).
2. File names differ per field (row key, `more`, end label); graphs without the fields keep their names (existing goldens).
3. Painter, both engines: header band then dividers then page-coloured bodies; key, vis, name, type columns present only when used; `+N more`; empty compartment band; type of 81 code points cut and counted; 120-character name widens to 480 px then cuts and counts; hostile text in every cell renders to PNG.
4. End labels: `head` nearer the target end than the source end, `tail` the reverse, both engines; hostile end label renders.
5. Legend `vis` entry only with a non-public row; lists only glyphs drawn.
6. Contrast test: row text pairs are judged against `colour.page`; no new `GRANDFATHERED` entry.
7. Types facts: `List<Repo>`, `Repo[]`, `list[Repo]`, `Map<string, Repo>` → `0..*`; `Repo | null`, `Optional[Repo]` → `0..1`; `Repo` → absent; two fields of different classes on one edge → absent.
8. Schema facts: NOT NULL FK → `targetCard: "1"`; nullable → `0..1`; FK equal to PK or a unique set → `sourceCard: "0..1"`, else `0..*`; FK naming a missing column → neither.
9. Compose: 25 ports → 20 items, `portsTruncated: 5`, `truncated` has `ports`; a long list stops before 500 characters on a whole item; `${WEB_PORT}:80` and `CANARY:80` are rejected and counted, never drawn.
10. Class fixture (<= 40 nodes): every field and method row with type and visibility, stereotypes, inheritance and implementation ends, multiplicity label; `membersTruncated: 7` gives `+7 more`.
11. ER fixture: PK/FK marks, crow's-foot ends per card, legend names the ends.
12. Threshold: 40 nodes → rows; 41 → badges plus the note, `reason: "over-40"`; collapsed types picture → no rows, no badges, no UML ends.
13. `detail: "full"` and `render_graph` outputs unchanged (existing goldens and file names); saved IR equal with and without render.
14. Invariants harness: canaries in field defaults, string-literal types, DDL defaults and checks, compose env values, commands and a port string are absent from the SVG of the dressed renders of types, schema and infra, from `render.rows` and from the saved render sources.
15. Same call twice: identical bytes; Graphviz read-back of a compartment graph identical twice.
16. Tool-definition budget test green.
