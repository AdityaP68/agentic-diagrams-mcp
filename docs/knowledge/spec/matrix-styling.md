# Comparison matrix: coded cells, symbols, row and column groups, legend, pair panel, live checks

The existing `render_diagram` kind `comparison-matrix` gains optional value codes (a colour and an optional symbol per code, drawn in every cell whose text starts with the code), an automatic legend, row groups, column groups, a takeaway line and a row-by-row pair panel (which rows must not, or may only with safeguards, be held together), plus live checks. Drawn by the SVG kit in the worker. Plan: `docs/plans/matrix-styling.md`. Engine and result format: `docs/knowledge/spec/lifecycle.md` section 3. Today's contract (`docs/knowledge/syntax/comparison-matrix.md`, `render_diagram.md`) stays valid: every new field is optional and a spec without them draws byte-identical files.

Paths are relative to the spec (`rows[3].cells[2]`); `render_diagram` INVALID_INPUT issues prefix them with `spec.`; check items do not.

## 1. Spec (strict objects; unknown keys rejected)

```text
{ title?: Text<=120, corner?: Text<=60, takeaway?: Text<=200 (new),
  columns: Text<=60 [] (1..12, unchanged),
  rows: [{ label: Text<=80, cells: TextOpt<=160 [], group?: Text<=60 (new) }] (1..60),
  values?: [{ key: Key, label: Text<=60, color: Named, symbol?: Symbol }] (1..16, new),
  columnGroups?: [{ label: Text<=60, columns: Text<=60 [] (1..12) }] (1..12, new),
  pairs?: { title?: Text<=60, list: [{ rows: [Text<=80, Text<=80], value: Key }] (1..200) } (new) }

Key    = 1..6 code points, the existing label() rule, and no U+0020 or other whitespace (\s)
Named  = "blue"|"yellow"|"green"|"red"|"orange"|"purple"|"teal"|"grey"   (CANVAS_COLOURS)
Symbol = "check"|"cross"|"dash"|"dot"|"ring"|"half"|"warn"|"star"
Text / TextOpt = the existing label() / textOpt() rules (hostile characters rejected, not stripped)
```

Schema rules, all `INVALID_INPUT` at the exact path; comparisons are code-unit equality (no case folding, no trimming):

- Unchanged: one cell per column at `rows[i].cells`; the `values`-as-`cells` and number-cell fixups of `spec-aliases.ts` still apply first (so a key `"3"` matches a number cell `3`).
- `values[j].key` equal to an earlier key: at `values[j].key`. A key with whitespace or over 6 code points: at `values[j].key`. `color: "#ff0000"` or `"Red"`: at `values[j].color`. Unknown `symbol`: at `values[j].symbol`.
- `columnGroups[g].columns[k]` must name exactly one column: no such column, or the name occurs twice in `columns`, at that path. A column listed in a second group (or twice in one): at the later `columnGroups[g].columns[k]`. A group's columns must be adjacent in `columns` and listed in their `columns` order: else at `columnGroups[g].columns`.
- `pairs.list[k].rows[m]` must equal exactly one row `label`: none, or the label occurs on two rows, at that path. Both entries naming the same row: at `pairs.list[k].rows`. `pairs.list[k].value` must equal a `values` key (no `values` means no key matches): at that path.
- Lookups use `Map` (a key, label or column named `__proto__` behaves like any other).
- No defaults are added by the schema: the parsed spec of an old spec deep-equals its (fixed-up) input, so file names (content hash) do not change.

**Cell value.** With `values` present, a cell takes the value whose `key` equals the cell's first token (the text up to the first U+0020, or the whole text); otherwise it is uncoded. Keys have no whitespace, so at most one value matches. Examples with keys `R`, `W`, `X`: `"R"` and `"R read"` are R; `"r read"`, `"R: read"`, `"Read"`, `""` are uncoded.

## 2. Rich mode and drawing rules (what tests may rely on)

