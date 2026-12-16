# Authored kind fixes: matrix pair panel extent, process reachability through messages, lifecycle colour, notes, happy path and legend words, IR legend labels, text fixes

Contract for black-box tests. Plan: `docs/plans/authored-kind-fixes.md`. It adds to (and in the places named, overrides) `matrix-styling.md` D6, `process.md` section 4 and C8, `lifecycle.md` sections 1, 2 and 4, and `draw.md` ("Fields", "Frame"). Every field below is optional: a spec or IR without it gives byte-identical files and identical findings to today, except the two text changes (rules A7, V1). No tool definition changes.

## 1. Matrix pair panel (`comparison-matrix`, rich mode)

- M1 **Extent.** With `pairs` present, let L = 1 + the largest row index (0-based, row order) named by any `pairs.list` entry, duplicates included. The panel covers rows 0..L-1 only: panel cells `(i, k)` exist for i < L and k <= i, kinds as in D6. Rows i >= L have no panel cells.
- M2 **Numbers.** The panel header shows the numbers `1`..`L`; the gutter left of the row labels shows `i + 1` for rows i < L and nothing for rows i >= L.
- M3 **Width and height.** Panel width = `max(L * columnW, titleW)` (columnW and titleW as today); `layout.pairs.h` = bottom of row L-1 minus `layout.pairs.y`; `layout.pairs.cells.length` = L(L+1)/2. The page width follows the panel width.
- M4 **Unchanged.** When L equals the row count the bytes are today's (STYLED and ACCESS-MAP goldens). `stats.drawn`, findings, codes and the grid are unchanged in all cases.
- M5 **Fixture ACCESS-RULES** (`test/fixtures/comparison-matrix/access-rules.json`): the spec that `work/excalidraw-trial/retest/14/gen.py` writes (23 rows, 12 columns, 8 values, 5 column groups, pairs naming rows 1-17 only; invented content). Expected: valid; zero error findings; L = 17; no panel cell with row >= 17; 17 header numbers; 153 panel cells; gutter numbers on rows 1-17 only; golden `comparison-matrix.access-rules.light.svg`; PNG renders.

## 2. Process reachability (`process`)

- P1 **Rule change.** `process-end-reachable` walks the flow graph plus one link a -> b per `message` flow from a to b (forward from the starts, reverse from the ends). Code, severity, path, hint unchanged. All other rules keep C8: message flows never count for `process-gateway-labelled`, `process-parallel-joined`, `process-timer-catching`, and not for column placement.
- P2 **Fixture MSG** (inline): lanes `shop` "Shop" role, `bank` "Bank" system. Nodes in order: `s` start (shop) "Order placed"; `ask` task (shop) "Request payment"; `rec` task (shop) "Record answer"; `done` end (shop) "Order paid", outcome success; `check` system-task (bank) "Check funds"; `reply` system-task (bank) "Send answer". Flows: `s->ask`, `ask->check` message, `check->reply`, `reply->rec` message, `ask->rec`, `rec->done`. Expected: no `process-end-reachable` item (today: two, at `nodes[4]` and `nodes[5]`); `validate_diagram` `valid: true`.
- P3 **Negatives** (still errors): MSG plus node `lost` system-task (bank) "Archive file" with no flows: one error at `nodes[6]`. MSG plus node `sink` system-task (bank) "Log request" and message `ask->sink` and no flow out of `sink`: one error at `nodes[6]` (not on a path to an end). MSG with `rec->done` removed: six errors, `nodes[0]` to `nodes[5]` (no node reaches `done`, and `done` is not reached from `s`).
- P4 Existing process fixtures without message flows keep identical findings; PURCHASE and `process.purchase.*` goldens unchanged; findings deterministic across two runs.

## 3. Graph IR: legend labels (`draw.legendLabels`)

```text
graph.draw.legendLabels?: [{ key: LegendKey, label: Text<=60 }]  (1..24)
LegendKey = "style:solid"|"style:dashed"|"style:dotted"|"style:thick"|"emphasis:highlight"|"emphasis:muted"|"step"
          | "tone:<Tone>" (9 tone names) | "role:<Role>" (10 role names) | "end:<End>" (11 end names) | "vis"
```

- L1 A generated legend entry whose `data-key` equals an item's `key` shows that item's `label` instead of its generated words. Sample, order, count, cap (12 + `more`) unchanged. For grouped roles the key is the entry's own key (`role:<first role of the group>`).
- L2 Keys outside the enum (`unresolved`, `kind:0`, `more`, `tone:great`, `__proto__`, `constructor`, empty) are `INVALID_INPUT` at `draw.legendLabels[i].key`. A key repeated: `INVALID_INPUT` at the second `draw.legendLabels[i].key`. Empty array: at `draw.legendLabels`. 25 items: at `draw.legendLabels`. Unknown key inside an item: at `draw.legendLabels[i].<key>`.
- L3 A valid key with no drawn entry has no effect and no error. With `legend: "none"` it has no effect.
- L4 Labels count toward the draw item cap and the 200 KB draw text cap, and go through the same cleaning, wrapping and escaping as other legend text (counted in `truncatedLabels` when cut). Hostile labels (C0, DEL, bidi, zero-width, U+2028/9, `<script>`, `]]>`, `&`) never reach the SVG raw; PNG renders.
- L5 Absent field: SVG and saved IR byte-identical to today. The JSON Schema export gains the field (`npm run schema:check` passes after `schema:export`). `transform_graph` keeps it like `title`; `export_mermaid` ignores it with the existing `draw block ignored` warning.
- L6 Determinism: same input, same bytes, across both engines (Graphviz flat, ELK grouped).

