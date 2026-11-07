# Independent workflow review of diagram-mcp

Reviewer: an outside agent session (Opus 5.5), 2026-11-08, branch `main` at `a5b0f39`. Nothing in `src/`, tests, goldens or the lockfile was changed. Pictures are under `work/review/`. Past reviews and `docs/lessons.md` were not read.

Status: **Stage 1 done** (categories chart, code, architecture, behavior). Stages 2 and 3 wait for the owner.

## Verdict (Stage 1)

The MCP does real heavy lifting **only on the code side**: `analyze_imports` resolved 767 imports across 188 files with zero unresolved, `query_graph` found the two cycles and said both are type-only, and `analyze_calls` in forward or reverse mode with an entry gave the best picture of the review in one call. Everywhere else in Stage 1 (sequence, charts, architecture, state machine, flowchart) the server is a **renderer for content the model wrote by hand**. That rendering is good and deterministic (charts, sequence and layer-stack are as good as or better than Mermaid defaults), but it adds a strict schema the model has to guess, and the guesses fail. The biggest problem is not looks, it is **readability guards**: analyzers draw anything up to the engine cap (1,000 nodes, `src/render/index.ts:65`), so the natural first request ("how do this repo's modules depend on each other", "class diagram of this repo") returns a 2400x156 px strip that nobody can read, with `status: "rendered"` and no warning. The class diagram picture also drops every field and method, even though the analyzer extracted 1,533 fields and the Mermaid export shows them. Fix those two things before any styling. Styling is clean but generic: it looks like Graphviz/matplotlib from around 2015 (flat pastel fills, thin 1 px dark outlines, dashed grids, DejaVu-like sans, tiny arrowheads), not like Excalidraw, Eraser or a modern dashboard.

## Part A: six requests traced through the real tools

All calls went through the plugin bound in `.mcp.json` (server `bin/diagram-mcp.mjs`), output in `diagram-out/2026-11-08/`, copies in `work/review/stage1/partA/`. "Result" is the text the model gets back (the JSON), plus one PNG preview (about 800 px wide).

| #     | request                                             | calls (failed) | what the model chose                                                                                                                    | result to the model                                               | who did the work                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----- | --------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | "Show how this repo's modules depend on each other" | 3 (0)          | `analyze_imports {path: src, render: true}` then `transform_graph` (collapse depth 1, hide externals, render) then `query_graph cycles` | 2.7 KB JSON + 800x52 preview; 1.6 KB + 800x226; 0.6 KB            | **Server**: resolution, grouping, cycle detection, collapse. Model wrote only parameters. But call 1 drew 188 nodes / 637 edges into a 2400x156 PNG (`partA/review-src-imports-hl9ec66b56-graph-66fef75f133f.png`): useless, and the result did not say so. The second picture (31 folders, 131 edges) is still a hairball.                                                                                      |
| 2     | "What does `renderGraph` call?"                     | 1 (0)          | `analyze_calls {mode: forward, entry: renderGraph, depth: 2, render: true}`                                                             | 2.0 KB + 800x374 preview                                          | **Server**, fully. Best result of the review. Caveat it reports honestly: 4,400 of 13,138 call sites (33%) unresolved, 4,185 of them `dynamic-receiver`.                                                                                                                                                                                                                                                         |
| 3     | "Class diagram of this repo"                        | 2 (0)          | `analyze_types {path: src, render: true}`, then narrowed to `src/render` with `associations: false`                                     | 1.8 KB + 800x51 preview (unreadable); 1.8 KB + 800x337            | **Server** extracted 319 types and 1,533 fields, then the picture shows **names only**: 39 boxes and 1 edge for `src/render` (`partA/review-render-types-graph-0bbc69ba08d7.png`). A class diagram without members is not what the user asked for.                                                                                                                                                               |
| 4     | "Sequence diagram of login"                         | 1 (0)          | `render_diagram sequence` straight from the skill's shape                                                                               | 0.9 KB + 800x643                                                  | **Model** wrote 100% of the content (5 participants, 13 messages, 2.0 KB spec). Server = layout and drawing. Mermaid `sequenceDiagram` would be as good and has `alt`/`loop`/activation, which this kind does not support (catalog says so).                                                                                                                                                                     |
| 5     | "A bar chart of these numbers"                      | 3 (1)          | `render_diagram bar` with `horizontal: true` -> `INVALID_INPUT`; `diagram_catalog bar`; retry                                           | error 0.4 KB; catalog 2.3 KB; 0.9 KB + 628x487                    | **Model** wrote the data. The failure is caused by the product: the plugin skill (`plugin/skills/diagrams/SKILL.md`, Rules, "Charts") tells the model to "use a horizontal `bar`", and the bar spec rejects `horizontal` ("Not supported: horizontal bars"). The error said `Unrecognized key` without listing the allowed keys, so a catalog round trip was needed.                                             |
| 6     | "Architecture overview of this folder"              | 3 (0)          | `render_graph` (15 nodes, 4 groups, LR) by hand; then `diagram_catalog layer-stack` + `render_diagram layer-stack`                      | 0.9 KB + 800x117 preview (2179x318 PNG); 2.3 KB; 0.9 KB + 800x547 | **Model** wrote all nodes, edges and text (3.1 KB and 1.8 KB of input). The `render_graph` version is a thin strip unreadable at preview size. `layer-stack` is the best hand-written picture of the review, but its automatic arrows claim links the author never stated (every Sandbox/Worker pool box "feeds" all three analyzer boxes, and "Spec renderers" appear to feed the Graph IR, which they do not). |
| extra | state machine of an order                           | 2 (0)          | `render_graph` (dark) and `export_mermaid state-machine`                                                                                | 0.9 KB + 448x937; 0.7 KB (text)                                   | **Model** wrote it. `export_mermaid` maps `kind: start/end` to `[*]` correctly; `render_graph` draws them as rounded boxes.                                                                                                                                                                                                                                                                                      |

