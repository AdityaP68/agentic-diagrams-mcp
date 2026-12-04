# Authoring canvas (build plan)

Status: done. 30a canvas-core (2026-12-03, tag `canvas-core`); 30b canvas-routing (2026-12-04, tag `canvas-routing`; spec section 11, follow-ups in section 10 below). Planned 2026-12-03, queue item 30. Branch `authoring-canvas`, cut after `lifecycle-kind` is committed (it brings `src/checks/engine.ts` and the lowered-kind registration this plan reuses). Contract for tests: `docs/knowledge/spec/authoring-canvas.md`. Sources: `work/excalidraw-trial/COMPARISON.md` gaps 1 and 2, `BRIEF.md` (briefs 04 and 10), `authored-diagrams.md` B5 and C4, C8, `phase6-design-review.md` X5. Quality bar (owner, 2026-12-02): Excalidraw's picture quality (lanes, time columns, colour by meaning, a real legend, side notes, routed arrows), not its file format. Queue estimate 250k: split in two sub-items below (about 145k + 110k), stop and report at 1.4x of each.

Acceptance (row 30, split across 30a and 30b): briefs 04 (dispute swimlanes) and 10 (transfer states) drawn with lanes, colour and a legend in one `render_diagram` call each; every live check code with positive and negative fixtures; byte-identical output; hostile-label tests; patch by id equal to a full send; tool definitions at most 9,400 tokens.

## 1. What was verified in the code (2026-12-03, branch `lifecycle-kind`, uncommitted)

- `render_diagram` (`src/tools/m6.ts`): `kind` enum and description both list `KIND_IDS`; `spec` is `z.unknown()`; kit kinds go through `renderCustom` (worker, timeout), saving `<stem>-<hash>.{svg,png,json}` with source `{ diagram, spec }`; lifecycle branches to `renderLifecycle`.
- `Sandbox.readOutFile(name, maxBytes)` reads back a file this server wrote (plain name or `<day>/<name>`, O_NOFOLLOW, regular files, size cap): the patch base can be read without new file access code.
- `measureText(text, size, mono)` (`src/render/font.ts`) sums glyph advances from the bundled font (no kerning): deterministic. `contrastRatio` (`src/render/styles/contrast.ts`) exists. Classic page colours: light `#ffffff`, dark `#0f172a`.
- `src/checks/engine.ts`: `runChecks`, `summarize`, `comparePaths`; the emit cap is hard-wired to `input.states.length + input.transitions.length` (needs a small generalisation, K11).
- Shapes and ends painters exist (`src/render/draw/shapes.ts` `outlinePath`, `ends.ts`); the legend builder (`legend.ts`) derives entries from a model and is not reused (canvas legends are authored).

## 2. Decisions (owner may reverse the ones marked [owner]; section 9)

