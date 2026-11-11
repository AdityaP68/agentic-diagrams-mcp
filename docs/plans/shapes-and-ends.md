# Shapes and ends (build plan)

Status: plan, not started. Branch `shapes-and-ends` (cut from `product-review` e473c5b). Scope: `phase6-design-review.md` 2.2 and section 3 row 10 (painter decision O4, shapes, line ends, `role` and `tone`, stable fills), the style-registry open point (explicit tokens replace the `shape.*` compares). Contract for tests: `docs/knowledge/spec/shapes-and-ends.md`. Size L. Estimate 185k tokens (main thread plus helpers); stop and report at 259k. Highest risk (Opus review): the shared painter and the Graphviz layout read-back.

## 1. Painter decision (O4), from the spike

Question: can ONE painter draw graphs that carry the new `draw` fields with either engine laying out only, while graphs without them keep Graphviz painting byte for byte?

What was read: `jobs.ts` (Graphviz renders DOT to SVG and paints itself; ELK goes through `layoutElk` then our `drawSvg`), `elk.ts` (`drawSvg(m, root)` already paints from a positioned tree: boxes with absolute x, y, w, h, edge sections, label boxes; it reads nothing else from ELK), `dot.ts`, `draw/frame.ts` (engine-neutral, wraps any SVG).

Throwaway script (`scratchpad/painter-spike/spike.mjs`, not in the repo): `@viz-js/viz` 3.31 `render(dot, { format: "json0" })` on a DOT with a cluster, a `diamond`, a `cylinder`, an edge label and a `taillabel` returns everything the painter needs: graph `bb`; cluster `bb` and label point; node `pos` (centre, points) with `width`/`height` (inches, exactly the fixed sizes we sent) and `shape`; per edge the B-spline control points (3n+1), the end point `e,x,y`, `lp` and `tail_lp`. Y is flipped (`y = bb.height - y`). Output is identical on two runs. Cost: a 200-node, 300-edge random cyclic graph lays out in 271 ms as `json0` against 272 ms as `svg` (layout dominates; the read-back replaces the SVG render, it does not add one), and the text is 60% of the SVG's size.

**Decision: one shared painter, gated by "shape mode".** The smallest blast radius:

1. `drawSvg` moves out of `elk.ts` into `src/render/paint/paint.ts` unchanged and reads an engine-neutral `Laid` tree (`paint/laid.ts`: boxes, groups, label boxes, routes `poly` or `bezier`, total size). `elk.ts` converts its result to `Laid` (a renaming, no arithmetic). Every ELK byte stays (parity file proves it).
2. A graph is in **shape mode** when any node `draw` has `shape`, `role` or `tone`, or any edge `draw` has `head` or `tail`. Only shape mode reaches the new geometry, so every golden that has none of these fields is unaffected by it.
3. Graphviz: graphs not in shape mode are untouched (native SVG, `fixGraphvizDash`, frame), byte for byte. Shape mode through Graphviz writes a layout-only DOT (`paint/gv-layout.ts`: native look-alike shapes for edge clipping, fixed sizes, no arrowheads, labels quoted as today), renders it as `json0`, reads numbers only into `Laid`, and paints with the shared painter. The saved source is that DOT; `engine` stays `graphviz`.

When does Graphviz get a shape-mode graph? `engine: "graphviz"`; draw graphs with no edges; and graphs over the ELK caps (200 nodes, 500 edges), i.e. the repository-size class and ER pictures of X4 that `member-rows` needs.

**Fallback: ELK-only + `stats.ignoredDraw` on Graphviz.** Graphviz paints shape-mode graphs natively and ignores `shape`, `role`, `tone`, `head`, `tail`, counting them. It applies when, at the task 7 checkpoint, either (a) the read-back is not byte-stable across two runs or under packing, or the reviewer finds a geometry defect that one more task cannot fix, or (b) task 7 passes 1.4x its estimate (49k). The main thread stops and reports; lead confirms the switch. Tasks 1 to 6 and 8 are the same in both designs (fallback size M, about 140k).

## 2. Scope

In: node `draw.shape`, `draw.role`, `draw.tone`; edge `draw.head`, `draw.tail` (enums only, additive in IR version 1); content hash; stable fills in draw mode (kind, role, tone); the tone letter; shape geometry with text fit and edge clipping; end markers; legend entries for role, tone and ends; four explicit style tokens and the removal of every `shape.*` compare; `fills.tone`; `RENDER_VERSION` 2; shape and ends sheets; Graphviz layout read-back.

