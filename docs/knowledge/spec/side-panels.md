# Side panels (contract)

Boxed panels beside the main picture: notes, key-value lists, small tables, checklists and legend boxes. Accepted by `render_diagram` and `validate_diagram` for kinds `sequence`, `comparison-matrix`, `process` and (since `panels-for-lifecycle-and-graph.md`) `lifecycle`, as the optional top-level spec field `panels`, and by the Graph IR as `draw.panels`. A sixth kind `flow` and the lifecycle and Graph IR hosts are specified in `panels-for-lifecycle-and-graph.md`; where the two differ, that file wins. Plan: `docs/plans/side-panels.md`. No tool gains an input; the tool-definition cost stays 9,003.

## 1. Where it is accepted

- S1. `panels` is an optional top-level key of the `sequence`, `comparison-matrix` and `process` specs. In every other kind (canvas, charts, ...) and in `export_mermaid` specs it stays an unknown key and is rejected as today.
- S1a. `panels` absent or `[]`: the SVG is byte-identical to the same spec without the key (both themes). `[]` is not an error.
- S1b. Panels never change the host drawing: a plain matrix with panels keeps its plain drawing; host checks and findings are the same with and without panels.

## 2. Model

```json
"panels": [
  { "kind": "table", "title": "Latency budget (under 300 ms)", "side": "right",
    "columns": ["#", "Step", "ms"], "align": ["left", "left", "right"],
    "rows": [["1", "decode and validate", "10"], ["", "total", "290"]] },
  { "kind": "keyvalue", "title": "Response codes", "items": [{ "key": "00", "value": "approved", "color": "green" }] },
  { "kind": "notes", "title": "Rules", "numbered": true, "items": ["Never two holds for one key."] },
  { "kind": "checklist", "title": "Evidence", "items": [{ "text": "Receipt", "state": "done" }, { "text": "Courier proof" }] },
  { "kind": "legend", "title": "Legend", "items": [{ "label": "approve path", "color": "green", "line": "thick" }, { "label": "decline", "color": "red" }] }
]
```

Every object is strict (unknown keys rejected). Text = non-blank, no control, bidi, invisible or zero-width characters, non-characters or lone surrogates (the kit `label()` rule), max length in code units as below.

- S2. Panel common keys: `kind` (required, one of `notes | keyvalue | table | checklist | legend | flow`), `title` (text <= 60, optional), `side` (`right | bottom`, optional).
- S3. `notes`: `items` 1..12 of text <= 200; `numbered` boolean, default false.
- S4. `keyvalue`: `items` 1..16 of `{ key: text <= 40, value: text <= 120, color?: named colour }`.
- S5. `table`: `columns` 1..6 of text <= 40; `rows` 1..24, each an array with exactly one cell per column; a cell is text <= 80 that MAY be empty `""` (same character rule, blank allowed, drawn as nothing); `align` optional, exactly one of `left | right` per column, default all `left`.
- S6. `checklist`: `items` 1..16 of `{ text: text <= 120, state?: done | open | na }`, default `open`.
- S7. `legend`: `items` 1..12 of `{ label: text <= 60, color?: named colour, line?: solid | dashed | dotted | thick }`; each item needs `color` or `line` (or both).
- S8. Named colours: `blue, yellow, green, red, orange, purple, teal, grey` (the canvas and sequence set). No hex.
- S9. Totals over all panels of one spec: at most 6 panels; at most 80 items (notes, keyvalue, checklist and legend items count 1 each; a table counts 1 for its header plus 1 per row); at most 16,384 UTF-8 bytes of panel text (titles, items, keys, values, columns, cells, labels).

## 3. Errors

All are `INVALID_INPUT` from `render_diagram` (issues with `path`, `expected`, `got`; first issue is the headline) and `valid: false` with the same issues from `validate_diagram`. Nothing is drawn when any panel issue exists. Paths use the spec root (`panels[1].rows[3]`).

