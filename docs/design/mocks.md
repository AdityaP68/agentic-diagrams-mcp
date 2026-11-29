# Design mocks: board, studio, blueprint (task W10b)

Targets for the renderer to copy later, not product output. Hand-written SVG from one generator, rendered with `@resvg/resvg-wasm` at 2x (bundled `DejaVuSans.ttf` and `DejaVuSansMono.ttf`, no system fonts), so every effect shown is one the product engine can draw. Nothing fetched, nothing under `src/`, `test/`, `fixtures/`, `schema/`, `assets/` touched.

- Generator: `work/design/mocks/gen/lib.mjs` (themes and primitives), `pictures.mjs` (seven pictures, coordinates computed from measured text width), `build.mjs`. Run `node work/design/mocks/gen/build.mjs <board|studio|blueprint> [NN ...]`.
- Output: `work/design/mocks/<direction>/NN-name.svg` and `.png` (2x). `work/design/mocks/_preview/` holds 1500 px wide copies of the same SVGs that were used for cheaper viewing (see "How they were checked").
- Content is real: render module imports read from `src/render/*.ts`, Graph IR types from `src/ir/schema.ts` (names and types only), scores from `work/review/bakeoff/scores.json` (91 / 86 / 82 / 64 percent, counts 86, 82, 78, 61 of 95), Order platform facts from the rival picture.
- The same layout is used in all three directions on purpose, so only the look differs. Direction differences: shapes and fills, line weight, arrowheads, zone treatment, shadow, mono labels.

## How they were checked

Every PNG was opened at least once. Board pictures 01, 02, 03, 07 were first opened as the full 2x PNG; later and for studio and blueprint the 1500 px preview of the identical SVG was opened to save budget (the 2x PNG is the same drawing at higher resolution). After the last legend-wording change (accent colour word) only the SVG text was grep-checked for studio and blueprint pictures 01 to 04. Design attempts per picture (a render after a design change; extra unchanged re-renders not counted): board 01:2, 02:2, 03:2, 04:3, 05:2, 06:1, 07:2; studio and blueprint 01:2, 02:2, 03:2, 04:2 (3 for the legend wording), 05:1, 06:1. None exceeded 3.

## BOARD (owner favourite)

| #   | picture                       | self-critique                                                                                                                                                                                                                              |
| --- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 01  | import graph, src/render      | Roles, red path 1 to 4 and dashed lazy import read clearly, but 33 thin grey lines still make a staircase hairball; needs a real router and fewer long runs. Weakest board picture.                                                        |
| 02  | class diagram with members    | Fields, types, optionality, caps and refs all readable; unresolved fields in red tie to the product idea. Spacing uneven, Provenance floats alone.                                                                                         |
| 03  | architecture, trust zones     | Left-to-right flow, numbered red path, dashed data through the sandbox, shapes by kind. Wide 2.7:1 strip with empty lower left; the return line 7 runs close to the zone label.                                                            |
| 04  | sequence, 11 steps plus opt   | Clear, numbered, three line styles. Message labels sit above the line only; badge crowds the arrow start; opt frame is plain.                                                                                                              |
| 05  | bar chart with 85 target      | Direct labels inside bars, our bar the only red, gap arrow. Good. Bars are pastel blue so rivals look like "ours" at a glance unless the label is read.                                                                                    |
| 06  | SWOT                          | Readable but flat: four equal cards, empty lower third in each (could shrink). The single accent is only a bar by the takeaway.                                                                                                            |
| 07  | Order platform container view | Matches the Excalidraw rival in content, with title, legend, red steps 1 to 7, shapes (cylinder, cloud, hub bar), zones left to right. Cleaner than ours today and comparable to the rival; label boxes sit on zone borders in two places. |

Tokens used (board):

- Fonts: DejaVu Sans only (no mono). Title 28, body 16, tech line 15 (`small+1`), edge labels and legend 14 to 16, class members 15, zone labels 15, badge number 14.
- Colour: ink `#1e1e1e`, muted `#495057`, soft `#868e96`, bg `#ffffff`. Role fills: client yellow `#ffec99`, gateway orange `#ffd8a8`, service blue `#a5d8ff`, broker green `#b2f2bb`, workflow violet `#d0bfff`, store and external grey `#e9ecef`. Outline `#1e1e1e`. One accent red `#e03131` (highlighted path, step badges, unresolved fields, target line, our bar).
- Stroke: outlines 2, edges 2 (accent 2.75, secondary 1.8), zone 2 dashed `10 8` stroke `#868e96`, no fill, label top left. Async dash `6.4 4.8`, reply dotted.
- Radius 12 (zones 18), arrowhead open chevron, edge corners square (0) for flow pictures, 6 to 8 for dense graphs. No shadow.
- Shapes: person (head and shoulders in a box), cylinder (store), scalloped box (external, cloud), tall rounded bar (hub), plain rounded box.

## STUDIO