## 4. Lifecycle (`lifecycle`)

```text
states[i].tone?: "good"|"warn"|"bad"|"neutral"|"level-0".."level-4"            (new)
transitions[i].happy?: true                                                  (new; false is a schema error)
notes?: [{ on?: Id, text: Text<=200 }]  (1..30)                                (new)
legend?: [{ of: Tone | "happy" | "timeout" | "transition", label: Text<=60 }]  (1..12)  (new)
```

Schema (all `INVALID_INPUT` at the exact path; Text is the existing `label()` rule):

- A1 `notes[i].on` not a state id: at `notes[i].on`. `@start` is not a state id. Unknown key in a note or legend item: at that item path.
- A2 `legend[i].of` repeated: at the second `legend[i].of`. Values outside the enum: at `legend[i].of`.
- A3 `notes` and `legend` leave the unknown-key list; `audiences`, `views`, regions and composite states stay unknown keys.
- A4 Raw pre-check: `notes` longer than 30 gives exactly one issue at `notes`; `legend` longer than 12 exactly one at `legend` (same form as the states/transitions pre-check).

Lowering (adds to `lifecycle.md` section 2):

- A5 `tone` gives node `draw.tone`. `notes` gives graph `draw.notes` in spec order (`{ text, on? }`). A transition with `happy: true` gives edge `kind: "happy path"` and `draw: { style: "thick" }`; with `after` too, kind stays `"happy path"`, style `thick`, the label keeps its `after` group. The start edge `@start -> initial` gets the same kind and style when at least one transition has `happy: true`. No lowered element ever gets `emphasis`.
- A6 `legend` gives graph `draw.legendLabels` in spec order: `of: <Tone>` -> key `tone:<Tone>`; `happy` -> `style:thick`; `timeout` -> `style:dashed`; `transition` -> `style:solid`.
- A7 `lifecycle-density` hint becomes exactly `More than this audience reads well; split the diagram (a business or external diagram may also switch to the engineer audience), or give densityReason if the size is deliberate.` (the last clause added by lifecycle-weight-and-colour; the part before it is the original A7 text). Code, severity, paths, caps unchanged.
- A8 The saved IR passes `validate_diagram` kind `graph`, and `render_graph` on it gives the same SVG bytes as `render_diagram`.
- A9 Without the new fields, `lifecycle.order.*` goldens and `lifecycle.order.ir.json` are byte-identical; no new check codes.

Fixture TRANSFER (`test/fixtures/lifecycle/transfer.json`): `work/excalidraw-trial/retest/10/spec.json` (22 states, 52 transitions, audience engineer; invented content) plus: tones from `retest/10/enrich.mjs` (`created`, `awaiting_auth`, `scheduled`, `screening`, `in_review` level-0; `reserving`, `converting` level-1; `debiting`, `submitted`, `in_transit`, `recall_requested` level-2; `unknown`, `reversing`, `returning` warn; `stuck` bad; `completed`, `closed` good); `happy: true` on transitions 0, 3, 10, 18, 19, 22, 25, 27, 33, 39 (39 has `after`); the 7 notes of `enrich.mjs` (`on` as written); `legend`: level-0 "no money held", level-1 "funds held in ledger", level-2 "debited or with partner", warn "outcome unknown or undo running", bad "needs people", good "done", happy "happy path". Expected: valid; one `render_diagram` call; legend entries show these words (never `level 0`, `warning`, `highlighted`); every happy edge has `kind: "happy path"` and `style: "thick"` in the saved IR and no `emphasis`; no path in the SVG uses the theme highlight colour; `lifecycle-density` warns at `states` and `transitions` with the A7 hint; goldens `lifecycle.transfer.light.svg`, `lifecycle.transfer.ir.json`.

Hostile and canary: the existing lifecycle CANARY plus `notes[0].text` = `zqxnote`, `legend[0].label` = `zqxlegend`: neither appears in any finding, hint, path or id; they appear only in the SVG text (escaped) and the saved IR draw text. Hostile `text`/`label` strings (as in L4) are refused at their path by `label()` where it refuses them today, else drawn escaped.

## 5. Text fixes

- V1 `validate_diagram` with `source` absent (any `kind`): `INVALID_INPUT`, path `source`, expected `the document`, hint exactly `give the document as source (render_diagram calls the same document spec)`. A present `source` behaves as today.
- V2 The syntax guides `canvas`, `comparison-matrix`, `lifecycle`, `process`, `sequence` name `source` where they mention `validate_diagram` ("`validate_diagram` with the same `kind` and the spec as `source`"). `graph-ir` documents `legendLabels` and says `emphasis: "highlight"` is the alert colour (red in the classic style) and a main path should use `style: "thick"`. `sequence` says a legend entry draws only the fields it has. `lifecycle` documents section 4's fields.
- T1 `npm run tools:cost` stays 9,003 tokens for 18 tools; `test/styles/tool-surface.test.ts` passes unchanged.