| Id  | Case                                                                  | Path                                  | Message contains                                            |
| --- | --------------------------------------------------------------------- | ------------------------------------- | ----------------------------------------------------------- |
| E1  | `panels` not an array                                                 | `panels`                              | `array`                                                     |
| E2  | more than 6 panels                                                    | `panels`                              | `6`                                                         |
| E3  | unknown or missing `kind`                                             | `panels[i].kind`                      | `notes`, `keyvalue`, `table`, `checklist`, `legend`, `flow` |
| E4  | unknown key (e.g. `rows` on notes, `x`)                               | `panels[i]`                           | the key name                                                |
| E5  | item list empty or over its cap                                       | `panels[i].items` (`columns`, `rows`) | the cap                                                     |
| E6  | table row with the wrong cell count                                   | `panels[i].rows[r]`                   | `one cell per column (N)`                                   |
| E7  | `align` length differs from `columns`                                 | `panels[i].align`                     | `one per column (N)`                                        |
| E8  | legend item with neither `color` nor `line`                           | `panels[i].items[j]`                  | `color or line`                                             |
| E9  | hostile character in any text                                         | the field                             | `must not contain control, bidi`                            |
| E10 | blank or empty required text (title, item, key, value, column, label) | the field                             | `blank` or `at least 1`                                     |
| E11 | over 80 items or 16,384 bytes in total                                | `panels`                              | `80 items` / `16384 bytes`                                  |
| E12 | colour not in the named set                                           | `...color`                            | `blue`                                                      |
| E13 | text over its length cap                                              | the field                             | the cap                                                     |
| E14 | `side`, `state`, `line` or `align` value not in its enum              | the field                             | the allowed values                                          |

`got` is display-safe (bounded, hostile characters shown as `\u{hex}`), as for every kit issue.

## 4. Placement (all numbers in SVG px; host = the kind's own finished picture, width `Wh`, height `Hh`)

- L1. Side resolution: a panel's `side` if given; otherwise one side for every panel without `side` in the spec: `bottom` when `Wh > 2 * Hh`, else `right`.
- L2. Right column: panels with side `right`, in array order, top-down, left edge at `x = Wh + 8`, first top at `y = 16`, 16 px between panels. Column width `Cw` = the widest right panel; every right panel is drawn at its own width, left-aligned.
- L3. Bottom band: panels with side `bottom`, in array order, left to right from `x = 16`, 16 px apart, top at `y = max(Hh, R) + 8`, where `R` = bottom of the right column + 16 (0 when there is no right panel). Wrap to a new row (16 px below the tallest panel of the row) when the next panel's right edge would pass `A = max(W1, 640) - 16`, `W1` = width after the right column (L4); a panel wider than the row width starts its own row.
- L4. Root size: `W1 = Wh` with no right panel, else `Wh + 8 + Cw + 16`; final `W = max(W1, bottom band right edge + 16)`; `H = max(Hh, R, bottom band bottom + 16)` (`R` as in L3; with no bottom panel, `H = max(Hh, R)`). Integers (ceil).
- L5. Panel widths: notes, keyvalue, checklist, legend: measured content + 2 x 12 padding, clamped to [200, 420]. Table: sum of column widths + padding; a column is its widest measured text (header or cell) clamped to [40, 320]; when the table would pass 1,200 the columns scale down together (each >= 40).
- L6. No panel rectangle overlaps the host rectangle `(0, 0, Wh, Hh)` or another panel.
- L7. Everything depends only on the spec, the theme and the host size: no time, no randomness, numbers through the shared number formatter.
- L8. Line budgets: title 1 line; notes item 3; keyvalue key 1 (column <= 160 px), value 2; table cell 2; checklist item 2; legend label 2. Text that does not fit is cut with an ellipsis on a code-point boundary, counted once per text in `truncatedLabels`, and its full cleaned text is the `<title>` tooltip of that text.

## 5. Drawing

