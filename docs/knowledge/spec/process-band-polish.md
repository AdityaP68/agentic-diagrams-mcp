# Process band polish (contract)

Plan: `docs/plans/process-band-polish.md`. Queue row 50, from the third retest (`work/excalidraw-trial/COMPARISON-3.md`,
brief 04) and the parked png-scale leftover (`docs/loop/parked/png-scale-decisions.md`, link circles). Four picture
changes to the `process` kind. Three apply only to a wrapped picture (`layout` given and `bands >= 2`, png-scale
contract 3.3). One (diamond text) applies to every process picture but only changes a picture where text was cut.
The canvas kind (`authoring-canvas.md`), lifecycle and every other kind are unchanged.

## 0. Mechanism (applies to all rules)

- M1 The process lowering (`lowerProcess`, png-scale contract 3.3-3.5) is unchanged: same canvas spec, same `wrap`,
  same `Lowered` keys. The rules below are **layout hints** computed by a new pure function from the parsed spec and the
  `Lowered` result (indexes only, never text), sent to the canvas worker in a new optional payload field `hints`
  beside `panels`, and applied by `layoutParts` through new `LayoutOptions` fields.
- M2 `hints` = `{ thinRows: number[], smallCircles: number[], labelLines3: number[], enter: [number, "n" | "s"][] }`,
  each array strictly ascending (by edge index for `enter`), integers in range (rows, boxes, edges of the canvas spec
  the worker parsed), lengths at most 24, 120, 120, 200. The worker re-checks this and throws on anything else (an
  internal error, never user text). No `hints` (canvas kind, lifecycle, any caller that does not send it): layout and
  bytes are exactly as today.
- M3 The canvas spec schema, `parseCanvas`, canvas checks and their paths, `mapCanvasFindings`, `validate_diagram`
  (process: no drawing, so no change), tool results (no new stats, warning or field) and file names (hash parts are
  still `[process, theme, spec]`) are unchanged.

## 1. Thin rows (lanes empty in a band)

- R1 Wrapped pictures only. Canvas row `i` is **empty** when `wrap.rowLane[i] >= 0` (a lane row, not a spacer) and no
  box of the lowered canvas (node box or link circle) has `row` equal to `rows[i].id`. Every empty row is listed in
  `thinRows`.
- R2 Height of a thin row: `rowH = max(28, n x 19 + 8)`, `n` = the lines of its row label as wrapped today (14 px, 160
  px, at most 3 lines; wrapping and cutting unchanged). So 28 px for a one-line label, 46 for two, 65 for three
  (today: `max(64, n x 19 + 24)`, i.e. 64, 64, 81).
- R3 The row keeps its id, label, band, colour (`grey` for a system lane) and order; lanes are never dropped. Gutters
  are computed as today. Spacer rows `gap-<b>` keep today's height (64 px).

## 2. Link circles one size

- C1 Wrapped pictures only. Every link box (`x<k>-out`, `x<k>-in`, the boxes after `boxNode.length`) is listed in
  `smallCircles`.
- C2 A small circle's layout rect is 40 x 40, centred in its cell: `x = colX + floor((colW - 40) / 2)`,
  `y = rowY + floor((rowH - 40) / 2)`; its text is fitted at box width 40 (the digits `1`..`30` fit on one line, no
  cut). It never makes its row taller than today (`40 + 2 x 8 = 56 < 64`). Ports, routes and the painter use this rect
  as they use any circle rect (outline points on the tips).
- C3 Column widths are unchanged (the link columns `c0`, `c<W+1>` stay 140 px).

## 3. Decision text wraps before it is cut

- D1 Every process picture (wrapped or not). Every box of an `xor` node is listed in `labelLines3`.
- D2 Such a box wraps its label (the `question`, else the label) to at most **3** lines instead of 2, at today's
  diamond text width (`max(24, floor(boxW / 2) - 2)`); the row grows by today's diamond rule (every text corner inside
  the outline). A label that fits in 2 lines is laid out exactly as today (same lines, same bytes).
- D3 Text over 3 lines is cut with an ellipsis as today and still gives `canvas-text-clipped` at `nodes[j].question`
  (or `.label`) and counts in `stats.truncatedLabels`. `and` diamonds (`+`) and canvas-kind diamonds keep 2 lines.

## 4. Arrows into a merge step spread out

