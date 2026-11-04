# What a diagram costs, and whether styles can scale

Measured 2026-11-04 on an Apple M1 with `npm run showcase` (68 diagram kinds, one real call each, through the built server) in the `classic` and `line` styles. "Line style" is the monochrome line-art style (`docs/plans/line-style.md`: pills, dotted groups, ink on black or white, one accent). It is clean vector line art, not a sketchy or wobbly "hand drawn" look; if the wobbly look is wanted, that is a new style (see below).

## 1. Cost of one diagram

| item                   | measured                                                                                                          | note                                                                                             |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| time per diagram       | 28.8 s for 68 calls = 0.42 s (includes one server start of about 0.2 s and real analysis of repos)                | line style: 31.0 s, +7%                                                                          |
| SVG size               | 11.9 KB average, 112 KB largest (66 files, 787 KB in all)                                                         | line style: same (+0.1%)                                                                         |
| PNG size               | 42.6 KB average                                                                                                   | line style 63.3 KB (+49%, more pixels of white or black); only a small preview goes to the model |
| spec the model writes  | median 685 B, average 2.8 KB of JSON (63 saved specs)                                                             | about 170 tokens median, 700 average at 4 B per token                                            |
| result the model reads | about 800 chars of text (about 200 tokens) plus an 800 px wide preview (about 340 tokens at width x height / 750) | an estimate, not a trace                                                                         |
| peak memory            | 248 MB (`docs/evidence/perf-baseline.json`)                                                                       | local CPU, no network, no money                                                                  |

**Model tokens per diagram: about 700 to 1,300** (spec, result, preview). Code-derived diagrams (imports, calls, classes, folders) cost the same whatever the repo size, because the analysis runs locally: the model passes a path and reads stats.

**Alternative: the model draws it.** An SVG like ours averages 11.9 KB, about 3,000 to 4,000 output tokens, and output tokens are priced several times higher than input. That is 3 to 5 times our tokens at several times the price, with no layout guarantee, no contrast check, and different bytes each time. Mermaid text is shorter (300 to 800 tokens) but has no local renderer here, so nothing is drawn. For a code-derived diagram the alternative is reading the source: a repo of 100 files at 5 KB each is about 125,000 input tokens before drawing anything.

**Fixed cost per session: the tool definitions, 8,788 tokens** (4% of a 200k window; cached reads after the first turn, and near zero when the client defers MCP schemas behind a search step). Break-even against drawing by hand: under one diagram per session once cached, about three when not cached.

**One-time build cost** (ledger): line style estimated 215k tokens, layer-stack 297k actual. Paid once, shared by every diagram after.

**Verdict.** Justified for code-derived and checked-layout diagrams (large saving, deterministic output), and for anything drawn more than twice a session. Not justified for a trivial one-off (a 3-box list), where the 8.8k schema is the whole cost: that is the argument for deferred loading and for the tool-surface trim, not for fewer kinds. Caveat: the token figures for result text and preview are estimates; trace one real session to replace them.

## 2. Is the line style scalable, versatile, reusable?

- **Versatile: yes.** All 68 kinds draw in both styles (graph, kit, charts, data structures, folders), one opt-in config key (`style`, env `DIAGRAM_MCP_STYLE`), no tool parameter, so tool definitions do not change. SVG size is unchanged.
- **Reusable elsewhere: the output yes, the code no.** The SVG and PNG files are plain static files for docs, READMEs and slides (`npm run showcase -- --style line` makes a gallery). The style itself lives inside this repo's renderers, not in a separable module.
- **Scalable to more styles: not yet.** A style is a closed union (`ThemeName = light | dark | line-light | line-dark`, `RenderStyle = classic | line`, a zod enum in config) with per-theme token tables in five files (`src/render/theme.ts`, `src/render/model.ts`, `src/render/m5/kit.ts`, `src/diagrams/chart-common.ts`, `src/diagrams/chart-grid.ts`) and about eight behavior forks on one boolean `theme.line` (pills, dotted groups, mono labels) in five files by grep. A third style means editing all of those for two variants, and every new look that differs in shape needs another boolean. The style is also process-wide (`setRenderStyle`), so one server cannot mix styles per call; that was chosen on purpose to keep the tool schema unchanged.

## 3. Proposal: styles as data (plan only, needs owner decision)

1. **`StyleSpec`** (zod, one file `src/render/styles/`): `{ id, variants: { light, dark }: tokens, shape: { node: 'rect' | 'pill', group: 'solid' | 'dotted', font: 'sans' | 'mono', stroke: scale, radius, arrow: 'filled' | 'open' }, accent }`. Renderers read `theme.shape.*` instead of `theme.line`; the five token tables become entries in one registry.
2. **Built-ins** `classic` and `line` move into the registry first with no change in output (the existing goldens prove it). Then a new look is one new entry plus a few goldens, not edits across five files.
3. **Optional user style file** (`styleFile` in `diagram-mcp.config.json`): JSON only, validated by the same schema; colors are hex only, fonts only from the bundled set (no font files from config), numbers range-checked. At load, every text and line pair must reach 4.5:1 or the file is rejected with the failing pair (the existing contrast test becomes a function of the registry). Config found in the working directory can only narrow access, so a style file from a cloned repo is ignored unless the owner's own config names it (rule in `docs/rules.md`).
4. **Determinism and bounds.** The style id plus a hash of its spec is part of the engine fingerprint (already true for the style name). Tests: contrast and invariants for every registered style on all kinds; goldens only for a representative set per style (a golden per kind per style would add 68 files per style and multiply a 430 s suite).
5. **Scaling the number of styles.** Cost is linear: one registry entry, about 8 goldens, no renderer edits. The limits are the shapes the renderers can express (rect, pill, dotted, mono, filled or open arrows); a truly different look, such as a rough hand-drawn stroke (wobbled paths with a seeded generator so output stays byte-identical), needs a new shape primitive in the kit and in ELK and Graphviz output and is a separate, larger task.

Estimate: step 1 and 2 about 100k to 150k tokens including the independent review (the refactor touches every renderer); step 3 about 40k. Stop and report at 1.4x. Not started.
