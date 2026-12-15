# Panels for lifecycle and graph (contract)

Plan: `docs/plans/panels-for-lifecycle-and-graph.md`. Queue row 51, from the third retest
(`work/excalidraw-trial/COMPARISON-3.md`: briefs 10 and 08 end with a numbered list instead of a rules box, brief 14 draws
its approval chain as a table). Three additions, all presentation only, built on the side-panels contract
(`side-panels.md`, called SP below; its rules S, E, L, D, H, C apply unless this file says otherwise):

1. A sixth panel kind `flow` (a short top-down chain of steps), in every panel host.
2. Graph IR `draw.panels` (the `draw` block of the graph), drawn by the graph pipeline (`render_graph` and every tool that renders a Graph IR).
3. Lifecycle spec field `panels`, carried into the lowered IR as `draw.panels`.

No tool gains an input or changes its definition: `render_graph.graph` is already `unknown` and `render_diagram.spec`
already takes any spec. `npm run tools:cost` stays 9,003; tool definitions byte-identical. `docs/knowledge/ir-schema.md`
(always loaded) is not edited. No new dependency.

## 1. `flow` panel kind (all hosts: sequence, comparison-matrix, process, lifecycle, Graph IR)

```json
{
  "kind": "flow",
  "title": "Access approval",
  "numbered": true,
  "steps": [
    { "text": "Requester asks in the portal" },
    { "text": "Line manager approves", "note": "within 2 working days", "color": "blue" },
    { "text": "Data owner approves", "note": "only for confidential systems" },
    { "text": "Access granted", "color": "green" }
  ]
}
```

- F1 Keys: common SP S2 keys (`kind`, `title`, `side`), `steps` 2..8 of strict `{ text: text<=60, note?: text<=120,
color?: named colour }`, `numbered` boolean (optional, default false, applied by the painter; no zod default, SP C4).
  Unknown keys rejected (E4); text rule as SP section 2.
- F2 Totals (SP S9): each step counts 1 item; bytes count `text` and `note` of every step.
- F3 Errors: `kind` message lists `notes, keyvalue, table, checklist, legend, flow` (E3). `steps` with 0 or 1 entry or
  more than 8: at `panels[i].steps`, message contains `at least 2` / `at most 8`. Other cases as SP E4, E9, E10, E12,
  E13, E14 at the step's field path (`panels[i].steps[j].note`). The raw plain-object guard (`panelsRawIssue`) checks
  `steps[j]` as it checks `items[j]`.
- F4 Drawing: `<g class="panel" data-kind="flow">`, frame and title as SP D2. Steps top-down in array order; each step is
  a `<g class="flow-step">` with a rounded `<rect>` (rx 4) the full inner width, fill/stroke/text colour from the
  colour's swatch (theme `bg` fill and `nodeStroke` stroke without `color`); `text` 13 px, up to 2 lines, prefixed
  `1.`, `2.` ... when `numbered`; `note` 13 px in `mutedText` (the swatch text colour on a coloured step), up to 2 lines,
  under the text. Between consecutive steps a down arrow: a `<line>` or `<path>` 20 px long in the theme `edge` colour
  plus a filled arrow head `<path>` (shapes, never glyphs). `steps.length - 1` arrows exactly.
- F5 Size (SP L5): width = widest measured text or note + 2 x 10 step padding + 2 x 12 panel padding, clamped to
  [200, 420]; height = title + sum of step heights (lines x 17 + 2 x 8) + 20 per arrow + padding. Cuts follow SP L8
  (one per cut text, `<title>` tooltip with the full cleaned text, counted in `truncatedLabels`).
- F6 Text-cut: `validate_diagram` for sequence, comparison-matrix and process reports a cut step text or note as the
  existing `text-cut` warning at `panels[i].steps[j].text` / `.note` (same dry run as the other panels).
- F7 The flow is always vertical, whatever its `side` (a horizontal chain for bottom bands is not built).

