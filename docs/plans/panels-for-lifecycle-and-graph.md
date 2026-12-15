# Panels for lifecycle and graph (build plan)

Status: done 2026-12-15 (tag `panels-for-lifecycle-and-graph`; planned 2026-12-12 by the lead), branch `panels-for-lifecycle-and-graph` from tag `process-band-polish`. Queue row 51,
estimate 110k, stop and report at 154k. Contract: `docs/knowledge/spec/panels-for-lifecycle-and-graph.md`.
Sources: `work/excalidraw-trial/COMPARISON-3.md` (10 and 08 end with a numbered list, 14 draws its approval chain as a
table; ranked item 2), `docs/knowledge/spec/side-panels.md` (panels for lifecycle and the Graph IR were parked there).
Not in scope: row 52 (lifecycle final shape, transition colour, jumps, density acknowledge), row 53 (dress dashes),
the parked `render_graph` `draw` argument (owner item, `docs/loop/parked/retest-3-owner-items.md`).

Acceptance: (1) `flow` panel kind in every panel host; (2) Graph IR `draw.panels` drawn by both engines beside the
framed picture; (3) lifecycle `panels` carried into the lowered IR, saved IR redraws to the same bytes; (4) no existing
golden moves, three added; (5) tools:cost 9,003, tool definitions byte-identical, `ir-schema.md` and other always-loaded
docs unchanged, no new dependency; (6) Opus review of the IR path done, findings are tests; (7) the lead looked at the
three new PNGs.

## 1. Verified in the code (2026-12-12, HEAD c4404b3, read-only)

- Panel schema `src/diagrams/panels.ts` (`PanelsSchema`, `panelsRawIssue`, `parsePanels`, keyed union for hints); painter
  `src/render/draw/panels.ts` `attachPanels(hostSvg, panels, theme)` nests any finished SVG; its `sizeOf` reads a plain
  number only (a raw Graphviz root in `pt` would throw: spec G5 / T10).
- Kit hosts attach in `src/diagrams/index.ts` `drawDiagram` (`PANEL_HOSTS` = sequence, comparison-matrix, process);
  process attaches in the canvas worker `src/render/custom/canvas.ts`.
- Graph pipeline: `src/render/jobs.ts` frames in three places (`finishDraw`, `graphvizShaped`, `elk`) via
  `frameSvg` (`src/render/draw/frame.ts`, reads `pt|px`); the worker gets the whole parsed graph. File names:
  `contentHash` in `src/render/index.ts` appends draw parts explicitly (panels must be added there).
- `GraphDrawSchema` in `src/ir/draw.ts` (strict; `dress` counts no item/byte); raw `assertDrawBudget` is called from
  `parseGraph` (`src/tools/context.ts`) and `loadGraph` (`src/graph/io.ts`); JSON Schema export from `GraphBase`.
- `render_graph` (`src/tools/render-graph.ts`): `graph` is `z.unknown()`, description already lists draw fields; adding
  `draw.panels` needs no definition change. Stats come straight from `renderGraph`.
- Lifecycle: `LifecycleSchema` in `src/diagrams/lifecycle.ts` (strict, has `notes`, `legend`, `layout`), lowering
  `src/diagrams/lifecycle-lower.ts` builds `draw` (title, takeaway, notes, legendLabels), render
  `src/tools/lifecycle-render.ts` builds stats itself (so `stats.panels` = spec panel count, no plumbing).
- Guides are `docs/knowledge/syntax/*.md` read by `diagram_catalog` (tool results, not definitions; 64 KB cap).

## 2. Decisions ([owner] = reversible, conservative default taken, not asked)

- D1 **One mechanism.** The Graph IR gets `draw.panels`; lifecycle only copies its `panels` into the lowered IR, so
  lifecycle and `render_graph` share the drawing and the saved IR redraws identically. No tool argument (the parked
  `render_graph` `draw` input stays parked); 08 still needs the IR edited for panels, as for `draw` today.
