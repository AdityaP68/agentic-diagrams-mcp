# `render_diagram` (M6: custom SVG kit)

Draws a diagram from a structured spec with the built-in SVG kit (no external engine, no network). Eleven kinds; `kind` is the catalog id. All are `supported` in `diagram_catalog` once this milestone is merged: `sequence`, `fishbone`, `swot`, `venn`, `comparison-matrix`, `timeline`, `railroad`, `two-by-two`, `pyramid`, `cycle`, `gantt`.

## Tool

Input: `{ kind, spec, theme?: "light"|"dark" (light), format?: "svg"|"png"|"both" (both), name?: /^[A-Za-z0-9._-]{1,48}$/, preview?: boolean (true) }`.

Output (structured): `{ kind, files: [{ kind: "svg"|"png"|"source", path, bytes }], stats: { drawn, width, height, truncatedLabels, pngWidth?, pngHeight?, durationMs }, warnings?: string[], preview?: { width, height } }` plus an MCP `image` block (PNG, at most 800 px wide and 150 KB). The SVG is never returned inline.

- Files go only to the output directory: `[<name>-]<kind>-<12 hex>.{svg,png,json}`. The `.json` source is `{ "diagram": kind, "spec": <validated spec> }`. The hash covers kind, theme, the validated spec (key order of the input does not matter) and `RENDER_VERSION`/engine fingerprint; the same input gives byte-identical files across runs and processes. Nothing is written when validation or rendering fails.
- `stats.drawn` counts drawn items (see each kind). `stats.width/height` are the SVG size in px.
- `stats.truncatedLabels` counts labels that were shortened with an ellipsis (or, in `venn`, region items dropped as "+N more") to fit their box. When it is above 0, `warnings` says so. The full text of every wrapped or shortened label is in a `<title>` tooltip inside the SVG and in the saved `.json`.

Errors: argument-schema violations (unknown `kind`, bad `theme`/`format`/`name`) are rejected by the MCP layer. A bad spec is `INVALID_INPUT` with `path` (`spec.<json path>`, e.g. `spec.messages[2].to`), `expected`, `got`, `hint` and up to 50 `issues` (same fields). `TIMEOUT`, `LIMIT_EXCEEDED` (PNG too large), `PATH_DENIED` (output name) as for `render_graph`.

## Library: `validateCustomDiagram(kind, spec)`

Exported from `src/diagrams/index.ts` for `validate_diagram` to call later. Pure, no I/O, never throws on bad input. Returns `{ valid: true, kind, spec }` or `{ valid: false, kind, issues: [{ path, expected, got, hint? }] }`. For an unknown kind the single issue has `path: "kind"`. `drawDiagram(kind, spec, theme)` (same module) validates and returns `{ svg, width, height, drawn, truncatedLabels, texts, boxes }` (it throws a plain `Error` on an invalid spec; the tool validates first). `texts` lists every drawn text line with its measured rectangle (and the box it must stay inside, if any); `boxes` lists boxes grouped by `group` (boxes of one group must not overlap).

## Common rules for every spec

- Every object is strict: unknown keys are errors (`path` names the unknown key). Arrays and strings are bounded as listed below.
- Text fields (ids, labels, titles, cell text) must not contain C0 or C1 control characters, DEL, U+2028/2029, bidi controls (U+061C, U+202A-202E, U+2066-2069), invisible or zero-width characters (U+180E, U+200B-200F, U+2060-2064, U+FEFF), tag characters (U+E0000-E007F), the non-characters U+FFFE/FFFF or lone surrogates. Rejected characters are shown as `\\u{hex}` in error payloads (never raw). They are rejected, not stripped. Labels (everything except `sequence` message text and `timeline`/`comparison-matrix` text and cells) must also not be blank. Markup characters (`< > & " '`) and any other Unicode are allowed and are escaped on output.
- The whole spec may contain at most 20,000 values and be at most 24 levels deep (`railroad`: 40).
- Cross-references are checked: a sequence message or note naming an unknown participant, duplicate ids, a gantt end before start, a matrix row with the wrong cell count, a venn overlap naming an unknown set are all errors at the exact path.
- Text is measured with the bundled font (`measureText`, DejaVu Sans, the same font the PNG uses; bold is counted 12% wider). It is wrapped to the box it lives in, and text never extends past its box or the canvas. A single over-long word is broken with an ellipsis.
- Colors come only from the theme tokens (`src/render/theme.ts`); both themes keep text at WCAG AA contrast (4.5:1) on every background used. Meaning is never color-only (shape, dash, text and position also carry it).
- SVG facts a black-box test may rely on: root `<svg xmlns width height viewBox="0 0 width height" role="img">` with a `<title>` first; the page background is a full-size `<rect>`; text is drawn as `<text x y font-size [font-weight="700"] [text-anchor="middle"|"end"]>`; no `NaN`/`Infinity`; no scripts, no external references, no `<foreignObject>`; the SVG is well-formed XML (resvg renders it to PNG).

## Kinds

### `sequence`

