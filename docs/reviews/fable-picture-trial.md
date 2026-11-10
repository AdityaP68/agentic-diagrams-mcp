# Fable picture trial: the order platform, with our tools and by hand (2026-11-10)

Scenario: `auth-order-service` ("Order platform: container view"); facts taken from the Mermaid rival's source (`work/review/bakeoff/mermaid/order-service-2.mmd`): 12 elements, 4 zones, 14 relations, a 7-step place-order flow, sync against async.

## For the owner (3 sentences)

With today's tools the best I could draw is a plain box picture whose title and legend are fake boxes and whose dashed lines are a trick that makes the tool report wrong numbers, so the weakness is in the tool, not in the model that drives it. The same model, in the same session, drew the hand-made pictures below, which show everything the Mermaid rival shows plus a title, a one-line takeaway, a legend, numbered red steps and zones in reading order. Please open the two redesign pictures next to picture 6 and Mermaid's and say which look (board or studio) you prefer for this kind of picture.

## Job A: what I drew with the current tools

Six tool calls (`work/review/fable-trial/log.md`): one probe with `validate_diagram`, two `diagram_catalog` reads, three `render_graph` calls giving four pictures. No unintended failures.

| picture                                      | what it is                                                                  | verdict                                                       |
| -------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `tools/fable-order-platform-v1-*.png`        | ELK, left to right, three-line labels, legend as note boxes                 | 2400 x 436 strip, unreadable                                  |
| `tools/fable-order-platform-v2-tb-*.png`     | ELK, top to bottom, tech in the label, steps as "(3)" text, "event:" prefix | readable, honest, plain                                       |
| `tools/fable-order-platform-v3-gv-*.png`     | same graph, Graphviz                                                        | edge labels printed over each other                           |
| `tools/fable-order-platform-v4-dashed-*.png` | v2 with async edges marked `unresolved` to get dashes                       | best looking, but the tool then reports 6 unresolved (untrue) |

All under `work/review/fable-trial/`. Against picture 6 (ours today) v4 adds role fills, a title and a legend (both faked), tech names and dashes; it is still a tall stack with the External zone at the bottom, a long login detour, 11 px edge labels and no shapes.

## Tool gaps

| #   | what I wanted                                                                 | what the tool did                                                                                                                     | severity | area                      |
| --- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------- |
| 1   | a title and a one-line takeaway                                               | `title`, `draw` rejected as unrecognized keys; workaround: a note box inside a fake group "Title and legend"                          | high     | D1                        |
| 2   | a legend generated from what is drawn                                         | none; hand-typed note box; fills are not explained anywhere                                                                           | high     | D1                        |
| 3   | solid for sync, dashed for async                                              | edge `style` rejected; dashes only through `unresolved: true`, which turns lines orange and makes stats say 6 unresolved              | high     | D1                        |
| 4   | step numbers 1 to 7 as badges on the lines                                    | edge `step` rejected; "(3)" typed into the label; no order check                                                                      | high     | D1 (badge), D4 (check)    |
| 5   | the main path in one accent colour                                            | no `emphasis`; all edges one colour                                                                                                   | medium   | D1                        |
| 6   | a tech line and a one-line duty under each name                               | `subtitle` rejected; `\n` in a label is collapsed to a space and re-wrapped by width                                                  | medium   | D1                        |
| 7   | cylinder for stores, bar for the broker, dashed outline for outside companies | `shape` rejected; every node is a rounded box; `kind` changes the fill by an undocumented mapping (`workflow` got the database green) | high     | D3                        |
| 8   | zones left to right in flow order, External beside Internal                   | no control; LR gives a 5.5:1 strip, TB stacks zones and sends login around the whole picture                                          | high     | D7                        |
| 9   | the broker drawn as a hub so six event lines do not tangle                    | ordinary node; lines wrap around it                                                                                                   | medium   | D7                        |
| 10  | readable edge labels that sit clear of lines and borders                      | 11 px labels; Graphviz prints labels over each other; an ELK edge runs through the "Internal network" label                           | medium   | D7, visual-system 4       |
| 11  | the board or studio look                                                      | only `theme` light or dark                                                                                                            | medium   | D7, visual-system 1 and 3 |
| 12  | a long group label                                                            | cut with an ellipsis ("...how to…"), no report                                                                                        | low      | D1                        |
| 13  | a check that tells me what a container view must show                         | `validate_diagram` checks structure only; nothing asks for tech, zones, sync or async, contiguous steps                               | medium   | D4                        |
| 14  | one authored kind for this picture                                            | `render_diagram` has 28 kinds, none for architecture; `render_graph` is the only route                                                | high     | D4                        |