- K1 [owner] **`process-kind` (row 27) is absorbed for layout and look.** Lanes, time columns, decision diamonds, outcome colours and routed flow are the canvas. Row 27 is re-scoped to a thin semantic layer (`process` spec with BPMN node types and checks C4, lowered to a canvas spec), about 50k instead of 130k, kept in its queue slot after `matrix-styling`; drop it if the retest (35) shows the canvas is enough. No separate lane layout code is ever written.
- K2 [owner] **Placement by name on a grid, not by pixel.** The agent declares `rows` (lanes when labelled) and `columns` (time columns when labelled) and puts each box in a cell (`row`, `col`, optional spans). The server measures text, sizes rows and columns, and routes arrows. Overlap becomes a spec fact (two boxes in one cell), positions are deterministic and patches stay local. Cost: no arbitrary offsets; both Excalidraw reference pictures (04, 10) are grid-aligned, so nothing in the bar needs them.
- K3 **A kit kind, not lowered to the IR.** The Graph IR has no positions and ELK would not keep the placement. Layout, routing and painting run in the worker (`KindDef.render`), using the shared shape and end painters; the saved source is the canvas spec (the patch base). `render_graph` and `export_mermaid` do not take it (stated in the syntax note).
- K4 [owner] **Patching is stateless and lives inside `spec`.** `spec: { base: "<saved source file name>", ops: [...] }` (set, add, delete, move by id). The server reads the base through `readOutFile`, revalidates it as untrusted, applies the ops, validates the result as a fresh spec and renders it. The result bytes and file names equal a full send of the merged spec. No server memory, no new tool input: 0 definition tokens. `validate_diagram` takes full specs only.
- K5 **One id namespace** across rows, columns, boxes, edges, zones and legend entries, so ops need no collection name except `add`.
- K6 [owner] **Colour.** Eight named colours (`blue yellow green red orange purple teal grey`) with light and dark variants that pass the contrast gate by construction, plus `#rrggbb` for box fills and edge colours (same value in both themes). Box text on a hex fill is black or white, whichever contrasts more (never below 4.58:1), so only coloured edge labels and lines can be unreadable. Contrast is checked against the page of the theme rendered; `validate_diagram` checks the light theme. Row and zone tints take named colours only.
- K7 **The legend is authored.** No generated legend for this kind; `canvas-legend-missing`, `canvas-colour-unexplained` and `canvas-legend-unused` keep it honest (no colour-only meaning).
- K8 **Routing on the gutter lattice.** Arrows run in the gutters between cells (shortest path on a lattice of at most 25 x 25 junctions, fixed tie-breaks), so an auto-routed arrow never crosses a box. Two boxes in one row or column with only empty cells between them get one straight segment. `route: "straight"` is the agent's opt-in diagonal; `canvas-arrow-through-box` can fire only there. 30a routes with one track per gutter; 30b separates parallel tracks, spreads ports, adds crossing-aware costs and places labels.
- K9 **Draw despite check errors** (as lifecycle L5). Spec-phase codes run in both tools; layout-phase codes run in `render_diagram` only. `valid` is `counts.error === 0` over spec-phase codes.
- K10 **Count caps are the cut, the deadline is a backstop** (X5). Every cap is a count in the spec section 7; the layout slice is `min(2,000 ms, remaining)`; expiry is a `TIMEOUT` error with no picture, never a different picture.
- K11 **Engine change:** `RunOptions.cap?: number` (default unchanged: states plus transitions). Canvas passes `2 x boxes + edges + rows + columns + zones + legend` (spec C11). Lifecycle tests must stay green untouched.
- K12 Current default style and font (DejaVu Sans); the board look is separate work (owner preference: Excalidraw clarity without the hand font).

## 3. Scope

In (30a): `src/diagrams/canvas.ts` (schema, raw pre-check, palette), `canvas-patch.ts` (ops), `canvas-checks.ts` (rules); `src/render/canvas/{layout,route,paint}.ts`; `src/tools/canvas-render.ts` (base read, patch, checks, result); `KIND_IDS` entry and the `render_diagram` / `validate_diagram` branches; engine `cap` option; catalog row `canvas` (category `flow`), `SUPPORT` entry, syntax note `docs/knowledge/syntax/canvas.md` (at most 1,500 tokens, one valid example plus one patch example); one line per decision in `docs/decisions.md`.
In (30b): track assignment, port spreading, crossing-aware costs, label placement, `canvas-label-overlap`; brief specs `dispute()` (04) and `transferStates()` (10) in `test/helpers/canvas.ts` (spec D10); their goldens; adversarial benchmark.
Out: Excalidraw or any file-format import/export; pixel coordinates; free text notes outside boxes (a note is a box with `shape: "note"`); audience views; a new tool or tool input; `render_graph` on canvas sources; the `process` semantic layer (row 27).

## 4. Sub-items, tasks and estimates (`npm run check:changed` after each; full `npm run check` once before each commit)

### 30a `canvas-core` (about 145k)

