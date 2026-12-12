# PNG scale and process wrap (contract)

Plan: `docs/plans/png-scale.md`. Two independent features: a server-wide PNG scale (section 1-2) and an opt-in wrap of the `process` kind into bands of lanes (section 3-4). Without the new settings every output byte and file name is as today.

## 1. PNG scale setting

1. `diagram-mcp.config.json` accepts `pngScale`: the number `1` or `2`. Any other value (`0`, `3`, `1.5`, `"2"`, `null`) is `INVALID_INPUT` with `path: "pngScale"`.
2. Env `DIAGRAM_MCP_PNG_SCALE` accepts exactly `1` or `2` (regex `^[12]$`). Anything else (`3`, `1.5`, `02`, ` 2`, `2 `, `two`) is `INVALID_INPUT` naming `DIAGRAM_MCP_PNG_SCALE`. Empty string = unset. Env wins over the file.
3. `loadConfig()` returns `pngScale: 1 | 2`, default `1`.
4. A config file found in the working directory (not named by `DIAGRAM_MCP_CONFIG`) may set `1`; its `2` is ignored (`pngScale` stays 1) and `warnings` gets exactly: `pngScale 2 from a config file in the working directory is ignored; name the file with DIAGRAM_MCP_CONFIG or set DIAGRAM_MCP_PNG_SCALE`. No warning when the env var is set (env wins). A named config file may set `2`.
5. No tool gains an input. Tool-definition cost stays 9,003 tokens (`test/styles/tool-surface.test.ts` unchanged).

## 2. PNG output at scale 2

Let `natural` be the SVG's own size (`stats.width`, `stats.height` for authored kinds; the root `<svg>` width and height in general).

1. Scale 1 (default, or set explicitly): full PNG, preview, SVG, source and every file name are byte-identical to today.
2. Scale 2, full PNG width = `max(1, min(2 x natural.w, 4800, floor(8000 x natural.w / natural.h)))`, height follows the aspect (resvg rounding). So a picture whose scale-1 PNG was not capped (natural.w <= 2400 and natural.h <= 4000) is written at exactly 2x the scale-1 `pngWidth`, and `pngHeight` within 1 px of 2x. A picture capped at 2400 wide at scale 1 is 4800 wide at 2 (when the height cap does not bind).
3. Byte cap stays 5,000,000 bytes: over it, the width shrinks by 0.8x steps as today; still over at 120 px is `LIMIT_EXCEEDED` (unchanged). At scale 2 a step never skips the width scale 1 would use: when the next step would fall below it, exactly that width is tried once, then the 0.8x steps go on. The retries stop at the call's deadline with `TIMEOUT` (each variant renders once at least).
4. `stats.pngWidth` / `pngHeight` equal the PNG file's IHDR size at both scales.
5. The preview (MCP image block and `preview: { width, height }`) is byte-identical at scale 1 and 2: at most 800 px wide, 1000 px high, 150,000 bytes.
6. SVG and source file bytes are identical at scale 1 and 2. File names differ at scale 2 (the engine fingerprint gains a scale part), for every tool that writes files, also with `format: "svg"`. Same scale, same input: same names and bytes across runs and processes.
7. Applies to every PNG-writing path: `render_graph`, `render_diagram` (all kinds), `render_data_structure`, `render_algorithm_trace`, analyzers with `format` png or both, `analyze_filesystem`.
8. Cost: a 4800 x 8000 scale-2 render measured about 3.6 s and 286 MB RSS; resvg-wasm memory is outside the worker `resourceLimits`, so two render slots peak near 600 MB.

## 3. Process `layout` (wrap into bands)

### 3.1 Spec

1. New optional top-level key `layout`, a strict object: `{ maxAspect: number }`, `maxAspect` finite, `1 <= maxAspect <= 6`, required inside `layout`.
2. Errors (`validate_diagram` path / `render_diagram` path with `spec.` prefix, code `INVALID_INPUT`): `layout: {}` at `layout.maxAspect`; `maxAspect` 0.99, 6.01, a string, `null` at `layout.maxAspect`; an unknown key `k` under `layout` at `layout.k` (named only when it is a plain identifier, as other unknown keys); `layout` not an object at `layout`.
3. No `layout`: lowering, picture, stats, checks, warnings are exactly as today. `layout` is part of the parsed spec, so the saved source and the file hash include it.

### 3.2 Band count

Inputs: `C` = placement columns (`stats.columns`), `L` = lanes, `a` = `maxAspect`.

- `K = max(1, min(8, floor(25 / (L + 1)), floor(C / 2)))` (the most bands that fit 24 canvas rows with one spacer row between bands and keep at least 2 columns per band).
- For `k` bands: `cols(1) = C`; `cols(k) = ceil(C / k) + 2` for `k >= 2`. `estW(k) = 180 + 280 x cols(k)`; `estH(k) = 300 + 140 x L x k + 64 x (k - 1)`.
- `bands` = the smallest `k` in `1..K` with `estW(k) <= a x estH(k)`; if none, `K`, and the target is "not met".