- D1. Output: root `<svg width="W" height="H" viewBox="0 0 W H">` with the host's root `<title>` text, a background rect of the theme background, the host nested untouched as `<svg class="panels-host" x="0" y="0" width="Wh" height="Hh" ...>`, then `<g class="panels">` holding one `<g class="panel" data-kind="<kind>">` per panel in array order.
- D2. Each panel: a rounded rectangle (rx 8, theme stroke, theme background fill); title bold 14 px at the top when present; body text 13 px; 12 px padding.
- D3. `notes`: one entry per item; a small filled circle before each, or `1.`, `2.` ... when `numbered`.
- D4. `keyvalue`: key column then value column; an item with `color` draws its key on a chip of that colour's swatch (fill, stroke and text colour from the canvas colour table for the theme).
- D5. `table`: header row on the theme's neutral fill with a rule under it; cells left- or right-aligned per `align`; empty cells draw no `<text>`.
- D6. `checklist`: a 12 px box per item; `done` = box with a check-mark path, `open` = empty box, `na` = box with a horizontal dash and the text in the muted colour. Marks are shapes, never glyph characters.
- D7. `legend`: a 28 px sample then the label: `line` draws a line in that dash (thick = wider) coloured by `color` (or the theme edge colour); `color` alone draws a swatch rect.
- D8. Dark theme: same structure; colours from the dark theme and the dark colour swatches.
- D9. All text goes clean -> wrap/cut -> escape; no panel text ever appears in an attribute value.

## 6. Hostile input and determinism

- H1. Panel text at its maximum length made of `<>&"'`, `]]>`, `-->`, `<script>` or astral characters gives a well-formed SVG, no `<script` element, and a PNG through resvg, in every kind and both themes.
- H2. Rejected characters (C0, DEL, C1, bidi, zero-width, U+2028/9, BOM, tags, lone surrogates) in any panel text: E9, nothing drawn.
- H3. Keys named `__proto__`, `constructor` or `prototype` inside a panel are unknown keys (E4), never read as properties.
- A1. Existing goldens (all sequence, comparison-matrix, process, canvas) byte-identical.
- A2. `panels: []` and no `panels`: identical SVG bytes for each of the three kinds, both themes.
- A3. Same spec twice: identical bytes. Reordering panels reorders their drawing (array order is meaning; nothing is sorted).

## 7. Tool results

- T1. `render_diagram` stats: `width`/`height` are the final root size; `panels: <number drawn>` is present only when panels were drawn; `truncatedLabels` includes panel cuts (process: added to the `canvas-text-clipped` count).
- T2. The saved source is the spec as given (panels included).
- T3. `validate_diagram` accepts valid panels with no new findings when every panel text fits (a cut text adds a `text-cut` warning, see guide-and-validate-text).
- T4. Tool-definition cost unchanged: 9,003 (`npm run tools:cost`).

## 8. Goldens (new; light theme)

- `sequence.card-authorization-panels.light.svg`: fixture `test/fixtures/sequence/card-authorization-panels.json` = `work/excalidraw-trial/retest/07/spec.json` + right column: latency-budget table (3 columns `#`, `Step`, `ms`, ms right-aligned, 9 rows incl. a blank `#` and a total), response-codes keyvalue (8 codes, `00` green, the rest red or orange), a legend panel (request, reply, approve path green thick, decline red solid, timeout orange dashed, idempotent retry purple solid; each entry matches an arrow the host draws).
- `comparison-matrix.access-rules-panels.light.svg`: fixture `test/fixtures/comparison-matrix/access-rules-panels.json` = `test/fixtures/comparison-matrix/access-rules.json` + bottom (auto): duty-rules table (5 columns: Rule, Forbidden combination, How the system prevents it, Audit evidence, Q3 test; 11 rows; open findings D3, D4, D9 as in the host) and a notes panel (reading guide, 4 items).
- `process.dispute-panels.light.svg`: fixture `test/fixtures/process/dispute-panels.json` = `work/excalidraw-trial/retest/04/spec.json` + bottom (auto): evidence checklist (6 items, mixed states) and a rules notes panel (numbered, 4 items).

Panel content is invented (no real organisation). Goldens are created only with `npm run snapshots:update -- --reason "side panels: ..."`.

## 9. Clarifications (lead, 2026-12-11, after the first test run)