| #   | task                                                                                                                                                                                        | src lines | tokens | model                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------ | -------------------------- |
| 0   | test-writer: tests from the spec only, failing first (sections 1-2, 4-8 rows marked 30a: schema, patch, spec-phase and render codes except label-overlap, CANARY, engine seam, determinism) | 0         | 28k    | Sonnet helper (one writer) |
| 1   | `canvas.ts`: schema, raw pre-check, palette table with its contrast unit test; `KIND_IDS`; `validateCustomDiagram` branch                                                                   | ~150      | 16k    | Sonnet                     |
| 2   | `canvas-patch.ts` + `canvas-render.ts`: base name rule, `readOutFile`, revalidation, ops, result shape, `patch` field                                                                       | ~170      | 20k    | Sonnet                     |
| 3   | `layout.ts` (measure, wrap, size rows/columns, cell rects), `route.ts` (lattice, straight rule, one track), `paint.ts` (bands, headers, zones, boxes, edges, legend, title)                 | ~380      | 34k    | Sonnet                     |
| 4   | `canvas-checks.ts` and layout findings through the engine (`cap`); `validate_diagram` stats and `valid`                                                                                     | ~140      | 14k    | Sonnet                     |
| 5   | Catalog row, `SUPPORT`, syntax note, decisions lines, goldens `canvas.base.{light,dark}.svg` via `snapshots:update`, `tools:cost` measured                                                  | ~50       | 10k    | Sonnet                     |
| 6   | Opus review: base file read and revalidation, ops, check result path (canaries), hex colour path into SVG; each finding a regression test; fixes                                            | ~40       | 20k    | Opus `reviewer` + Sonnet   |
| 7   | Full check, commit `Canvas: ...`, tag `canvas-core`, `STATE.md`                                                                                                                             | 0         | 3k     | Sonnet                     |

Checkpoint after task 3: at 110k or more, stop and report.

### 30b `canvas-routing` (about 110k; depends on 30a)

| #   | task                                                                                                                                                                                                             | src lines | tokens | model                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------ | ------------------------- |
| 0   | test-writer: spec rows marked 30b (routing invariants R5-R8, label-overlap, track separation), failing first                                                                                                     | 0         | 16k    | Sonnet helper             |
| 1   | Benchmark first: adversarial spec (section 7) timed with the 30a router; then tracks per gutter segment, port spreading with `canvas-port-crowded`, crossing-aware cost (spec D2, D7); caps confirmed by numbers | ~220      | 30k    | Sonnet                    |
| 2   | Label placement (candidates along the route, spatial index), `canvas-label-overlap`; `canvas-route-fallback` and the `maxVisits` seam option (spec F7)                                                           | ~120      | 16k    | Sonnet                    |
| 3   | Brief specs 04 and 10 (in `test/helpers/canvas.ts`) tuned from `BRIEF.md` and the Excalidraw pictures (content only, invented data); goldens; lead eye check against `out-clean/`                                | 0         | 20k    | Sonnet helper + Opus lead |
| 4   | Opus review of routing and placement determinism and bounds; findings as regression tests; fixes                                                                                                                 | ~40       | 20k    | Opus `reviewer` + Sonnet  |
| 5   | Full check, commit, tag `canvas-routing`, `STATE.md`                                                                                                                                                             | 0         | 3k     | Sonnet                    |

Order: 30a, 30b, then `sequence-frames` (31) as queued. 30b's label placement and crossing counter are pure modules that `routing-and-labels` (34) may reuse for ELK edges; decide in 34's plan.

## 5. Goldens

- Moves: none from 30a (no existing renderer is touched; the engine `cap` option keeps lifecycle bytes). Any moved existing golden stops the task.
- New in 30a: `test/golden/canvas.base.light.svg`, `canvas.base.dark.svg` (BASE fixture).
- 30b: `canvas.base.*` move through `snapshots:update -- --reason "canvas routing: tracks, ports, labels"`; new `canvas.dispute.light.svg`, `canvas.dispute.dark.svg`, `canvas.transfer-states.light.svg`.
- Tests that may need expectation edits: catalog counts and listings, loops over `KIND_IDS`, the trial `areas.json` (new `src/render/canvas/` paths), guard-test allow-lists that name new goldens.

