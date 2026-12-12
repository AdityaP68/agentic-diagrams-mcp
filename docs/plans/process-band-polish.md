# Process band polish (build plan)

Status: planned 2026-12-12 (lead, while row 48 `end-label-layer` is being built). Queue row 50, estimate 70k, stop and
report at 98k (1.4x). Branch `process-band-polish` from row 48's tag (`end-label-layer`) once it is committed.
Sources: `work/excalidraw-trial/COMPARISON-3.md` (brief 04: Merchant lane empty in band 1, link circles 70-115 px that
look like start events, arrows bunched into "Make credit final", "Go to arbitration (f..." cut), ranked item 3;
`docs/loop/parked/png-scale-decisions.md` (link-circle leftover). Contract for tests:
`docs/knowledge/spec/process-band-polish.md`.

Acceptance: (1) in a wrapped process a lane with no box in a band is drawn as a thin row (28 px for a one-line label)
and keeps its label; (2) every link circle is 40 x 40 and centred in its cell; (3) an xor question wraps to 3 lines
before it is cut, in every process picture; (4) in a wrapped picture, arrows into a task with 3 or more incoming
arrows enter the top or bottom side facing their source; (5) only `process.dispute-wrap.light.svg` and
`process.dispute-panels-wrap.light.svg` move, one golden is added, nothing else moves; (6) tools:cost 9,003, tool
definitions byte-identical, no result field, no new dependency; (7) the lead looked at the three PNGs.

## 1. Verified in the code (2026-12-12, HEAD ca05a6c, read-only)

- Process lowering `src/diagrams/process-lower.ts` (`lowerFlat`, `lowerBanded`); link boxes are the boxes after
  `boxNode.length`, `wrap.rowLane` marks lane rows (`-1` spacer). Its png-scale tests deep-compare the lowered canvas
  (`test/png-scale/wrap-lower.test.ts`, `wrapProblems` property test): the lowering must not change, hence hints.
- Canvas layout `src/render/canvas/layout.ts`: rows start at `MIN_ROW` 64 and grow to `label lines x 19 + 24` and to
  box needs (`:418-432`); box rects fill their cell minus `INSET` 8 (`place`, `:511-520`), and the painter draws a
  circle of diameter `min(w, h)` (`src/render/draw/shapes.ts:197`), so link circles follow the row height (measured
  124 x 48..186 in the goldens). `fitBox` caps box labels at `LABEL_LINES` 2 (`:254-310`); diamond text width
  `floor(boxW / 2) - 2`. Ports spread per side (`src/render/canvas/tracks.ts` `assignPorts`); `enter` is a hard side
  constraint of the lattice search (`route.ts:614`).
- The worker job `src/render/custom/canvas.ts` re-parses the canvas spec and calls `layoutParts(spec, { theme,
deadline })`; `src/tools/process-render.ts` builds the payload (`spec`, `theme`, `budgetEnd`, `panels`). The canvas
  kind (`src/tools/canvas-render.ts`) uses the same job and would send no hints.
- Row 48 touches `src/render/paint/paint.ts` (graph painter) only; the canvas painter and layout are not in its scope.
- Scratch check (scratchpad copy of `src/render/canvas/*`, lowering unchanged): without the rules it reproduces
  `process.purchase.light.svg` and `process.dispute-wrap.light.svg` byte for byte; with them, of the ten canvas-layout
  goldens only the two wrap goldens change. No golden has a cut diamond; no wrap golden has a merge step of 3 or more.
  On the retest-3 04 spec: one diamond uncut, 1 thin lane, 6 circles at 40 px, crossings 9 -> 12, no fallback.

## 2. Decisions ([owner] = reversible, conservative default taken, not asked)

- D1 **Hints, not a lowering change.** A new pure `processHints(spec, lowered)` (new file
  `src/diagrams/process-hints.ts`) returns `{ thinRows, smallCircles, labelLines3, enter }` from indexes; the worker
  validates and passes them as `LayoutOptions`. Keeps the png-scale lowering contract and its tests intact and keeps
  the canvas kind untouched.
