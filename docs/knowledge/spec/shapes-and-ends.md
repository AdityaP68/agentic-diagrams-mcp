# Shapes, line ends, role and tone

Additive presentation fields of the Graph IR `draw` block (version stays 1), the fills they imply, the style tokens that replace the `shape.*` look bundles, and how both engines paint them. Builds on `draw.md` (draw mode, frame, legend, precedence) and `style-registry.md` (tokens, contrast gate, stable fill). Plan: `docs/plans/shapes-and-ends.md`.

## IR fields (all optional, enums only: no new text)

```text
node.draw += { shape?: Shape, role?: Role, tone?: Tone }
edge.draw += { head?: End, tail?: End }
Shape = box | rounded | pill | circle | circle-thick | bullseye | diamond | hexagon | cylinder | queue | document | note | person
End   = none | arrow | open | triangle-hollow | diamond | diamond-filled | circle | crow-one | crow-zero-one | crow-one-many | crow-zero-many
Role  = person | frontend | edge | service | workflow | messaging | store | external | system | neutral
Tone  = good | warn | bad | neutral | level-0 | level-1 | level-2 | level-3 | level-4
```

- Any other value (wrong case, `Box`, `accent`, `topic`, `cloud`, `bar`, `level-5`, `level-`, a number, `""`, `__proto__`) is `INVALID_INPUT` at the field's path (for example `nodes[3].draw.shape`). Unknown keys stay rejected. Groups still have no `draw`.
- The fields add no draw items and no draw text bytes (the two caps of `draw.md` are unchanged).
- `inShapeMode(graph)`: true when any node `draw` has `shape`, `role` or `tone`, or any edge `draw` has `head` or `tail`. Shape mode implies draw mode.
- File names: two graphs that differ only in one of these five fields (any node or edge) get different render file names. Field order in the hash is fixed (shape, role, tone; head, tail), never input key order.
- `transform_graph` keeps them with their node or edge (dropped and counted in `droppedDraw` exactly like the rest of that `draw`). `export_mermaid` output is unchanged (the existing draw warning). `query_graph` and `validate_diagram` accept them.
- JSON Schema (`schema:check`) lists the five enums. `docs/knowledge/ir-schema.md` names them in its one draw line.

## Effective shape

1. `draw.shape` when given.
2. Otherwise, when `draw.role` is given: `person` gives `person`, `store` gives `cylinder`, `messaging` gives `queue`.
3. Otherwise the style's default node shape: `shape.node` `rect` is `rounded` with `radius.node`; `pill` is `pill`.

Nodes not in a shape-mode graph are drawn exactly as before (no shape class, no geometry change).

## Fills (draw mode)

Order, first match wins: unresolved fill; `emphasis: "muted"` (page fill); tone fill; role fill; kind fill; neutral (`fills.kind[0]`).

