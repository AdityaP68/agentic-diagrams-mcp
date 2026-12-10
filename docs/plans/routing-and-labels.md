# Routing and labels (build plan)

Status: done 2026-12-11 (tag routing-and-labels). Planned 2026-12-04, re-checked 2026-12-10 against the committed process kind (branch `routing-and-labels` from tag `process-kind`, commit 6b331ef), queue item 34. Contract for tests: `docs/knowledge/spec/routing-and-labels.md`. Sources: `work/excalidraw-trial/COMPARISON.md` gap 4 (08 "long foreign-key lines around boxes, edge labels float away, tiny crow's-foot ends"; 10 "spaghetti routing, labels cut at about 55 characters"), `docs/plans/authoring-canvas.md` section 10 (five canvas picture follow-ups), owner remark 2026-12-04 (the canvas transfer-states golden, 2854 x 489, cannot be read without zooming), `docs/loop/parked/process-routing-defects.md` (PURCHASE picture check 2026-12-10). Queue estimate 100k; planned at 98k for the original scope plus 17k for the process rules = 115k; checkpoint after task 3 at 80k; stop and report at 140k (1.4 x the queue's 100k; OP7).

Acceptance (row 34): the ledger model (08) and the transfer states (10) with fewer crossings and every label attached to its edge; goldens moved only through `snapshots:update`. Added by this plan: the transfer-states picture at most 2,000 px wide and at most 3:1 (owner remark); the PURCHASE process picture with no flow on or outside a lane border, no side-by-side flows under 8 px apart and label boxes clear of other lines (parked defects 1-3).

## 1. Verified in the code and pictures (2026-12-04 at b601254; process facts 2026-12-10 at 6b331ef)

- **Two paths, three pictures.** 08 in the trial was `render_graph` on ELK (saved source `diagram-out/2026-12-02/quillon-ledger-data-model-v3-graph-7e8be4453dfc.json` is an ELK graph; PNG byte-equal to `ours/08.png`). 10 in the trial was `render_graph` on Graphviz (saved `.dot`, `transfer-state-machine-3-...png` byte-equal to `ours/10.png`, 1779 px wide, curved splines). The transfer-states golden `test/golden/canvas.transfer-states.light.svg` is a third picture, the canvas kind, from `transferStates()` in `test/helpers/canvas.ts`.
- **Why the canvas picture is wide:** the helper puts the main path (9 boxes) in one lane over 10 columns (3 rows x 10 columns, about 285 px per column with its gutter). Width comes from the spec's placement, not from routing. Spec `authoring-canvas.md` D11 already allows the helper's box placement to change (content and box count unchanged).
- **Edge label cut (both engines):** `src/render/model.ts` line 222, `layoutLabel(e.label, { maxWidth: 160, maxLines: 2 })` for every graph edge: about 55 characters. Canvas edge labels: 3 lines at 160 px (`EDGE_LINES`, `layout.ts`).
- **ELK labels:** `src/render/elk.ts` passes label sizes to ELK and paints ELK's label positions as given (`toLaid`, line 214); no check that a label sits by its own route. Options: layered, `INCLUDE_CHILDREN`, orthogonal, thoroughness 7.
- **Crow's feet:** `src/render/draw/ends.ts` `SCALE = 0.7` for every end: crow markers are `markerWidth 8.4 markerHeight 7`. Used by draw-mode graphs (`src/graph/dress-members.ts`, code-derived schema ER too) and canvas. Goldens with crow markers: `member-rows-sheet.*` (5), `ends-sheet.*` (5), `schema.shop.rows.svg`.
- **Canvas follow-ups:** tracks sit at the gutter midpoint where lane lines are drawn (D5); `TRACK_GAP = 6` (`tracks.ts`); label tolerance to boxes is 1 px (D4) and a label may sit on another edge's line (D4 allows it), so "confirmed hit" and "analyst rejects" are ambiguous. Reusable pure parts: `placeLabels`, `rectRouteDistance`, `meets` (`canvas/labels.ts`), `countCrossings` (`canvas/route.ts`).
- **Process lowers onto the canvas** (`src/diagrams/process-lower.ts`): `lowerProcess(spec).canvas` is a canvas spec (lane = labelled row, column = step on the longest path, chosen by `placeProcess`), drawn by the same router, track and label code. Every router change here moves `process.purchase.{light,dark}.svg`. PURCHASE placement is computed, not authored: unlike `transferStates()`, there is no placement escape hatch, the router must meet the rules on it as is.
- **PURCHASE defects** (parked file): flows at y=103 above bands starting at y=106 and at y=501 on the bottom border (the lattice uses the outer gutters, which lie outside the painted bands `[ys[i], ys[i+1]]`); a flow 3 px under an inner band edge; two pairs of flows 6 px apart (`TRACK_GAP = 6`); a label box touching another dashed line (D4 allowed it). Band rects are in `Built` (`ys`, `bandLeft`), not in the `layoutCanvas` seam: tests need a `bands` field (spec section 2).
- **Golden guards:** `test/styles/goldens-unchanged.test.ts` (base e473c5b) and `test/member-rows/goldens-unchanged.test.ts` (base 0dd744f) see every golden this plan may move as an addition after their base, so they need no edit. This item adds its own guard against 6b331ef with a named `MOVED` list (spec section 6).

## 2. Decisions (owner may reverse the ones marked [owner]; section 8)

- R1 **Readability of 10 is a placement fix plus gutter economy, not new layout code.** Re-place `transferStates()` (same boxes, edges, labels, colours, legend; rows, columns and cells free) to at most 2,000 px wide and 3:1. Row 34's routing items alone would not fix the width.
- R2 [owner] **10 is accepted on the canvas picture**, the path the retest (35) steers agents to. The Graphviz state-machine picture only gets the shared label-length fix (R4). Alternative: Graphviz spline crossings and label attachment (about +40k).
- R3 **Labels are attached by rule, both paths:** within 12 px of their own route, 3 px or more from every other route (R10), nearer to their own route than to any other, at least 4 px from every box. Canvas: this replaces D4's "meeting another edge's line is allowed".
- R4 [owner] **Longer edge labels in draw mode only:** 4 lines at 160 px (same width, so labels that fit in 2 lines keep their bytes). Plain graphs (analyzers, no `draw`) keep 2 lines.
- R5 [owner] **ELK label re-attach in draw mode only, as a pass after layout:** a label that already meets R3 keeps ELK's position (bytes unchanged); a detached one moves to the first free candidate along its own route (reuse `placeLabels`). Plain graphs unchanged.
- R6 [owner] **ELK crossings in draw mode:** benchmark at most four fixed option sets on LEDGER, `member-rows-sheet`, `shape-sheet`; adopt one only if LEDGER crossings drop and no other sheet rises. If none does, stop and report (the acceptance then needs the owner).
- R7 [owner] **Crow's-foot ends at scale 1.2** (other ends unchanged). Moves code-derived schema ER output (`schema.shop.rows.svg`).
- R8 **Canvas tracks:** parallel flows 8 px apart wherever they run side by side for more than 12 px, not only within one gutter (gutters `max(24, 8 x (tracks + 1))`); port stubs stay at D2's 6 px.
- R9 **Lane-border keep-out:** when bands are drawn, auto routes stay at least 4 px inside the band area (no flow on or outside the outer lane border; the outer gutters move inside the bands or are not used) and at least 4 px off every inner band edge. Without bands, routing is as today.
- R10 **Label keep-clear:** a label box is at least 3 px from every other edge's line (part of R3).
- R11 Process defects 4 (boundary label far from its event), 5 (timer and error events look alike) and 6 (no golden with a takeaway) are not routing rules: out, back to the process item (OP8).

## 3. Scope

In: `src/render/canvas/{route,tracks,labels,layout}.ts` (R3, R8-R10; `bands` seam field); `src/render/model.ts` (R4); `src/render/elk.ts` plus a pure seam `src/render/geometry.ts` (R5, R6); `src/render/draw/ends.ts` (R7); `transferStates()` re-placement; LEDGER fixture `test/fixtures/routing/ledger.json` (brief 08, invented data, 14 tables, foreign keys as crow ends, 4 groups); benchmark notes `docs/knowledge/engine-notes/routing-and-labels.md`; one line per decision in `docs/decisions.md`; canvas syntax note line for R3 if `canvas-label-overlap` wording changes; guard test `test/routing-and-labels/goldens-moved.test.ts`.
Out: placement advice and a very-wide-picture warning (owner points OP1, OP2, default no); Graphviz routing (R2); mixed colour on a shared one-port stub (follow-up, D1 stands); automatic reflow of an agent's wide canvas spec; new tool inputs or result keys; `src/diagrams/process*` (lowering and placement unchanged), `test/fixtures/process/purchase.json`, `src/tools/m6.ts`, `src/authoring/validate.ts`; process defects 4-6 (R11).

## 4. Tasks (`npm run check:changed` after each; full `npm run check` once before the commit, quiet machine)

| #   | task                                                                                                                                                                                            | src lines | tokens | model                    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------ | ------------------------ |
| 0   | test-writer: tests from the spec only, failing first (A1-A7 incl. PURCHASE regressions, B1-B6, golden guard, determinism, bounds); `BEFORE` numbers as constants for task 1                     | 0         | 19k    | Sonnet helper            |
| 1   | Benchmark before (section 6) on today's code; LEDGER fixture; fill spec section 5 numbers; no src change                                                                                        | 0         | 9k     | Sonnet                   |
| 2   | Canvas: `bands` seam, lane keep-out inner and outer (R9), 8 px side-by-side gap (R8), R3/R10 label rule; re-place `transferStates()`; zero findings on BASE, dispute, transfer-states, PURCHASE | ~140      | 34k    | Sonnet                   |
| 3   | Graph path: `geometry.ts` seam, draw-mode label lines (R4), ELK re-attach pass (R5), option-set trial (R6), crow scale (R7)                                                                     | ~140      | 20k    | Sonnet                   |
| 4   | Benchmark after; goldens via `snapshots:update -- --reason "routing and labels: ..."`; lead eye check of 08, 10 (width) and PURCHASE against the parked defect list                             | 0         | 10k    | Sonnet + Opus `lead`     |
| 5   | Opus review: determinism of the re-attach and track passes, bounds, plain-mode byte identity, no label text in stats; each finding a regression test; fixes                                     | ~30       | 18k    | Opus `reviewer` + Sonnet |
| 6   | Full check, commit `Routing and labels: ...`, tag `routing-and-labels`, `STATE.md`                                                                                                              | 0         | 5k     | Sonnet                   |

Total about 115k (98k original scope + 17k process rules: tests 3k, canvas 12k, eye check 2k). Checkpoint after task 3: at 80k or more, stop and report. Stop at 140k.

## 5. Goldens and tests that may change

- May move (each listed in the commit): canvas `canvas.base.{light,dark}`, `canvas.dispute.{light,dark}`, `canvas.transfer-states.light`, process `process.purchase.{light,dark}`; crow ends `member-rows-sheet.*` (5), `ends-sheet.*` (5), `schema.shop.rows.svg` (default code-derived ER output: OP3); draw-mode ELK only if a label was detached or R6 adopts options: `member-rows-sheet.elk.*`, `shape-sheet.elk.*`, `ends-sheet.elk.*`, `line-style.graph.elk.*`, `lifecycle.order.*`; draw-mode labels over 2 lines (none known today); `style-parity.json`, `style-spec-hashes.json` if their inputs move.
- Byte-identical: every other golden, in particular every plain-mode graph (`flat.*`, `modules.*`, `imports.*`, `calls.*`, `m4.*`, `m7b.*`, `types.*`), all kit kinds, sequence, matrix, charts. A move outside the list stops the task.
- Guard: new `test/routing-and-labels/goldens-moved.test.ts`, base 6b331ef, `MOVED` = exactly the names above, no patterns, no additions. Existing guards (styles, member-rows) unchanged: these goldens postdate their bases.
- Pins outside `test/golden/`: the `analyze_schema` `svgSha256` in `test/readable/other-tools-unchanged.test.ts` moves with crow's feet (spec C18); the four content-pinned readable goldens in `test/member-rows/goldens-unchanged.test.ts` must not move (spec C17).
- Expectation edits: canvas tests that pin gutter widths from D2/D15 or `canvas.base` size (D22); 30b label tests that allow a label on another edge's line (D4); the 30b R5 tests ("6 px apart") stay valid as minimums; process tests that pin PURCHASE `stats.width`/`height`/`crossings` exact values, if any. List each in the commit.

## 6. Benchmark (before in task 1, after in task 4; table in `engine-notes/routing-and-labels.md`)

Per fixture (`transferStates()` before and after re-placement, `dispute()`, BASE, PURCHASE (lowered), the canvas section 8 adversarial spec, LEDGER, `member-rows-sheet`, `shape-sheet`, the largest ELK draw graph at 200 nodes / 500 edges): crossings (canvas R4 rule on the polylines), labels failing R3, labels cut, width x height and ratio, layout time median of 5 in-process runs on a quiet machine (`uptime` noted). Pass: crossings and failing labels lower on transfer-states and LEDGER, no rise elsewhere (PURCHASE crossings may rise by at most 1 if R9 forces a detour inside the bands; report it); adversarial canvas under 2,000 ms; ELK draw-mode time at most +10% or +300 ms, whichever is larger.

## 7. Risks (highest first)

1. **Readability may still fail in the retest:** agents place boxes themselves; a 10-column spec stays wide. Only OP1/OP2 address that; this plan fixes our golden and the gutters.
2. **Byte identity of plain graphs and attached labels:** R4, R5 gated on draw mode; re-attach moves only failing labels; goldens enforce it.
3. **R3/R9 may be unsatisfiable on busy specs:** `canvas-label-overlap` fires instead of a wrong picture; brief specs reach zero by placement (D11), but PURCHASE has computed placement: if the router cannot meet A1-A5 on it, stop and report (changing `placeProcess` is the owner's call).
4. **R9 removes the outer detour when bands exist:** some edges get more crossings or bends; bands may grow by the keep-out (pictures a few px taller).
5. **ELK option sets may not cut crossings** on a 4-group compound graph: R6 stops and reports.
6. **Wider gutters (8 px tracks) fight the width target:** measured in the benchmark; the 8 px gap stays (process defect 2), width is met by placement.

## 8. Owner points (defaults let the work proceed)

- OP1 Placement advice for agents (offered 2026-12-04): **no**, not in this item.
- OP2 Very-wide-picture warning: **no**, not in this item.
- OP3 Bigger crow's feet also change code-derived schema ER pictures (R7): **yes**.
- OP4 Longer labels and label re-attach in draw mode only, analyzer graphs unchanged (R4, R5): **yes**. Alternative: all graphs (moves analyzer goldens).
- OP5 10 accepted on the canvas picture, Graphviz routing out (R2): **yes**. Alternative: +40k.
- OP6 Adopt an ELK option set for draw mode if it lowers LEDGER crossings (R6): **yes**.
- OP7 Plan 115k (98k + 17k process rules) against the queue's 100k, stop at 140k: **accept**.
- OP8 Process defects 4-6 (boundary label far from its event, timer and error events alike, no takeaway golden) stay with the process item: **yes**.