## 6. Tool-cost delta (cap 9,400; about 8,994 after lifecycle)

`canvas` enters `KIND_IDS`: about 9 characters in the enum and 8 in the description, about **+5 tokens**. Patching, colours, legend and all check codes cost 0 (inside `spec: z.unknown()`, documented in the syntax note read through `diagram_catalog`). Budget per item: 30 at most 10 tokens (stop if the measured delta exceeds 15); 31, 33, 34 0 each (new fields in existing kind specs and the IR `draw` block, documented in syntax notes); 32 0 (catalog result text, not definitions: `diagram_catalog`'s description must not grow); 35 0. Expected after 35: about 9,000, leaving about 400 for later work. Nothing needs freeing now.

## 7. Risks (highest first)

1. **Text measurement and routing determinism.** Widths come from `measureText` (bundled font, code-point iteration, no kerning) and are rounded up to whole pixels before any comparison; all geometry is integer. Lattice search uses integer costs and fixed tie-breaks (cost, then junction index, then direction order N E S W); tracks are assigned in (gutter segment, edge index) order. Tests: same bytes twice, in two processes, with keys reordered, and patch equals full send.
2. **Spec text leaking** into `checks`, `warnings`, `stats` or the `patch` summary. Items carry codes, fixed hints and index paths only; the CANARY spec runs through both tools, full and patch forms, both themes.
3. **The base file is untrusted.** It sits in the output directory and can be edited. Name rule before any read, `readOutFile` (no symlinks, size cap 512 KB), JSON parse in a try, `diagram` must be `canvas`, then the raw guard and schema as for a fresh spec.
4. **Picture quality below the bar.** The grid keeps placement tidy, but routing quality decides 04 and 10. The lead eye-checks both briefs against `out-clean/` before the 30b commit; the retest (35) is the real judge.
5. **Hex colours in SVG attributes.** Only `^#[0-9a-f]{6}$` (lowercased before use) reaches `fill`/`stroke`; named colours map through a fixed table.
6. **Scope and size.** 30a is a full new kind; the 110k checkpoint stops it early.

## 8. Not verified

`KindDef.render` stats can carry a findings array back from the worker (check in task 3; else the tool recomputes layout findings in the main thread from the same pure `layoutCanvas`). PNG pixel caps at the largest grid (24 x 24 columns of 280 px) under the existing PNG limits: benchmark in 30b task 1.

## 9. Owner points (defaults let the work proceed)

- OK1 Absorb `process-kind` layout; re-scope row 27 to a 50k semantic layer (K1): **yes**.
- OK2 Grid placement by name, no pixel coordinates (K2): **yes**.
- OK3 Stateless patch through `spec.base` and `spec.ops`, no server memory (K4): **yes**.
- OK4 Hex colours allowed for box fills and edge colours, theme-fixed (K6): **yes**. Alternative: named colours only (then `canvas-contrast` and `canvas-line-contrast` can never fire and are dropped).
- OK5 Canvas sources are not re-renderable by `render_graph` (K3): **yes**.

## 10. Picture follow-ups for `routing-and-labels` (34), from the 30b picture check

- Arrows run on top of lane and column lines (tracks sit at the gutter midpoint, where the lane line is drawn).
- Long parallel dashed tracks 6 px apart are hard to follow in the top gutter of the transfer-states brief.
- A red dashed arrow and a grey arrow share one diamond stub, so its colour is mixed.
- The transfer-states picture is very wide (about 5.8:1); the box placement in the test helper could be more compact.
- "confirmed hit" and "analyst rejects" sit about 2 px above a box border; which dashed track each belongs to is hard to tell.