- **Kind fill:** in draw mode, `stableFill(style, variant, kind)` (style-registry spec): the same kind has the same fill in every draw-mode picture, whatever other kinds are present. **Without `draw`** every style keeps the order-based fill (sorted kinds of the picture), so every golden without `draw` keeps its bytes.
- `KIND_FILL_SLOT` gives a fixed slot to every node kind our analyzers emit. Within the kind set of any one analyzer, two kinds share a slot only when that set has more than 6 kinds (test: for each analyzer's kind list, read from its source, count shared slots).
- **Role fill:** a fixed slot of `fills.kind`: `neutral` 0, `external` 0, `person` 1, `frontend` 2, `edge` 2, `service` 3, `system` 3, `workflow` 4, `messaging` 5, `store` 6. Slot `s >= 1` maps to `fills.kind[1 + (s - 1) mod (n - 1)]`. Roles that share a slot share one legend entry.
- **Tone fill:** `good`, `warn`, `bad` from `fills.tone`; `neutral` is `fills.kind[0]`; `level-i` is `ramp[0] + (ramp[1] - ramp[0]) * i / 4` per sRGB channel, each channel rounded half up, written `#rrggbb`. Text on a level fill is `colour.ink` or `colour.page`, whichever has the higher contrast ratio against it (ties: ink).
- A fill depends only on (style, variant, kind, role, tone, unresolved, emphasis): never on other nodes, input order, call order or locale.

## Colour-vision rule

Colour never carries meaning alone:

- Every tone except `neutral` draws a **tone mark** in the node's top-left corner, `<g class="draw_tone" data-tone="<tone>">` with one `<text>`: `good` `+`, `warn` `!`, `bad` `x`, `level-i` the digit `i`. The mark is drawn also when the node is unresolved or muted (the fill then does not show the tone). Mark: circle of radius 8 centred on the box's top-left corner, fill `colour.page`, stroke `colour.outline`, letter 11 px `colour.ink`.
- Roles are named in the legend; roles that share a fill are named together in one entry.
- Tone fills are not judged by the `cvd` rule (the mark backs them). Removing the mark makes the colour-vision test fail.

## Contrast gate additions

`checkStyle` judges, in both variants: `text` (4.5) `colour.ink` and `colour.muted` against `fills.tone.good`, `.warn`, `.bad`; the chosen text colour against each of the five level fills (`fg` named `tone.level-i.text`, `bg` `tone.level-i`); `colour.ink` against `colour.page` for the tone mark. Role fills are `fills.kind` slots and are judged as before (classic's grandfathered entries unchanged). No new `GRANDFATHERED` entry may be added for these pairs.

## Shape geometry (`src/render/draw/shapes.ts`, pure)

```text
SHAPES: readonly Shape[]                                  (the list above, in that order)
shapeBox(shape, text: {w, h}, tokens) -> { w, h, inner: { x, y, w, h } }     inner is relative to the box's top-left
outlinePath(shape, box: {x, y, w, h}, tokens) -> string   SVG path data only (M, L, C, A, Q, Z, numbers); no other characters
inside(shape, box, point, tolerance = 0.5) -> boolean
clipEnd(shape, box, from: {x, y}, to: {x, y}) -> {x, y}   the point where the segment from -> to (to = the box's side) first meets the outline
```

- **Text fit:** for every shape and every text size up to the longest allowed node text (label at 220 px by 3 lines plus subtitle 1 line plus description 2 lines, at the node font of each style), `inner.w >= text.w`, `inner.h >= text.h`, and all four corners of `inner` are `inside` the outline. Box sizes snap to `layout.grid` like today's nodes.
- **No new cuts:** a shape never cuts text. For any graph, `stats.truncatedLabels` with shapes equals `truncatedLabels` of the same graph with every `shape` removed. Shapes enlarge the box instead.
- `circle`, `circle-thick`, `bullseye`: width equals height. `bullseye` draws a filled inner circle behind the text only when the text is empty after cleaning (otherwise a second ring). `circle-thick` has a stroke of at least twice `stroke.node`.
- `person`: head circle above a rounded body; the text sits in the body. `cylinder`: elliptic top, text below the top rim. `queue`: cylinder on its side, text between the end caps. `document`: wavy bottom edge. `note`: folded top-right corner. `pill`: radius half the height. `rounded`: `radius.node`. `box`: radius 0.
- Badge (`draw.badge`) sits at the top-right of the bounding box for every shape, as today.
- Hostile labels (C0, bidi, zero-width, U+2028/9, `]]>`, `-->`, `<script>`, 2,000 chars) in every shape render to a well-formed SVG and a PNG with both engines.

## Line ends (`src/render/draw/ends.ts`, pure)

- Absent `head`: `arrow` when the graph is directed, `none` when not. Absent `tail`: `none`. `arrow` is today's arrowhead (the style's `arrow` token, legacy marker ids `arrow-e`, `arrow-u`, `arrow-h`, `arrow-m`), so a shape-mode graph without ends has today's markers.
- Ends are drawn when given, also in an undirected graph.
- Every other end is an SVG `<marker>` with id `end-<End>-<k>`, `k` the edge's paint key (`e` plain, `u` unresolved, `h` highlighted, `m` muted), coloured like its line. `head` uses `marker-end`, `tail` `marker-start`; markers orient along the line (`auto-start-reverse`).
- **Emission:** a new end marker is in `<defs>` only when an edge uses it, each id once, sorted by id in code-unit order, after the legacy markers (whose order and presence are as today). Unused ends write nothing.
- Geometry: the tip of `arrow`, `open`, `triangle-hollow`, `diamond`, `diamond-filled` and `circle` touches the line end; crow ends put the foot's widest point at the line end. `triangle-hollow`, `diamond` and `circle` are filled with `colour.page`. `crow-one` is two bars, `crow-zero-one` a circle and a bar, `crow-one-many` a bar and the foot, `crow-zero-many` a circle and the foot. Markers scale with the line width like today's arrowheads.
- **Ends touch the outline:** in shape mode the painter moves each route end to the effective shape's outline (`clipEnd`) for ELK routes and for Graphviz routes of `diamond`, `hexagon`, `circle`, `circle-thick`, `bullseye`, `cylinder`, `box`, `rounded`, `pill` (within 1 px). For `person`, `queue`, `document`, `note` laid out by Graphviz the end touches the bounding box (gap at most 25% of the box's shorter side).
- The edge `<g>` carries `draw_head_<End>` and `draw_tail_<End>` class tokens when the field is given.

