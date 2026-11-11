# Style registry and contrast gate (build plan)

Status: plan, not started. Branch `style-registry` (worktree, cut from tag `draw-block`). Scope: `visual-system.md` milestones 1 (styles as data) and 2 (accessibility gate); `render-styles.md` section 3 steps 1 and 2. Acceptance (`phase6-design-review.md` row 9): every golden identical in both styles; contrast gate live. Highest risk: removing the `classic`/`line` fork. Spec for the test writer: `docs/knowledge/spec/style-registry.md`. Size L, estimate 150k (main thread plus helpers); stop and report at 210k.

## 1. What the registry is

One table of named styles. Each style is a `StyleSpec` (zod, strict) with two variants, `light` and `dark`, each a complete set of tokens. Every painter reads its colours, sizes and shape choices from the resolved tokens: Graphviz output (`src/render/dot.ts`), ELK output (`src/render/elk.ts`, `model.ts`), the draw frame (`src/render/draw/*`), the custom SVG kit (`src/diagrams/common.ts`, charts, `src/render/m5/*`) and the folder pictures (`src/fs/render/*`). No painter asks "which style is this"; it asks for a token. That is the fork removal.

Token groups (names fixed in the spec): `colour` (page, ink, muted, soft, outline, edge, zoneFill, zoneStroke, unresolvedFill, unresolvedStroke, highlight, accent, accentText, onAccent, halo), `fills.kind` (slot 0 neutral), `kit` (the 14 data-structure colours now in `m5/kit.ts`), `series` (colours plus `repeat`), `ramp`, `tones` (pattern fills of the line style), `type` (sizes, family `sans` or `mono`, weight per slot), `stroke`, `shape` (node `rect` or `pill`, group `solid` or `dotted`, edge corners `sharp` or `round`), `layout` (grid, group padding and head, node gap, minimum node height, pill padding, `preferElk`), `halo` opacity, `shadow` (`none` only for now), `icon` (`none` only), `arrow` (`filled` only for now). Slots that no painter reads yet (`soft`, `accentText`, `onAccent`, `shadow`, `icon`) exist so the board style, D1 and D3 write into the registry instead of adding forks; their values cannot move bytes because nothing draws them.

Styles that exist: `classic` (default, byte-identical) and `line` (byte-identical). No third style here: `board` is visual-system milestone 3; `studio` as a second theme of board is an open owner point (eye check 2026-11-10), not this milestone.

## 2. How a style is chosen (unchanged)

Config `style` in `diagram-mcp.config.json`, overridden by `DIAGRAM_MCP_STYLE`; the accepted values become `styleIds()` from the registry (still exactly `classic`, `line`). Process-wide, set once at startup (as today, `src/tools/context.ts:83`). Tool inputs keep `theme: "light" | "dark"`. Tool-definition cost: **0 tokens added** (budget test cap 9,400; measured before and after with `npm run tools:cost`, must be equal). A found config may still choose the style (cosmetic; existing test kept). No user style files (render-styles step 3 is a later, separate milestone).

## 3. File names and the fingerprint

`classic` keeps today's engine fingerprint; `line` keeps `<fingerprint>-line-<monoHash>`. So no output file name moves. Each built-in's canonical spec hash is pinned in a test: editing a token fails it and forces a `RENDER_VERSION` bump (that is what stops an edited style reusing an old file name). Styles added later get `-<id>-<specHash12>` (plus the mono hash when they use mono).

## 4. Stable fill table (data only in this milestone)

`stableFill(style, variant, kind)` and the exported `KIND_FILL_SLOT` map ship and are tested (same kind, same fill, whatever other kinds are present; unknown kinds by FNV-1a over UTF-16 code units; no kind gives slot 0). **No painter calls it yet**, so every golden stays identical. Wiring belongs to `shapes-and-ends` (row 10): there analyzer renders may move through `snapshots:update` with a reason (O2); `render_graph` on an IR without `draw` in `classic` keeps order-based `fillFor` and its bytes for good.

