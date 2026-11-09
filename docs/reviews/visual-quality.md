# Visual quality: blind critique of three looks, and the recommendation

Product review, design and visual quality (W10c). Inputs: mocks in `work/design/mocks/` (tokens and resvg findings in `docs/design/mocks.md`), blind scores in `work/design/critique/` (`judge-1.json`, `judge-2.json`, `pack.json`; decoded with `KEY-do-not-read.json` after scoring). Build plan that follows from this: `docs/plans/visual-system.md`.

## Recommendation (summary)

- **Next default look for authored and architecture kinds: `board`** (Excalidraw clarity, normal sans, pastel fills by role, dark outlines, one red accent, numbered steps, dashed zones). It wins every structure slot on the mean, is the one the owner already prefers, and beat the Excalidraw rival on the same facts (3.43 against 2.86).
- **Take from studio:** its chart treatment for the whole chart family (neutral bars, one accent bar, big direct value labels, no bar outlines, hairline grid, title plus subtitle), filled arrowheads for synchronous calls, background halos behind edge labels, and the thicker accent line (about 3 px). Do **not** take the cream page, the soft shadow or the close role tints as defaults.
- **Take from blueprint:** mono type for code identifiers only (file names, class members) as an option, and its dark tokens as the starting point of a later `board` dark variant. Blueprint is not a default: it scored last (3.18) and does not drop into light documents.
- Board becomes a target only after the fixes listed below; `classic` stays byte-identical and stays the default for code-derived kinds until the re-run in "How we measure" (plan) passes. Switching any existing kind's default is the owner's call.

## Method

- Three directions mocked by hand in one generator (`work/design/mocks/gen/`), same layout in all three so only the look differs, rendered through `@resvg/resvg-wasm` with the bundled DejaVu fonts (so every effect is one the product engine can draw). Six slots each: import graph, class diagram, architecture, sequence, bar chart, SWOT. Board has a seventh: the bake-off order platform beside the Excalidraw rival and our current output.
- 21 pictures, letters A to C shuffled per slot. Two independent Sonnet judges, no key, scored each picture 1 to 5 on C clarity, S spacing, L legibility, H hierarchy, T typography, K family polish, D paste-ability, named its biggest flaw, ranked the slot and picked one to copy. Judge 2 also gave accessibility notes.
- I opened eight pictures myself (board 01, 04, 07; studio 03, 05; Excalidraw rival; ours today; plus the key) and recomputed every mean below from the JSON files, and measured contrast from the hex values in `docs/design/mocks.md` and the SVGs.

## Scores (mean of 7 criteria, both judges; per judge in brackets)

| slot                   | board                 | studio                | blueprint         | best on mean |
| ---------------------- | --------------------- | --------------------- | ----------------- | ------------ |
| 01 import graph        | **3.43** (3.71, 3.14) | 3.29 (3.57, 3.00)     | 2.79 (3.00, 2.57) | board        |
| 02 class diagram       | **4.00** (4.00, 4.00) | 3.86 (3.86, 3.86)     | 3.43 (3.57, 3.29) | board        |
| 03 architecture        | **3.86** (4.00, 3.71) | 3.71 (3.86, 3.57)     | 2.71 (2.71, 2.71) | board        |
| 04 sequence            | 3.71 (3.57, 3.86)     | 3.71 (3.71, 3.71)     | 3.21 (3.29, 3.14) | tie          |
| 05 bar chart           | 3.71 (3.57, 3.86)     | **4.29** (4.29, 4.29) | 3.71 (3.71, 3.71) | studio       |
| 06 SWOT                | 3.86 (3.71, 4.00)     | 3.86 (4.00, 3.71)     | 3.21 (3.43, 3.00) | tie          |
| mean, six shared slots | 3.76                  | **3.79**              | 3.18              |              |

| 07 order platform | board 3.43 (3.57, 3.29) | Excalidraw rival 2.86 (2.71, 3.00) | ours today 2.14 (2.14, 2.14) |
| ----------------- | ----------------------- | ---------------------------------- | ---------------------------- |

Board over all seven slots: 3.71. By criterion (six shared slots plus 07 for board): board is strongest on hierarchy (H 3.79 against studio 3.50, blueprint 2.92); studio on clarity (C 4.08 against 3.86) and paste-ability (D 3.83 against 3.50); blueprint is weakest on D (2.58) and H (2.92).

Correction to the earlier summary: studio does not win SWOT. The means tie at 3.86; judge 1 ranked studio first, judge 2 board first. On the six shared slots board and studio are within 0.03 of each other, which is noise at this sample size. Board wins three slots, studio one, two tie.

## Agreement between the judges

- Same first choice in 5 of 7 slots (import graph board, class board, architecture board, bar chart studio, order platform board). Split: sequence (judge 1 studio, judge 2 board) and SWOT (judge 1 studio, judge 2 board).
- Same last place in 6 of 7 (blueprint in five slots, ours today in 07); only the bar chart differs (judge 1 put board last, judge 2 blueprint).
- Judge 2 scored lower on dense pictures (import graph 0.4 to 0.6 lower, all directions), the same direction both times; no sign of bias for or against one direction. Per-picture means differ by at most 0.57.

## What won, what lost, and why