## Legend (draw mode, `draw.md` "Frame" extended)

New keys, in this order after `step` and before `kind:*`, each only when its condition holds:

| KEY           | condition                                                                                                     | label                                                                                                                                         |
| ------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `tone:<Tone>` | a node is drawn with that tone (not `neutral`); in Tone order                                                 | `good`, `warning`, `bad`, `level 0` ... `level 4`; sample: swatch plus mark                                                                   |
| `role:<Role>` | a resolved, non-muted, untoned node shows that role's fill; one per slot, key of its first role in Role order | the roles of that slot drawn in the picture, in Role order, joined by `, `                                                                    |
| `end:<End>`   | an edge is drawn with that end (not `none`, not `arrow`); in End order                                        | fixed words: `open arrow`, `inheritance`, `aggregation`, `composition`, `circle`, `exactly one`, `zero or one`, `one or more`, `zero or more` |

- `kind:*` entries count only nodes whose fill shows their kind (no tone, no role). The 12-entry cap and `+N more` apply to the whole list; `unresolved` is never folded. Labels are fixed words or kind names (existing path); no other text reaches the legend.

## Style tokens (StyleSpec)

Replace the `shape.*` look bundles. Every object stays strict.

| token         | values (classic / line)    | governs exactly                                                                                                                                                                                                                                                                                  |
| ------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `node.fill`   | `solid` / `outline`        | Graphviz node default style `rounded,filled` or `rounded` (dashed variants for unresolved); Graphviz `peripheries=2` on highlighted nodes only with `solid`; the second highlight outline in our painter only with `solid` (with `outline`: only on an unresolved highlighted node in draw mode) |
| `arrow`       | `filled` / `open`          | the arrowhead path (filled triangle or open chevron) in our painter; Graphviz `arrowhead=vee` and `penwidth=<stroke.edge>` in the edge defaults with `open`                                                                                                                                      |
| `group.title` | `inline` / `band`          | our painter's group title (muted text, or a page-coloured band with bold ink text) and the group box stroke width (`stroke.zone` with `band`, none written with `inline`); Graphviz cluster style `rounded,filled` or `solid`                                                                    |
| `tile.stroke` | `page` / `outline`         | the tile and arc separator colour of the folder pictures (`colour.page` or `colour.outline`)                                                                                                                                                                                                     |
| `fills.tone`  | `{ good, warn, bad }` Fill | tone fills; line uses `colour.page` for all three (the mark carries the meaning)                                                                                                                                                                                                                 |

