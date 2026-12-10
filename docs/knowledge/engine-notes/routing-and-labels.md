# Routing and labels: benchmark and engine notes

Contract: `docs/knowledge/spec/routing-and-labels.md`. Plan: `docs/plans/routing-and-labels.md`. Numbers are crossings by the canvas R4 rule on the polylines (the seam), measured in-process. Times were taken on a machine under heavy load (load average 30 to 370), so they only show the order of magnitude; re-measure on a quiet machine before quoting them.

## Before (6b331ef, unchanged router)

| picture                    | width x height | ratio | crossings | labels not attached (A4 rule) |
| -------------------------- | -------------- | ----- | --------- | ----------------------------- |
| `transferStates()` (light) | 2854 x 489     | 5.84  | 4         | 7                             |
| `dispute()`                | 1944 x 845     | 2.30  | 2         | 3                             |
| BASE                       | 735 x 369      | 1.99  | 0         | 0                             |
| PURCHASE (lowered)         | 1604 x 529     | 3.03  | 2         | 3                             |
| LEDGER (ELK seam)          | 1171 x 2128    |       | 6         | (attached by ELK)             |
| `member-rows-sheet` (ELK)  | 378 x 557      |       | 0         |                               |
| `shape-sheet` (ELK)        | 723 x 585      |       | 0         |                               |

## After

| picture                                                  | width x height | ratio | crossings | labels not attached |
| -------------------------------------------------------- | -------------- | ----- | --------- | ------------------- |
| `dispute()`                                              | 1960 x 845     | 2.32  | 2         | 0                   |
| BASE                                                     | 735 x 369      | 1.99  | 0         | 0                   |
| PURCHASE (lowered)                                       | 1604 x 537     | 2.99  | 2         | 0                   |
| `transferStates()` with the placement in the plan report | 1218 x 1239    | 0.98  | 0         | 0                   |
| LEDGER (ELK seam, thoroughness 30)                       | 1062 x 2138    |       | 1         | 0                   |
| `member-rows-sheet`, `shape-sheet`                       | unchanged      |       | 0, 0      | 0                   |

A1 (inner band edges and lane lines), A2 (outer border), A3 (8 px between side-by-side runs) and C5 (partial bands) hold on all four canvas pictures in both themes.

## What was done and why

- **Tracks 8 px apart, lane-aware.** `TRACK_GAP` 6 to 8; ports on a box side stay 6 px (`PORT_GAP`). A gutter line that carries a drawn band edge or lane line puts its tracks at plus and minus 4, 12, ... (`avoid`), so no run lies within 4 px of it. With every row banded the outer top and bottom lines keep all tracks inside the bands (`start`, `end`), the outer right line likewise, and the outer left line is a normal lane (C15): the band area starts at the row header's right edge, so the gutter between the header and the first column lies inside it and its tracks sit at least 4 px from both. Nothing closes it any more; a route that must leave the first column westward takes that gutter.
- **Labels.** `placeLabels` keeps 4 px from every box and 3 px from every other edge's line, and prefers a place nearer its own route than any other (R3, R10). Candidates are still at most 32 per label: 20 on the line (round robin over the segments, steps out from the middle), 8 just beside it, 4 farther off. A label that finds no place goes first in a second try (at most three), and when a few labels still fail (at most 16) the gutters at both ends of their arrows open up, like D15 does for a label on a straight arrow (at most two rounds, kept only when fewer labels fail).
- **ELK, draw mode only.** `thoroughness` 30 instead of 7 for graphs that are not large: LEDGER 6 crossings at 7, 1 at 30, none of the sheets change. Rule (C17): draw mode, not large, and at least one edge with a label or a crow end; every other graph keeps 7 (1 when large), so the unlabelled readable analyzer pictures keep their bytes. `reattachLabels` (same `placeLabels`): a label that already meets R3 keeps ELK's place; a detached one is placed anew, but ELK's own place stays a candidate and is replaced only by a place that scores strictly lower (never by one that meets a node when ELK's does not); every candidate (and ELK's own place) is clamped to the page on all four sides before it is scored, so the clamp can never move a label onto a node, and the pass has a budget of 30,000 candidate places in all (steps, not time, so the picture is the same on every run). Labels that still find no clear place are counted in `stats.unattachedLabels` of `render_graph` (only when above 0, so LEDGER and plain graphs have no such key) with a warning that holds the count only, never label text; labelled self-loops are the known case. Plain graphs run through none of it.
- **Edge labels in draw mode** wrap at 160 px up to 4 lines (plain graphs 2).
- **Crow's-foot ends** at scale 1.2 (markers 14.4 x 12), other ends unchanged.

## ELK option sets tried on LEDGER (crossings)

| option set                                                                   | LEDGER                                    | other sheets |
| ---------------------------------------------------------------------------- | ----------------------------------------- | ------------ |
| as before (thoroughness 7, seed 1)                                           | 6                                         | 0, 0         |
| model order off (`considerModelOrder NONE`)                                  | 6                                         | 0, 0         |
| seeds 2, 3, 5, 7                                                             | 4, 7, 4, 3                                |              |
| `hierarchyHandling SEPARATE_CHILDREN`                                        | 0 but only 9 of 22 edges routed: rejected |              |
| network simplex node placement, longest path layering, greedy cycle breaking | 6                                         | 0, 0         |
| thoroughness 30 (adopted), 100                                               | 1, 1                                      | 0, 0         |