- **Board wins structure** because colour carries role (yellow entry, blue service, green broker, grey store) and the red numbered path reads in seconds; judges called out "coloured headers separate the types" (class) and "roles and bold numbered path" (architecture). Its weak spot is paste-ability (heavier black outlines, saturated chart bars).
- **Studio wins charts** because it is the cleanest "one accent" picture in the set: three sand bars, one orange bar, big direct labels, a target line and a gap arrow. In diagrams its role tints (cream, peach, stone) are too close to tell apart and every header is the same cream, so hierarchy drops.
- **Blueprint loses** on contrast (dim edges and zone lines on navy, 10 px mono at laptop width) and fit (it will not drop into a light document). Its mono class members were its best picture.
- **Order platform:** board beat the rival on the same layout (badges instead of red label text, cylinders and clouds, single arrowheads). Caveat: the mock copies the rival's hand-placed layout, so most of the 1.29-point gap over ours today is layout (zones in flow order, hub bar for the broker), not style. The style alone does not close it; `D7` layout work does.

## Defects both judges named (all directions unless stated)

1. **Notation slip (board sequence):** synchronous calls drawn with open chevron heads, which in UML means asynchronous. Confirmed in `board-04-sequence`: every message, solid or dashed, uses the same open chevron.
2. **Import graph edge bundles** of 15 to 30 parallel lines cannot be traced in any direction. A layout problem (bus or hub collapse, focus), not a style one.
3. **Edge labels about 11 px** at laptop width (14 px in the SVG, shrunk with a wide picture); architecture labels about 10 px.
4. **Chart ticks grey on cream:** measured `#9a9084` on `#f5f0e8` = 2.76:1 (judge estimate 2.3); fails 4.5:1. White on the studio accent `#d9480f` = 4.30:1, fails for the small "61 of 95".
5. **Dark captions and lines 3 to 4:1:** blueprint soft text `#5f7ba0` on `#0b1b33` = 3.96:1 (fails 4.5), zone stroke `#3f628f` = 2.75:1 (fails 3:1).
6. **Labels on lines and borders:** board 07 `payment.captured` on the broker edge, `charge (sync)` on the External border, `HTTPS` cut by a zone line; sequence `opt` title, the error reply and `submit render job` crossed by lifelines.

Seen by me but named by only one judge or none: in the board sequence every message is red, so the accent no longer marks a path; the sixth publish in board 07 has no step badge; SWOT cards have an empty lower third in all directions; four composition diamonds crowd one edge of `Graph` in the class mock; board architecture is a 2.7:1 strip with empty space.

## What this critique cannot tell us

- **AI judges only**, two runs of the same model family; no human has rated a picture. Their shared blind spots (for example a liking for colour) are not cancelled out.
- **1500 px previews**, not the 800 px preview the agent sees or a slide at 1920 px; small-text findings depend on this width.
- **Small sample:** 21 pictures, one per direction per slot, six kinds out of 68. A 0.1 difference is noise.
- **Mocks were hand-made**, every point placed by hand. A generated layout will have more crossings and worse label placement; real renders must be re-judged.
- The order platform compares a board mock built on the rival's layout, so it measures look, not our layout engine.
- Font was not tested: all three used DejaVu Sans; whether Inter or similar reads better is unknown.

## Accessibility numbers to enforce (every token of every style, checked by test)

| rule                                                                   | threshold                                                                                                                                          | measured today                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Text on whatever it sits on (page, role fill, zone fill, accent, halo) | at least 4.5:1, no large-text exemption (we have no real bold)                                                                                     | board ink on role fills 11.0 to 14.1 pass; board red `#e03131` on white 4.51 (borderline), red text on blue fill 2.98 **fail**; studio ticks 2.76 **fail**; white on studio accent 4.30 **fail**; blueprint soft 3.96 **fail** |
| Lines, arrowheads, outlines, zone borders that carry meaning           | at least 3:1 against the page                                                                                                                      | board grey edges `#868e96` 3.32 pass; studio zone stroke 1.60 **fail** (decorative only if zones also have a label); blueprint zone 2.75 **fail**                                                                              |
| Accent used for text or badges                                         | at least 4.5:1 both ways; use Open Color red 9 `#c92a2a` (5.46:1 with white) instead of `#e03131`                                                  |                                                                                                                                                                                                                                |
| Role fills                                                             | pairwise deltaE at least 5 under protan, deutan and tritan simulation (the usability review's method), or backed by shape and the generated legend | classic light deutan worst 1.4 **fail** (usability review)                                                                                                                                                                     |
| Smallest text                                                          | 14 px token for edge labels, 16 px node labels; post-layout warning when any text falls under 12 px at the frame width (`layout-min-font`)         | 10 to 11 px observed at laptop width                                                                                                                                                                                           |
| No colour-only meaning                                                 | sync/async/reply by line style and arrowhead; path by badge numbers; unresolved by dash or label                                                   | board passes except the open-head slip                                                                                                                                                                                         |
| Label placement                                                        | no label crossing a line, lifeline, node or zone border (`layout-label-overlap`, error); label halo in page colour                                 | fails in five places in the mocks                                                                                                                                                                                              |

## Questions only the owner can answer

1. **Font.** Recommend keeping DejaVu Sans and adding **DejaVu Sans Bold** (same family, same licence, already vetted family) for titles and group labels, which removes the faux-bold stroke. Vetting Inter (regular plus semibold, OFL) is the alternative if you want a more modern face: DejaVu is wide and slightly mechanical next to Excalidraw's Helvetica. Either way, one A/B mock of the order platform before the dep-vetting run. Your taste decides.
2. **Dark variant.** Recommend a `board` dark variant derived from the board tokens (blueprint's navy as background, board roles desaturated), built after the light style passes the re-run, with SVG `prefers-color-scheme` or a paired output. Yes, later, or never: yours.
3. **Human raters.** Recommend yes: 5 to 10 colleagues, about 20 minutes each, blind pairwise on the 12 bake-off scenarios. Without them the panel stays AI-only and we say so.
4. **Default switch.** Board as default for new authored kinds changes no existing output. Making it the default for code-derived kinds changes behaviour; recommend deciding after the re-run, keeping `classic` selectable.