- Removed: `shape.group`, `shape.edgeCorner` (edge corners are rounded by `radius.edgeCorner`; 0 is sharp). `shape.node` stays (`rect` or `pill`), read only as the default node shape (see "Effective shape").
- Fork scan: `SHAPE_COMPARES_ALLOWED` is empty; no source file under `src/render`, `src/diagrams`, `src/fs/render` compares a `shape.*`, `node.fill`, `arrow`, `group.title` or `tile.stroke` token with a string outside `src/render/styles/*` and `src/render/draw/{shapes,ends}.ts` (where `switch` over the Shape and End vocabularies is the point).
- `arrow` leaves the not-drawn list. `node.fill`, `arrow`, `group.title`, `tile.stroke` and `fills.tone.*` each move bytes in at least one picture of the token-flip set (the sheets are added to it).
- `RENDER_VERSION` is 2. `test/golden/style-spec-hashes.json` has entries `"1"` (unchanged) and `"2"` (new hashes of both built-ins).

## Painting

- **Shape mode, ELK:** layout as today with each node's box from `shapeBox`; painted by the shared painter (same writer as today's ELK pictures).
- **Shape mode, Graphviz:** Graphviz lays out only. The layout DOT gives each node a fixed size from `shapeBox` and a Graphviz shape for clipping (`diamond`, `hexagon`, `circle` for the three circles, `cylinder`; `box` for the rest); every edge `dir=none` and `id="e<index>"`; labels go through `quote()` as today. It is rendered as `json0`; the painter reads numbers only: graph `bb`, node `pos`/`width`/`height` by name `n<i>`, cluster `bb` by name `cluster_<i>`, edge spline points (tail to head) and `lp` by `id`. Y is flipped. A missing object, a non-finite number or a point count that is not 3n+1 is a render error (`INTERNAL`), never a partial picture. No text is read back. Graphviz routes are drawn as cubic Bezier paths, ELK routes as polylines. The saved source is the layout DOT; `engine` is `graphviz`; the frame wraps the result as for ELK.
- **Not in shape mode:** both engines exactly as before (Graphviz paints itself; `fixGraphvizDash`; frame). In draw mode only the kind fills change (stable fill).
- Engine choice (`engine: "auto"`) is unchanged.
- Fallback (only if the plan's task 7 checkpoint switches to it): Graphviz paints shape-mode graphs natively, ignores the five fields, and `render_graph` stats gain `ignoredDraw` (number of node and edge `draw` objects with at least one ignored field); absent when 0.

## Sheets (goldens)

- `fixtures/shapes/shape-sheet.json`: one node per Shape (label = the shape name), one node per Tone except `neutral`, one node per Role; no edges. `fixtures/shapes/ends-sheet.json`: per End one edge `head` = End between two boxes; three edges with `tail` (`diamond`, `crow-zero-many`, `circle`); one unresolved and one highlighted edge with `head: "triangle-hollow"`.
- Goldens through ELK, one per sheet, style and variant: `shape-sheet.elk.<style>-<variant>.svg`, `ends-sheet.elk.<style>-<variant>.svg` (8). Through Graphviz read-back in classic light: `shape-sheet.graphviz.classic-light.svg`, `ends-sheet.graphviz.classic-light.svg` (2). Not one golden per shape.
- Every existing golden and every non-draw entry of `style-parity.json` is byte-identical. Only the five `*.readable.svg` goldens and the `draw|*` parity entries change (stable kind fills), through `snapshots:update` with a reason.

## Determinism and hostile input

- Same input, same bytes (SVG, PNG, file names) on every run, in both engines, under packing, with groups, light and dark. Geometry numbers are written with the existing number formatter; marker and legend order are fixed tables or code-unit sorts; no time, randomness or locale.
- The five fields are enums: no user text reaches a class token, marker id or `data-` attribute except these enum values. Labels, subtitles, descriptions and badges keep the existing clean, cut and escape path inside every shape.
- Graphviz `json0` is parsed with `JSON.parse` after the layout; its size is bounded by the render caps; label strings in it are never used.
- Caps and time limits unchanged (render caps by count; the worker timeout covers the read-back).