## 2. Graph IR `draw.panels`

- G1 `GraphDrawSchema` gains `panels?: Panel[]`, the same schema as SP (one definition shared, flow included). Panel
  text follows the panel rule (hostile characters are **rejected**, `INVALID_INPUT`), unlike other draw text, which is
  cleaned when drawn. Paths follow the existing graph convention (issue paths are relative to the graph): `draw.panels[i]...` for
  `render_graph` inline or `graphFile`, `validate_diagram` kind `graph` and `GraphSchema` directly; the same plain `draw.panels[i]...` inside
  `results[k].error` of a batch (the entry carries its `index`, the path gets no `items[k].` prefix).
- G2 Raw pre-check before the IR schema, in `parseGraph` and `loadGraph` (beside `assertDrawBudget`), on the raw input:
  `draw.panels` an array longer than 6 gives exactly one `INVALID_INPUT` issue at `draw.panels` (message contains
  `6`); any `items`, `steps`, `columns`, `rows`, `align` or row array inside a panel longer than 64 gives one issue at its
  path (message contains `64`); a panel, item or step that is not a plain JSON object gives the SP raw-guard issue. No
  other issue is reported when a pre-check fires.
- G3 Panels count no draw item and no draw text byte (they have their own SP S9 caps), as `dress`.
- G4 A graph with `draw.panels` is in draw mode (it has a `draw` key): engine `auto` then chooses as for any draw-mode
  graph. `draw.panels: []` and no `panels` key give identical bytes and identical file names.
- G5 Order: engine picture -> frame (title, takeaway, legend, notes, unchanged) -> panels beside the framed picture (SP
  L1-L8 with host = the framed picture). Both engines and the shape-mode Graphviz path. The host size is read as the
  frame reads it (`pt` converted to px); the nested host keeps its own `viewBox`.
- G6 The render worker re-parses `draw.panels` with the panel schema and throws an internal error when it fails (the
  worker never trusts its caller). Panels are attached in the worker, so the PNG is the PNG of the final SVG.
- G7 File names: `contentHash` covers non-empty `draw.panels` (appended only when non-empty, fixed position after the
  existing draw parts), so two graphs that differ only in a panel value get different names; every existing name is
  unchanged.
- G8 `render_graph` result: `stats.truncatedLabels` includes panel cuts (the existing shortened-labels warning then
  applies); no new stat, warning or field. Width and height of the PNG and preview follow the final SVG.
- G9 Other tools: `transform_graph` keeps `draw.panels` unchanged in every step (graph draw is always kept; panels
  name no node, so nothing dangles; `droppedDraw` unchanged); `query_graph` accepts and ignores; `validate_diagram`
  kind `graph` validates them (no `text-cut` for the IR); `export_mermaid` gives its existing draw-ignored warning.
  Analyzers never emit panels.
- G10 `schema/graph-ir.schema.json` is regenerated (`npm run schema:export`) and shows `draw.panels` with the six kinds.

## 3. Lifecycle `panels`

- LC1 `LifecycleSchema` gains `panels?: Panel[]` (last key). It is checked by the shared raw guard (lifecycle joins
  `PANEL_HOSTS`) and by the lifecycle raw value guard as today. Paths: `spec.panels[...]` (render) / `panels[...]`
  (validate).
- LC2 Lowering: non-empty `panels` are copied as given to `draw.panels` of the lowered IR (last key of `draw`); absent or
  `[]` adds no key, so the lowered IR, the saved source and the file name are byte-identical to today.
- LC3 The saved IR, given to `render_graph` with the same options, draws the same SVG bytes (as for every lifecycle).
- LC4 Panels never change the lifecycle checks, spine, copies, jumps, legend or notes; `checks` are identical with and
  without panels. Lifecycle `draw.notes` (the bottom list) stays as it is; the guide points rules to a notes panel.
