# Match the rivals: what our pictures need to do everything theirs did

Status: **documented, parked** (2026-11-09). Input to the product review's Phase 4 (mocks) and Phase 6 (milestone plans). No code until then (the review forbids `src/` edits in Phases 1 to 5).

Why: in the Phase 3 bake-off (`docs/reviews/market-comparison.md`) an agent writing Excalidraw scenes scored 91%, Mermaid 86% and D2 82% on the same 95 questions where our pictures scored 64-66%. The owner looked at the rival pictures and found them much better. The owner's direction (2026-11-09): **do everything they can do**; the Excalidraw look is the favourite, **but not its casual hand-drawn style**.

Evidence to look at side by side: `work/review/bakeoff/excalidraw/order-service-2.excalidraw.png` against ours, `work/review/comprehension/pictures/order-platform2-graph-5b961b0e9d92.png`. Every rival final is listed in `work/review/bakeoff/<engine>/final.json`; what each maker wanted and could not get is in `work/review/bakeoff/<engine>/log.json` (`gap` per scenario).

## 1. What their pictures do that ours do not (same scenario, same facts)

Read from the order service pair above; the other scenarios repeat the pattern.

| their picture                                                                                                                                     | ours                                                                | effect on the reader                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------ |
| A title that names the view ("Order platform: container view")                                                                                    | no title                                                            | the reader does not know what they are looking at                  |
| A one-line legend at the bottom ("Solid = synchronous call. Dashed = asynchronous event. Red numbers = place order to payment captured, 7 steps") | none; "sync" and "async" are words inside each label                | the reader decodes line styles once instead of reading every label |
| Dashed lines for async, solid for sync                                                                                                            | every line the same                                                 | the most asked question (sync or async?) answered at a glance      |
| Step numbers in a second colour (red) on the main flow, other labels in black                                                                     | numbers inside plain grey labels                                    | the main path stands out from the supporting lines                 |
| Fill colour by role (front end yellow, gateway orange, services blue, broker green, stores and external grey, workflow purple)                    | every box white                                                     | grouping is visible before reading                                 |
| Technology as a second line in brackets ("Order service [Spring Boot]")                                                                           | technology dropped or in parentheses on one line                    | "what is X built with" answered in place                           |
| Large boxes and text: 16 px body, 28 px title, 2 px outlines                                                                                      | small boxes, 11-13 px text, 1.2 px outlines                         | readable at laptop size without zoom                               |
| Zones side by side left to right in the order of the flow (public, DMZ, internal, external)                                                       | zones stacked top to bottom with long empty runs                    | the picture reads in one sweep, uses the page                      |
| The hub (event broker) drawn as a tall bar so each service gets its own short line                                                                | all broker lines bundled into one knot of parallel orthogonal lines | who publishes and who consumes is traceable                        |
| Shapes for kinds (person, database cylinder, queue) in the D2 and Mermaid pictures                                                                | one rounded box for everything                                      | kind is visible without a label                                    |
| Class boxes with fields, types and multiplicity (all three rivals)                                                                                | class names only                                                    | both class sets scored 0 of 5 for us, 4-5 of 5 for every rival     |
| Sequence alt/opt frames with guards (Mermaid), notes                                                                                              | frames only in the custom sequence kit, no notes in graphs          | "what happens if X fails" answered in the picture                  |

What the rivals could **not** do either (from their logs), where we can win: real swimlanes and BPMN symbols (none had them), per-audience variants (every maker drew one picture for two audiences), a legend generated from what is drawn (all were hand-written), automatic layout that also looks hand-placed (Excalidraw placed everything by hand; Mermaid and D2 made 9:1 strips and 9,000-pixel lanes), and pictures built from the code at repository scale.

## 2. Capability list: theirs, ours, what to build

Weight: a rough reading of how much of our loss in the bake-off each item explains, from the graders' reasons in `work/review/bakeoff/grading/` and the makers' logs (not a count, except the class sets: 10 of 10 answers lost). The re-run in section 5 measures it properly.