`{ title?, participants: [{ id, label? }] (1..24), messages: [{ from, to, text, kind?: "sync"|"async"|"reply" }] (0..200), notes?: [{ over: id | [id, id], text, after?: int }] (0..50) }`. Shared with the Mermaid exporter. `from === to` is a self-message (a loop on the lifeline). `id` 1..64 chars, `label` 1..80 (shown instead of the id), `text` 0..200 (may be empty), note `text` 1..200. `after` (optional, extension) is the number of messages that precede the note (0..messages.length); default: after the last message. Participant ids must be unique; `from`, `to` and `over` must be participant ids.

Drawing: participant boxes at the top and again at the bottom, dashed lifelines, one row per message and note in order. `sync` = solid line with a filled head, `async` = solid line with an open head, `reply` = dashed line with an open head. Lifeline spacing grows so each message text fits between its two lifelines; a note over two participants spans both lifelines. `drawn` = participants + messages + notes.

### `timeline`

`{ title?, events: [{ label, text }] (1..100) }`. Shared with the Mermaid exporter. `label` (the date or period) 1..60 chars, `text` 0..300 chars (empty shows the label in the card). Vertical axis: labels left of the axis, one card per event on the right, in input order. `drawn` = events.

### `gantt`

`{ title?, sections: [{ name, tasks: [{ id, label, start, end?, days? }] }] }`. Shared with the Mermaid exporter. Sections 1..20, tasks per section 1..60, at most 120 tasks in total; `name` 1..80, `label` 1..120, task `id` 1..64 and unique across the whole chart. `start`/`end` are real calendar dates `YYYY-MM-DD` between 1900 and 2200. `end` is exclusive (the bar covers `start` up to, not including, `end`); `days` is the duration (1..7300); with both they must agree (`end - start == days`); with neither a task lasts 1 day; `end` must be after `start`. The chart may span at most 7,300 days. Drawing: a label column, section bands, one bar per task on a day-resolution axis with date ticks; `<title>` on each bar gives the dates. `drawn` = tasks.

### `fishbone`

`{ title?, effect, categories: [{ name, causes: [{ text, subcauses?: [string] }] }] }`. Categories 1..8 (alternating above and below the spine, starting above), causes per category 1..8, subcauses 0..4; `effect` 1..120, `name` 1..60, cause/subcause text 1..100. Cause rows are one line (shortened with an ellipsis beyond 240 px). `drawn` = effect + categories + causes + subcauses.

### `swot`

`{ title?, strengths: string[], weaknesses: string[], opportunities: string[], threats: string[] }`: each list 0..20 items, 1..200 chars. Grid: strengths and weaknesses on top, opportunities and threats below, each as a titled bullet list (an empty list shows "(none)"). `drawn` = total items.

### `two-by-two`

`{ title?, xAxis: { name?, low, high }, yAxis: { name?, low, high }, topLeft, topRight, bottomLeft, bottomRight }` where each quadrant is `{ title, items: string[] (0..20) }` (title 1..60, items 1..200); axis `name` 1..60, `low`/`high` 1..40. The x axis runs left (low) to right (high), the y axis bottom (low) to top (high). Items belong to a quadrant (they are not positioned). `drawn` = total items.

### `comparison-matrix`

`{ title?, corner?, takeaway?, columns: string[] (1..12, 1..60 chars), rows: [{ label, cells: string[], group? }] (1..60), values?, columnGroups?, pairs? }`: `label` 1..80, every row has exactly one cell per column, cell text 0..160 chars (may be empty), `corner` 1..60 is the heading of the criteria column. Column widths follow content (90..220 px), cells wrap to at most 4 lines. `drawn` = rows x columns, plus the distinct row pairs in the pair panel.

Optional styling (full contract: `matrix-styling.md`): `takeaway` 1..200; `values` (1..16) of `{ key, label, color, symbol? }`, where a cell whose first word is a `key` takes that colour and symbol; `rows[].group` 1..60 (band over each run of rows); `columnGroups` (1..12) of `{ label, columns }` over adjacent columns; `pairs` = `{ title?, list: [{ rows: [label, label], value }] (1..200) }`, drawn as a row-by-row panel. A legend is drawn from `values`. A spec without any of these draws exactly as before; a column widened for a long value code may pass 220 px.

The result of this kind also has `checks: { counts, items (first 10), total }` (codes `matrix-value-unused`, `matrix-values-alike`, `matrix-group-split`, `matrix-pair-duplicate`, `matrix-cell-near-code`, `matrix-cell-uncoded`, `checks-incomplete`); `validate_diagram` returns `{ valid, kind, checks }` (first 100 items). Items hold fixed text and index paths only.

### `pyramid`

`{ title?, levels: [{ label, text? }] (1..10) }`, top (apex) level first. `label` 1..60, `text` 1..120. Stacked trapezoids; text is wrapped to the width available at the top of its own band. `drawn` = levels.

### `cycle`

`{ title?, steps: [{ label, text? }] (3..12) }`: numbered boxes on a circle (clockwise from the top) joined by arrows, the last arrow returning to step 1. The radius grows until no two boxes are closer than 40 px. `drawn` = steps.

### `venn`

