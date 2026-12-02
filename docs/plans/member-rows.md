# Member rows (build plan)

Status: done (in-repo); owner acceptance batch pending. Branch `member-rows` (cut from `product-review` 0dd744f, shapes and ends merged). Scope: `phase6-design-review.md` 2.4 and section 3 row 11 (compartments, line-end labels, cardinality facts; X4, X8; risks 1 and 3). Contract for tests: `docs/knowledge/spec/member-rows.md`. Size M. Estimate 130k tokens (main thread plus helpers); stop and report at 182k. Highest risk (Opus review): file text reaching pictures (`dress-members.ts` and the painter's row text path).

Acceptance: class and compose bake-off sets re-judged at 4 of 5 or better (owner-run batch, `--budget 1`, after the commit); ER set re-judged alongside.

## 1. What was verified in the code (2026-11-11)

- Types: members are attr keys `field:<vis><name>` and `method:<vis><name>(<params>)`, value = type text (`text(ty, 200)`), key cut at 120 (`src/types/build.ts:185-199`); `membersTruncated` and `truncated: members` exist. Names come from identifier tokens; type texts are cleaned type references (string literals become `(complex)` or are dropped: the invariants canaries `_t1`, `_t2`, `_m1` are absent from the IR today). No multiplicity anywhere.
- Schema (ER view): `col.<name>` = type (string literals elided by the parser), `flags.<name>` = `PK,FK,UQ,NN` subset, `columns` count, 500-column cut reported as `maxColumns` (`src/schema/index.ts:185-213`); FK edges carry `columns`, `refColumns`; no cardinality.
- Compose: `ports` = up to 20 items comma-joined, then `IrBuilder` cleans every string attr to 500 characters, so an item can be cut mid-number (`8080:80` to `8080:8`): two silent cuts (`src/infra/compose.ts:95`, `src/m7a/ir.ts:76`). The design review's open question is answered: the 20-port cut is not counted.
- Renders: types go through the readable pass and `dress` (`src/symbols/render.ts:50`); schema and infra go straight to `renderGraph` (`src/m7a/run.ts:180`), no draw mode today, no SVG goldens.
- Painter: `Laid` (`src/render/paint/laid.ts`) has only boxes and routes; node size is set in `model.ts` (`shapeSized`), so compartments only change the model's size and the painter's body drawing; the Graphviz read-back needs no change beyond fixed sizes it already sends.
- Contrast: `colour.muted` on `fills.kind` fails in classic (dark 1.48 to 3.9, `src/render/styles/contrast.ts:414-426`, grandfathered for subtitles). Rows therefore sit on `colour.page`.
- Tool definitions: 8,982 tokens (cap 9,400). `render_graph` describe names the draw fields (`src/tools/render-graph.ts:41`).

## 2. Decisions taken here (owner may reverse; see section 8)

- D1 **Facts in the analyzers, presentation in dress.** `targetCard` (types associations), `sourceCard`/`targetCard` (schema FKs) and `portsTruncated` (compose) are analyzer attrs (X8: no meaning parsed out of other strings). Dress maps a closed vocabulary (`1`, `0..1`, `0..*`) to ends and labels. Types emit no `sourceCard` and no card for a plain field type: Java and Python fields may be null, so `1` would claim more than the code says.
- D2 **IR shape:** `node.draw.compartments[]` of rows with enum `vis` and `key` (words in the IR, glyphs in the picture), `more` as an integer (the painter writes `+N more`, no free text), `edge.draw.endLabels { head, tail }` (free text, 24 code points, so authors can use them too). Compartments force a rectangle (box or rounded); a non-rectangular `shape` with rows is rejected.
- D3 **Type cut in the painter, not in dress:** `Row.type` accepts 200 code points (the analyzer's limit), the painter cuts at 80 and counts each cut in `stats.truncatedLabels`. One counter, same rule for user IR; render summaries of the three analyzer tools surface `truncatedLabels`.
- D4 **Shape mode extended** to `compartments` and `endLabels`, so Graphviz pictures above the ELK caps (X4) keep their rows through the read-back. In practice rows appear only at 40 boxes or fewer, so ELK draws most of them.
- D5 **Page-coloured bodies:** header band keeps the kind fill, rows sit on `colour.page`; every text pair is already gated, no new `GRANDFATHERED` entry, no new style token, no `RENDER_VERSION` bump (old inputs cannot carry the new fields; dressed pictures get new names through the hash).
- D6 **No new tool input** (0 tokens on inputs; about 8 tokens for the `render_graph` describe words). Types keep `detail: "full"` as the old picture; schema and infra have no opt-out input: `render_graph` on the saved IR gives today's picture (raw `render_graph` never dresses).
- D7 **Types get UML ends** (hollow triangle for extends and implements, dashed implements, open arrow for association and uses, dashed uses) and stereotype subtitles: the bake-off scored the class set low largely on notation, and the ends already exist. Not in collapsed pictures (merged lines mix kinds).
- D8 **Schema gets crow's feet, no end labels;** compose gets a `ports` compartment only (no image, env or command text: the grammar check admits port numbers alone).

## 3. Scope

In: the IR fields, caps, hash, JSON Schema; the three analyzer facts; `src/graph/dress-members.ts`; wiring in the types readable render and the pipeline render; `render.rows` and `truncatedLabels` in the three summaries; painter compartments, row columns, dividers, `+N more`, end labels, legend `vis`; sheets and goldens; invariants harness extension; catalog card and spec pointers.

Out: k8s container ports (`src/infra/k8s.ts:169`, same convention, next milestone if wanted); `1..*` (not derivable); Mermaid output of rows (the class and ER `.mmd` exports already carry members; unchanged); folding of partitions (`fold-partitions`); a configurable threshold; rows in collapsed boxes.

## 4. What moves and what stays

- **Moves by default** through `npm run snapshots:update -- --reason "member rows: ..."`:
  - `test/golden/types.java-tree.readable.svg` (rows, stereotypes, UML ends; 9 boxes, under 40). Drop it from the list in `test/styles/goldens-unchanged.test.ts` in the same step.
  - IR golden `test/golden/m7a.schema.er.txt` (`sourceCard`/`targetCard` on its fk edges).
  - IR golden `test/golden/m7b.types.ts.ir.txt` only if its fixture has a collection or optional association field (implementer checks and lists it in the commit message; otherwise unchanged).
- **Stays byte-identical:** every `render_graph`, `transform_graph`, imports and calls golden (readable and `full`), every sheet of shapes and ends, every `style-parity.json` entry, `m7a.infra.txt` (no port list over 20 items or 500 characters), Mermaid goldens (`m8.class-diagram.mmd`, `m8.er-diagram.mmd`, `m7b.types.ts.classDiagram.mmd`). Any other moved byte stops the task.
- **New goldens:** `member-rows-sheet.elk.{classic,line}-{light,dark}.svg` (4) and `member-rows-sheet.graphviz.classic-light.svg` (1) from `fixtures/member-rows/sheet.json` (two classes, a table, a service, an empty compartment, `more`, every key and vis, end labels on both ends, one unresolved edge with an end label); `schema.shop.rows.svg` (analyze_schema render of a 5-table DDL fixture); `infra.compose-ports.rows.svg` (analyze_infra render with 25 ports and a rejected interpolated port).
- **Tests that may need expectation edits** (list each in the commit): `test/m7a/gt-schema.e2e.test.ts`, `test/m7a/gt-infra-*.e2e.test.ts`, `test/m7a/render-hostile.e2e.test.ts` (engine or file assertions on schema and infra renders), `test/readable/goldens.test.ts`, `test/harness/analyzer-invariants.test.ts`.

## 5. Tasks (in order; `npm run check:changed` after each; full `npm run check` once before the commit, quiet machine)

| #   | task                                                                                                                                                                                                                                                          | src lines | tokens | spec sections |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------ | ------------- |
| 0   | test-writer: tests from the spec only (section 9 list), failing first; one writer                                                                                                                                                                             | 0         | 22k    | all           |
| 1   | IR: `CompartmentSchema`, `RowSchema`, `endLabels` in `src/ir/draw.ts`; shape-with-rows rule; caps in `checkDraw` and the raw pre-check; `inShapeMode`; hash tuples in `src/render/index.ts`; `schema:export`; one line in `ir-schema.md`; describe words      | ~80       | 12k    | 1             |
| 2   | Analyzer facts: types `targetCard` (classifier beside `collectTypeNames`), schema cards (FK column lookup through the existing `colMaps`), compose whole-item port list and `portsTruncated`; unit tests; IR goldens through `snapshots:update` with a reason | ~90       | 15k    | 5             |
| 3   | `src/graph/dress-members.ts` (selection, rows, port grammar, row cap, stereotypes, ends, threshold, badge note, draw-cap fallback, `RowsInfo`); wiring in `src/symbols/render.ts` (readable only, not collapsed) and `src/m7a/run.ts`; summaries              | ~170      | 20k    | 6, 7          |
| 4   | Model and painter: compartment sizing in `model.ts` (`MNode.compartments`, widths from the text measure, 480 px cap, cut counting), body drawing in `paint/paint.ts`, end-label anchor on poly and flattened Bezier routes, legend `vis` in `draw/legend.ts`  | ~200      | 26k    | 2, 3, 4       |
| 5   | Sheets, analyzer goldens, invariants harness (schema and infra render SVG scan, new canaries: compose env value, command, port; DDL default and check), catalog card (`class-diagram`, `er`, `docker-compose` rows), `draw.md` pointer line, decisions lines  | ~60       | 12k    | 8, 9          |
| 6   | Opus review of task 3 and the painter text path of task 4 (what text reaches the SVG, escaping, caps, grammar); each finding a regression test; fixes                                                                                                         | ~50       | 23k    | findings      |

Total about 130k (main-thread output plus helper reports: test-writer 22k, reviewer 18k plus 5k fixes). Checkpoint after task 4: at 95k or more, stop and report before task 5.

## 6. Tests first (test-writer, from the spec only)

In spec order: IR rejections at exact paths and the shape-with-rows rule; caps count rows and row text; file names per field; painter structure (header, divider, page body, columns only when used, `+N more`, empty band) in both engines; type cut at 81 code points counted; width cut counted; end labels nearer their own end; legend `vis`; contrast pairs on page, no new grandfathered entry; types card classes (`List<Repo>`, `Repo[]`, `list[Repo]`, `Map<string, Repo>`, `Repo | null`, `Optional[Repo]`, plain, mixed); schema cards (NOT NULL, nullable, FK equals PK, FK equals a unique set, missing column); compose 25 ports and the 500-character stop, rejected interpolation; class fixture with stereotypes, ends, multiplicity and `+7 more`; ER fixture with keys and crow's feet; 40 against 41 boxes; collapsed types picture without rows; `detail: "full"` and `render_graph` unchanged; canaries absent from dressed SVGs, `render.rows` and sources; same bytes twice and through the Graphviz read-back; tool-definition budget.

## 7. Risks (highest first)

1. **File text reaching pictures (Opus review).** Member names, parameter lists, type texts, DDL names and port strings become SVG text. Controls: names already come from identifier tokens; types are cleaned type references; DDL literals are elided; ports pass a digits-only grammar; every cell goes through the label clean, cut and escape path; the harness scans rendered SVG text, not only the IR. Reviewer also checks attr lookups use `Object.hasOwn` and that a method key cut at 120 by the analyzer (an existing uncounted cut) is noted, not widened.
2. **Default change for schema and infra renders** without an opt-out input (D6). No SVG golden today, but users get draw-mode ER and compose pictures (ELK, legend, new file names). Mitigation: `render_graph` on the saved IR; owner point OM1.
3. **IR goldens move** for additive facts: contradicts a literal reading of "analyzer IR bytes unchanged". Only additive attrs, only on fk and association edges and over-cut compose services; owner point OM2.
4. **Picture size.** 40 boxes of 40 rows is tall; ELK time grows with box size only slightly (count caps unchanged). PNG previews shrink to fit; the bake-off sets are small. Watch the ELK time on the 40-by-40 adversarial fixture (budget slice unchanged; a timeout is reported, never a different picture).
5. **Card classifier is name-based** (`List`, `Optional`): a user type named `List` that is not a collection gives `0..*`. Accepted and stated in the spec; the vocabulary is fixed and short.
6. **End-label overlap** with edge labels and crow feet on short routes; accepted (no layout change).

## 8. Owner points (defaults let the work proceed)

- OM1 Schema and infra renders dress by default with no new input (O2): **yes**; opt-out is `render_graph` on the saved IR. Alternative: `detail` on both tools, about +80 tokens (to about 9,070).
- OM2 Additive analyzer facts move the schema ER IR golden (and maybe the types IR golden): **yes**, through `snapshots:update` with a reason.
- OM3 Rows up to 40 boxes and 40 rows per box, badges above: **yes**.
- OM4 UML ends and stereotypes on readable type pictures: **yes**.
- OM5 Plain field type gives no multiplicity (not `1`): **yes**.
- OM6 Rows on a page-coloured body under a filled header band (taste; Fable eye check on the sheet): **yes**.