**Totals for Part A:** 15 calls for 7 requests, 1 failed (`INVALID_INPUT`, recovered after one catalog call), 2 renders that succeeded technically but were unreadable (requests 1 and 3), 1 picture unreadable at preview size (request 6, first try). No result ever inlined SVG; every result was path + stats + one preview, as the rule says.

**Where the MCP is a wrapper.** Requests 4, 5, 6 and the state machine are "turn my JSON into a picture". For these, plain Mermaid written by the model would be about as good for sequence, flowchart and state machine (Mermaid has real diamonds, `[*]` states, `alt`/`loop` frames). The MCP wins on charts (Mermaid has no grouped/stacked bars, heatmap, sankey with labels, waterfall, boxplot), on `layer-stack` (fixed grid, always aligned) and on offline PNG output. It loses on notation: `render_graph` draws decisions, start/end states and C4 elements as tinted rounded boxes.

**Contradicting instructions.** `plugin/commands/diagram.md` says "call diagram_catalog, then diagram_catalog and validate_diagram for the chosen type before rendering": 3 extra calls before every hand-written picture. The skill says "Call the render tool directly ... nothing else is needed first" and "`validate_diagram` is only for checking a spec without drawing it". A model following `/diagram` pays 4 calls where 1 works.

## Part B: pictures, Stage 1 categories

Scores 1-5. C = clarity (point readable in 10 s), S = spacing and alignment, L = label legibility and truncation, H = hierarchy and colour, T = typography, K = consistency with the other kinds, D = would put it in a doc or slide. Paths are relative to `work/review/stage1/` unless they start with `showcase/` (= `work/showcase/out/2026-11-08/`). Every listed PNG was opened and looked at.

### chart