## 5. Contrast gate

`checkStyle(spec)` in `src/render/styles/contrast.ts` returns every failing pair, sorted, by token name. Rules (WCAG 2.x relative luminance): text slots (ink, muted, accentText, kit text, onAccent on accent, highlight when used as text) 4.5:1 on every surface they can sit on (page, every `fills.kind`, zoneFill, unresolvedFill, halo-on-page, kit fills, ramp ends); meaning-carrying lines (outline, edge, zoneStroke, unresolvedStroke, highlight, accent, every series colour) 3:1 on the page; `fills.kind` slots 1..n pairwise deltaE (CIEDE2000) at least 5 under Machado 2009 protan, deutan and tritan at severity 1, unless the style sets `shapeBacked: true`; every `type` size at least 12 px. A pattern fill (`tone:*`) is judged as its mark colour blended at its opacity over the page. Today's failures of `classic` and `line` (classic fills under colour-vision simulation, edge labels 11 and 10.5 px, any pair the first report run finds) go into `GRANDFATHERED` keyed by style id, each pair named; fixing them would move classic bytes. Only `classic` and `line` may appear there. The existing `test/m6/contrast.test.ts` and `test/line-style/*` stay as they are (the gate is a superset; retiring them is a later cleanup).

## 6. Fork removal, safe order (each step: full goldens plus the parity test green before the next)

0. **Baseline.** Add `test/render/style-parity.test.ts`: renders the showcase set (68 kinds) plus the draw-block graph through both engines, in both styles and both variants, and compares sha256 per render with `test/golden/style-parity.json`, created once through `snapshots:update -- --reason "style registry baseline"` before any `src/` edit. The file must not change for the rest of the milestone.
1. **Data in, nothing reads it.** `src/render/styles/{spec,registry,classic,line}.ts`. Values generated by a dev script from today's tables (no hand copying). Test: an equivalence test asserting every registry token deep-equals today's `THEMES`, `HIGHLIGHT`, `pal()`, `PALETTE`, `RAMP`, font and layout constants for all four theme names.
2. **Tables become views.** `THEMES`, `HIGHLIGHT`, `pal`, `PALETTE`, the heatmap ramp, `FONT_SIZE` and friends are derived from the registry (exports kept, so most tests do not move). Test: equivalence test, goldens, parity.
3. **Branches become tokens, one file per step,** in this order (least to most shared): `fs/render/{treemap,sunburst}.ts`, `diagrams/chart-common.ts` (`series.repeat` replaces the `line-*` name check), `diagrams/chart-grid.ts`, `diagrams/common.ts`, `render/m5/kit.ts`, `render/draw/{tokens,frame}.ts`, `render/dot.ts`, `render/model.ts`, `render/elk.ts`. Test per step: goldens plus parity, and `test/render/no-style-fork.test.ts` gains the file (no `.line` read of a theme, no comparison with a style or theme name string).
4. **Engine choice and fingerprint.** `chooseEngine` reads `layout.preferElk`; `engineFingerprint` reads the registry. Test: engine choice per style for grouped, ungrouped and draw graphs; pinned spec hashes; file names equal to before.
5. **Resolver.** `styledTheme` and `styleJob` keep their signatures and observable behaviour but resolve through the registry; worker jobs carry the resolved theme name. Test: the existing mapping tests in `test/line-style/style.test.ts`.
6. **Remove the flag.** Drop `Theme.line`; config enum from `styleIds()`. Test: fork scan over `src/render`, `src/diagrams`, `src/fs/render` finds nothing; typecheck; config tests.
7. **Gate.** `contrast.ts` plus `test/render/style-contrast.test.ts`: first run in report mode, write `GRANDFATHERED` from the report (owner sees the list in the hand-back), then enforce. Fixtures from visual-system milestone 2 (2.76, 4.30, 11.0, 2.98).
8. **Independent Opus review** of steps 3 to 6 (the fork removal); each finding becomes a regression test.