| C   | L   | a   | bands | met |
| --- | --- | --- | ----- | --- |
| 24  | 6   | 6   | 2     | yes |
| 24  | 6   | 2.5 | 2     | yes |
| 24  | 6   | 2   | 3     | yes |
| 24  | 6   | 1.5 | 3     | yes |
| 24  | 6   | 1   | 3     | no  |
| 7   | 3   | 2   | 2     | yes |
| 7   | 3   | 1   | 3     | yes |
| 24  | 12  | 1   | 1     | no  |
| 24  | 1   | 2   | 5     | yes |
| 24  | 1   | 1   | 8     | yes |
| 13  | 2   | 1.5 | 4     | yes |
| 2   | 1   | 1   | 1     | no  |

`bands = 1` (met or not): the lowered canvas is deep-equal to the lowering without `layout`, so the SVG bytes are identical.

### 3.3 Banded lowering (`bands = k >= 2`), `W = ceil(C / k)`

1. Node at placement column `c` is in band `b = floor(c / W)`, local column `c - b x W + 1`. A boundary event's flow counts at its host's column.
2. Rows, in order: band 0 lanes as today (`lane-<id>`, lane label, `grey` for `system`); then for each band `b = 1..k-1`: a spacer row `{ id: "gap-<b>" }` (no label, no colour), then that band's lanes `b<b>-lane-<id>` with the same label and colour. Rows = `k x L + k - 1` (<= 24).
3. Columns `c0 .. c<W+1>` (W + 2 columns, unlabelled). Column `c0` holds only incoming links, column `c<W+1>` only outgoing links.
4. Boxes: node boxes first, in spec order (ids, looks as today; `row` = the band's row of the lane, `col` = `c<local column>`), then link boxes (3.4).
5. Edges: `edges[k]` is still `flows[k]` for every flow (whole flow, or its first segment when it is a link); then the second segments of the links, in link number order.
6. Legend: today's entries, plus `{ id: "k-link", shape: "circle", label: "Continues at the same number" }` last, only when at least one link is drawn.
7. Invariant: every valid spec with any valid `layout` lowers to a canvas spec that `parseCanvas` accepts with zero spec-phase findings, and no id exceeds 64 characters (lane id of 56 characters in band 7: `b7-lane-` + 56 = 64).

### 3.4 Flows that cross a band (links)

1. A flow crosses when its source band (host band for a boundary flow) differs from its target band. Self flows and same-band flows (any direction) are drawn as today.
2. Crossing flows are taken in flow order. The `n`-th one that gets cells (`n` from 1) becomes link `n`: box `x<k>-out` (`k` = flow index) in the source band, column `c<W+1>`, and box `x<k>-in` in the target band, column `c0`; both `shape: "circle"`, `label: "<n>"` (decimal digits only), no body, no colour.
3. Cell choice, per side: the row of the source lane (out) or target lane (in) in that band if free; else the band's other lane rows by distance in lane order, the lower lane index first on a tie. Each cell holds at most one link box.
4. No free cell on either side, or already 30 links: the flow is drawn as one direct edge as today (no number used). Link boxes appear in the box list in link order: `x<k>-out`, `x<k>-in`.
5. First segment, `edges[k]`: id `f<k>`, from the source (or host) box, to `x<k>-out`, with today's label, style, head, tail and exit for that flow. Second segment: id `f<k>-in`, from `x<k>-in` to the target box, same `style` and `head`, no label, tail, exit or enter.

### 3.5 Lowered result

`lowerProcess(spec)` keeps `{ canvas, boxNode, columns }` (`boxNode` lists only node boxes, `columns` = `C`). With `layout` it adds `wrap: { bands, met, links, rowLane, linkFlow }`: `rowLane[i]` = lane index of canvas row `i` or `-1` for a spacer; `linkFlow[n-1]` = flow index of link `n`. Without `layout` there is no `wrap` key.

### 3.6 Finding paths (`render_diagram`)

Today's mapping, plus: `rows[i].label` -> `lanes[rowLane[i]].label`; a link box (index >= node boxes), its `.label` or `.body` -> `flows[k]`; a second segment `edges[j]` (j >= flows) and its `.label` -> `flows[k]`; anything else -> `(root)`. Nothing is dropped.

## 4. Tool results with `layout`

1. `render_diagram` `stats` gains `bands` and `links` (numbers) only when `layout` is given (also when `bands` is 1); other keys unchanged. `width`, `height` are the drawn picture.
2. When the target is not met, `warnings` gains exactly: `layout.maxAspect is not met by the estimate: <K> band(s) is the most that fits`, `<K>` decimal.
3. `validate_diagram` `stats` gains `bands`, `links` and `linkFlows` (the flow index of link `n` is `linkFlows[n - 1]`) only when `layout` is given (same values as the render, from the pure lowering, no drawing and no crossing count). Process checks and codes are unchanged; `text-cut` for panel texts is added by `docs/knowledge/spec/guide-and-validate-text.md`.
4. No lane label, node label or other spec text in ids, stats or warnings; link labels are digits only.
5. Side panels attach to the wrapped picture with their existing auto rule (bottom when width > 2 x height, else right).

## 5. Bounds and determinism

1. Band choice is `O(K)`; banded lowering `O(nodes + flows x L)`; caps: 8 bands, 30 links, rows <= 24, columns <= 14, boxes <= 120, edges <= 150.
2. Worst case (60 nodes, 120 flows, 1 lane, 24 columns, `maxAspect: 1`) renders within the default 30 s budget.
3. Same input, same scale: same bytes and names. Code-unit and index tie-breaks only.
4. Zero network, no new dependency.

## 6. Goldens (new; light theme; created only with `npm run snapshots:update -- --reason "png scale: ..."`)

- `process.dispute-wrap.light.svg`: fixture `test/fixtures/process/dispute-wrap.json` = `work/excalidraw-trial/retest/04/spec.json` + `"layout": { "maxAspect": 2.5 }` (2 bands, links `mReview -> mDecide` and `mSilent -> wonEarly`).
- `process.dispute-panels-wrap.light.svg`: fixture `test/fixtures/process/dispute-panels-wrap.json` = `test/fixtures/process/dispute-panels.json` + `"layout": { "maxAspect": 1.5 }` (3 bands, panels to the right).
- Every existing golden byte-identical. No PNG goldens: scale-1 PNG identity is a byte comparison test.

## 7. Clarifications (lead, 2026-12-11, after the test-writer's first pass)

- C1 **The 30-link cap cannot be reached**: out cells per wrapped picture are `k x L <= 23` under the 24-row limit. 30 stays as a defensive constant. Tests check that links stay inside cells and the no-free-cell fallback (the flow stays one direct edge, uses no number; the next link takes the next number).
- C2 **Setter**: `setPngScale(s: 1 | 2)` and `getPngScale()` are exported from a new `src/render/png-scale.ts`, called in `src/tools/context.ts` next to `setRenderStyle`. Fingerprint at 2 = today's full fingerprint (after any style and mono suffix) + `-png2`.
- C3 **Variant at 2**: `{ maxWidth: 4800, maxHeight: 8000, maxBytes: 5_000_000, scale: 2 }`; `PngVariant` gains optional `scale`; `FULL_PNG` and `PREVIEW_PNG` keep no `scale` key.
- C4 **Byte-cap retry**: `floor(width x 0.8)` per step, as today, at both scales.
- C5 **First segment**: id, from, to, label, style, head, tail, exit are as for the unwrapped flow; `enter` is not asserted.
- C6 **Second segment**: id, from, to, style, head asserted; label, exit, enter absent; `tail` absent (tests may accept `none`); colour not asserted.
- C7 **Link boxes**: `body`, `color`, `strong`, `dashed` absent (tests that read absent as `false` are fine).
- C8 **Spacer row** is exactly `{ id: "gap-<b>" }`.
- C9 **Mapping**: `boxes[j]` of a link, and its `.label`/`.body` -> `flows[k]`; spacer rows and any index out of range -> `(root)`; `related` entries follow the same rules; a boundary flow's first segment `edges[k].label` maps as today (`nodes[b].label`).
- C10 **`bands = 1` with `layout`**: canvas deep-equal to the lowering without `layout`; `wrap = { bands: 1, met, links: 0, rowLane: [0..L-1], linkFlow: [] }`; `stats.links` 0.
- C11 **`validate_diagram`** with `layout` gains `bands`, `links` and `linkFlows` (amended by guide-and-validate-text; it was `bands` only).
- C12 **Config**: an invalid file `pngScale` is refused even when the env var is valid (the file is parsed first); a working-directory file with 2 and env `""` gives scale 1 + the warning; the scale warning appears once and may sit beside the limits warning.
- C13 **Paths**: a non-identifier key under `layout` is reported at `layout.?` (existing `safeKey`); where a hint lists the top-level keys, it includes `layout`; NaN and Infinity are tested only at the `parseProcess` seam (JSON cannot carry them).
- C14 **Thresholds kept**: columns <= 14 when bands > 1; worst-case lowering averages < 250 ms; the wrapped 04 ratio < unwrapped ratio / 1.8; the root `<svg>` width/height equal `stats.width`/`height`.
- C15 **Worst case** = 1 lane, 24 chained tasks + 36 boundary events (60 nodes), 23 chain + 36 boundary + 61 backward rework flows (120).
- C16 **Golden lists**: add `test/golden/process.dispute-wrap.light.svg` and `test/golden/process.dispute-panels-wrap.light.svg` to `ADDED_NAMES` in `test/styles/goldens-unchanged.test.ts` and `test/member-rows/goldens-unchanged.test.ts`, and to `ADDED_LATER` in `test/routing-and-labels/goldens-moved.test.ts`.