| kind                | input                         | C   | S   | L   | H   | T   | K   | D   | comment                                                                                                                  | PNG                                             |
| ------------------- | ----------------------------- | --- | --- | --- | --- | --- | --- | --- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| bar (grouped)       | 5 regions x 2 years, easy     | 4   | 4   | 4   | 3   | 3   | 4   | 3   | Correct and readable; looks like Excel 2013 (dark 1 px bar outlines, dashed grid, no value labels with 2 series).        | `partA/review-bar-regions-bar-13311ecd44ee.png` |
| bar                 | 24 packages, long names, hard | 1   | 3   | 1   | 3   | 3   | 4   | 1   | Only 3 of 24 category labels drawn (thinned); you cannot tell which bar is which. No horizontal option exists to fix it. | `chart-bar-24-long-bar-982fbdaa99b5.png`        |
| bar (stacked, dark) | 6 x 2, dark theme             | 4   | 4   | 4   | 3   | 3   | 4   | 3   | Dark palette works; no stack totals; light-blue/orange is loud on navy.                                                  | `chart-bar-dark-bar-24b173eb9876.png`           |
| pie                 | 12 slices with a long tail    | 4   | 4   | 4   | 4   | 3   | 4   | 4   | Legend table with value and percent is better than Mermaid's pie; tiny slices are slivers but the table carries them.    | `chart-pie-tail-pie-c9879c2935fb.png`           |
| pie                 | same, `otherBelow: 3`         | 5   | 4   | 4   | 4   | 3   | 4   | 4   | "Other (7)" merge is exactly right.                                                                                      | `chart-pie-other-pie-f45be3980d72.png`          |
| line                | 6 series x 12 months          | 4   | 4   | 4   | 4   | 3   | 4   | 4   | Okabe-Ito colours plus distinct markers and dash patterns: colour-blind safe, still readable at 6 series.                | `chart-line-6series-line-e8e4869cb2dc.png`      |
| sankey              | 9 nodes, 13 links             | 4   | 4   | 4   | 3   | 3   | 4   | 4   | Clean flows; node bars use unrelated saturated colours (olive "OK").                                                     | `chart-sankey-sankey-047b6fb472c7.png`          |
| heatmap             | 7 x 24                        | 5   | 4   | 4   | 4   | 3   | 4   | 4   | Values in cells, single-hue scale; legend shows only 0 and 14.                                                           | `chart-heatmap-7x24-heatmap-4bd86065c72e.png`   |
| waterfall           | showcase fixture              | 5   | 4   | 4   | 4   | 3   | 4   | 4   | Connectors and signed labels; best chart kind.                                                                           | `showcase/waterfall-waterfall-a6acc4a1066f.png` |
| boxplot             | showcase fixture              | 4   | 4   | 4   | 4   | 3   | 4   | 4   | Clear; outlier marker small.                                                                                             | `showcase/boxplot-boxplot-b0e648b4a0f2.png`     |
| radar               | showcase fixture              | 3   | 4   | 4   | 3   | 3   | 4   | 3   | Overlapping fills mix into a grey-brown; two scale labels only.                                                          | `showcase/radar-radar-dc85523d1328.png`         |
| chord               | showcase fixture              | 3   | 3   | 4   | 3   | 3   | 4   | 3   | Busy ribbons; the in/out legend table is a good idea.                                                                    | `showcase/chord-chord-98f118f87679.png`         |
| scatter             | showcase fixture              | 4   | 3   | 4   | 3   | 3   | 4   | 3   | Dense dashed grid on both axes competes with 8 points.                                                                   | `showcase/scatter-scatter-e8fea4234b37.png`     |
| area (stacked)      | showcase fixture              | 3   | 4   | 4   | 3   | 3   | 4   | 3   | Small series become 2 px bands; dotted top line looks like an artefact.                                                  | `showcase/area-stacked-area-8f759ac61a13.png`   |

### code (from this repository via the analyzers)