## 7. Files

New: `src/render/styles/{spec,registry,classic,line,contrast}.ts`; tests `test/render/{style-registry,style-parity,style-contrast,no-style-fork}.test.ts`; golden `test/golden/style-parity.json` (through `snapshots:update`); the generator dev script under `scripts/`. Edited: `src/render/{theme,style,model,elk,dot,index}.ts`, `src/render/draw/{tokens,frame}.ts`, `src/render/m5/kit.ts`, `src/diagrams/{common,chart-common,chart-grid}.ts`, `src/fs/render/{common,treemap,sunburst}.ts`, `src/config.ts` (one line). Not touched: analyzers, `src/graph/*`, `src/tools/*` (the main checkout's `readable-code-graphs` work lives there), IR schema, lockfile. No new dependency (colour-vision matrices and CIEDE2000 are about 60 lines of arithmetic).

Literal sizes inside single painters (sheet title 15 and note 11 in `m5/sheet.ts`, empty-state 14 in treemap and sunburst, gantt 12, and similar) stay as literals here; the fork scan does not cover them. They move when a style needs them different (board, milestone 3).

## 8. Tests and goldens that move

- Goldens: **none** of the 148 files in `test/golden/` change. One new file (`style-parity.json`).
- Tests: `test/line-style/style.test.ts:34` asserts `t.line === true`; it changes to the shape tokens (`shape.node === "pill"`, `shape.group === "dotted"`). Everything else that imports `THEMES`, `HIGHLIGHT`, `pal`, `PALETTE`, `TONES`, `toneDefs`, `styledTheme`, `styleJob`, `setRenderStyle`, `engineFingerprint` keeps working through the kept exports.
- After the merge of `readable-code-graphs` (main checkout), its five `*.readable.svg` goldens join the parity check unchanged.

## 9. Determinism, bounds, hostile input

- The registry is static data built once at module load, also inside render workers (no state crosses threads except the resolved theme name). Lookup by `Map`; `styleIds()` sorted by code units. No time, randomness or locale. The spec hash is sha256 over canonical JSON (keys sorted).
- No new per-call loop, cache or read; time budgets and caps unchanged. The gate runs in tests only (and later at style-file load).
- Tokens never come from analyzed input; a style id is validated against `styleIds()` at config load (`INVALID_INPUT` naming `DIAGRAM_MCP_STYLE`), never looked up from a request. Escaping paths are not touched; hostile-label PNG tests run in both styles as before.

## 10. Risks

1. **A missed branch** (a `line` decision hidden in a local variable or a theme-name check) makes a token drive the wrong value in one painter. Guard: parity hashes cover 68 kinds x 2 engines x 2 styles x 2 variants; the fork scan; Opus review.
2. **Floating point drift** when a constant becomes a token computed from another (for example `r.h / 2` caps). Rule: tokens hold the literal values; no derived arithmetic in the move.
3. **Worker structured clone**: passing the token object instead of a name would change nothing visible but cost time per job; jobs carry the name.
4. **Gate surprises**: the first report may list many `line` dark tone pairs (white on 50 percent tone is about 3.9:1). They are grandfathered, not fixed, and listed for the owner; fixing is board-era work.
5. **Merge with `readable-code-graphs`** if it adds frame or legend tokens in `src/render/draw/*`: merge this branch first or rebase that change onto the token names; re-run parity after the merge.
6. **Over-wide schema**: unused slots invite later painters to read placeholder values. Every unused slot is listed in the spec as "not drawn yet".

## 11. Owner points (defaults let the work proceed)

- Style stays process-wide (config and env), no per-call input: **default yes** (0 tool tokens).
- Stable fills ship as data, wired in `shapes-and-ends`: **default yes**.
- Classic and line keep today's file names; pinned spec hash forces `RENDER_VERSION` bumps: **default yes**.
- Today's failing pairs are grandfathered, not fixed: **default yes** (fixing moves classic bytes).