**Rich mode** is on when the spec has `takeaway`, `values`, `columnGroups`, `pairs`, or any row with `group`. Off: output is byte-identical to today (every existing golden and `gt-specs` entry). The rules apply in rich mode only; geometry facts come from the seam (section 6).

- D1 **Header.** Title, then takeaway (14 px, muted, wrapped at the picture width, 3 lines), then the legend, then the grid. All text inside the viewBox.
- D2 **Legend.** Present iff `values` is present: one entry per value in `values` order, a 22 x 18 swatch (value fill and stroke, its symbol, or its key in bold when it has no symbol) followed by the label; entries flow left to right and wrap within the grid width (at least 480 px). Swatches do not overlap each other or the grid.
- D3 **Coded cell.** Rect fill `CANVAS_COLOURS[color][theme].fill`, text in `.text`. The first token is drawn as the symbol glyph (12 px, `.text` colour, vector path, not a font character) when the value has `symbol`, else in bold; the rest of the text follows in normal weight. Uncoded cells draw as today (zebra rows).
- D4 **Column groups.** One extra header row above the column heads: per group one rect spanning exactly its columns (x from the first column's left edge, width the sum of their widths) with the bold label; ungrouped columns have no rect in that row.
- D5 **Row groups.** Every maximal run of consecutive rows with the same `group` gets a band header row (bold label, cluster fill) spanning the row-label column and all columns, directly above the run's first row. A run starts after a 2 px separator line. Rows without `group` get no band.
- D6 **Pair panel.** Present iff `pairs` is present. A number gutter (28 px) left of the row labels shows `1`..`n` (row order). The panel sits 24 px right of the grid: a header row with the numbers `1`..`n` above `pairs.title` (bold, optional) and one column per row, uniform width (at least 24 px, wide enough for the widest symbol or key used in `pairs`). Panel rows share each grid row's y and height (band header rows are blank in the panel). Cell (row i, column k): k = i is "same" (filled with the theme's stroke colour); k < i is "pair" when an entry names rows i and k in either order (fill, text and symbol/key of its value, centred; the first entry wins on duplicates), else "empty" (page fill, thin stroke); k > i is not drawn.
- D7 No two cell rects of the grid or the panel overlap; every coded cell's fill equals its value's fill hex; output depends only on (spec, theme, format, name).

`stats.drawn` = rows x columns, plus the number of distinct pairs drawn in the panel. Clipped text counts in `stats.truncatedLabels` as today.

## 3. Result fields

- `render_diagram` `kind: "comparison-matrix"`: `{ kind, files, stats, checks, warnings?, preview? }`; `files`, `stats` as today; `checks` as the engine (first 10 items); `warnings` adds `"<n> check error(s): see checks"` when `counts.error > 0` (no rule here is an error today, the wording is shared with `sequence`).
- `validate_diagram` `kind: "comparison-matrix"`: `{ valid: counts.error === 0, kind, checks }` (first 100 items).
- An old spec gets `checks` with all counts 0 (every rule needs a new field to fire).
- No key, label, title, group, column name or cell text appears in `checks`, `warnings` or `stats`.

## 4. Live check codes (spec-phase, both tools, through `src/checks/engine.ts`)