- D2 **Thin rows only in wrapped pictures; the lane stays** (label, tint, order). [owner: the retest recommended this]
- D3 **Link circles 40 px**, centred; link columns stay 140 px. [owner: narrower link columns parked]
- D4 **Diamond 3 lines in every process picture** (xor only), canvas kind keeps 2. Only pictures with a cut question
  change; no golden moves. [owner: alternative is wrapped-only]
- D5 **Merge spreading only in wrapped pictures**, rect-like targets, 3+ incoming, top/bottom by source row, same row
  stays auto, second segments never forced. Applied to unwrapped pictures it would move `process.purchase.light|dark`.
  [owner]
- D6 **One added golden** from the retest-3 04 spec (`test/fixtures/process/dispute-polish.json`), so all four rules are
  pinned in one picture.

## 3. Tasks (output tokens incl. helper reports)

| #   | task                                                                                                                                                                                   | est |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| T0  | plan + contract (this lead run, incl. scratch golden check)                                                                                                                            | 9k  |
| T1  | re-check row 48's final commit (section 5); test-writer (one black-box writer) from the contract: T1-T17, fixture `dispute-polish.json`, guard edits                                   | 15k |
| T2  | `layout.ts`: options `thinRows`, `smallCircles`, `labelLines3`, `enter`; `fitBox` label cap parameter; rect of small circles in `place`; edges cloned with hinted `enter` before plans | 12k |
| T3  | `process-hints.ts`; `custom/canvas.ts` payload `hints` + strict check; `process-render.ts` sends hints                                                                                 | 7k  |
| T4  | golden moves + new golden via `snapshots:update` (quiet machine), guard lists, eye check of the three PNGs                                                                             | 7k  |
| T5  | independent Opus review of T2 (layout options, routing with small rects) and the worker check; each finding a regression test                                                          | 10k |
| T6  | fixes, full `npm run check`, commit `Process band polish: ...`, tag `process-band-polish`, STATE and decisions line                                                                    | 6k  |
| T7  | buffer (routing surprises around 40 px rects)                                                                                                                                          | 4k  |
|     | total                                                                                                                                                                                  | 70k |

## 4. Risks

- Merge spreading adds crossings (04: 9 -> 12) and can bundle arrows in the gutter under the merge step; the rule is
  fixed, not crossing-aware. Eye check decides; if it reads worse, drop rule F (ship the other three) and park it.
- A 40 px rect inside a wide cell gives longer stubs from the outline to the gutter; repair rounds recompute rects from
  `colX`/`rowY`, so the centring must live in `place`. T6 checks ends on the outline and no fallback.
- Thin rows make wrapped pictures wider for their height than the png-scale estimate; aspect tests stay (2606 -> 2480
  keeps `dispute-panels-wrap` within 2:1 with panels on the right).
- The fixture copies a git-ignored retest spec into `test/fixtures`; it is invented data already used by goldens.

## 5. Depends on row 48's final commit (re-check before code)

- `test/guide-and-validate-text/nothing-moves.test.ts` gets row 48's allow list of six names: append the two moved
  and one added names here, marked as this item's.
- Row 48's own golden guard (its T12, "exactly the 6 files" against ca05a6c) must list this item's three names as
  moved or added later; edit it in this branch, not in 48's.
- `git diff ca05a6c..end-label-layer --stat -- src/render/canvas src/render/custom src/diagrams/process* src/tools/process-render.ts`
  should be empty; if not, re-run the scratch golden check before T2.
- tools:cost still 9,003 and always-loaded doc sizes as row 48 left them; base tag for T13 = row 48's tag.

## 6. Owner defaults (reversible; parked in `docs/loop/parked/process-band-polish-decisions.md` at commit)

1. Thin rows only in wrapped pictures; lanes never dropped (D2).
2. Link circle 40 px; link columns unchanged at 140 px (D3).
3. Diamond 3 lines for every process xor; canvas kind stays at 2 (D4).
4. Merge spreading only in wrapped pictures and only for rect-like targets with 3+ arrows (D5).
5. No new stats or warnings for any of the four (picture only).
