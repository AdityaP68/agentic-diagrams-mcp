# Graph IR `draw` block

Optional presentation fields on the Graph IR (version stays 1). Read by `render_graph` (and every tool that renders a Graph IR); kept or dropped by `transform_graph`; accepted and ignored by `query_graph` and `validate_diagram`; ignored with a warning by `export_mermaid`. Plan: `docs/plans/draw-block.md`.

## Fields

```text
graph.draw?  { title?: Text<=120, takeaway?: Text<=200, legend?: "auto"|"none",
               notes?: [ { text: Text<=200, on?: Id, edge?: Id } ] (<=30) }
node.draw?   { subtitle?: Text<=80, description?: Text<=160, badge?: Text<=8, emphasis?: "highlight"|"muted" }
edge.draw?   { style?: "solid"|"dashed"|"dotted"|"thick", step?: integer 1..99, emphasis?: "highlight"|"muted", tone?: "warn"|"bad" }
```

- `Text<=N`: a string of 1 to N code points (an emoji is one). Any characters are accepted; they are cleaned when drawn (see Rendering). `Id`: as node ids (1 to 512, no C0, DEL, U+2028/9).
- `legend` absent means `"auto"`. Parsed output equals the input (no defaults are filled in).
- `on` names a node or a group (they share one namespace); `edge` names an edge `id`. At most one of the two; none means a note about the whole picture.
- Groups have no `draw`. Nodes also take `shape`, `role` and `tone`, edges `head` and `tail`: see `shapes-and-ends.md`. Nodes also take `compartments` (member rows), edges `endLabels`: see `member-rows.md`. `graph.draw.dress?: { numbers?: boolean, domains?: boolean }` asks a render of an analyzer IR to build those rows and ends from the analyzer facts (plus cardinality numbers and one fill per top-level group): see `schema-to-dressed-er.md`. There are no `audience`, `frame` or `flow` fields.
- Every `draw` object is strict: an unknown key, including `__proto__`, `constructor`, `prototype`, is rejected.

## Validation and errors

- `INVALID_INPUT` (path, expected, got): wrong type, text empty or too long, `step` outside 1..99 or not an integer, more than 30 notes, unknown key, a note with both `on` and `edge` (path `graph.draw.notes[i]`), `on` naming no node or group (`...notes[i].on`), `edge` naming no edge id (`...notes[i].edge`).
- `LIMIT_EXCEEDED`, checked on the raw input before the IR is validated or any work starts (so it wins over every `INVALID_INPUT` in the same input):
  - draw items over 20,000; items = 1 for `graph.draw`, 1 per note, 1 per node `draw`, 1 per edge `draw`. Message names `draw items`.
  - draw text over 200,000 bytes; the sum of the UTF-8 byte lengths of every title, takeaway, note text, subtitle, description and badge. Message names `draw text bytes`.
  - `detail.expected` is `<= 20000` or `<= 200000`, `detail.got` the count.
- Validating with `GraphSchema` directly (no tool) enforces the same two caps as an issue at path `draw`.

## Draw mode

A graph is in draw mode when it has a `draw` key or any node or edge has one (an empty `{}` counts). A graph not in draw mode renders byte-identical to before this feature, with the same file names, except that labels containing characters that are invisible or not valid XML (C1 controls, U+061C, U+2060 to U+206F, U+FFF9 to U+FFFB, U+FFFE, U+FFFF, tag characters) now show a space instead of them (a render with U+FFFF used to fail).

## File names

The render file name hash covers every `draw` field. Two graphs that differ only in any `draw` value get different names. Graphs without `draw` keep their old names.

## Rendering (both engines)

Text: every draw text is cleaned like labels (C0, DEL, zero-width, bidi controls, U+2028/9 become spaces; runs of spaces collapse), wrapped, cut with an ellipsis when too long for its place, and XML-escaped. Hostile text always yields a well-formed SVG and a PNG. A cut, or a text that is empty after cleaning, adds 1 to `stats.truncatedLabels` (one per text).

Node:

- `subtitle` (1 line) and `description` (up to 2 lines) appear under the name, inside the box; the box grows to hold them. ELK draws them smaller and muted; Graphviz draws them as extra label lines.
- `badge`: ELK a small pill at the box's top-right corner (`<g class="draw_badge">`); Graphviz an external label next to the box.

Edge:

- `style` (effective style is `solid` when absent). SVG `stroke-dasharray` (separator `,` in Graphviz, space in ELK): `solid` none; `dashed` `10 5`; `dotted` `1 5`; `thick` none with stroke width 2.6. An unresolved edge always keeps today's unresolved pattern (`5 3` ELK, `5,2` Graphviz) and colour, whatever its `style`.
- `step`: ELK a filled circle with the number (`<g class="draw_step">`); Graphviz a number at the edge's start.
- The edge's `<g>` carries class tokens `draw_style_<style>` (when `style` is given) and `draw_emph_<emphasis>` (when drawn emphasised) in both engines. An edge with `tone` also has `draw_tone_<tone>`; its look is in `lifecycle-weight-and-colour.md` (W11-W14).

Precedence:

| item                                      | result                                                                                                                                                                                                                                   |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| unresolved                                | keeps unresolved colour, fill and dash; `muted` is ignored; `highlight` only adds width (edges) or the second outline (nodes)                                                                                                            |
| `draw.emphasis: "highlight"`              | highlight colour, width + 1.2 (edges), thick outline plus second outline (nodes; the line style has no second outline, and Graphviz draws an unresolved highlighted node with both outlines in the unresolved colour); dash from `style` |
| `draw.emphasis: "muted"`                  | lighter line colour (edges); page fill, light outline, muted text (nodes)                                                                                                                                                                |
| `attrs.highlight` without `draw.emphasis` | same as `highlight` (in draw mode only; never dotted in draw mode)                                                                                                                                                                       |
| `draw.emphasis` and `attrs.highlight`     | `draw.emphasis` wins                                                                                                                                                                                                                     |

Outside draw mode `attrs.highlight` keeps its old look (dotted edges).

## Frame (title, takeaway, legend, notes)

Drawn around the engine's picture when at least one of these exists. Outer `<svg>` with a full background; inside, top to bottom: `<g class="frame-title">` (up to 2 lines), `<g class="frame-takeaway">` (up to 3 lines), the engine picture as a nested `<svg class="frame-body">` with its own `viewBox` unchanged, `<g class="frame-legend">`, `<g class="frame-notes">`. Outer width is at least the body's width and at least 400 px. Without any of the four, the output is the engine picture alone.

Notes: numbered `1.`, `2.`, ... in input order, each up to 3 lines; a targeted note starts with the target's label (node or group label, or `source label → target label` for an edge), cut to 40 characters.

Legend: entries in this order, each only when its condition holds; each entry is `<g class="legend-entry" data-key="KEY">`:

| KEY                                                       | condition                                                                                                                                                       |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unresolved`                                              | any unresolved node or edge. Also drawn when `legend: "none"` (then it is the only entry)                                                                       |
| `style:solid` `style:dashed` `style:dotted` `style:thick` | resolved edges have 2 or more distinct effective styles; one key per style present. Label: up to 3 sorted edge kinds of that style plus `+N`, or `<style> line` |
| `emphasis:highlight`                                      | any node or edge drawn highlighted                                                                                                                              |
| `emphasis:muted`                                          | any node or edge drawn muted                                                                                                                                    |
| `step`                                                    | any edge with `step`                                                                                                                                            |
| `kind:0`, `kind:1`, ...                                   | resolved, non-muted nodes have 2 or more distinct `kind`s; one per kind in code-unit order                                                                      |

At most 12 entries; when more qualify, the first 12 are drawn and one more element `data-key="more"` reads `+N more` (N = the rest). `unresolved` is never folded. With `legend: "none"` only `unresolved` can appear. Legend and note texts count toward `truncatedLabels`.

Engine choice: with `engine: "auto"`, a draw-mode graph with at least one edge within the ELK caps (200 nodes, 500 edges) is drawn by ELK.

## Panels

`graph.draw.panels` (optional, 0..6) holds the side panels of `side-panels.md` (six kinds, `flow` included), drawn beside the framed picture by both engines; panel text is rejected, not cleaned; panels count no draw item or byte; a raw size check (6 panels, 64 per list) runs before the schema. Contract: `panels-for-lifecycle-and-graph.md` section 2.

## Stats

- `render_graph`: `stats.truncatedLabels` includes draw text cuts; no other new fields.
- `transform_graph`: each step's stats has `droppedDraw` (integer) when that step's input is in draw mode, absent otherwise. It counts node `draw`s whose node was removed or merged, edge `draw`s whose edge was removed or merged (collapse merges every edge), and notes whose `on` or `edge` target no longer exists. Kept nodes and edges keep their `draw` unchanged; graph title, takeaway and legend are always kept; a `notes` list that becomes empty is removed; `draw: {}` stays. The result always validates.
- `export_mermaid` on a draw-mode IR: output unchanged, `warnings` includes `draw block ignored (export_mermaid does not draw titles, legends or line styles)`.

## Determinism

Same input, same bytes (SVG, PNG, file names) on every run and theme. Nothing in the frame depends on time or locale.