| code                    | sev  | path               | rule                                                                                                                                                            | hint (exact)                                                                                    |
| ----------------------- | ---- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `matrix-value-unused`   | info | `values[j]`        | no cell and no pair entry takes this value                                                                                                                      | `No cell or pair uses this value; remove it or use its code.`                                   |
| `matrix-values-alike`   | warn | `values[j]`        | same `color` and same `symbol` (both absent counts as same) as an earlier value; `related` `["values[i]"]`, the first such i; one item per j                    | `This value looks like another one; give it a different colour or symbol.`                      |
| `matrix-group-split`    | warn | `rows[i].group`    | row i starts a run (D5) whose `group` already named an earlier run; one item per such run                                                                       | `Rows of this group are not together; move them next to each other.`                            |
| `matrix-pair-duplicate` | warn | `pairs.list[k]`    | names the same two rows (either order) as an earlier entry h; `related` `["pairs.list[h]"]`, the first h                                                        | `This pair is already listed; the first entry is drawn.`                                        |
| `matrix-cell-near-code` | warn | `rows[i].cells[j]` | `values` present, the cell is uncoded, and its first token with one trailing `:` `,` `;` `.` or `)` removed equals a key ignoring ASCII case; one item per cell | `This cell starts like a value code but does not match it; write the exact code, then a space.` |
| `matrix-cell-uncoded`   | info | `rows[i].cells[j]` | `values` present and the cell is non-empty, uncoded and not near-code; only the first such cell in row-major order (one item at most)                           | `Some cells match no value and are drawn plain; start them with a code or leave them blank.`    |
| `checks-incomplete`     | info | `(root)`           | engine: emit cap (cells + values + rows + pair entries + 1) or deadline                                                                                         | engine hint                                                                                     |

Item order is the engine's (path sort). Work is linear in cells + pairs plus values squared (at most 256 comparisons); indexes are built once (`Map`), no search inside loops.

## 5. Fixtures

**STYLED** (valid; zero findings in both tools and both themes; uses every new field):

```json
{
  "title": "Access map",
  "takeaway": "Makers never approve their own work",
  "corner": "Role",
  "columns": ["Ledger", "Payments", "Deploy", "Keys"],
  "columnGroups": [
    { "label": "Money", "columns": ["Ledger", "Payments"] },
    { "label": "Platform", "columns": ["Deploy", "Keys"] }
  ],
  "values": [
    { "key": "V", "label": "view", "color": "blue" },
    { "key": "M", "label": "make or change", "color": "yellow" },
    { "key": "C", "label": "check or approve", "color": "green", "symbol": "check" },
    { "key": "X", "label": "forbidden", "color": "red", "symbol": "cross" },
    { "key": "S", "label": "only with safeguards", "color": "purple" }
  ],
  "rows": [
    { "label": "Finance analyst", "group": "Finance", "cells": ["M D1", "V", "", ""] },
    { "label": "Finance controller", "group": "Finance", "cells": ["C D1", "C", "", ""] },
    { "label": "Developer", "group": "Engineering", "cells": ["X", "X", "M D3", ""] },
    { "label": "Key custodian", "group": "Engineering", "cells": ["", "", "V", "M"] }
  ],
  "pairs": {
    "title": "One person may hold both?",
    "list": [
      { "rows": ["Finance controller", "Finance analyst"], "value": "X" },
      { "rows": ["Key custodian", "Developer"], "value": "S" }
    ]
  }
}
```

`stats.drawn` = 18. Seam: 16 grid cells, coded cells exactly at `[0][0] M, [0][1] V, [1][0] C, [1][1] C, [2][0] X, [2][1] X, [2][2] M, [3][2] V, [3][3] M`; panel cells: 4 same, 2 pair, 4 empty.

**ACCESS-MAP** (`test/fixtures/comparison-matrix/access-map.json`, the acceptance fixture): brief 14 of `work/excalidraw-trial/BRIEF.md` with invented data: at least 14 roles in at least 5 groups, at least 12 systems in at least 3 column groups, values V, M, C, J (just-in-time), X, S, at least 8 pairs; zero findings. Acceptance: a reader of the PNG tells allowed, forbidden and approval cells and forbidden role pairs apart from colour, symbol and legend alone (lead eye check against `out-clean/14.excalidraw.png`).

**Per-code negatives** (each a copy of STYLED with one change; each fires exactly its code once, at the given path, and nothing else):