| kind          | input                                   | C   | S   | L   | H   | T   | K   | D   | comment                                                                                                                                                                                    | PNG                                                                  |
| ------------- | --------------------------------------- | --- | --- | --- | --- | --- | --- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| folder-tree   | `src`, maxDepth 2                       | 2   | 4   | 4   | 3   | 3   | 3   | 1   | 385 x 4000 px; size bars are 2 px slivers; a text tree in the chat would be more useful.                                                                                                   | `code-tree-src-fs-tree-355823dc3e6e.png`                             |
| treemap       | `src`, metric loc                       | 4   | 4   | 3   | 4   | 3   | 4   | 4   | Best code picture: folder colours, size and LOC per cell; small cells cut to "…" which is fine. Shows milestone folders (`m5`, `m7a`) to strangers.                                        | `code-treemap-src-loc-fs-treemap-9ce74e00a3b5.png`                   |
| sunburst      | `src`                                   | 2   | 1   | 1   | 2   | 3   | 3   | 1   | About 40% of the canvas is empty; near-white pastels; leaf ring is ragged; almost no labels.                                                                                               | `code-sunburst-src-fs-sunburst-3e36404238eb.png`                     |
| import-graph  | `src`, 188 files, `render: true`        | 1   | 1   | 1   | 2   | 3   | 3   | 1   | 2400 x 156 strip; no auto-collapse below 1,000 nodes.                                                                                                                                      | `partA/review-src-imports-hl9ec66b56-graph-66fef75f133f.png`         |
| import-graph  | `src`, `collapseDepth: 2`, no externals | 2   | 2   | 3   | 4   | 3   | 4   | 2   | Folder hairball; two nodes both labelled "render" (`src/render` and `src/fs/render`); 4 cycles in alarm red although the analyzer itself says 0 cycles once type-only imports are ignored. | `code-imports-collapse2-hle4d8e795-graph-feb82409056d.png`           |
| import-graph  | `src/render`, dark                      | 2   | 2   | 2   | 3   | 3   | 3   | 2   | ELK orthogonal spaghetti; 11 brown dashed "outside-root" nodes dominate; rendered only on retry (first run skipped at the 30 s budget under load).                                         | `partA/review-render-imports-dark-hle98404f9-graph-20046d0d0e8a.png` |
| call-graph    | forward from `renderGraph`, depth 2     | 4   | 4   | 4   | 4   | 3   | 4   | 4   | One call, readable, grouped by file and class.                                                                                                                                             | `partA/review-calls-rendergraph-graph-f882eb068270.png`              |
| call-graph    | reverse to `writeOutFile`, depth 2      | 4   | 3   | 4   | 4   | 3   | 4   | 4   | Clear; edges merge into parallel bundles with long detours.                                                                                                                                | `code-calls-reverse-graph-c49320cd4dac.png`                          |
| class-diagram | `src`, 319 types                        | 1   | 1   | 1   | 2   | 3   | 3   | 1   | 2400 x 152 strip.                                                                                                                                                                          | `partA/review-src-types-graph-5427c101bedb.png`                      |
| class-diagram | `src/render`, inheritance only          | 1   | 3   | 4   | 2   | 3   | 4   | 1   | 39 name boxes, 1 edge, no members.                                                                                                                                                         | `partA/review-render-types-graph-0bbc69ba08d7.png`                   |
| class-diagram | `src/parse`, groupBy file, mermaid      | 3   | 3   | 4   | 3   | 3   | 4   | 2   | Structure visible; no members, no UML arrowheads (extends and association look the same).                                                                                                  | `code-types-parse-file-graph-bb3803994824.png`                       |
| class-diagram | petclinic (showcase)                    | 3   | 3   | 4   | 3   | 3   | 4   | 2   | Same: names only, small filled arrowheads, wasted space below.                                                                                                                             | `showcase/petclinic-classes-graph-af18ffafb90b.png`                  |

### architecture (hand-written by the model)

| kind                               | input                         | C   | S   | L   | H   | T   | K   | D   | comment                                                                                                                                                                                                 | PNG                                                     |
| ---------------------------------- | ----------------------------- | --- | --- | --- | --- | --- | --- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| component-diagram (`render_graph`) | 15 nodes, 4 groups, LR        | 2   | 3   | 2   | 2   | 3   | 4   | 2   | 2179 x 318; at preview size labels are 4 px; all boxes the same grey.                                                                                                                                   | `partA/review-arch-overview-graph-3dc976feb576.png`     |
| layer-stack                        | 7 rows, side panel, loop-back | 5   | 5   | 4   | 4   | 4   | 4   | 4   | Best hand-written kind; automatic fan-out arrows state links the author did not give; side panel is 70% empty.                                                                                          | `partA/review-arch-layers-layer-stack-fdc7de80607e.png` |
| microservice-map (`render_graph`)  | 18 nodes, 5 groups, 23 edges  | 3   | 2   | 3   | 2   | 3   | 4   | 2   | Group placement fine; edge labels float far from their edges ("OrderPlaced" next to the wrong line); routes wrap around the whole canvas; databases, buses and external systems all look like services. | `arch-microservices-18-graph-cec641c55a02.png`          |
| c4-container (`export_mermaid`)    | 4 elements                    | n/a |     |     |     |     |     |     | Text only (`arch-c4-mermaid-fa33ea9fb8f1.mmd`); no picture to score.                                                                                                                                    |                                                         |

### behavior