- C1. E4 path is the key itself, `panels[i].<key>` (`panels[i].items[j].<key>` inside an item), as every other kit unknown key; `expected` = `Unrecognized key: "<key>"`; `hint` starts `unknown field; allowed here: ` and lists the keys of the panel kind named by `kind` (common keys first: `kind, title, side`, then the kind's own). A test may accept either path form.
- C2. E10: `expected` or `hint` contains `blank` (whitespace-only) or `at least 1` (empty string).
- C3. `validate_diagram` refusal: `valid: false` with issues (today's kit behaviour); a test may also accept `INVALID_INPUT`. Same paths as `render_diagram` minus its `spec.` prefix.
- C4. The panel schema has no zod `.default()`: defaults (`side` auto, `state: open`, `numbered: false`, `align: left`) are applied by the painter, so the parsed spec equals the given spec. Saved source: sequence and matrix exactly the spec given; process is the parsed process spec (host defaults such as `audience` may appear), its `panels` equal to the given ones.
- C5. "Message contains" in section 3 = text of `expected` + `hint`.
- C6. D2: the frame is the first `<rect>` of each `<g class="panel">` and the only one with `rx="8"` there (chips, cells and checkboxes use rx <= 4); stroke = theme `nodeStroke`, fill = `THEMES[theme].bg`.
- C7. D5: header background is a `<rect>` whose fill is not the theme background; the rule is a `<line>` or `<path>`.
- C8. D7: line sample 28 px long, stroke = the colour's swatch `stroke` or theme `edge`; dashed and dotted have different `stroke-dasharray`; thick has a larger `stroke-width`; colour-only swatch rect width <= 28.
- C9. D3/D6: bullet = `<circle>`; checkbox = `<rect>` exactly 12 x 12; done mark = `<path>` or `<polyline>`; na dash = `<line>` or `<path>`; na text fill = theme `mutedText`.
- C10. Panel position = frame rect `x`/`y` plus any `translate()` on `<g class="panel">` and `<g class="panels">`; positions within 0.06 px of section 4; root size within 1 px of `ceil` of section 4.
- C11. L5 precisely: a column's text width is clamped to [40, 320] and gets 8 px cell padding each side (column <= 336); columns scale down together so their sum <= 1,200; table panel width = sum + 2 x 12 (<= 1,224).
- C12. Process `truncatedLabels` = `canvas-text-clipped` findings + panel cuts. Panel cuts add no finding; process checks are identical with and without panels.
- C13. L8 covers the title: a cut title counts 1 in `truncatedLabels` and gets a `<title>` tooltip.
- C14. S9 bytes count every author text (titles, items, keys, values, columns, cells, labels), not enum values (`kind`, `side`, `state`, `line`, `align`, `color`) and not booleans; 16,384 accepted, 16,385 refused.
- C15. H1: the whole SVG has no raw `]]>`, `-->` or `<!--`.
- C16. D9: a panel text may appear (escaped) in `<text>` content and `<title>` content, never in any attribute value.
- C17. Every non-title panel `<text>` carries its own `font-size="13"` (numbers, keys, chip text, cells included); titles `font-size="14"` bold.
- C18. Fixtures use auto side: card authorization host is tall (about 1660 x 1800) -> right; access rules (3253 x 1393) and dispute (about 6869 x 1148) -> bottom.
- C19. Existing tests that change with this item (implementer edits them, not the test-writer): `test/agent-friction/unknown-keys.test.ts:110` sequence top-level hint becomes `... notes, legend, panels` (`panels` last in `Top`); `test/matrix-styling/schema.test.ts:364` default key list gains `panels` (last in `MatrixSchema`); `test/process/render.test.ts:38-50` `STATS` unchanged (`panels` stat only when drawn; PURCHASE has none).
- C20. New golden names to allow: `test/golden/sequence.card-authorization-panels.light.svg`, `test/golden/comparison-matrix.access-rules-panels.light.svg`, `test/golden/process.dispute-panels.light.svg` in `ADDED_NAMES` of `test/styles/goldens-unchanged.test.ts` and `test/member-rows/goldens-unchanged.test.ts`, and in `ADDED_LATER` of `test/routing-and-labels/goldens-moved.test.ts`.
