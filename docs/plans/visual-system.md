# Visual system: style registry, board look, chart treatment, fonts and icons (build plan)

Status: plan only, not started. Evidence: `docs/reviews/visual-quality.md` (blind critique, accessibility numbers). Builds on `docs/plans/render-styles.md` section 3 (styles as data) and `docs/plans/line-style.md` (how a style is added today). Covers the product review's style-system, visible-wins and fonts-and-icons items (W10d, W10e, W10f).

## Rules for every milestone here

- One milestone at a time: plan file in `docs/plans/`, tests first from `docs/knowledge/spec/`, one black-box writer, independent Opus review of the riskiest part, goldens only through `npm run snapshots:update -- --reason "..."`.
- **`classic` goldens stay byte-identical** in every milestone. Improvements land in `board` (and `line` where noted), never by changing classic output. Any milestone that would move a classic byte stops and reports.
- **Every token passes the contrast gate** (milestone 2) before it merges: text 4.5:1 on what it sits on, meaning-carrying lines 3:1, role fills deltaE at least 5 under three colour-vision simulations or backed by shape and legend.
- Deterministic bytes; no network; fonts and icons only from vetted bundled assets; budget estimate per milestone, stop at 1.4x.

## Who owns what (no double builds)

| item                                                                                                     | owner                                                                  | note                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `StyleSpec` schema, registry, classic and line moved in                                                  | **this plan, milestone 1**                                             | must land before D3 and D7, which both write style tokens                                                                              |
| contrast, colour-vision and min-size gate over the registry                                              | **this plan, milestone 2**                                             |                                                                                                                                        |
| title bar, takeaway, generated legend, step badges, edge `style` and `emphasis`                          | `authored-diagrams.md` **D1**                                          | this plan only supplies the tokens they draw with                                                                                      |
| class members, ER columns, ports (visible win 1, members part)                                           | **D2**                                                                 |                                                                                                                                        |
| node shapes, role palette, edge ends incl. UML arrowheads (visible wins 1 and 2)                         | **D3**                                                                 | D3 writes its palette into the registry entry, not into `theme.ts` tables; adds the default `kind` to shape mapping for `render_graph` |
| board tokens (colours, type scale, stroke, radius, arrowhead sizes)                                      | **this plan, milestone 3**                                             | proposed move out of D7 so existing kinds can use `board` before the authored kinds exist; D7 keeps layout                             |
| label halos, ELK label placement, label-overlap detector (visible win 4)                                 | **this plan, milestone 4**                                             | D7's `layout-label-overlap` check calls the detector built here                                                                        |
| zones in flow order, hub bar, aspect target and aspect-aware `rankdir` (visible win 7), crossings checks | **D7** (with `docs/plans/wide-graphs.md`)                              | import-graph bundles are fixed here, not by style                                                                                      |
| chart treatment, horizontal bars, sunburst fill (visible wins 5, 6, 9)                                   | **this plan, milestone 5**                                             |                                                                                                                                        |
| bundled bold or new sans, mono, icons (visual-system fonts and icons)                                    | **this plan, milestones 6 and 7**                                      | each a dep-vetting run with owner OK                                                                                                   |
| dark variant and dark fills (visible win 10)                                                             | **this plan, milestone 8**                                             | only if the owner says yes                                                                                                             |
| sequence frames and notes                                                                                | `match-the-rivals.md` item 6                                           | uses milestone 3 tokens for the frame tab                                                                                              |
| `.excalidraw` export                                                                                     | out of scope (match-the-rivals item 7)                                 |                                                                                                                                        |
| 2x PNG, stable file names, light/dark pairing                                                            | `docs/reviews/usability.md` gaps 4 to 6; PNG scale is milestone 9 here |                                                                                                                                        |

Match-the-rivals order 1 to 5 maps to D1, D2, D3, then milestones 3 to 5 here plus D7. Proposed order overall: milestone 1, 2, then D1, D3, milestone 3, 4, 5, then D2 and D4 onward, D7; fonts (6) any time after 2.

## Milestones

### 1. Style registry (styles as data) - L, about 120-150k