| kind                                 | input                                              | C   | S   | L   | H   | T   | K   | D   | comment                                                                                                                                              | PNG                                                |
| ------------------------------------ | -------------------------------------------------- | --- | --- | --- | --- | --- | --- | --- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| sequence                             | login with MFA, 5 x 13                             | 5   | 5   | 4   | 4   | 4   | 4   | 4   | As good as Mermaid's default; no alt/opt/loop frames or activation bars.                                                                             | `partA/review-login-seq-sequence-de4b0e44e740.png` |
| sequence                             | 10 participants x 23 messages, 2 notes, long texts | 4   | 4   | 3   | 3   | 3   | 4   | 3   | Wraps well; lifelines run through message text (no text halo).                                                                                       | `beh-sequence-10x23-sequence-4a6561c0b9cb.png`     |
| state-machine (`render_graph`, dark) | 9 states, 12 transitions                           | 4   | 3   | 3   | 2   | 3   | 3   | 3   | Start/end are boxes, not dots; muddy brown state fill on navy; "submit" and "edit" labels collide.                                                   | `partA/review-order-states-graph-81f0d70dc2e3.png` |
| flowchart (`render_graph`)           | 10 nodes, 3 decisions                              | 4   | 4   | 4   | 3   | 3   | 4   | 3   | Clean splines; decisions are blue boxes, not diamonds. The Mermaid export of the same graph has diamonds (`beh-flowchart-mermaid-e96bb5ed71d8.mmd`). | `beh-flowchart-decisions-graph-be93a5e33664.png`   |

**Comparison with current tools.** Charts: on par with a default Vega-Lite or seaborn chart, behind modern dashboard charts (Observable Plot, Tremor, Datawrapper) which use no bar outlines, solid hairline grids, value labels and a bolder title hierarchy. Graphs: Graphviz-default feel with pastel fills; behind Excalidraw (hand-drawn warmth, larger type), Eraser (icons, colour per node type, soft shadows, thick rounded edges) and draw.io (shape vocabulary: cylinders, queues, actors, clouds). Sequence: equal to Mermaid. Layer-stack: closest to the Eraser/whitepaper look and the strongest visual in Stage 1.

## Part C: usage and efficiency

**Tool definitions:** `npm run tools:cost`: 18 tools, 35,137 characters, about **8,788 tokens**; 173 parameters. Largest: `transform_graph` 1,073, `query_graph` 976, `analyze_calls` 757, `analyze_types` 746. In Claude Code these are deferred, so the model pays only when it loads them; loading the 11 tools used in Stage 1 cost about 2,200 tokens in this session.

**Per request (Part A):**

| request             | calls | failed | input chars | result text chars | previews        | wall time (server)    |
| ------------------- | ----- | ------ | ----------- | ----------------- | --------------- | --------------------- |
| module dependencies | 3     | 0      | 0.3 K       | 4.9 K             | 2 (one useless) | 6.4 s + 5.4 s + 0.2 s |
| call graph          | 1     | 0      | 0.1 K       | 2.0 K             | 1               | 9.1 s                 |
| class diagram       | 2     | 0      | 0.1 K       | 3.6 K             | 2 (one useless) | 9.9 s + 4.9 s         |
| sequence            | 1     | 0      | 2.0 K       | 0.9 K             | 1               | 3.4 s                 |
| bar chart           | 3     | 1      | 1.2 K       | 3.6 K             | 1               | 3.2 s                 |
| architecture        | 3     | 0      | 4.9 K       | 4.1 K             | 2               | 5.9 s + 1.1 s         |

Wall times are inflated: the machine had a load average of 17 to 158 during the review (`uptime`). The 20 extra Stage 1 cases (`work/review/stage1/results-stage1.json`) took 2 to 31 s each; analyzers over `src` took 15 to 31 s because every call re-parses all 188 files (the loader caches grammars, not parses).

**Usage records** (`npm run usage:report`, all daily records in the output dir): 52 diagrams, 6 failed calls, all `INVALID_INPUT` (caller input), all recovered within 10 minutes. `render_diagram` has the highest failure rate (20%). Repeated mistakes are all chart spec shapes: `spec.data` (2x), `spec.categories`, `spec.series`, `spec.slices`, `spec.horizontal`. Models guess a generic `data` field for charts.

**Previews.** Needed for every hand-written picture (the model has no other way to see layout problems), and cheap (about 300 to 700 image tokens at 800 px). They were actively misleading for wide graphs: an 800 x 52 preview tells the model nothing, yet the result says `rendered`.