Not exercised: fields and ports (D2), lanes (D5), decision and lifecycle (D6), second-wave kinds (D8); this scenario does not need them.
Also seen: the "source" saved next to an ELK render is the layout input (`id`, `components`), not the Graph IR that was sent; worth a look under usability, outside D1 to D8.

## Model or tool?

Tool, with evidence:

- One probe call listed every wanted field as "Unrecognized" (gap rows 1, 3, 4, 6, 7). The model asked for the right things on the first try; the schema has no place for them.
- Same model, same session, same facts: with `render_graph` 0 of 5 must-show notations are native (title, legend, sync or async, steps, shapes); in free SVG all 5 are there after two renders.
- The catalog itself says so: "kind is a convention, not a shape".

Model share (small, and fixable by tool text): I chose LR first and got a strip (the tool could pick direction from aspect, D7); I guessed `kind: workflow` and got a misleading fill (the catalog does not list which kinds have fills, D3). The hand picture needed hand coordinates, so the D7 layout work (zones in flow order, hub bar, label placement) is where the real effort lies; D1 and D3 alone would give v4 without the tricks, not the redesign.

## Job B: picture 6 redesigned

Picture 6 is `work/review/comprehension/pictures/order-platform2-graph-5b961b0e9d92.png`; the Mermaid rival is `work/review/bakeoff/mermaid/order-service-2.mmd.png`.

| change                                                                                 | why                                                                                                                                             |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| title plus one takeaway sentence                                                       | picture 6 has no title; Mermaid crams the legend into its title                                                                                 |
| zones left to right: Public, DMZ, Internal, External                                   | both originals stack zones top to bottom and leave half the canvas empty; flow now reads like a sentence                                        |
| broker as a tall hub bar between the order side and the inventory and payment side     | picture 6 has eight lines converging on a small box; Mermaid has five labels in one row. Now every event line is short, straight and horizontal |
| red numbered badges 1 to 7 on a red path; other lines dark grey                        | picture 6 numbers 8 steps in small grey text (the scenario has 7); Mermaid hides the numbers in labels                                          |
| solid line with filled head for sync, dashed with open head for async                  | picture 6 writes "async:" in every label; meaning now has line, head and legend, not colour alone                                               |
| cylinders for stores, dashed outline for outside companies, role fills                 | picture 6 is all white boxes                                                                                                                    |
| tech in brackets and a one-line duty in each box                                       | picture 6 dropped the duties; Mermaid has them                                                                                                  |
| legend built from what is drawn (7 roles, 2 line kinds, the step badge)                | neither original has one                                                                                                                        |
| text 13.5 to 16 px with halos; no label on a zone border; login routed above the zones | picture 6 uses 11 px labels; the board mock had labels on borders                                                                               |
| 1890 x 890 (about 2:1)                                                                 | fits a slide or a doc page; Mermaid's is 2054 x 1792 and mostly empty                                                                           |

Kept honest: login is drawn solid (it is not a broker event; Mermaid drew it dotted); "stock.reserved" to the payment service has no number because the scenario gives it none. DejaVu Sans only, bold faked with a thin stroke (no bold face bundled), arrowheads as polygons, studio shadow by `feDropShadow`; nothing copied, nothing fetched.

Files (`work/review/fable-trial/redesign/`):

- `order-platform-board.svg`, `order-platform-board.png` (2x)
- `order-platform-studio.svg`, `order-platform-studio.png` (2x)
- `preview-board.png`, `preview-studio.png` (1500 px, the ones I opened)
- `gen.mjs` (generator; `node work/review/fable-trial/redesign/gen.mjs`, uses the repo's resvg-wasm and bundled font)

My own view after opening both: clearly better than picture 6; better than Mermaid's on order of reading, steps, legend and use of space; equal on content. Known weak spots: the lower halves of the Public and DMZ zones are empty; the studio service fill is close to white, so services and outside companies differ mainly by outline; the legend swatch for "Data store" is a box, not a small cylinder. Not judged blind; a panel slot should confirm.

## Token use

About 85k to 95k tokens in this seat by my own count (no ledger entry was started; helper agents: none), against the 150k aim. Largest items: viewing 9 pictures, the two catalog reads, the plan excerpts.