- `matrix-value-unused` at `values[5]`: append `{ "key": "J", "label": "just in time", "color": "orange" }`.
- `matrix-values-alike` at `values[5]`, related `["values[0]"]`: append `{ "key": "Y", "label": "view all", "color": "blue" }` and set `rows[3].cells[3]` to `"Y"`.
- `matrix-group-split` at `rows[3].group`: move the `Finance controller` row to the end (groups Finance, Engineering, Engineering, Finance).
- `matrix-pair-duplicate` at `pairs.list[2]`, related `["pairs.list[0]"]`: append `{ "rows": ["Finance analyst", "Finance controller"], "value": "X" }`.
- `matrix-cell-near-code` at `rows[0].cells[2]`: set it to `"m: change"`.
- `matrix-cell-uncoded` at `rows[0].cells[2]`: set it to `"see note"` and `rows[0].cells[3]` to `"later"` (still one item).

## 6. Seam and guarantees

- `layoutMatrix(spec, theme): MatrixLayout` (`src/diagrams/matrix-layout.ts`), pure, rich specs only: `{ width, height, legend: [{ value, x, y, w, h }], columnGroups: [{ index, x, y, w, h }], bands: [{ firstRow, x, y, w, h }], cells: [{ row, column, value: number | null, fill, x, y, w, h }], pairs: null | { x, y, w, h, cells: [{ row, column, kind: "same" | "pair" | "empty", value: number | null, x, y, w, h }] } }`.
- `matrixChecks(spec, opts)` and `matrixSummary(spec, limit, remainingMs)` (`src/diagrams/matrix-checks.ts`) mirror `sequence-checks.ts`.
- Hostile: canary text in every text field, key and group never reaches checks, warnings or stats; markup in keys and labels is escaped (render PNG, resvg is the XML check); keys `__proto__`, `constructor` work as codes.
- Bounds: the largest valid spec (60 rows x 12 columns, 16 values, 12 column groups, 200 pairs, 160-character cells) renders under the render timeout and its checks finish under the check slice; output byte-identical across two runs and both worker orders.

## 7. Clarifications (2026-12-04, settled after the first test pass; they add to the sections above)

- C1 Keys `__proto__` and `constructor` exceed the 6-code-point Key limit: they are refused at `values[j].key`. The section 6 line means these strings work as column names, row labels, groups, pair references and cell text (all lookups use `Map`). The test reading stands.
- C2 `matrix-value-unused` counts every pair entry, drawn or not: a value used only by a duplicate entry is used. The test reading stands.
- C3 D6: the relative order of the panel numbers and `pairs.title` is not part of the contract. "24 px right of the grid" means `pairs.x` minus the right edge of the last column equals 24. The test reading stands.
- C4 Seam: a `legend` rect may be the swatch or the whole entry, at least 22 x 18 either way. A band's bottom may be up to 2.5 px above its first row's top, and its top may be up to 4 px below the previous row's bottom. The 2 px separator is not part of the seam and is not asserted. The test reading stands.
- C5 When an `INVALID_INPUT` hint lists the allowed keys, compare it as a set; order is not part of the contract. The test reading stands.
- C6 "Both worker orders" means two processes: one renders the fixtures in order, the other in reverse order and concurrently. The output files must be byte-identical. The test reading stands.
- C7 Added to the contract: the seam's `width` and `height` equal the SVG's `width` and `height` for every rich spec. The rich path also renders without error in the kit's `line-light` and `line-dark` styles (no golden for those styles). The test reading stands.
- C8 Unknown keys (agent-friction contract, `docs/knowledge/spec/agent-friction.md` section 1): an unknown key in the top level, a row, a value, a column group, `pairs` or a pair entry is refused at `<object path>.<key>` with the hint `unknown field; allowed here: ` followed by that object's keys in schema order (`title, corner, takeaway, columns, rows, values, columnGroups, pairs` at the top; `label, cells, group`; `key, label, color, symbol`; `label, columns`; `title, list`; `rows, value`). Tests compare the list as a set (C5).
- C9 (after review) Near-code compares both the first token as written and the stripped token with the keys. Pair panel columns are sized from the keys that are drawn, so a duplicate pair that is never drawn widens nothing. A coded cell's tooltip holds the whole cell text, code included.
