# M11 plan (v1.1): chart types on the custom SVG kit

Scope: the 16 catalog types that are `planned` since v1: `bar`, `line`, `area`, `scatter`, `pie`, `donut`, `histogram`, `boxplot`, `heatmap`, `radar`, `waterfall`, `chart-funnel`, `chart-treemap`, `chart-sunburst`, `sankey`, `chord`. Decision (owner, 2026-10-06): custom SVG, no new dependency, no new tool: each chart is a new kind of `render_diagram`, validated by `validate_diagram`, explained by `diagram_catalog`, so the tool count stays at 18. `d3-sankey` and `d3-chord` are not adopted: sankey and chord are written on the kit (small, bounded graphs).

Acceptance: every chart kind has a strict spec schema with caps, a renderer that is deterministic, a golden SVG (light and dark), a syntax note with a valid example (validated by the existing M9 tests), catalog status `supported` with evidence, and the kit's invariants: no text outside its box, no overlapping labels in a group, finite coordinates, user text escaped, `title` tooltips carry the exact values. Charts show data, so a chart without every number being recoverable (tooltip or label) is a bug.

Estimate (output tokens plus helper reports): about 380k (16 renderers at about 150 lines, shared axis/legend/palette module, tests and goldens, notes). One independent Opus review (about 110k) is budgeted; no black-box writer. STOP and report at 1.4x = 530k.

## Decisions

1. **Shared module `src/diagrams/chart-common.ts`**: fixed plot area (default 560 x 320, spec may choose `width` 240..1200 and `height` 160..800; treemap 720 x 440, sunburst 480 x 480), "nice" tick generation (1-2-5 steps, at most 9 ticks and fewer when labels would touch, deterministic), number formatting (integers as is, otherwise up to 4 significant digits, `toLocaleString('en-US')` only for thousands), axis and gridline drawing, legend (names wrapped, never outside the canvas), an accessible categorical palette (Okabe-Ito based, one set per theme, series also differ by marker shape or dash so color is never the only cue), value caps (`finite`, |v| <= 1e15), and helpers for angles and arcs.
2. **Specs are data only**: strings are `label()` (clean text), numbers are finite, arrays and sizes are capped (bar/line/area: 60 categories x 8 series; scatter: 8 series x 500 points; pie/donut: 24 slices; histogram: 5,000 values, 100 bins; boxplot: 12 groups x 2,000 values; heatmap: 60 x 60; radar: 12 axes x 6 series; waterfall: 40 steps; funnel: 12 stages; treemap/sunburst: 500 nodes, depth 6 (flat id/parent spec); sankey: 40 nodes, 120 links; chord: 16 entities). Over a cap is an `INVALID_INPUT` issue, never a silent cut.
3. **Statistics are computed, not trusted**: histogram bin edges and counts, boxplot quartiles (linear interpolation, Tukey whiskers at 1.5 IQR, outliers drawn), pie percentages, waterfall running totals, funnel conversion rates; the formulas are in the syntax notes and the tests recompute them independently.
4. **Layouts**: treemap squarified (Bruls, as in M3); sunburst up to 6 rings; sankey layered by longest path with value-proportional node heights and cubic bands, cycles rejected with a structured issue; chord with arcs proportional to out plus in totals (each ribbon is equally wide at both ends) and a ribbon per matrix cell, self-flows allowed, negative values rejected.
5. **Catalog**: the 16 rows move from `planned` to `supported` with `tools: ["render_diagram"]`, evidence `test/golden/m11.<id>.light.svg`; `funnel` (business) stays planned unless it is mapped to `chart-funnel` (it is not: different category, listed as planned with "use chart-funnel").
6. **Mermaid**: `export_mermaid` has `quadrant-chart` only; no chart gets a Mermaid form in v1.1 (the guides say so).

## Tasks

| ID     | Task                                                                                     | Est |
| ------ | ---------------------------------------------------------------------------------------- | --- |
| M11-T1 | Plan, ledger                                                                             | 8k  |
| M11-T2 | `chart-common.ts` (ticks, axes, legend, palette, formatting, caps) with unit tests       | 40k |
| M11-T3 | bar, line, area, scatter, pie, donut (+ specs, notes, goldens, tests)                    | 90k |
| M11-T4 | histogram, boxplot, heatmap, radar, waterfall, chart-funnel                              | 90k |
| M11-T5 | chart-treemap, chart-sunburst, sankey, chord                                             | 80k |
| M11-T6 | catalog statuses, guides, evidence, e2e through the server, invariants harness additions | 25k |
| M11-T7 | pre-review checklist, Opus review, fixes, gate, tag `m11`                                | 47k |

## Risks

- Text collisions (tick labels, legend, slice labels) are the main quality risk: every label placement is checked by the kit's overlap and containment assertions in tests; labels that do not fit are dropped from the picture but stay in the tooltip; only labels shortened with an ellipsis are counted in `truncatedLabels` (decided at review).
- Chart numbers in `title` tooltips and labels must match the data exactly: tests recompute from the spec.
- Cost: this is the largest kit addition since M6; if the first batch exceeds its estimate by more than 40%, stop and report before starting the next one.

## Review outcome (independent Opus review, 2026-10-07)

Findings fixed with regression tests in `test/m11/review.test.ts`: a chord with values near 1e-310 hung the worker (nonzero numbers must now be at least 1e-9 in size; `sectorBBox` loop bounded); tooltips were rounded or shown as `-0` (now 15 significant digits, no exponent); tick labels repeated on narrow or huge ranges (decimals follow the step, ticks round to the step's decimals, flat threshold relative 1e-14); bar value labels under negative bars hit the category labels; all-equal histograms; repeated colors after 8 entries (lighter and darker passes); radar ring labels vs axis names; tree box ids; whole-number count axis; one unit per axis. Tests now check text overlap across label groups and use literal expectations for tooltips.