Out: compartments, rows, `endLabels`, `sourceCard`/`targetCard` (milestone `member-rows`); a `kind` to shape default for analyzer renders (`dress`, later; it changes default pictures); group `draw`, zones, lanes; icons; the `board` style; `topic`, `cloud`, `bar` shapes (additive enum values later; `bar` needs the hub layout); `.excalidraw` and Mermaid output of shapes (Mermaid keeps the existing warning).

## 3. What moves and what stays

- Every golden without `draw` stays byte-identical, in both styles, both variants, both engines (`style-parity.json` non-draw entries, 256 of 264, never change).
- Moves through `npm run snapshots:update -- --reason "stable fills in draw mode"`: the five `*.readable.svg` goldens and the 8 `draw|*` parity entries (kinds get their stable slot instead of their sorted position; decided as O2 in the review). No other change in them.
- Also moves, found in review: `m11.heatmap.dark.svg` and parity entry `heatmap|-|classic|dark`. The classic dark ramp end changes so tone `level-i` text meets the contrast gate; the spec bans a GRANDFATHERED exception for tone level text. Owner point O2 (default: visual-system changes follow the review) covers it; flagged for the owner (`docs/decisions.md`).
- `RENDER_VERSION` 1 to 2: the style specs change (tokens below), and draw-mode pictures change for the same input, so every output file name changes once. The pin file gains entry `"2"` through `snapshots:update`; entry `"1"` stays.
- New goldens: shape sheet and ends sheet per style and variant through ELK (8), plus both sheets in classic light through Graphviz read-back (2).

## 4. Style tokens (StyleSpec, both built-ins)

- `node.fill: "solid" | "outline"`, `arrow: "filled" | "open"` (was the literal `filled`), `group.title: "inline" | "band"`, `tile.stroke: "page" | "outline"`; `fills.tone: { good, warn, bad }` (Fill).
- Removed: `shape.group`, `shape.edgeCorner` (rounded edges come from `radius.edgeCorner`; classic has 0, and `roundedPath` with radius 0 writes the same string as the straight path, verified by reading it). `shape.node` stays as the name of the default node shape, read through the geometry module, never compared.
- classic: `solid`, `filled`, `inline`, `page`. line: `outline`, `open`, `band`, `outline`. Values chosen so every existing byte holds.
- `SHAPE_COMPARES_ALLOWED` ends empty (7 entries today); the scan stays and fails on any new compare.

## 5. Tasks (in order; `npm run check:changed` after each; full `npm run check` before the commit)

| #   | task                                                                                                                                                                                                           | src lines | tokens | tests (spec sections)       |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------ | --------------------------- |
| 0   | test-writer: tests from the spec only, failing                                                                                                                                                                 | 0         | 25k    | all                         |
| 1   | IR: `shape`, `role`, `tone`, `head`, `tail` in `src/ir/draw.ts`; `inShapeMode`; content hash tuples (fixed order, appended only when present); `schema:export`; one line in `ir-schema.md`                     | ~60       | 10k    | IR, hash                    |
| 2   | Tokens: spec.ts, classic.ts, line.ts (generated values, no hand copying), `RENDER_VERSION` 2, pin entry, contrast rules for `fills.tone` and tone levels, `NOT_DRAWN` list                                     | ~110      | 16k    | tokens, contrast            |
| 3   | Fork removal: the 7 compares in `dot.ts`, `elk.ts`, `diagrams/common.ts`, `fs/render/common.ts` become token reads or geometry calls; `SHAPE_COMPARES_ALLOWED` to `[]`; all goldens and parity identical       | ~70       | 14k    | tokens (fork scan), goldens |
| 4   | Geometry: `src/render/draw/shapes.ts` (per shape: box from text, outline path, inner text box, clip of a route end to the outline); pure, no SVG text beyond path data                                         | ~150      | 18k    | shapes, text fit            |
| 5   | Ends: `src/render/draw/ends.ts` (marker table, ids, sorted emission, refX so the tip touches the outline); legend entries role, tone, end; tone letter                                                         | ~130      | 15k    | ends, legend, colour vision |
| 6   | Model and painter: stable fills in draw mode, role and tone fills, shape sizes; `drawSvg` to `paint/paint.ts` reading `Laid`; ELK adapter; shape, end and letter drawing gated on shape mode; parity identical | ~150      | 22k    | fills, painter, goldens     |
| 7   | Graphviz read-back: `paint/gv-layout.ts` (layout DOT, `json0` parse with number checks, y flip, packing, bezier routes, label centres), `jobs.ts` routing; **checkpoint for the fallback**                     | ~150      | 35k    | read-back, determinism      |
| 8   | Sheets and moved goldens through `snapshots:update` with reasons; `render_graph` describe line (+ about 15 tokens, `tools:cost`); `draw.md` "no shape fields" line updated; decisions lines                    | ~40       | 10k    | sheets, budget              |
| 9   | Opus review of tasks 6 and 7 (painter, clipping, read-back parsing, marker ids); each finding a regression test; fixes                                                                                         | ~60       | 20k    | findings                    |