## 6. Bounds and determinism

Matrix: largest valid spec (60 x 12, 200 pairs) unchanged in time. Process: the reach graph adds at most 120 links; checks stay under the 250 ms slice at 60 nodes and 120 flows. Lifecycle: 60 states, 240 transitions, 30 notes, 12 legend items render under the render timeout. Every new output is byte-identical across two runs and both worker orders.

## 7. Golden list

Existing: none move (assert with the existing goldens-unchanged tests). New, created only with `npm run snapshots:update -- --reason "authored kind fixes: ..."`: `comparison-matrix.access-rules.light.svg`, `lifecycle.transfer.light.svg`, `lifecycle.transfer.ir.json`.

## 8. Error and finding codes touched

`INVALID_INPUT` (new paths: `draw.legendLabels[i].key`, `notes[i].on`, `legend[i].of`, `notes`, `legend`, `source`); `process-end-reachable` (semantics P1); `lifecycle-density` (hint A7). No new finding codes.

## 9. Clarifications (2026-12-11, after the first test pass; they settle or override the sections above)

- C1 Unknown key inside a `draw.legendLabels[i]`, `notes[i]` or `legend[i]` item: the path follows the pipeline's existing convention (agent-friction section 1); tests accept `<item path>` or `<item path>.<key>`. The test reading stands.
- C2 A4 expected texts are exactly `<= 30 notes` and `<= 12 legend` (the `<= ${max} ${key}` form of the existing pre-check).
- C3 A4 pre-check order: `states`, `transitions`, `notes`, `legend`; the first over-cap array gives the one issue. A spec over cap in both `states` and `notes` gives one issue at `states`.
- C4 Each `legendLabels` item counts as one draw item toward the 20,000 cap; its label bytes count toward the 200 KB cap.
- C5 L3 "no effect" = byte-identical SVG; file names may differ (draw.md "File names": the hash covers every `draw` field).
- C6 The render file-name hash covers `legendLabels`.
- C7 V2 substrings as tested: the five guides contain "`validate_diagram` with the same `kind` and the spec as `source`"; `graph-ir` contains `legendLabels`, `emphasis: "highlight"`, /alert colou?r/, `style: "thick"`; `sequence` contains "draws only the fields it has"; `lifecycle` names `tone`, `happy`, `notes`, `legend`.
- C8 `test/lifecycle/schema.test.ts:161`: `notes` is removed from the unknown-key list (no duplicate `views`). Lines 334 and 350 stay unless they fail; if they do, use `views` there.
- C9 "No highlight colour in TRANSFER" is checked by rendering a one-edge `emphasis: "highlight"` graph in the same style, reading its stroke, and asserting no TRANSFER path has it. The test reading stands.
- C10 `validate_diagram` called with `spec` (and no `source`) returns the V1 error.
- C11 M3 without `pairs.title`: titleW is 0, panel width = L x columnW (0.5 px tolerance).
- C12 A label on a role key that is not its entry's own key (second role of a shared slot, e.g. `role:system`) has no effect: byte-identical SVG (C5).
- C13 A hostile `<script>` label: assert the SVG has no raw `<script` and, where the text shows, its escaped prefix `&lt;scr` (the legend may cut it).
- C14 Existing tests updated to these rules (contract clauses in brackets):
  - `test/process/checks.test.ts:171` "a message flow is not a path" [P1, P3]: rename to "a message in with no way on is not a path to an end"; flows become only `flow('review', 'trap', { kind: 'message' })`; expected still `['nodes[12]']`.
  - `test/helpers/process.ts` oracle (~line 551) [P1]: build a second `adjR`/`radjR` = the existing links plus one link per message flow, used only by the end-reachable oracle; `incoming` and the other rules keep message flows out.
  - `test/helpers/lifecycle.ts` HINTS `lifecycle-density` [A7]: the new hint text.
  - `test/helpers/matrix-styling.ts` `layoutProblems` (~line 458) [M1-M3]: use L = 1 + the largest row index named by any pair; expect L(L+1)/2 panel cells, header numbers 1..L, no panel cell with row >= L.
  - `test/docs-guards/*` do not read the syntax guides; no change expected. If a guide-size or context-budget pin elsewhere fails after V2, update its number with a comment naming V2 (not a golden).
- C15 The three new goldens are added to `ADDED_NAMES` in `test/styles/goldens-unchanged.test.ts` and `test/member-rows/goldens-unchanged.test.ts`.

## 10. After review (2026-12-11)

- V1 amended: the tool definition is unchanged (`source` stays required). A call without `source` is refused by the SDK
  with a message naming `source`; the structured INVALID_INPUT with the hint waits for the owner (tool surface).
- L4 amended: author-written legend labels may take the whole legend text width (still one line, ellipsis beyond);
  the picture never gets wider because of them.