- F1 Wrapped pictures only. A **merge step** is a node box (not a link circle) of shape `rounded`, `box` or `pill`
  (task types, subprocess, queue) with at least **3** incoming arrows: canvas edges whose `to` is that box and whose
  `from` is another box (first segments of links end at a link circle, not here; second segments `f<k>-in` count).
- F2 Each incoming arrow of a merge step that is **not** a second segment gets an `enter` hint by the row index of its
  source box `rs` against the target's `rt`: `rs < rt` -> `"n"`, `rs > rt` -> `"s"`, `rs = rt` -> no hint (it stays
  auto, so a straight neighbour arrow stays direct, `authoring-canvas.md` D27). Second segments never get a hint
  (png-scale C6 stays true of the lowered canvas and of the drawn picture).
- F3 The layout treats an `enter` hint exactly as an authored `edge.enter` (R3 of the canvas contract: the last segment
  enters that side; the edge is not direct). Ports on that side spread as today (D2, 6 px rule, `canvas-port-crowded`).
- F4 Measured on the retest-3 04 spec (scratch, 2026-12-12): the two merge steps get their arrows from below on the
  264 px bottom side 53 px apart instead of 16-20 px apart on the 79 px left side; crossings 9 -> 12, no route
  fallback. The rule is a fixed function of the cells; it does not look at the result.

## 5. Bounds and determinism

- B1 Hints are built in `O(rows + boxes + edges)` with index maps (no `find` in loops); the worker check is the same
  order; layout looks hints up through `Set`s or arrays by index.
- B2 Same input, same bytes (light and dark, scale 1 and 2). No text, no time, no randomness; code-unit order only.
- B3 Every cap is unchanged (rows 24, boxes 120, edges 200, bands 8, links 30, 24 placement columns). The png-scale
  worst case (60 nodes, 120 flows, 1 lane, `maxAspect: 1`) still renders within the default 30 s budget.
- B4 Zero network, no new dependency, no IR or JSON Schema change, tool definitions byte-identical
  (`npm run tools:cost` 9,003), always-loaded docs keep their byte sizes. The band estimate (png-scale 3.2) is not
  changed: thin rows make a real picture a little wider for its height than the estimate.

## 6. Tests (black box through `render_diagram` reading the SVG and stats; one unit seam: `layoutParts` with the new options)

Fixtures are small process specs written for the test (invented words), plus `dispute-wrap.json`,
`dispute-panels-wrap.json`, `purchase.json`, `dispute-panels.json` and the new `dispute-polish.json` (section 7).
SVG geometry with the helpers of `test/helpers/shapes.ts` (`elements`, `flattenPath`) and `test/helpers/png-scale.ts`.
A link circle in the SVG is a circle outline whose centred text is a decimal number.