Total about 185k (main-thread output plus helper reports: test-writer 25k, reviewer 20k). Fallback: task 7 becomes "count `ignoredDraw`" (~40 lines, 8k).

Tests to write first (test-writer, from the spec only): same kind same fill in two pictures with different kind sets (draw mode), order-based fills unchanged without `draw`; contrast per role and tone fill and tone level text; every shape holds the longest allowed label (text box inside the outline) or the cut counter rises; edge ends touch the outline; markers only when used, sorted; tone backed by its letter (and absent letter fails); legend keys for role, tone, end; fork scan empty; all non-draw goldens identical; pin entry `"2"` exists and `"1"` unchanged; hostile labels in every shape render to PNG in both engines; Graphviz read-back gives the same bytes twice, under packing, and with a cluster; IR rejects unknown shape, end, role, tone and `__proto__`; content hash differs per new field.

## 6. Files

New: `src/render/draw/{shapes,ends}.ts`, `src/render/paint/{laid,paint,gv-layout}.ts`, tests under `test/shapes/` (`ir`, `geometry`, `ends`, `fills`, `painter`, `graphviz-readback`, `sheets`), goldens `test/golden/shape-sheet.*.svg`, `ends-sheet.*.svg`. Edited: `src/ir/draw.ts`, `src/ir/draw-mode.ts`, `src/render/{index,jobs,elk,dot,model,theme}.ts`, `src/render/draw/{legend,frame,tokens}.ts`, `src/render/styles/{spec,classic,line,registry,contrast}.ts`, `src/diagrams/common.ts`, `src/fs/render/common.ts`, `test/helpers/styles.ts` (list to `[]`), `schema/graph-ir.schema.json` (generated), `docs/knowledge/ir-schema.md` (one line, 475 bytes left), `docs/knowledge/spec/{draw,style-registry}.md`. Not touched: analyzers, `src/graph/*` (draw travels with its object already), lockfile, no new dependency.

## 7. Risks

1. **Read-back coupling.** We now parse Graphviz `json0`; a viz bump can change field names. Numbers only, every field checked (finite, in range), any surprise is a job error (`INTERNAL`), never a half picture; pinned version; the read-back golden fails loudly on a bump.
2. **Bezier ends and clipping.** Graphviz clips at its own shape; person, queue, document and note are laid out as boxes there, so their line ends touch the bounding box, not the drawn outline (stated in the spec, gap at most 25% of the shorter side). ELK routes end at the bounding box: the painter moves the last point inward along the last segment to the outline.
3. **Kind collisions.** Stable fills have 6 hue slots; two kinds in one picture can share one. Mitigation in the spec: fixed slots for every kind our analyzers emit, chosen so no analyzer's kind set shares a slot; other kinds hash. Legend still names each kind.
4. **Picture sizes grow.** A diamond holding a 3-line label is about twice the text box; ELK caps are by count, not area, so time is unchanged; PNG previews shrink to fit.
5. **Golden churn.** Only the readable goldens and draw parity entries move; any other moved byte stops the task.
6. **Token-flip test** must see every new token move bytes in some picture (sheets cover them) or list it as not drawn.
7. **Edge labels and cluster titles on the Graphviz path** may overlap: Graphviz places each label alone and the painter draws the title in its own corner; accepted, no change.

## 8. Owner points (defaults let the work proceed)

- O4 painter: **shared painter for shape mode, Graphviz read-back**; fallback ELK-only with `ignoredDraw` at the task 7 checkpoint.
- Analyzer renders in draw mode move to stable fills (five readable goldens change): **yes** (follows O2).
- `RENDER_VERSION` 2, so every output file name changes once: **yes** (needed: draw pictures change for the same input).
- Shape list of 13 (no `topic`, `cloud`, `bar` yet): **yes**.
- Tone letters `+` good, `!` warn, `x` bad, digits for levels; line style tones are page fill plus letter: **yes** (taste; Fable eye check on the sheets).
- `role` keeps the closed list without `accent` (emphasis covers it): **yes**.