## Notes

- `src/render/geometry.ts` is the seam (`graphGeometry`); the painter and the seam share `layoutElkLaid`, so the re-attach pass is in both.
- `labels.ts` runs inside the render worker (Node type stripping): no TypeScript parameter properties there.
- The retry loops are bounded: at most 3 label orders and 2 gutter rounds, only when 16 labels or fewer are unplaced.

## Timing (A7 and the ELK draw benchmark; machine at load 15 to 20 from other processes, medians of 3 to 5 runs)

| case                                                | before         | after          | limit           |
| --------------------------------------------------- | -------------- | -------------- | --------------- |
| canvas worst case (24 x 24, 120 boxes, 200 edges)   | about 1,400 ms | 520 to 680 ms  | 2,000 ms        |
| ELK `ledger` (thoroughness 7 to 30, re-attach pass) | 37 to 44 ms    | 79 to 81 ms    | +10% or +300 ms |
| ELK `member-rows-sheet`                             | 6 to 7 ms      | 6 ms           | +10% or +300 ms |
| ELK `shape-sheet`                                   | 113 to 121 ms  | 119 to 124 ms  | +10% or +300 ms |
| ELK 200 nodes / 500 edges, draw mode (large graph)  | 1,048 to 1,162 | 1,078 to 1,089 | +10% or +300 ms |

The first-ever worst-case run after a cold start was slower (up to 4.1 s under load 300); the repair work (`MAX_REPAIR`, 16 unplaced labels) is what keeps a crowded picture fast.

## Stubs on one line (C15)

Two ports at one height on neighbouring boxes (or one x on boxes above each other) put two stubs on one line across a gutter, and no track order can separate them. `src/render/canvas/stubs.ts` slides the later edge's end along its box side in 6 px steps (at most three each way, never within 6 px of another port, never closer than 12 px to the bend, not on a diamond, circle or bullseye side, not when the bend after the stub lies on the stub's own line, and never when the slide adds a crossing). What cannot be separated raises `canvas-route-overlap` (warn) on the later edge, the earlier one related. Found by the property runs with other seeds (`review-findings.test.ts`; the second review's cases in `second-review.test.ts` and `stubs-properties.test.ts`).

## End to end and nesting (C20, pass 5)

Two flows end to end on one line read as one. `assignTracks` keeps runs of different edges on one track only when 24 px (END_GAP) lie between them; `separateStubs` treats an end-to-end pair (lines less than 8 px apart, not overlapping, less than 24 px between the ends) like an overlap and slides a stub by 6, 8, 12, 16 or 18 px; `canvas-route-overlap` reports what is left (crowded box sides). TRANSFER-STATES went from 7 such pairs to 0; on 400 generated specs, specs with a pair went from 234 to 63, all reported. The track reorder breaks ties between orders with as many crossings by the crossings at a corner both runs turn the same way (`cornerCosts`, weight 1 against 64 per crossing), so nested runs keep one order round a shared corner: on PURCHASE the "no" flow and the rework no longer swap sides at their corner (they still cross once, where the rework leaves its box; that crossing was always counted, stats.crossings 2, below the canvas-crossings threshold of max(3, edges / 5)). PURCHASE grows from 1604 x 537 to 1742 x 591: with the new order the long "No answer" label needs a repair round.

## Repair rounds and the time slice (M2)

The widen-and-place rounds are extras: a deadline that ends inside them keeps the layout already complete, and once any stage ran out of time no further round starts. When the rounds are over the clock is off: the rest of the assembly (zones, crossings, the final check) is bounded by the caps only, so a layout that is complete never becomes TIMEOUT, and a later deadline never gives TIMEOUT where an earlier one gave a picture. `LayoutOptions.maxRepairRounds` (default 2) gives the first layout with 0.

## Other notes

- `src/render/geometry.ts` supports rankdir TB only (the render path of `render_graph` can use LR, BT and RL; the seam is a test and benchmark tool, L5).
- A port of a spanning box follows the grown border when an inner gutter widens, and a diamond, circle or bullseye keeps its port on the tip (L4).
- Benchmark L1 (130 nodes, 270 labelled edges, just under the large limit of 400 nodes plus edges): thoroughness 30 and the re-attach pass 742-756 ms against 460-479 ms before (+280 ms, inside the C19 limit of +300 ms; crossings 3,199 to 3,170 only). Over 80 nodes the gain is about 1%: if the limit is ever exceeded on a slower machine, use 7 above 80 nodes.

## After numbers (pass 3, light theme)

| picture            | width x height | ratio | crossings | A1 A2 A3 C16 | unattached labels | findings |
| ------------------ | -------------- | ----- | --------- | ------------ | ----------------- | -------- |
| BASE               | 735 x 369      | 1.99  | 0         | 0 0 0 0      | 0                 | none     |
| `dispute()`        | 1960 x 845     | 2.32  | 2         | 0 0 0 0      | 0                 | none     |
| `transferStates()` | 1218 x 1239    | 0.98  | 0         | 0 0 0 0      | 0                 | none     |
| PURCHASE (lowered) | 1604 x 537     | 2.99  | 2         | 0 0 0 0      | 0                 | none     |
| worst case         | 7400 x 3759    | 1.97  | 3306      | 0 0 0 0      | 100 of 200        | reported |
