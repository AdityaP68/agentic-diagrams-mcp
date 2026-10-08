# Plan: an opt-in "line" style (owner request, 2026-10-08)

Owner: likes the design language of OpenAI's harness-engineering diagrams (monochrome line art on black or white, pill nodes, dotted containers, one accent). Wants it **opt-in**, in a **dark and a light variant**. The classic dark theme (navy page, brown notes) reads badly and pale tints on white are hard to check. The owner's rule for the new style: follow **design theory** (not a list of banned colors): hierarchy, grid and spacing, type scale, restraint, color theory, contrast.

## Design rules of the style (the rules the code and the tests encode)

1. **Hierarchy by size, weight and contrast, never by color alone.** Title (bold, 16) > group title (bold, 12) > node label (mono, 12) > edge label (mono, 10.5, muted). Emphasis is a heavier stroke plus the accent.
2. **Restraint.** Black or white page, ink lines and text, no fills, no shadows, no gradients. One accent color for emphasis only (highlights, the focus node); it never encodes a node kind.
3. **Color theory.** Colors are derived, not picked by eye (`scripts/palette.mjs`): OKLCH, one lightness per page so every series is equally strong against its background, one shared chroma capped to the sRGB gamut, hues spread around the wheel starting at the accent (green). Every text and line color is at least 4.5:1 on its page (the derived series reach 5.7:1 on white and 10.6:1 on black).
4. **Grid and rhythm.** Spacing, stroke weights and corner radii come from small fixed scales (4 px grid for node sizes and gaps, strokes 1 / 1.5 / 2.4, radii: pill or 2). Node sizes snap to the grid; positions come from the layout engine and are not snapped.
5. **Proximity and grouping (Gestalt).** Related nodes sit inside a container (dotted field + outline + title); labels sit next to what they label and never on top of lines (labels carry a page-colored backing).
6. **Consistency.** One arrowhead (open chevron), one corner treatment on edges (rounded elbows, radius 6), one font pairing (mono for names, sans for titles) across all diagram types.
7. **Legibility first.** Text fits its shape, never overlaps other text, never crosses a line without backing; both variants pass the same checks.

## Design

- **Opt-in by configuration, not by the agent**: config key `style` (`classic` default, `line`) and env `DIAGRAM_MCP_STYLE`. No tool parameter, so tool definitions and the agent's context do not change. The existing `theme` (`light` or `dark`) picks the variant.
- **Plumbing**: `ThemeName` gains `line-light` and `line-dark`; `runInWorker` maps the theme of any job to the configured style at one choke point (graph, fs and custom jobs), and the style is part of the engine fingerprint, so a style change never reuses a stale file name. Tool schemas still accept only `light` and `dark`.
- **Font**: `assets/fonts/DejaVuSansMono.ttf` from the same vetted release as the bundled sans (`dejavu-fonts-ttf@2.37.3`; its sans is byte-identical to ours; same license file). Mono advance is constant; measuring uses the font's own table like the sans.
- **Graph diagrams (`render_graph`, analyzers)**: the ELK drawing gets the full look (pills, dotted groups, rounded orthogonal edges, open arrowheads, accent highlights). With the line style `engine: auto` prefers ELK within its caps (200 nodes, 500 edges) even for flat graphs; above the caps and for `engine: graphviz` Graphviz draws with the line tokens (unfilled rounded boxes, ink lines, open arrows) but without pills and dots. Kinds are not told apart by fill in this style (unresolved stays dashed, highlight uses the accent).
- **Custom kit, charts, data structures, folder views**: they read the theme tokens, so fills disappear, strokes become ink, short rounded boxes become pills and emphasis uses the accent; charts use the derived series palette. Mono is not applied in the kit in this work (the kit measures text with the sans metrics everywhere).
- **Not in scope**: pills in Graphviz output, mono in the custom kit, changing the classic dark theme (it stays as is), a legend for kinds.

## Tests

Contrast of every line-theme token pair; every custom kind, graph and chart fixture renders in both line variants with the kit invariants and a PNG render (no goldens for all of them); goldens for a representative set; config tests; the content hash differs by style; an end-to-end run with the style on through the server; tool definitions byte-identical with and without the style; grid snapping of node sizes.

## Steps

| Step | What                                                                   | Est |
| ---- | ---------------------------------------------------------------------- | --- |
| 1    | Plan, font asset, tests first                                          | 25k |
| 2    | Themes, config, plumbing, fingerprint                                  | 25k |
| 3    | Mono measuring, ELK line drawing, Graphviz tokens, engine choice, grid | 50k |
| 4    | Kit and chart tokens (pills, accent, derived palette), invariants      | 35k |
| 5    | Docs, gate, independent review, fixes, commit, tag `line-style`        | 80k |

Estimate about 215k including the review; stop and report at 1.4x. Naming: nothing new carries a milestone code (see `docs/plans/naming-cleanup.md`).