`{ title?, mode?: "venn"|"nested", sets: [{ id, label, items?: string[] }] (2..3), overlaps?: [{ sets: [id, id] | [id, id, id], label?, items?: string[] }] (0..4) }`. Set `label` 1..60, `items` 0..8 of 1..80 chars, set ids unique. In `venn` mode (default) the sets are overlapping circles; an overlap entry gives the text of the region shared by exactly those sets (each combination at most once; unlisted regions stay empty). In `nested` mode each set is drawn inside the previous one (`sets[0]` is the outermost), `overlaps` is not allowed. The set label (bold) and its items are written in the part of the set's region that belongs to it alone. The radius is the smallest that lets every region's text fit completely inside it; at the largest radius text that still does not fit is replaced by "+N more" and counted in `truncatedLabels`. `drawn` = sets + overlaps.

### `railroad`

`{ title?, rules: [{ name, body: Node }] (1..12) }` with `Node` one of `{ type: "terminal", text }` (rounded pill), `{ type: "nonterminal", text }` (square box), `{ type: "sequence", items: Node[] }` (1..60), `{ type: "choice", items: Node[] }` (2..30 alternatives), `{ type: "optional", item: Node }`, `{ type: "repeat", item: Node, min?: 0|1 (1), separator?: Node }` (min 1 = one or more with a loop-back line, min 0 = zero or more; the separator sits on the loop-back line). `text` 1..60 chars, rule `name` 1..40 (unique), at most 400 nodes in total. The tree is a structured grammar: the caller translates a regex or grammar into it; nothing parses regex text. Each rule is drawn as its name followed by a track from a start bar to a double end bar. A rule whose diagram would be wider than 4,000 px or taller than 6,000 px is `INVALID_INPUT` at `spec.rules[i].body` ("split the rule into several named rules"). `drawn` = terminal and nonterminal boxes.

## Charts (v1.1, milestone M11)

Sixteen more kinds on the same kit: `bar`, `line`, `area`, `scatter`, `pie`, `donut`, `histogram`, `boxplot`, `heatmap`, `radar`, `waterfall`, `chart-funnel`, `chart-treemap`, `chart-sunburst`, `sankey`, `chord`. Formats, caps and formulas are in `docs/knowledge/syntax/<kind>.md` (each has a valid example, checked by the M9 tests). Shared rules:

- Every number is finite and nonzero values are between 1e-9 and 1e15 in size (smaller ones underflow scales and angles); value arrays are capped per kind (60 categories x 8 series, 500 points x 8 series, 24 slices, 5,000 histogram values, 12 boxplot groups x 2,000 values, 60 x 60 heatmap cells, 12 radar axes x 6 series, 40 waterfall steps, 12 funnel stages, 500 tree nodes at depth 6, 40 sankey nodes and 120 links, 16 chord entities); a spec holds at most 20,000 JSON values in all (structure included).
- Statistics are computed from the data, never trusted from the caller: histogram bins (equal width between min and max; an inner edge belongs to the bin on its right), boxplot quartiles (linear interpolation, position (n - 1) q) with whiskers at the extreme values within 1.5 IQR (never inside the box) and outliers drawn, pie and funnel shares, waterfall running totals, tree sums.
- Axes use 1-2-5 steps (at most 9 ticks), include zero for bars, areas and waterfalls, and are deterministic. Series differ by marker shape or dash as well as color (a categorical palette readable on both themes; after 8 entries the colors repeat lighter, then darker, and tables or names identify the rest).
- Every value of every mark is in its `<title>` tooltip with the number written out (up to 15 significant digits, never an exponent); labels written on the picture are shortened or dropped when they do not fit (never overlapping, never leaving the canvas) and the tooltip keeps the full text. Pie-like charts (pie, donut, sunburst, chord) add a table of every entity with its numbers, so nothing depends on colors.
- Structural rules: waterfall steps have exactly one of `value` and `total: true`; tree nodes are a flat `id` / `parent` list with leaf values only (cycles, missing parents, depth over 6 are rejected at the exact path); sankey rejects cycles, self links, duplicate pairs and unused nodes; chord needs a square matrix of values >= 0 with at least one above 0.
- `drawn` = marks (bars, points, slices, bins, boxes, cells, vertices, steps, stages, tiles or sectors, nodes plus links, ribbons plus entity arcs).

## Guarantees (testable)

- Every text line's measured width (`measureText(line, font-size)`, x1.12 when bold) is at most the width of the box it is drawn in; no text rectangle leaves the canvas; boxes that imply exclusivity do not overlap (sequence participants and notes, timeline cards, SWOT/two-by-two cells, matrix cells, pyramid levels, cycle steps, fishbone category labels and cause rows, venn region text, railroad nodes).
- Every participant, event, task, category, cause, cell, level, step, set and node is present: its text appears in the SVG (as text, or, when wrapped or shortened, in a `<title>`).
- Hostile labels (markup, quotes, very long words, Unicode, emoji, right-to-left text) render to a valid PNG; control characters are rejected up front.
- Output is deterministic: 3 renders in one process and a render in a fresh process are byte-identical; reordering the keys of a spec does not change the file names.
- Limits are enforced before any work: oversize arrays/strings, 20,000-value specs, deep nesting.