| #   | picture       | self-critique                                                                                                                                                                   |
| --- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01  | import graph  | Calm, warm, thick brown lines; same hairball problem as board but quieter. Role tints are too close to each other (cream, peach, stone), roles blur.                            |
| 02  | class diagram | Best of the studio set: cream headers, white bodies, soft shadow, orange only for unresolved fields. Edge colour is a single brown, so refs and ownership differ only by glyph. |
| 03  | architecture  | Warm zones, thick orange path with filled arrowheads, pleasant. Fills are so subtle that kinds rely on shape; zone tint almost equals page tint.                                |
| 04  | sequence      | Strong, thick edges and filled heads; opt frame is a tinted card. Same label placement issue as board.                                                                          |
| 05  | bar chart     | Neutral sand bars, one orange bar: the strongest "one accent" example in the whole set.                                                                                         |
| 06  | SWOT          | Cards with a coloured spine and shadow look finished; the orange spine on Weaknesses competes with the accent meaning.                                                          |

Tokens used (studio):

- Fonts: DejaVu Sans; title 28 (faux semibold), body 16, small 14, members 15, zone labels 15 (faux semibold).
- Colour: bg `#f5f0e8`, ink `#2b2620`, muted `#6b6257`, soft `#9a9084`; surface `#fffdf9`; role surfaces client `#f6ead3`, gateway `#f4e0cc`, broker `#e5eedf`, workflow `#ebe4f1`, store `#ece6dc`, external `#efebe4`; strokes `#8c8070`, `#a38b66`, `#7d9275`, `#8d7aa3`; zone fill `#efe8dc`, stroke `#c9bfb0`; accent terracotta `#d9480f` (text variant `#b53a08`).
- Stroke: nodes 1.5, edges 3 (accent 3.5), zones 1.5 solid. Radius 10 (zones 16), edge corner radius 14, arrowhead filled triangle.
- Shadow: one soft layer, dy 3, blur 5, colour `#5a4630` at 16 percent (`feDropShadow`).

## BLUEPRINT

| #   | picture       | self-critique                                                                                                                                                             |
| --- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01  | import graph  | Mono file names and the neon path read well on navy; thin lines suit the many edges, so the hairball is the least bad here. Role distinction is lost (all outlines blue). |
| 02  | class diagram | Most convincing blueprint: mono members, thin outlines, neon only on unresolved fields. Header and body share a fill, so the split relies on one line.                    |
| 03  | architecture  | Technical and crisp, neon numbered path stands out. Grid and dashed zones add noise at 1.25 px lines; box text is small.                                                  |
| 04  | sequence      | Good contrast; dotted lifelines and thin lines feel precise. Reply arrows in dim blue vs neon steps need a legend glyph.                                                  |
| 05  | bar chart     | Neon bar and target line pop; grid behind the bars competes with the 25 percent gridlines.                                                                                |
| 06  | SWOT          | Weakest blueprint picture: it is text in four dark boxes with no technical character, lower thirds empty.                                                                 |

Tokens used (blueprint):

- Fonts: DejaVu Sans Mono for node labels, class members, module names, code-derived text (`th.monoAll`); DejaVu Sans for title (26), edge labels and legend (13); body 15, members 14.
- Colour: bg `#0b1b33` with 40 px grid `#16335a` at 0.8 px, ink `#d6e4f5`, muted `#8fa8c8`, soft `#5f7ba0`; surfaces `#102746` (store `#0d2038`), outline `#6ea8e8`, zone stroke `#3f628f`; one neon accent `#2ee6a6` (path, badges, target, our bar, unresolved fields; on-accent text `#04210f`).
- Stroke: nodes 1.25, edges 1.25 (accent 2), zones 1 dashed `3 5`. Radius 3, arrowhead filled small triangle, no shadow. Role differences are shape only (colour carries no role).

## resvg limitations and findings

- No bold face is bundled: `font-weight` cannot be used. "Semibold" in studio is faked with a thin same-colour text stroke (0.045 of the size); it renders cleanly. Board and blueprint use almost no weight change.
- Worked in resvg: `feDropShadow` (studio shadow), `pattern` (blueprint grid), text stroke, dashed and dotted strokes with round caps, quadratic corners, scalloped arc paths, `opacity`.
- Not used: `marker-end` (arrowheads are drawn as polygons or chevrons so they can be styled per direction and shortened to the line end), gradients, blur glow. A neon glow (`feGaussianBlur`) was planned for blueprint but not tested for budget; treat it as unknown.
- Text is single-line; wrapping is computed by the generator from `measureText`, so box sizes match the PNG exactly. Mono labels are about 25 percent wider than sans at the same size: blueprint boxes needed wider widths (206 against 176 in picture 03).
- DejaVu is wide and slightly mechanical next to Excalidraw's Helvetica; the plan's check of a bundled Inter or Plex is still open (the board 07 mock is the fair test).

## Recommendation inputs (not a decision)

- BOARD 07 against the Excalidraw rival: same facts and structure, straight lines, colour by role; ours is slightly heavier text, no hand wobble. Closest to what we need for the 85 percent target.
- A real orthogonal router and hub nodes matter most for pictures 01 and 03; the mocks hide this by hand-placing every point.
- Weakest overall: board 01, studio 01, blueprint 06, and the three SWOT cards (flat); the import graph is a layout problem, not a style problem.