**Result size.** Within the rule: 0.6 to 2.7 K characters of JSON, no SVG inline. Waste inside the results: `diagram_catalog {type}` returns the example twice (inside `markdown` and again as `example`), about 30% of its 2.3 K; analyzer results carry a full `files.skipped` object with 11 zero counters and a `notEdges` and `resolution` block that are almost always zero.

## Top 10 style improvements (by visible impact per effort)

1. **Draw class members.** Use record-shaped nodes (name, then fields, then methods, capped by `memberLimit`), the data is already in the IR attrs and in the Mermaid export. Turns class diagrams from 1-2 to 4.
2. **UML and flowchart arrowheads and shapes by `kind`**: hollow triangle for `extends`, open arrow for association, diamond for `decision`, filled dot for `start`/end, cylinder for `datastore`, parallelogram/queue for buses. `render_graph` already reads `kind` for the fill; let it pick the shape too.
3. **Bigger arrowheads and 1.5 px edges.** Arrowheads are 4 to 5 px today and disappear at preview size and in slides.
4. **Edge label halos and placement.** White (or background) halo behind labels in sequence and ELK graphs; keep ELK edge labels on their edge (the microservice map's labels drift to the wrong line).
5. **Charts: drop bar outlines, use solid hairline grids, label bars directly** (value labels for 2 to 3 series as well, stack totals). Instant "modern dashboard" look.
6. **Horizontal bar** (or automatic switch when labels would be thinned). The 24-category chart is unusable today and the skill already promises it.
7. **Default `rankdir` by shape**: switch to TB (or wrap) when an LR graph's aspect ratio exceeds 4:1; the overview strip (2179 x 318) is unreadable at any preview size.
8. **Type and hierarchy**: one bundled sans with a 600 weight for titles and group labels (group labels are 11 px grey today, weaker than node labels).
9. **Sunburst**: fill the canvas (it uses about 60%), stronger hues per top-level folder, label the second ring.
10. **Dark theme fills**: replace the brown/orange state fill and the brown "unresolved" nodes with desaturated fills from the same hue family as the light theme.

## Top 10 efficiency improvements

1. **Readability guard in analyzer renders**: auto-collapse (or refuse with advice) above a readable size, about 60 nodes, not the engine cap of 1,000 (`src/graph/render.ts:106`, `RENDER_LIMITS` in `src/render/index.ts:65`). Saves one wasted call per first-time code picture (requests 1 and 3).
2. **Report unreadable output**: add `aspect` or a `readable: false` flag when the PNG is wider than about 4:1 or text would be under 6 px at preview width, so the model narrows instead of reporting success.
3. **Fix the skill's horizontal-bar advice** (`plugin/skills/diagrams/SKILL.md`, Charts rule) or implement it: today it causes a guaranteed `INVALID_INPUT`.
4. **List allowed keys in `Unrecognized key` errors** for `render_diagram` (data-structure errors already do this): removes the catalog round trip after a wrong key. The `expected` field currently repeats the message instead of stating what is expected.
5. **Accept `data` as a chart alias or name it in the error** (`spec.data` is the most repeated mistake in the usage records).
6. **Align `/diagram` with the skill** (`plugin/commands/diagram.md`): render directly, no list + guide + validate before every drawing (saves up to 3 calls).
7. **Catalog result: send the example once** (drop either the fenced JSON in `markdown` or the `example` field).
8. **Cache parses across calls** (keyed by path, size and mtime, bounded): requests 1 to 3 parsed `src` four times; analyzers took 5 to 31 s each.
9. **Trim zero counters in analyzer results** (`files.skipped`, `notEdges`, `resolution`, `droppedForCaps`): print non-zero entries only.
10. **Move render options out of the analyzers** (as `docs/plans/tool-surface.md` already proposes): the repeated `engine/format/theme/rankdir/preview/renderExternals` block is most of the 8,788 tokens; with guard 1 in place, analyze-then-`render_graph {graphFile}` costs one extra call only when a picture is wanted.

## What the MCP does well (do not touch)

- **Import resolution and honest reporting**: 767 imports, 0 unresolved on this repo; every cut and unresolved item has a reason code; `cycles.countIgnoringTypeOnly` is exactly the number a reviewer wants.
- **`analyze_calls` with `mode` and `entry`**: one call, readable picture, reason codes for what name-based resolution misses.
- **`graphFile` chaining** (analyze, transform, query, render without resending the graph) and small results: never inline SVG, preview capped at 800 px.
- **Strict specs with path-level errors**: the one failure named the exact path; retries recovered every time in the usage records.
- **Chart palette and accessibility**: Okabe-Ito colours plus marker shapes and dash patterns; pie/donut legend tables with values and percentages; `otherBelow`.
- **`layer-stack`**: fixed grid, perfect alignment, the most slide-ready picture in Stage 1.
- **Determinism and offline rendering** (WASM Graphviz, ELK, resvg): no browser needed for PNGs.

## Other defects found (Stage 1)

- `analyze_types` and `analyze_calls` report one syntax error in this repo's own `src/parse/types.ts` (`parseErrors.files`), so that file's symbols are missing from both graphs. Not verified which construct breaks the parser.
- Mermaid `classDiagram` export: namespaces are named `g0`..`g4` instead of the folder or file, and the union `string | null` (`src/parse/extract.ts:48`) becomes `+string null spec`, which reads as two words.
- Collapsed import graphs give two different folders the same label (`render` for `src/render` and `src/fs/render`).
- Cycle highlighting includes type-only cycles by default; on this repo every highlighted cycle is type-only.
- Under load, `analyze_imports {path: src/render, render: true}` returned `render.status: "skipped"` once (31 s, over the 30 s default budget) and rendered on retry (28 s): the result is time-dependent near the budget.
- `npm run trace` writes into `docs/site/_trace/` (git-ignored, so harmless, but a docs folder is a surprising place for it).
- Folder names with milestone codes (`m5`, `m7a`) appear in user-facing pictures (treemap, import graphs, class groups).

## Could not verify (Stage 1)

- How a real model picks tools from a cold start: this review used my own choices with the skill read in advance; `npm run evals` cannot run inside a session.
- Real wall times: the machine load average was 17 to 158 throughout.
- Mermaid output rendering: `.mmd` files were checked by reading only; the server's validator is structural, not Mermaid itself, and nothing here renders Mermaid offline.
- `analyze_calls` in mode `all` with `render: true` on a folder: my case pointed at a folder that does not exist (`src/charts`, `NOT_FOUND`, my mistake) and was not rerun.
- C4 shapes: only the Mermaid text was produced; no picture to judge.
- The parse error in `src/parse/types.ts`: cause not investigated.

## Self-measurement

### Stage 1

Session `cc43cc5e-5617-451d-bcae-44718e463c09`. `npm run trace -- --session cc43cc5e-5617-451d-bcae-44718e463c09`, run before the report was written: **62 calls, 156,281 tokens** (input + cache write + output, as the trace counts them), 467 s of tool time. By tool: Bash 16 calls / 69,241 tokens, Read 23 / 20,403 (22 of them images), diagram-mcp tools 15 / 36,154, plan updates 4 / 24,852. The final number for the stage, including the checks and the report writing after that trace, is in the next line.

Rerun after the report was written: **75 calls, 196,912 tokens** for the whole of Stage 1 (the trace counts input + cache write + output per call; cache reads of the repeated context are not in this number).

**Images viewed:** 22 PNG files opened with Read, plus 11 tool previews (from the diagram-mcp tool results) = 33 images.

**Honest estimate:** about 200 to 230 K tokens of context processed in total for Stage 1, most of it cache reads of a growing context. Output (what I wrote) is about 25 to 30 K tokens, of which this report is about 9 K.

**Commands run (Stage 1):**

```
uptime
npm run build
npm run showcase
npm run tools:cost
npm run usage:report
npm run trace -- --session cc43cc5e-5617-451d-bcae-44718e463c09
node <scratchpad>/mkcases.mjs stage1.json            # writes 20 Stage 1 cases (specs in the script)
node <scratchpad>/review-driver.mjs "$PWD" "$PWD/work/review/stage1" stage1.json   # stdio client, same as the showcase
cp diagram-out/2026-11-08/review-*.png work/review/stage1/partA/
grep / sed / ls / head on src/config.ts, src/graph/render.ts, src/render/index.ts, src/parse/extract.ts, the .mmd outputs, package.json, plugin files
```

MCP calls through the bound plugin: `analyze_imports` x2, `transform_graph` x1, `query_graph` x1, `analyze_calls` x1, `analyze_types` x2, `render_diagram` x4 (1 failed), `diagram_catalog` x3, `render_graph` x2, `export_mermaid` x1.
