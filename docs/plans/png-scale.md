# PNG scale and process wrapping (build plan)

Status: done 2026-12-11 (review: no HIGH; retry deadline, scale-1 width floor and code-point cut fixed with regression tests; the pre-existing in-place output write race became queue row 47; link circle size parked). planned 2026-12-11, queue rows 25 and 44, branch `png-scale` from tag `side-panels` (24e97d5). Sources: `docs/plans/visual-system.md` milestone 9 (usability gap 4), `work/excalidraw-trial/COMPARISON-2.md` gap 2 (04 dispute process 6869x1148, about 6:1; 10 lifecycle 2321x3999; 14 matrix 3397x1393; tiny text in the 2400 px PNG). Contract for tests: `docs/knowledge/spec/png-scale.md`. Queue estimate 80k (row 44 includes row 25's 30k); planned at 82k; stop and report at 115k (1.4x).

Acceptance: (1) with `pngScale: 2` (trusted config or `DIAGRAM_MCP_PNG_SCALE=2`) a picture under the cap is written at twice the pixel width and height, the cap doubles to 4800 x 8000, and the preview returned to the model is byte-identical to scale 1 (at most 800 px, 150 KB); (2) without the setting, or with `1`, every PNG, SVG and file name is byte-identical to today; (3) a process spec with `layout: { maxAspect }` is wrapped into bands of lanes when its estimated width:height exceeds the target, flows that cross a band are drawn as numbered link-event pairs, and the 04 dispute process at `maxAspect: 2.5` draws in 2 bands at about 2:1; (4) without `layout` the process output is unchanged (all goldens byte-identical); (5) `npm run tools:cost` unchanged at 9,003 (pin in `test/styles/tool-surface.test.ts:17-19` untouched); (6) hostile, bounds and determinism tests; (7) the lead looked at the two new PNGs.

## 1. Verified in the code (2026-12-11, HEAD 24e97d5)

- PNG policy is two constants: `FULL_PNG = { maxWidth: 2400, maxHeight: 4000, maxBytes: 5_000_000 }`, `PREVIEW_PNG = { maxWidth: 800, maxHeight: 1000, maxBytes: 150_000 }` (`src/render/index.ts:66-67`). Both objects are hashed into `engineFingerprint()` (`index.ts:141-152`), which feeds every file name: adding a key to `FULL_PNG` (even `scale: 1`) would rename every file. The fingerprint returns early for the default style (`index.ts:153-154`) and appends a style suffix otherwise (`:155-168`).
- One PNG path for every tool: `finishRender` (`index.ts:282-319`) pushes `FULL_PNG` when a PNG is wanted and `PREVIEW_PNG` when a preview is wanted, runs one `png` worker job, writes the full PNG and returns the preview bytes. Callers: `renderGraph` (`index.ts:345`), `renderCustom` (`src/render/custom.ts:42`, all authored kinds incl. process), `src/fs/analyze.ts:166`.
- The PNG job (`src/render/jobs.ts:183-212`): probes the natural SVG size, `width = max(1, min(natural.w, v.maxWidth, floor(v.maxHeight * natural.w / natural.h)))`, renders with resvg `fitTo: { mode: 'width' }`, and on `bytes > maxBytes` retries at `0.8 x width` down to 120 px (`overCap`). `PngVariant` is `{maxWidth, maxHeight, maxBytes}` (`jobs.ts:30-34`).
- Config: strict `FileConfigSchema` (`src/config.ts:40-46`), env wins over file, values parsed with `safeParse` and `invalidInput(..., 'DIAGRAM_MCP_*')` (`config.ts:216-230`). A config found in the working directory may only lower limits (`config.ts:191-214`, floors at `:30-37`). The style setting reaches the renderer through a module setter called once per server (`src/tools/context.ts:84`, `src/render/style.ts:11-16`): the PNG scale follows the same pattern.
- Process: placement puts one column per step of the longest path, capped at 24 (`src/diagrams/process-lower.ts:8,63-98`, `MAX_PROCESS_COLUMNS = MAX_COLUMNS`); lowering builds rows `lane-<id>`, columns `c<k>`, boxes `n-<id>`, edges `f<k>` (`process-lower.ts:168-229`). It runs in the main thread (`src/tools/process-render.ts:37`); the canvas worker gets the lowered canvas (`:38-48`), so wrapping is a lowering change only: no worker, layout or painter change.
- Canvas caps (`src/diagrams/canvas.ts:20-23`): 24 rows, 24 columns, 120 boxes, 200 edges; ids `^[A-Za-z0-9_-]{1,64}$` (`canvas.ts:69`). Process caps: 12 lanes, 60 nodes, 120 flows (`src/diagrams/process.ts:21-23`); ids max 56. Strict `ProcessSchema` (`process.ts:94-103`): `layout` is an unknown key today.
- Column widths are text-driven, 140..280 px (`src/render/canvas/layout.ts:60-62`, `:358-367`), and gutters come from routing, so the exact size is only known after the worker's layout. Measured 04 (24 columns, 6 lanes): 6869 x 1148, about 280 px per column and 140 px per lane plus about 300 px of title, takeaway and legend; the estimator constants come from this.
- 04 placement (run on the fixture): 24 columns, 6 lanes, 38 flows; an even cut at column 12 crosses 2 flows (`mReview -> mDecide`, `mSilent -> wonEarly`). `test/fixtures/process/dispute-panels.json` = the 04 spec + `panels` (`test/side-panels/goldens.test.ts`).
- Process stats keys are pinned exactly (`test/process/render.test.ts:63`): new stats keys appear only when `layout` is given.
- Tool cost: `render_diagram` takes `spec` as an opaque value, so a spec field costs 0 definition tokens; guides come from `docs/knowledge/syntax/*.md` via `diagram_catalog` (`src/authoring/guides.ts:11`), not counted.

## 2. Decisions ([owner] = reversible owner call; the conservative default is chosen and parked, the owner is not asked)

- D1 **PNG scale is a server setting, not a tool input.** `pngScale: 1 | 2` in `diagram-mcp.config.json`, env `DIAGRAM_MCP_PNG_SCALE` (`1` or `2`), default 1. +0 tool-definition tokens. A `scale` tool input on every PNG-writing tool would cost about 20 tokens per tool, about +200 over the 10 or so tools that write PNGs, and moves the pin: that is a tool-surface change for the owner. [owner]
- D2 **Scale 2 doubles the full PNG and its caps; the preview never changes.** Full variant at 2: `{ maxWidth: 4800, maxHeight: 8000, maxBytes: 5_000_000, scale: 2 }`; target width `min(2 x natural.w, 4800, floor(8000 x natural.w / natural.h))`. The byte cap stays 5 MB (the existing 0.8x retry handles overflow). `PREVIEW_PNG` is unchanged at every scale, so the image block returned to the model stays at most 800 px and 150 KB. [owner: byte cap]
- D3 **Names stable at 1.** `FULL_PNG` stays the same object (no `scale` key); the scale-2 variant is a separate constant. `engineFingerprint()` appends `-png2` (after the style suffix, on both return paths) only at scale 2, so at scale 2 every file name changes (svg and source too; their bytes do not).
- D4 **A config found in the working directory cannot raise the scale** (4x pixels is a resource raise, like limits): its `pngScale: 2` is ignored with a fixed warning; a named config (`DIAGRAM_MCP_CONFIG`) or the env var can set 2. [owner]
- D5 **Process wrap is opt-in in the spec:** `layout: { maxAspect: number }` (1 to 6). No `layout` = today's output. No default target, no auto wrap. [owner: an auto default such as 3 is parked]
- D6 **Band count by a fixed estimate, not by measuring.** `bands` = the smallest k in 1..K whose estimated aspect is at most `maxAspect`, else K (contract section 3). Estimate: width `180 + 280 x columns`, height `300 + 140 x lanes x k + 64 x (k - 1)`. Deterministic, cheap, testable from the spec alone; the real picture can differ (labels, routing, panels). One layout per call, no retry loop.
- D7 **Bands split the placement columns evenly** (`W = ceil(C / k)`, band b gets columns `[bW, (b+1)W)`): the columns follow the longest path, so this wraps the main path. No crossing-minimising cut. [owner: smarter cut parked]
- D8 **Lanes repeat per band**, same label and tint, band 0 keeps today's ids `lane-<id>`, band b >= 1 uses `b<b>-lane-<id>` (max 64 chars); an unlabelled spacer row `gap-<b>` before each band b >= 1 gives a white gap.
- D9 **Flows that cross a band become a numbered link-event pair** (BPMN link throw/catch): a small `circle` box labelled `1`, `2`, ... in flow order, `x<k>-out` in an extra last column of the source band, `x<k>-in` in an extra first column of the target band; the first segment keeps the flow's id `f<k>`, style, label and ends; the second segment `f<k>-in` has the style and head, no label, no tail. Cell clash: nearest free lane row of that band; no free cell, or more than 30 links: the flow is drawn as one direct edge. Legend gains `k-link` (circle, `Continues at the same number`) when a link is drawn. [owner: connector look]
- D10 **Lifecycle and comparison-matrix get no wrap here.** They benefit from scale 2 (10 lifecycle: 2321 to 4642 px wide; 14 matrix: 2400 to 4800). Their own aspect handling is parked.
- D11 **The 24-column placement cap stays** even with wrap (lifting it to 48 is possible later because bands keep the canvas at <= 14 columns). Parked.
- D12 **Validate reports the band count**: `validate_diagram` stats gain `bands` when `layout` is given (same estimator, no drawing).

## 3. Tasks (estimates in output tokens incl. helper reports)

| #   | task                                                                                                                                                                                                   | est |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- |
| T0  | plan + contract (this lead run)                                                                                                                                                                        | 8k  |
| T1  | test-writer (one black-box writer) from `docs/knowledge/spec/png-scale.md`: config/env, PNG dims, preview, names, wrap schema, band count, lowering, mapping, goldens                                  | 16k |
| T2  | `config.ts` (`pngScale`, env, working-directory rule), `render/style.ts`-like setter `setPngScale`, `context.ts` call, `FULL_PNG_2X`, `PngVariant.scale?`, `jobs.ts` width formula, fingerprint suffix | 8k  |
| T3  | `process.ts` `layout` schema; `process-lower.ts` `chooseBands`, banded lowering, link pairs, `Lowered.wrap`; `mapCanvasFindings` for rows, link boxes, second segments                                 | 22k |
| T4  | `process-render.ts` + validate stats (`bands`, `links`), warning line; `docs/knowledge/syntax/process.md` Layout paragraph; `docs/knowledge/spec/process.md` pointer                                   | 5k  |
| T5  | two fixtures, goldens via `snapshots:update`, scale-2 benchmark at the 4800 x 8000 cap (time and memory), lead eye check of both PNGs                                                                  | 9k  |
| T6  | independent Opus review of T3 (highest risk: lowering and mapping) and T2 names; each finding becomes a regression test                                                                                | 10k |
| T7  | fixes, full `npm run check` on a quiet machine, commit `PNG scale and process wrap: ...`, tag `png-scale`, park note                                                                                   | 4k  |
|     | total                                                                                                                                                                                                  | 82k |

## 4. Tests (owner: the test-writer; contract sections in brackets)

- Config [1]: file `pngScale` 1/2 accepted, 0/3/1.5/"2" refused at `pngScale`; env `1`/`2`, refused `3`, `1.5`, `02`, ` 2`; env wins; empty env = unset; working-directory config with 2 -> scale 1 + the warning; named config with 2 -> 2.
- PNG [2]: small picture (purchase process) at 2 -> `pngWidth`, `pngHeight` = 2x the scale-1 values (height within 1 px); a picture wider than 2400 natural px -> 4800 at 2; PNG header dims equal stats; preview bytes identical between 1 and 2; default and explicit 1 give identical bytes and names; 2 changes names; SVG bytes identical between 1 and 2; determinism (two runs). `render_graph`, one authored kind and `analyze_filesystem` each once.
- Wrap schema [3.1]: `layout: {}` refused (needs `maxAspect`), unknown key under `layout`, `maxAspect` 0.99/6.01/NaN/string refused at `layout.maxAspect`; 1 and 6 accepted.
- Band count [3.2]: the contract table (04: 2.5 -> 2 bands, 2 -> 3, 1.5 -> 3), 12 lanes -> 1 with warning, 2 columns -> 1.
- Lowering [3.3-3.5]: rows/ids/order, columns `W + 2`, box columns, link pairs (ids, labels, cells, clash fallback, 31st crossing direct), edge order, legend `k-link`, invariant: every wrapped lowering passes `parseCanvas` with zero spec-phase findings (property test over seeded specs), `bands: 1` -> canvas deep-equal to no `layout`.
- Mapping [3.6]: findings on band rows, link boxes and second segments map to `lanes[i].label`, `flows[k]`.
- Tool results [4]: stats keys exact with and without `layout`; warning text; validate stats `bands`.
- Hostile/bounds [5]: lane ids of 56 chars at band 7 (64-char ids), lane label canary not in ids, 60 nodes x 120 flows worst case under the time budget, all link boxes text = digits only.
- Goldens [6]: two new light SVGs; every existing golden byte-identical.

## 5. Golden moves

- New: `process.dispute-wrap.light.svg` (fixture `test/fixtures/process/dispute-wrap.json` = retest 04 spec + `layout: { maxAspect: 2.5 }`, 2 bands) and `process.dispute-panels-wrap.light.svg` (`test/fixtures/process/dispute-panels-wrap.json` = `dispute-panels.json` + `layout: { maxAspect: 1.5 }`, 3 bands, panels auto-placed to the right).
- Moved: none. No PNG goldens exist; PNG identity at scale 1 is a byte test.

## 6. Risks

- Estimate vs real aspect: labels and routing can push the real ratio off the target by about 10-20%; documented as a target, the result reports `width`/`height`. Tests assert band counts, not real ratios (except the 04 golden, eye-checked).
- Long link-crossing flows (rework back across bands) now read as numbered pairs; agents must match numbers. Eye check covers it.
- Scale-2 cost: resvg at 4800 x 8000 is 38 M pixels (about 150 MB RGBA in wasm) and about 4x the time; T5 benchmarks it against the 30 s default timeout before commit. If it fails, cap height at 6000 and report.
- Spacer rows make `allBanded` false in the canvas layout (`layout.ts:381-397`), so wrapped pictures use the `avoid` track rule at the outer borders; only wrapped pictures are affected.

## 7. Parked (defaults applied, owner may change later; copy to `docs/loop/parked/png-scale-decisions.md`)

- Scale default 1 everywhere, including the board docs frames that `visual-system.md` milestone 9 wanted at 2 (D1, D2).
- A `scale` tool input (about +200 tokens) (D1). Byte cap 5 MB at scale 2 (D2). Working-directory config cannot set 2 (D4).
- Auto wrap default, explicit `bands` field, crossing-minimising cut, connector look (D5, D7, D9).
- Lifecycle and matrix aspect handling; lifting the 24-column placement cap under wrap (D10, D11).

## 8. Clarifications applied (2026-12-11)

Contract section 7 (C1-C16) settles the test-writer's 15 guesses; all kept. Setter in new `src/render/png-scale.ts` (C2); the 30-link cap is defensive only (C1); two golden names go into the three added-golden lists (C16).