| #   | Test                                                                                                                                                                                                                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| T1  | R1-R2 seam: `layoutParts(canvas, { thinRows })` gives `rows[i].h` = 28 for a one-line, 46 for a two-line and 65 for a three-line label; other rows as without the option.                                                                                                                                    |
| T2  | R1 black box: a 3-lane spec where lane C has nodes only in band 0 (`maxAspect` chosen for 2 bands): the band rect of C in band 1 is shorter than C's band in band 0 by at least 30 px; its label text is drawn; row count and order of band rects unchanged.                                                 |
| T3  | R1 not empty: a lane whose only box in a band is a link circle is not thin (its band is not shorter than the same spec's lane with a task); spacer gaps between bands keep today's height (same y distance between bands as before minus thin-row savings above them).                                       |
| T4  | R1 scope: `dispute-panels-wrap` drawn: SVG height strictly lower than the golden at tag `authored-retest-3` (scratch: 2606 -> 2480 canvas px); the four empty lane rows (`lane-ledger`, `lane-net`, `lane-merch`, `b2-lane-merch`) are the thin ones (seam check on the hints).                              |
| T5  | C1-C2: in `dispute-wrap`, `dispute-panels-wrap` and `dispute-polish` every link circle's outline bbox is 40 x 40 (+-1) and centred in its cell (+-1 px); all link circles in a picture have the same size; digits drawn, no ellipsis.                                                                        |
| T6  | C2 routing: in those three pictures each link circle has exactly one arrow end, on its outline (+-1.5 px), and no route takes the fallback (`canvas-route-fallback` absent).                                                                                                                                 |
| T7  | D1-D2: an xor with question `Go to arbitration (fee 500)?` in a 140-280 px column (wrapped and unwrapped spec): its text is 3 lines, no `…`, `truncatedLabels` 0, no `canvas-text-clipped`; every text corner inside the diamond outline (the review-findings corner rule).                                  |
| T8  | D2 identity: an xor whose question fits in 2 lines gives byte-identical SVG to the build before this item (golden `process.purchase.*` stays; covered by T13).                                                                                                                                               |
| T9  | D3: question WWW(11) prefixed `Zqx `: 3 lines, last ends with `…`, one `canvas-text-clipped` at `nodes[j].question`; a canvas-kind diamond with the same text keeps 2 lines (canvas contract unchanged).                                                                                                     |
| T10 | F1-F3: wrapped spec with merge task M (lane B, band 1) fed from a task above (lane A), a task below (lane C) and its left neighbour in lane B: the arrow from A ends on M's top side, from C on M's bottom side, from the neighbour on M's left side (+-1 px), all arrow ends on a side at least 6 px apart. |
| T11 | F1 limits: the same spec with only 2 incoming arrows, with M a diamond or a bullseye, or without `layout` (or `bands` 1): every arrow end is where the build before this item puts it (byte-identical SVG for the no-`layout` case).                                                                         |
| T12 | F2 second segment: a merge step whose incoming arrows include a link second segment: that arrow still enters from `c0` (left side) and the lowered canvas edge has no `enter` (`lowerProcess` output deep-equal to before for every existing png-scale lowering test, unedited).                             |
| T13 | Goldens: `git diff --name-status <base> -- test/golden fixtures` (tracked and untracked) lists exactly the moved and added files of section 7 beyond those of earlier items named in the plan; skips when the base is absent.                                                                                |
| T14 | Hints are indexes only: a CANARY process (ids and texts `zqx`/`Zqx`) wrapped: the worker payload `hints` serialises to digits, brackets, commas and `"n"`/`"s"` only; a hostile `hints` (negative, out of range, unsorted, non-integer, 25 rows) makes the worker job throw.                                 |
| T15 | B2: `dispute-polish` twice per theme: identical SVG and PNG bytes; light and dark give the same thin rows, circle rects and enter sides.                                                                                                                                                                     |
| T16 | B3: the png-scale worst case still renders within the default budget; every png-scale, side-panels and process test passes unedited, except the two golden files.                                                                                                                                            |
| T17 | B4 surface: tool definitions 9,003 tokens and byte-identical; `validate_diagram` result for every process fixture deep-equal to before; always-loaded docs keep their sizes.                                                                                                                                 |

## 7. Goldens

Verified on 2026-12-12 by running the current lowering and a scratch copy of the canvas layout with the four rules on
all ten canvas-layout goldens (the scratch build without the rules reproduced `process.purchase.light.svg` and
`process.dispute-wrap.light.svg` byte for byte):

- Moved (`npm run snapshots:update -- --reason "process-band-polish: thin empty lanes, one link-circle size"`):
  `test/golden/process.dispute-wrap.light.svg` (4 link circles, 124 x 60..79 -> 40 x 40; no thin row, no merge step,
  no cut diamond; size 4313 x 1910 unchanged) and `test/golden/process.dispute-panels-wrap.light.svg` (10 link circles,
  4 thin rows; canvas height 2606 -> about 2480).
- Added: `test/golden/process.dispute-polish.light.svg` from `test/fixtures/process/dispute-polish.json` = the retest-3
  04 spec (`work/excalidraw-trial/retest3/04/spec3.json`, `layout.maxAspect` 2.3, 3 panels, 2 bands; one cut diamond,
  two merge steps of 4 arrows, one thin lane). Added to the added-golden lists of the existing guards
  (`ADDED_NAMES` in `test/styles/goldens-unchanged.test.ts` and `test/member-rows/goldens-unchanged.test.ts`,
  `ADDED_LATER` in `test/routing-and-labels/goldens-moved.test.ts`).
- Unchanged (checked): `process.purchase.light|dark` (its 3-arrow merge is unwrapped; its diamond fits in 2 lines),
  `process.dispute-panels.light` (no diamond cut, unwrapped), `canvas.base.light|dark`, `canvas.dispute.light|dark`,
  `canvas.transfer-states.light` (canvas kind: no hints), and every non-canvas golden, IR golden and expected fixture.

## 8. Non-goals (parked)

Narrower link columns; dropping empty lanes; thin rows, merge spreading or small circles for unwrapped pictures or
the canvas kind; a 3-line cap for canvas-kind diamonds; a time axis; a crossing-aware merge rule.