| capability                                  | Mermaid                    | D2                                     | Excalidraw (agent)        | ours today                                           | to build                                                                                                   | weight                   |
| ------------------------------------------- | -------------------------- | -------------------------------------- | ------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------ |
| Title and takeaway line                     | `title`                    | label on root                          | free text                 | `caption` on a few kinds                             | `title` and `takeaway` on every render; takeaway as an action-title bar (anatomy W13g)                     | high                     |
| Legend                                      | hand-written note          | hand-written                           | hand-written              | none                                                 | generated from the node kinds and line styles actually drawn; stable colour per kind                       | high                     |
| Line styles                                 | `-.->`, `==>`, `--x`       | `style.stroke-dash`                    | dashed, dotted, thickness | `line` style only changes the theme                  | edge `style`: solid, dashed, dotted, thick; edge `kind` maps to a style (async, batch, optional)           | high                     |
| Edge ends                                   | class arrows, crow's feet  | arrowheads, crow's feet                | any                       | one arrow                                            | hollow triangle, open arrow, diamond, crow's feet, none (notation-fidelity summary)                        | medium                   |
| Node shapes                                 | about 30                   | about 20 incl. person, cylinder, queue | any                       | rounded box                                          | person, cylinder, queue, document, cloud/external, diamond, circle start, bullseye end, hexagon; by `kind` | medium                   |
| Fill by role                                | `classDef`                 | `style.fill`                           | any                       | one colour (classic) or tones (line style)           | role palette from `kind`, max 6 hues, colour-blind safe; the legend explains it                            | medium                   |
| Second line (technology, type)              | markdown label             | markdown label                         | free text                 | single-line label                                    | `tech` field drawn as a second, smaller line in brackets                                                   | medium                   |
| Step numbers and a highlighted path         | text only                  | text only                              | coloured text             | number in label text                                 | `step` field drawn as a badge; `highlight` path in the accent colour, others neutral                       | high                     |
| Notes and callouts                          | `note` (sequence, state)   | free text nodes                        | any                       | none in graphs                                       | `notes` attached to a node or edge, drawn beside it with a thin leader                                     | medium                   |
| Compartments (class fields, ER columns, C4) | class diagram, ER          | `sql_table`, `class`                   | hand-built                | names only                                           | member rows with type and visibility; multiplicity on association ends; ER columns with PK/FK              | **highest** (10 answers) |
| Sequence frames                             | alt, opt, loop, par, notes | groups only                            | hand-built                | custom kit has frames; not reachable for all callers | frames with guards, notes, activation bars, async arrows in the authored sequence spec                     | medium                   |
| Lanes and grids                             | no (subgraphs)             | grid (no routing)                      | hand-built                | none                                                 | lane layout (ordered bands) for process and blueprint kinds; grid for capability maps                      | medium                   |
| Zones (trust boundaries, networks)          | subgraph                   | container                              | dashed rectangle          | group boxes, stacked                                 | dashed tinted zones; zone order follows the flow (left to right)                                           | medium                   |
| Hub nodes                                   | no                         | no                                     | hand-sized tall bar       | normal box, lines bundle                             | a node with many edges grows along the flow axis so each line gets its own port                            | medium                   |
| Ports and labels on infra                   | text                       | text                                   | text                      | dropped                                              | `ports` on compose and k8s nodes, drawn on the edge or as a badge                                          | medium (compose sets)    |
| Aspect control                              | direction only             | direction, grid                        | hand                      | direction; wide graphs packing                       | target aspect (page, slide, wide) with wrapping of long chains; reject 9:1 strips                          | low (readability)        |
| Text size and weight                        | theme                      | theme                                  | 16/28 px, 2 px strokes    | 11-13 px, 1.2 px                                     | a larger default scale for authored kinds; see the style below                                             | high (readability)       |
| Icons                                       | Font Awesome (network)     | icon URLs (network)                    | images                    | none                                                 | a small bundled local icon set (person, database, queue, cloud, lock, timer); never fetched                | low                      |
| Editable output                             | `.mmd` text                | `.d2` text                             | `.excalidraw` scene       | `.mmd` export, `.dot`, `.json`                       | optional `.excalidraw` export, so a user can open and adjust a picture in Excalidraw (local, no account)   | none (owner wish)        |

## 3. The look: a "board" style (Excalidraw's clarity, a normal font)

A third render style beside `classic` and `line` (`docs/plans/line-style.md` shows how a style is added), proposed name `board`. Taken from the winning Excalidraw pictures (values read from their scene files):

- **Straight lines, no sketch wobble.** Excalidraw's hand-drawn look comes from `roughness` above 0 and the Virgil font; the bake-off maker already used the normal Helvetica font (`fontFamily: 2`) and mostly `roughness: 0`. The board style keeps the straight version only and never ships a hand-drawn font.
- **Font**: the bundled DejaVu Sans stays for measurement and PNG; check during the Phase 4 mocks whether a more modern bundled sans (Inter, Source Sans, IBM Plex Sans; all open licences) reads better. A new font is a new asset: dep-vetting and owner OK first.
- **Sizes**: body 16 px, title 28 px, edge labels 13-15 px, outlines 2 px, corner radius about 12 px, generous padding (box at least 3x the text height).
- **Colour**: soft pastel fills by role (the Open Color 200 range the maker used: blue `#a5d8ff`, green `#b2f2bb`, yellow `#ffec99`, orange `#ffd8a8`, violet `#d0bfff`, grey `#e9ecef`), dark outlines, one accent (red) for the highlighted path and step numbers.
- **Zones**: dashed grey outline, light tint or none, label top left.
- **Legend**: one sentence under the picture, generated.

Mocks of this style for the 13 bake-off scenarios belong in Phase 4, judged against the rival finals before any code.

## 4. Order of work (proposal for Phase 6)

Ordered by answers lost in the bake-off, then by how many kinds each item serves.

1. **Content fields in the specs**: `title`, `takeaway`, generated legend, `tech` second line, `step` badges and a highlighted path, `notes`. Biggest win per effort; every authored kind uses them.
2. **Compartments**: class members with types and multiplicity, ER columns, C4 element (name, tech, description). Closes the 0% class sets.
3. **Shape and line vocabulary**: node shapes by kind, edge styles and ends by edge kind (one shared vocabulary for Graphviz, ELK and the custom kit).
4. **Board style** (after the Phase 4 mocks are approved).
5. **Layout**: zones in flow order, hub nodes, aspect target, lanes and grids.
6. **Sequence frames and notes** for all callers; per-audience variants from one spec (where every rival fell short).
7. **Optional `.excalidraw` export** for users who want to edit a picture by hand.

Each step is its own milestone with a plan, tests first and an independent review, as the rules require.

## 5. How we know we are done

- Re-run the bake-off unchanged (`work/review/bakeoff/`: same 95 questions, same blind judge prompt, question-wise grading across conditions with neutral labels). Target: at least 85% and at least the best rival (today Excalidraw at 91%); both class sets at 4 of 5 or better.
- A second round with repository-scale questions (hundreds of files) where an agent writing a picture by hand must read the code itself: the code pillar should win clearly there.
- Owner's eye check on the board style mocks before the style is built, and on the re-run pictures after.
- Mermaid's code paths are not ported (mermaid-cli is headless Chrome); its notation decisions may be studied (MIT). See the last section of `docs/reviews/market-comparison.md`.