- **Scope:** `render-styles.md` section 3 steps 1 and 2. One zod `StyleSpec` with variants `light` and `dark`. Token groups: colour roles (`page`, `surface`, `ink`, `muted`, `soft`, `line`, `zone`, `accent`, `accentText`, `onAccent`, `halo`, per-role `fill` and `stroke` for the D1 `Role` list), type scale (`title`, `subtitle`, `node`, `nodeSmall`, `edgeLabel`, `zoneLabel`, `legend`, `tick`; weight `regular` or `bold`; family `sans` or `mono` per slot), stroke scale (`node`, `edge`, `edgeAccent`, `zone`, dash patterns for `dashed` and `dotted`), radius (`node`, `zone`, `edgeCorner`), shadow (`none` or one `feDropShadow` layer), spacing (padding, gap, label offset), arrowhead set (`filled`, `open`, `triangle-hollow`, `diamond`, `diamond-filled`, crow ends; size scale), shape flags (`rect`, `pill`, group `solid` or `dotted`), and an empty `icon` slot (`none` until milestone 7). Move the five token tables (`src/render/theme.ts`, `src/render/model.ts`, `src/render/m5/kit.ts`, `src/diagrams/chart-common.ts`, `src/diagrams/chart-grid.ts`) and the `theme.line` forks into registry entries `classic` and `line`. Style id plus spec hash in the engine fingerprint.
- **Files owned:** `src/render/styles/{spec,registry,classic,line}.ts`; edits to the five files above (read tokens from the registry only).
- **Tests first:** all existing goldens byte-identical in both styles (the main proof); spec rejects unknown keys, non-hex colours, out-of-range numbers, unbundled fonts; registry lookup is a `Map`, never a plain-object index; showcase of 68 kinds renders in both styles with identical bytes to before.
- **Depends:** none. **Risk:** touches every renderer; independent review on the fork removal.

### 2. Accessibility gate over the registry - S, about 30k

- **Scope:** turn the existing contrast test into a function of the registry: every text slot against every surface it can sit on (page, role fills, zone fill, accent, halo) at 4.5:1; meaning-carrying lines, arrowheads, outlines and zone borders at 3:1 against the page; role fills pairwise deltaE at least 5 under Machado protan, deutan and tritan, or the style declares shape backing; smallest type token at least 12 px. Report the failing pair by name.
- **Files owned:** `src/render/styles/contrast.ts`, `test/render/style-contrast.test.ts`.
- **Tests first:** a fixture style with studio's tick `#9a9084` on `#f5f0e8` (2.76) fails; white on `#d9480f` (4.30) fails; board ink on `#a5d8ff` (11.0) passes; red `#e03131` text on `#a5d8ff` (2.98) fails. Classic light fills fail colour-vision today: classic is grandfathered by an explicit, listed exemption, never new styles.
- **Depends:** 1.

### 3. Board style tokens - M, about 60-80k

