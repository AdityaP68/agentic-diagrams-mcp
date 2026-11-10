# Draw block (build plan)

Milestone 7 of `docs/plans/phase6-design-review.md` section 3 (design review 2.1 (b)). The cut counter (2.1 (a)) is built. Contract for tests: `docs/knowledge/spec/draw.md`. Decisions O2 and O5 apply and are not reopened here.

Goal: an author can give a picture a title, a one-line takeaway, a generated legend, notes, a subtitle and duty line per box, a badge, line styles (sync against async), numbered steps and emphasis, without tricks (Fable trial gaps 1, 2, 3, 5, 6; gap 4 too). An IR without `draw` renders byte-identical.

## 1. Scope

In: IR `draw` on the graph, nodes and edges (fields below); content hash; the frame step (title band, takeaway, legend, notes); edge dash patterns and widths; emphasis; step and node badges; transforms that keep or drop draw items and count the drops; schema export; `render_graph` description line; graph-ir syntax note; `export_mermaid` warning.

Out (do not build, do not add fields for): `audience`, `frame`, `flow`; `shape`, `role`, `tone`, compartments, rows, `endLabels`, `head`/`tail` ends, group-level draw (milestones 9 to 11); the shared painter decision (O4, milestone 10); `dress` and analyzer renders with titles (milestone 8); step-order checks (check engine); HTML-like or record labels in DOT; note markers on targets (notes are footnotes in this milestone); board or studio tokens.

## 2. Schema (`src/ir/schema.ts`, additive; new file `src/ir/draw.ts` for the draw schemas and the pre-check)

Text fields are `z.string().min(1).max(N)`; zod v4 counts code points (verified: `max(2)` accepts two emoji). Text is accepted as given and cleaned at render (same as labels); ids are `Id`.

```text
Graph.draw?  strictObject {
  title?:    Text<=120
  takeaway?: Text<=200
  legend?:   "auto" | "none"            (absent means "auto"; no zod default: parsed output equals input)
  notes?:    array<=30 of strictObject { text: Text<=200, on?: Id, edge?: Id }   (at most one of on, edge)
}
Node.draw?   strictObject { subtitle?: Text<=80, description?: Text<=160, badge?: Text<=8, emphasis?: "highlight"|"muted" }
Edge.draw?   strictObject { style?: "solid"|"dashed"|"dotted"|"thick", step?: int 1..99, emphasis?: "highlight"|"muted" }
```

- `on` names a node or a group (one shared namespace, so it is unambiguous); `edge` names an edge `id` (a separate namespace). Both given, or a name that does not exist: issue at `draw.notes[i].on` / `.edge`.
- Strict objects reject `__proto__`, `constructor`, `prototype` as unknown keys (verified with zod: `unrecognized_keys` on a JSON-parsed `__proto__`). No `z.record` inside `draw`.
- Graph-wide caps, in `GraphSchema.superRefine` (issue at `draw`) and as a raw pre-check: **draw items** at most 20,000 (1 for the graph `draw` object, 1 per note, 1 per node `draw`, 1 per edge `draw`); **draw text** at most 200,000 UTF-8 bytes (sum over title, takeaway, note texts, subtitles, descriptions, badges).
- Pre-check `assertDrawBudget(raw: unknown)` in `src/ir/draw.ts`, called in `parseGraph` (`src/tools/context.ts`) and `parseGraphHard` (`src/graph/io.ts`) after the node and edge count checks and **before** `GraphSchema.safeParse`: walks the (count-capped) raw arrays, counts only string values of the six text fields, stops at the first cap crossed, throws `LIMIT_EXCEEDED` through `assertWithin('draw items' | 'draw text bytes', n, max)`. Non-string or malformed values are left to zod.
- Reachability: default limits are 2,000 nodes and 20,000 edges, so both caps are reachable through the tools (22,000 items; 2,000 nodes with full text is about 500 KB).
- "Draw mode" = the graph has a `draw` key or at least one node or edge has one (an empty `{}` counts). Everything below changes output only in draw mode.
- JSON Schema: `npm run schema:export` regenerates `schema/graph-ir.schema.json` (three new optional objects, `additionalProperties: false`); the cross-field rules (`on`/`edge` resolve, one of the two, the two caps) are zod-only and listed in the spec. `schema:check` must pass.
- `docs/knowledge/ir-schema.md` gets one line after "Labels never contain file contents" (1,752 of 2,500 bytes today; the line is about 300):
  `- Optional \`draw\` (graph: title, takeaway, legend, notes; node: subtitle, description, badge, emphasis; edge: style, step, emphasis) is presentation only, strict and capped (20,000 items, 200 KB text); an IR without it renders as before. Contract: \`docs/knowledge/spec/draw.md\`.`