- D2 **Same panel schema everywhere, panel text rejected not cleaned** (unlike other draw text). [owner]
- D3 **Panels attach after the frame**, beside title + picture + legend + notes, in the worker.
- D4 **Panels have their own caps** and count nothing toward draw items/bytes; a raw pre-check bounds the arrays before
  zod (graph files can be big).
- D5 **`flow` is vertical only**, 2..8 steps, optional note and colour per step, optional numbers. No branches, no arrow
  labels. [owner: horizontal chain for bottom bands parked]
- D6 **Result fields**: lifecycle gets `stats.panels` (as the other render_diagram hosts); `render_graph` gets none
  (draw.md says no new stats). [owner]
- D7 **No `text-cut` for lifecycle or the IR** in validate (lifecycle checks list unchanged). [owner: add later]
- D8 Lifecycle `draw.notes` stays; the guides say rules go in a notes panel.

## 3. Tasks (output tokens incl. helper reports)

| #   | task                                                                                                                                                                      | est  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| T0  | plan + contract (this lead run)                                                                                                                                           | 10k  |
| T1  | test-writer (one black-box writer) from the contract: T1-T28, three fixtures, guard-list additions                                                                        | 22k  |
| T2  | `flow` kind: schema, raw guard `steps`, painter (`layOne`, arrows), `panelTextCuts`; kind message                                                                         | 18k  |
| T3  | IR: `draw.panels` in `GraphDrawSchema` (cycle check, D2), raw pre-check, `contentHash`, worker attach after `frameSvg` in the three paths with `pt` sizing, schema export | 16k  |
| T4  | lifecycle: schema key, `PANEL_HOSTS`, lowering copy, `stats.panels`                                                                                                       | 7k   |
| T5  | guides (graph-ir, lifecycle, flow line in three host notes) and spec pointers (draw.md, side-panels.md, lifecycle.md)                                                     | 5k   |
| T6  | three goldens via `snapshots:update` (quiet machine), eye check of the three PNGs by the lead                                                                             | 8k   |
| T7  | independent Opus review of T3 (raw guard, hash, worker re-parse, Graphviz sizing, transform keep); findings as regression tests                                           | 12k  |
| T8  | fixes, full `npm run check` + `test:full` (schema:check), commit `Panels for lifecycle and graph: ...`, tag, STATE, decisions                                             | 7k   |
| T9  | buffer (import cycle move, Graphviz `pt` host)                                                                                                                            | 5k   |
|     | total                                                                                                                                                                     | 110k |

## 4. Risks

- Import layering: `src/ir/draw.ts` importing the panel schema from `src/diagrams` may cycle or pull render code into
  the IR; fallback is a pure `src/ir/panels.ts` (spec section 7), about 3k more.
- Graphviz without a frame gives a `pt` root; `attachPanels` must read units as the frame does or it throws (T10).
- `draw.panels` alone switches a plain graph into draw mode (ELK under `auto`, draw-mode label cleaning): documented in
  the guide; it is what any `draw` key does today.
- Adding `flow` changes the E3 message and the five-kind helper list; tests asserting the exact old text need edits.
- Schema export changes `schema/graph-ir.schema.json` (not a golden; `schema:check` in `test:full`).
- Fixtures copy invented data already used by goldens; no real organisation.

## 5. Owner defaults (reversible; parked in `docs/loop/parked/panels-for-lifecycle-and-graph-decisions.md` at commit)

1. Panel text in the IR is rejected when hostile, not cleaned (D2).
2. `flow` vertical only, no branches or arrow labels (D5).
3. `stats.panels` for lifecycle only; `render_graph` result unchanged (D6).
4. No `text-cut` validate warning for lifecycle or the IR (D7).
5. Lifecycle `notes` kept as the bottom list; guides steer rules into a notes panel (D8).
6. `render_graph` still has no `draw` argument for `graphFile` (parked owner item; tool-surface change).