- LC5 Result: `stats.width`/`height` are the final size; `stats.panels` = number of panels drawn, present only when at
  least one (as SP T1); `truncatedLabels` includes panel cuts. `validate_diagram` lifecycle: no new check item (no
  `text-cut` for lifecycle in this item).

## 4. Hostile input and determinism

- H1 SP H1-H3 hold for flow steps and for panels in lifecycle and the Graph IR (both engines, both themes): maximal
  `<>&"'`, `]]>`, `-->`, `<script>` and astral text gives a well-formed SVG, no `<script`, a PNG through resvg; rejected
  characters give `INVALID_INPUT`, nothing written; `__proto__` / `constructor` / `prototype` keys are unknown keys.
- H2 A graph file whose `draw.panels` holds 1,000,000 entries or a panel with 1,000,000 items is refused by G2 within
  the call's time budget (no zod walk of the whole array).
- H3 Same input twice: identical bytes (SVG, PNG, names). No time, randomness or locale.

## 5. Goldens

Existing goldens: none moves (no existing golden or fixture has a `flow` panel, lifecycle panels or IR panels; the panel
painter's five kinds are unchanged). New, light theme, created only with
`npm run snapshots:update -- --reason "panels for lifecycle and graph: ..."`:

- `lifecycle.transfer-panels.light.svg`: fixture `test/fixtures/lifecycle/transfer-panels.json` =
  `test/fixtures/lifecycle/transfer-readable.json` + auto side (tall host -> right): a numbered rules notes panel (5
  items) and a keyvalue panel of where the money is per state group (4 items, coloured keys).
- `schema.ledger.dressed-panels.svg`: the `schema.ledger.dressed.svg` picture (same helper, `dress: { numbers: true }`)
  with its `draw.notes` moved into `draw.panels`: a numbered rules notes panel (3 items) and a keyvalue panel naming the
  two databases. ELK, through `render_graph`.
- `comparison-matrix.access-rules-flow.light.svg`: fixture `test/fixtures/comparison-matrix/access-rules-flow.json` =
  `access-rules-panels.json` + a third panel `flow` (title, `numbered`, 5 steps, two coloured, three with notes).

Panel text is invented (no real organisation). Guard lists that name added goldens (`ADDED_NAMES`, `ADDED_LATER`, the
nothing-moves and goldens-and-surface tests of earlier items) gain these three names.

## 6. Black-box tests

| Id  | Area      | Case                                                                                                    | Expect                                                                                        |
| --- | --------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| T1  | surface   | `npm run tools:cost`; tool definitions JSON                                                             | 9,003; byte-identical to tag `process-band-polish`                                            |
| T2  | goldens   | every golden of tag `process-band-polish`                                                               | byte-identical; exactly the three new names added                                             |
| T3  | flow      | valid flow (2 and 8 steps, numbered, colours, notes) in sequence, matrix, process                       | renders; `data-kind="flow"`; `steps-1` arrows; numbers `1.`..; `stats.panels` counts it       |
| T4  | flow      | 1 step, 9 steps, unknown key in step, hostile text, blank text, `color: "#f00"`, note 121 code units    | `INVALID_INPUT` at the F3 path; message as F3 / SP E-table; nothing written                   |
| T5  | flow      | unknown `kind`                                                                                          | E3 message lists all six kinds                                                                |
| T6  | flow      | step text needing 3 lines; note needing 3 lines                                                         | cut with ellipsis, one `truncatedLabels` each, `<title>` tooltip; validate `text-cut` at path |
| T7  | flow      | arrows and marks                                                                                        | no arrow/check glyph characters; arrow heads are `<path>`; step rect rx 4; frame only rx 8    |
| T8  | flow      | totals: 4 flows x 8 steps (32) + 2 tables of 24 rows (2 x 25)                                           | 82 > 80: E11                                                                                  |
| T9  | graph     | `render_graph` inline graph with `draw.panels` (notes, keyvalue, table, checklist, legend, flow), ELK   | `<svg class="panels-host">` holds the framed picture; panels placed per SP L1-L4 on its size  |
| T10 | graph     | same, `engine: "graphviz"`, no title/legend/notes (raw Graphviz root in `pt`)                           | renders; host size = pt x 4/3; panels do not overlap host                                     |
| T11 | graph     | shape-mode Graphviz (node `draw.shape`) with panels                                                     | renders; panels beside                                                                        |
| T12 | graph     | `draw.panels: []` vs no key (graph already has `draw`)                                                  | identical SVG bytes and file names                                                            |
| T13 | graph     | two graphs differing only in one panel text                                                             | different file names; graph without panels keeps its tag-`process-band-polish` name           |
| T14 | graph     | panel errors through `render_graph` (inline, `graphFile`, `items[k]`) and `validate_diagram` kind graph | paths `draw.panels[i]...` in every entry (batch: inside `results[k].error`)                   |
| T15 | graph     | hostile character in a panel text vs in a node `draw.subtitle`                                          | panel: `INVALID_INPUT`; subtitle: cleaned and drawn (unchanged)                               |
| T16 | graph     | 7 panels; 1,000,000 panels in a saved file; panel with 100,000 items; non-plain object item             | one issue each per G2; returns well within `timeoutMs`                                        |
| T17 | graph     | draw item / byte caps with panels at their max                                                          | panels not counted (G3): a graph at 20,000 draw items plus panels is accepted                 |
| T18 | graph     | `transform_graph` (filter, collapse) on an IR with panels                                               | output keeps `draw.panels` deep-equal; `droppedDraw` as without panels                        |
| T19 | graph     | `query_graph`, `export_mermaid` on the same IR                                                          | accepted; mermaid output unchanged with its existing warning                                  |
| T20 | graph     | panel text cut                                                                                          | `stats.truncatedLabels` +1 per cut; shortened-labels warning present; no new result field     |
| T21 | graph     | `schema:check` after export                                                                             | passes; JSON Schema has `draw.panels` with `flow`                                             |
| T22 | lifecycle | transfer-readable + panels: render                                                                      | right side (tall host); `stats.panels`; checks deep-equal to the render without panels        |
| T23 | lifecycle | no `panels` / `panels: []`                                                                              | SVG, saved IR and file names byte-identical to today                                          |
| T24 | lifecycle | saved lowered IR (with panels) to `render_graph`, same theme                                            | same SVG bytes (LC3); lowered `draw.panels` deep-equals the spec's                            |
| T25 | lifecycle | panel errors in render and validate                                                                     | paths `spec.panels[...]` / `panels[...]`; unknown top-level key hint lists `panels`           |
| T26 | hostile   | H1 across flow, lifecycle panels, IR panels, both engines, both themes                                  | well-formed SVG, no `<script`, no raw `]]>`/`-->`/`<!--`, PNG via resvg                       |
| T27 | determin. | each new golden rendered twice                                                                          | identical bytes                                                                               |
| T28 | dark      | flow, lifecycle panels and IR panels in dark theme                                                      | same structure; dark swatches                                                                 |

## 7. Notes for the implementer

- Existing tests expected to change (implementer edits, not the test-writer): side-panels helpers that list the five
  kinds (`test/helpers/side-panels.ts` `PANEL_KINDS`) and any exact E3 text; lifecycle and graph-draw unknown-key hint
  lists (gain `panels`); the golden guard lists of section 5.
- The panel schema is defined once. If importing it into `src/ir/draw.ts` from `src/diagrams/panels.ts` creates an
  import cycle or pulls render code into the IR, move the pure schema to `src/ir/panels.ts` and re-export it; behaviour
  identical.
- Guides (tool results, not tool definitions): one short paragraph each in `docs/knowledge/syntax/graph-ir.md` and
  `lifecycle.md` (panels, side rule, "rules go in a notes panel, not `draw.notes`"), and one line on `flow` in the
  sequence, comparison-matrix and process notes. Pointers in `draw.md`, `side-panels.md`, `lifecycle.md` specs.