## 3. Content hash (`src/render/index.ts` `contentHash`)

Same pattern as `highlightOf`: append only when present, so every existing name is stable and `RENDER_VERSION` stays 1.

- node tuple: `...(n.draw ? [['d', subtitle ?? null, description ?? null, badge ?? null, emphasis ?? null]] : [])`
- edge tuple: `...(e.draw ? [['d', style ?? null, step ?? null, emphasis ?? null]] : [])`; edges that are note targets also contribute `e.id` (only when some note has `edge`).
- graph: `...(g.draw ? [['d', title ?? null, takeaway ?? null, legend ?? 'auto', notes.map(x => [x.text, x.on ?? null, x.edge ?? null])]] : [])` appended to `drawn`.
- Fixed field order in explicit arrays (never `JSON.stringify(n.draw)`, whose key order is input order).
- Update the comment in `src/graph/render.ts` line 131 only if touched; it stays true (attrs are still not hashed).

## 4. Precedence (one table; tokens in a new `src/render/draw/tokens.ts`, not in `theme.ts`, so the style-registry worktree does not collide)

Base edge width: 1.2 (classic), 1 (line style); `thick` base 2.6. Emphasis `highlight` adds 1.2 to the base (1.2 + 1.2 = today's `HIGHLIGHT_WIDTH` 2.4).

| state of an edge (draw mode)              | colour                   | dash                               | width                      | legend entry                |
| ----------------------------------------- | ------------------------ | ---------------------------------- | -------------------------- | --------------------------- |
| `unresolved: true` (any `draw`)           | `theme.unresolvedStroke` | unresolved pattern (ignores style) | base + bump if highlighted | `unresolved`, always, first |
| `draw.emphasis: "highlight"`              | `HIGHLIGHT[theme]`       | from `style`                       | base + 1.2                 | `highlighted`               |
| `draw.emphasis: "muted"`                  | `theme.clusterStroke`    | from `style`                       | base                       | `muted`                     |
| no `draw.emphasis`, `attrs.highlight` set | treated as `highlight`   |                                    |                            | `highlighted`               |
| plain                                     | `theme.edge`             | from `style`                       | base                       | style entries               |

Nodes: unresolved keeps fill, stroke and dash; `highlight` gives the highlight stroke, width 2.4 and the second outline (in amber on unresolved nodes); `muted` gives fill `theme.bg`, stroke `theme.clusterStroke`, text `theme.mutedText`. `muted` on an unresolved node or edge is ignored (never hide what is unresolved). `draw.emphasis` always wins over `attrs.highlight` (so `muted` on a cycle member is muted). Outside draw mode nothing changes: `attrs.highlight` edges stay dotted and an unresolved highlighted edge keeps today's highlight colour (goldens).

Dash patterns (X7), SVG `stroke-dasharray`:

| style      | ELK             | Graphviz                       | linecap          |
| ---------- | --------------- | ------------------------------ | ---------------- |
| solid      | none            | none                           | butt             |
| dashed     | `10 5`          | `10,5` (rewritten, see 5.3)    | butt             |
| dotted     | `1 5`           | `1,5` (Graphviz native)        | round (ELK only) |
| thick      | none, width 2.6 | none, `penwidth=2.6`           | butt             |
| unresolved | `5 3` (today)   | `5,2` (today, native `dashed`) | butt             |

## 5. Rendering

### 5.1 Model (`src/render/model.ts`, only in draw mode)

`buildModel` gains `draw?: MDraw` and per item fields: `MNode.subtitle?, description?, badge?: LabelBox`, `MNode.emphasis?: 'highlight'|'muted'`; `MEdge.style, step?, emphasis?`. Sizes: subtitle 1 line at `fontSize - 2`, description up to 2 lines at `fontSize - 2`, both within `NODE_MAX_TEXT_WIDTH`; node height grows by their line heights. Badge 1 line, 11 px, max width 72. All text through `layoutLabel` (so `cleanLabel`) and `countTruncated` counts every draw `LabelBox` (and the frame's, see 5.2). Outside draw mode `buildModel` must take the exact current path (guard with one `hasDraw` boolean at the top).

`chooseEngine` in auto: prefer ELK for draw-mode graphs within the ELK caps (`wantsElk = groups || line || hasDraw`), because ELK carries the full fidelity. Changes engine only for new input.

### 5.2 Frame step (`src/render/draw/frame.ts`, pure, worker-safe)

Where: inside the worker job (`src/render/jobs.ts`), after the engine SVG is final (after packing) and before the PNG job; `graphviz()` and `elk()` both call `frameSvg(engineSvg, model)` when `model.draw` has a title, takeaway, legend entry or note. Time: covered by the worker timeout; the frame is linear in its (capped) content.

How it composes (one implementation for both engines; no engine reads):

1. Read the engine root tag with one anchored regex: `width`, `height` (Graphviz in `pt`, converted to px by 4/3; ELK in px) and `viewBox`. No match: throw (job error, `INTERNAL`); tested.
2. Rewrite only that root tag: keep `viewBox`, `xmlns`, `xmlns:xlink` and other attributes, set `x="0" y="<top>" width="<px>" height="<px>"`, add `class="frame-body"`. The engine SVG becomes a nested `<svg>`; its content is untouched.
3. Outer root: `<svg xmlns xmlns:xlink width="W" height="H" viewBox="0 0 W H" font-family="<SYSTEM_FONT_STACK>">`, full background rect `theme.bg`, then `g.frame-title`, `g.frame-takeaway`, the body, `g.frame-legend`, `g.frame-notes`.

Sizing (px, rounded with `n()`; MARGIN 16): `W = max(ceil(bodyW), 400)`; text width `W - 32`. Title 20 px, weight 700, `theme.text`, max 2 lines, line height 26. Takeaway 14 px, `theme.text`, max 3 lines. Top band = 16 + title + 6 + takeaway + 12 (0 when neither). Legend below the body after 12 px: entries flow left to right, wrap at `W - 32`; entry = 28 x 14 sample + 6 + label (12 px, `theme.mutedText`, 1 line, max 200 px), 16 px between entries, row height 22. Notes below the legend: 12 px `theme.text`, each `"<k>. "` plus, when targeted, `"<target label, cut to 40>: "`, then the text, up to 3 lines at `W - 32`. Bottom margin 16. Every frame text goes `cleanLabel -> layoutLabel -> esc`; frame cuts add to `truncatedLabels`; a text empty after cleaning is not drawn and counts as one cut.

Theme tokens used: `bg`, `text`, `mutedText`, `edge`, `clusterStroke`, `unresolvedStroke`, `unresolvedFill`, `nodeStroke`, `kindFills` via `fillFor`, `HIGHLIGHT`, `HIGHLIGHT_WIDTH`, `SYSTEM_FONT_STACK`; line themes: kind swatches are tone patterns, so the frame adds `toneDefs` only for tone ids the body does not already define (no duplicate ids).

### 5.3 Engine changes (draw mode only)

- ELK (`elk.ts` `drawSvg`): edge groups get classes `draw_style_<s>`, `draw_emph_<e>`; dash, colour and width from section 4; marker `arrow-m` (muted) emitted only when used. Subtitle and description lines under the name in `theme.mutedText`. Node badge: pill at the top-right corner (height 16, fill `theme.bg`, stroke `theme.nodeStroke`, 11 px `theme.text`), `g.draw_badge`. Step: circle r 9 filled `HIGHLIGHT[theme]`, number 11 px in `theme.bg`, at the polyline midpoint by length, or left of the edge label box when there is a label; `g.draw_step`.
- Graphviz (`dot.ts`): class tokens use underscores (Graphviz writes `-` as `&#45;` in `class`, verified). Subtitle and description become extra label lines (one font; DOT has no per-line style without HTML labels). Badge as `xlabel`, step as `taillabel` (font 12, `fontcolor` highlight). Emphasis and widths via `color`/`penwidth`; muted nodes via `fillcolor`/`color`/`fontcolor`. Dashed: Graphviz has no custom dash, so a post-pass `src/render/draw/gv-dash.ts` rewrites `stroke-dasharray="5,2"` to `"10,5"` inside `<g ... class="edge draw_style_dashed...">` groups only (linear scan, ends at that group's `</g>`); unresolved groups are never touched.
- Every DOT string still goes through `quote()`; all text through `cleanLabel`.

### 5.4 Legend (`src/render/draw/legend.ts`, from the model, i.e. what is drawn)

Fixed order; an entry exists only when its condition holds:

1. `unresolved`: any unresolved node or edge. Drawn even when `legend: "none"` (then it is the only entry). Never folded into "+N more".
2. Edge styles `solid`, `dashed`, `dotted`, `thick`: when the resolved edges have 2 or more distinct effective styles (`style ?? "solid"`); one entry per style present. Label: the sorted (code-unit) distinct `kind`s of resolved edges with that style, first 3 joined by ", " plus " +N", else the fixed word ("solid line", ...).
3. `highlighted`: any node or edge drawn highlighted. 4. `muted`: any drawn muted. 5. `step`: any edge with `step` (sample badge "1", label "step order").
4. Node kinds: when resolved, non-muted nodes have 2 or more distinct `kind`s; one swatch per kind, sorted, label = kind.
   Cap 12 entries; the rest becomes one item "+N more" (`data-key="more"`). Each entry is `<g class="legend-entry" data-key="...">` with keys `unresolved`, `style:<s>`, `emphasis:highlight`, `emphasis:muted`, `step`, `kind:<i>` (i = position in the sorted kind list; kind text never goes into an attribute).

## 6. Transforms (`src/graph/transform.ts`)

Node and edge `draw` travels with its object (filter, focus and reduce keep objects; collapse keeps preserved nodes). Dropped and counted as `droppedDraw` in that step's stats:

- a node `draw` whose node is removed or merged into a folder; an edge `draw` whose edge is removed or merged (collapse rebuilds every edge, so all edge `draw`s are dropped);
- a note whose `on` no longer exists (filter and focus prune groups; collapse removes all groups) or whose `edge` id no longer exists (collapse edges have no ids).

Graph-level title, takeaway, legend are kept. A `notes` array that becomes empty is removed; a `draw` object that becomes `{}` stays (draw mode stays on). `droppedDraw` is present in a step's stats only when that step's input is in draw mode (existing stats stay byte-identical). Every result validates (`GraphSchema`).

## 7. Other tool surfaces

- `render_graph`: append to the `graph` describe text: `, draw? (title, takeaway, legend, notes; node and edge draw): see diagram_catalog graph-ir`. Today 8,813 tokens (`npm run tools:cost`); cap 9,400 (`test/harness/tool-definition-budget.test.ts`). No new input fields. Truncation warning unchanged.
- `docs/knowledge/syntax/graph-ir.md` (served by `diagram_catalog`): a "Draw block" section of at most 900 bytes; its JSON example goes **after** the existing first fenced block (the catalog example is the first block).
- `export_mermaid` with a draw-mode IR: output unchanged, plus one warning `draw block ignored (export_mermaid does not draw titles, legends or line styles)`.
- `query_graph`, `validate_diagram` (`graph`): accept `draw`, no other change. Analyzers emit no `draw` in this milestone.

## 8. Tests first (test-writer works from the spec only)

From review 2.1: (1) two graphs that differ only in `draw` (graph title; node subtitle; edge style) get different file names; (2) all existing goldens byte-identical (full golden run, no `snapshots:update` for old files); (3) unknown key inside graph, node, edge and note `draw` is `INVALID_INPUT` at the path; (4) `__proto__`, `constructor`, `prototype` keys in a note and in node `draw` rejected; (5) hostile text (C0, DEL, U+202E, U+2066, U+200B, U+FEFF, U+2028/9, `]]>`, `-->`, `<script>`) in title, takeaway, note, subtitle, description, badge renders to SVG and PNG with both engines and appears only escaped; (6) property test over seeded random draw graphs: legend keys equal exactly the set derived from the drawn items (section 5.4 rules); (7) `unresolved` plus `style: "dashed"` plus `emphasis: "highlight"` stays amber with the unresolved pattern and the legend has `unresolved` (also with `legend: "none"`); (8) collapse of a graph with notes reports `droppedDraw` and the result validates; (9) over-cap draw text is `LIMIT_EXCEEDED` before any work (an input that also has a dangling edge returns `LIMIT_EXCEEDED`, not `INVALID_INPUT`); (10) cut on node, edge, group label each raise `truncatedLabels` (exists; keep).

Added: (11) item cap: 20,001 items `LIMIT_EXCEEDED`, 20,000 renders or passes validation; text cap at the UTF-8 boundary (multi-byte text at 199,999 / 200,001 bytes); (12) dash pattern per style in both engines, distinct from unresolved; `thick` width; dotted only via style in draw mode (`attrs.highlight` edge not dotted in draw mode, still dotted outside it); (13) `draw.emphasis: "muted"` beats `attrs.highlight`; `muted` on unresolved ignored; (14) `on` unknown, `edge` unknown, both given: `INVALID_INPUT` at the exact path; (15) 13+ legend entries give 12 plus `more` with the right N, `unresolved` never folded; (16) filter, focus and reduce keep kept items' `draw`, count dropped ones; no-draw inputs have no `droppedDraw` key; (17) Graphviz draws subtitle, description, badge and step text (text present in SVG); (18) frame: title, takeaway, legend, notes appear top to bottom; nested body keeps its `viewBox`; outer width at least the body width; title cut raises `truncatedLabels`; empty-after-cleaning title counts one cut; (19) `step` 0, 100, 1.5 and `badge` of 9 code points rejected; 8 emoji badge accepted; (20) `schema:check` passes; (21) tool-definition budget green; (22) `export_mermaid` warning; (23) `engine: "auto"` picks ELK for a small draw graph; (24) same input twice, identical bytes (SVG and PNG), light, dark, line-light; (25) frame and badge text contrast at least 4.5:1 per theme (reuse the contrast helper); (26) `analyzer-invariants` unchanged and green.

## 9. Implementer steps (one commit at the end, tag `draw-block`; `npm run check:changed` after each)

1. **Schema, hash, transforms** (~25k): `src/ir/draw.ts`, schema wiring, pre-check in both parse paths, `contentHash`, transform handling and `droppedDraw`, `schema:export`, ir-schema line. Tests 1, 3, 4, 8, 9, 11, 14, 16, 19, 20.
2. **Frame step** (~30k): model `MDraw`, `frame.ts`, title, takeaway, notes, worker wiring for both engines, `countTruncated`. Tests 5, 18, 24, 25, part of 2.
3. **Legend, edge styles, emphasis, badges, steps** (~30k): `tokens.ts`, `legend.ts`, ELK and DOT changes, `gv-dash.ts`, `chooseEngine`. Tests 6, 7, 12, 13, 15, 17, 23, rest of 2.
4. **Tool surface** (~10k): describe line, graph-ir note, `export_mermaid` warning, budget run. Tests 21, 22, 26; full `npm run check` on a quiet machine.

Helpers: test-writer (Sonnet) before step 1, from `spec/draw.md` only; reviewer (Opus) after step 3 on hostile text in the frame, the Graphviz dash post-pass and the hash; findings become tests.

## 10. Size and budget

M. Estimate 120k tokens total (main thread ~85k across the four steps, test-writer ~20k report and output, reviewer ~15k). Stop and report at 168k.

## 11. Risks

- **Hostile text in a new SVG context** (frame, badges): the frame writes text outside the engine; every string must pass `cleanLabel` and `esc`. `cleanLabel` today does not strip U+061C (Arabic letter mark, a bidi control), U+2060 to U+2064 or C1 controls; add them to the hostile set and, if the test fails, extend `cleanLabel` (check goldens stay identical).
- **Graphviz post-pass** couples us to its SVG text (`stroke-dasharray="5,2"`, class rendering). Pinned version; the test fails loudly on a bump. This is the only engine read-back in the milestone.
- **Nested `<svg>`** with Graphviz `pt` units and `xlink` tooltips: resvg must place it exactly; golden plus PNG size check.
- **Draw-mode default changes** (ELK preferred, legend auto, `attrs.highlight` no longer dotted): new input only; goldens hold.
- **Muted contrast**: `clusterStroke` on the page is under 3:1 in classic light (`#94a3b8`, about 2.6:1). Muted lines are de-emphasised by intent; the style registry (milestone 9) owns the final token. Reviewer to confirm.
- **Contract creep**: no shape, role, tone or group draw fields; the reviewer rejects any.