- **Scope:** the `board` registry entry, light variant, from `docs/design/mocks.md` with these fixes: synchronous calls filled triangle, async open chevron, reply dotted open (fixes the sequence notation slip; ends from D3); accent `#c92a2a` for text and badges (5.46:1 with white), `#e03131` allowed only for lines; accent only on emphasised edges and badges, all other edges ink or grey `#868e96` (3.32:1); edge labels 14 px, node 16, title 28 bold, zone labels 15 `muted` `#495057`; outlines 2, edges 2, accent 3 (from studio), arrowheads at least 10 px; radius 12, zones 18, dashed `10 8`; no shadow; page white. Code identifiers may use mono per slot (option, off by default). Board becomes selectable for every existing kind through `style: "board"`; classic stays default.
- **Files owned:** `src/render/styles/board.ts` (moved from D7's list).
- **Tests first:** contrast gate passes; 8 representative goldens (graph with groups, class, sequence, bar chart, kit grid, folder tree, data structure, architecture fixture) added through `snapshots:update`; hostile labels render to PNG; classic byte-identical.
- **Depends:** 1, 2, D3 (ends and shapes). Owner eye check on the eight renders against the mocks.

### 4. Label legibility - M, about 70-90k

- **Scope:** page-colour halo behind every edge label (all styles except classic, which stays as is); ELK label placement on its own edge (inline or at the head, with a side preference away from zone borders); sequence labels kept off lifelines (shift along the message); one shared geometry detector for label-on-line, label-on-label, label-on-border and label-on-lifeline that D7's `layout-label-overlap` check reuses.
- **Files owned:** `src/render/geometry/label-overlap.ts`, halo drawing in `src/render/draw/` (coordinate with D1 owner if D1 is in flight), ELK label options in the ELK renderer.
- **Tests first:** a fixture reproducing the six collisions found in the mocks (broker edge label, label on zone border, opt title on lifeline) has zero overlaps after placement; the detector is O(n log n) with a cap and a deadline, reports `truncated`; adversarial 500-edge graph within its time slice.
- **Depends:** 1, 3.

### 5. Chart treatment (studio's, in board colours) - M, about 60-80k

- **Scope:** for `board` (and `line` if cheap): no bar outlines, rounded bar ends 6 px, neutral bars `#ced4da` family with one accent bar or series, direct value labels inside or at the end of bars (no duplicate axis when every bar is labelled), hairline grid at 1 px behind bars, tick labels `muted` at 4.5:1 or better, target and reference lines drawn behind value labels and never through them, title plus subtitle, stack totals; horizontal bars chosen automatically when category labels would be thinned or rotated; sunburst fills the canvas, stronger top-level hues, second ring labelled when it fits.
- **Files owned:** `src/diagrams/chart-common.ts`, `src/diagrams/chart-grid.ts`, the bar and sunburst renderers (style-gated branches only).
- **Tests first:** the 24-category chart picks horizontal; tick contrast at least 4.5:1; the target line never intersects a value label box; classic chart goldens byte-identical; one board golden per chart family.
- **Depends:** 1, 2, 3.

### 6. Fonts - S per font, about 30k each incl. dep-vetting

- **Scope (owner picks):** option A, DejaVu Sans Bold (same family and licence) for title, zone and group labels, removing the faux-bold stroke; option B, Inter regular and semibold plus JetBrains Mono (OFL), after an A/B mock of the order platform. Fonts reach resvg only from the bundle; text measurement tables regenerated by script, never by hand.
- **Files owned:** `assets/fonts/*`, the font measurement module, `docs/decisions.md` line.
- **Tests first:** measured width equals rendered width within 1 px on a sample; PNG and SVG metrics agree on a machine without the font installed; no font loaded from config.
- **Depends:** 1; `dep-vetting` skill and owner OK before any file is added.

### 7. Icon slot and a vendored icon subset - M, about 60k

- **Scope:** the `icon` token goes live: an optional 20 px glyph in the node's top-left for roles (person, database, queue, cloud, lock, browser) from a vendored Lucide subset (ISC). Brand logos (Simple Icons, CC0 with trademark caveat) and cloud vendor sets only if their terms allow redistribution and the owner agrees.
- **Files owned:** `assets/icons/*` (generated subset with a manifest), `src/render/draw/icons.ts`.
- **Tests first:** icons are paths only (no scripts, no external refs), deterministic bytes, contrast 3:1 as graphics, legend lists icons drawn.
- **Depends:** 3, D3; dep-vetting and owner OK.

### 8. Board dark variant - S to M, about 40-60k (only if the owner says yes)

- **Scope:** `board.dark`: page `#0b1b33` (from blueprint), ink `#d6e4f5`, muted `#8fa8c8` (7.06:1), role fills desaturated from the light hues, lines at 3:1 or better (not blueprint's `#3f628f`, 2.75:1), accent checked both ways; replaces classic dark's brown fills only in board. Optional paired output for `<picture>` with `prefers-color-scheme`.
- **Depends:** 3, 2. Tests: contrast gate, goldens for 4 kinds.

### 9. PNG scale - S, about 30k

- **Scope:** `scale` 1 or 2 in config (default 1, so classic PNG bytes do not move); board docs frames default to 2. Closes usability gap 4.
- **Depends:** none. Tests: dimensions double; preview to the model stays small.

## How we measure

1. **Automated, every milestone:** contrast and colour-vision gate, min font, label-overlap detector on all showcase renders, analyzer invariants, classic goldens byte-identical, determinism (two runs, same bytes).
2. **Mock fidelity, after milestones 3 to 5:** render the seven mock slots with the product in `board` and re-run the same two-judge blind critique (`work/design/critique/` method, new shuffle, key held back). Target: product renders within 0.3 of the mock means; no slot below 3.5.
3. **Bake-off re-run (end of D7):** unchanged questions and judge prompt (`work/review/bakeoff/`), as defined in `authored-diagrams.md` section D: at least 85 percent and at least the best rival.
4. **Blind pairwise panel (product review W10g):** 12 bake-off scenarios; conditions classic, board, Mermaid default, D2 default, Excalidraw, Eraser where available; AI judges with the fixed 7-criterion rubric plus, if the owner provides them, 5 to 10 human raters choosing "which would you paste into your doc". Target: board wins or ties every rival on at least 9 of 12, clarity never below 4. Results go to `docs/reviews/visual-quality.md` as a new section.

## Owner decisions this plan needs

- Move the board token entry from D7 into milestone 3 (scope change to `authored-diagrams.md`; recommend yes).
- Font option A or B (recommend A now, B only after the A/B mock).
- Dark variant yes or no; human raters yes or no.
- When board becomes the default for code-derived kinds (recommend after the panel; it changes output).

## Owner's eye check (2026-11-10, first look at the pictures)

Seen side by side (same content, different looks):

- **Architecture picture, three looks: studio** (warm neutral, one accent) liked most. The two AI judges had board and studio tied, so this breaks the tie for architecture; the plan's "board as default for architecture" should be revisited: studio's look with board's content features (legend, badges, role fills, zones in flow order).
- **Order platform: the board mock** liked better than the Excalidraw rival.
- **Order platform, rival pictures: Mermaid** liked better than D2 and better than ours today, but "even Mermaid's can be made much better". Mermaid's look is not the target; it is the best of the three non-board ones.

Open: which look decides the default for process and decision kinds (not asked yet). Raters and the AI-only decision are still open.

## Owner's pick on Fable's redesign (2026-11-10)

On Fable's two redesigns of the order platform (`work/review/fable-trial/redesign/order-platform-{board,studio}.png`, report `docs/reviews/fable-picture-trial.md`) the owner likes both: they are the same layout in two colour themes. Plan implication: one layout, board and studio as two themes of it (not two separate looks); the default for authored kinds stays open.
