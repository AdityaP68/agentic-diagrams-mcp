# Readable code graphs (build plan)

Row 8 of `docs/plans/phase6-design-review.md` section 3 (design review 2.9: auto-collapse with counts, type-only against runtime; title and legend for analyzer renders). Contract for tests: `docs/knowledge/spec/readable-code-graphs.md`. Owner decisions O2 (analyzer renders may change through `snapshots:update`; raw `render_graph` unchanged) and O3 (threshold 60, `detail: "full"` opts out) apply and are not reopened. Builds on the draw block (tag `draw-block`).

Goal: a nest-size or fastapi-size repository gives a picture of at most 60 boxes with counts on the lines, a title, a legend and notes, without anyone trimming nodes by hand; type-only imports are visibly different and do not make false cycles.

## 1. Scope

In: `detail` input on `analyze_imports`, `analyze_calls`, `analyze_types`; the readable pass (threshold collapse, by path or by group); count labels; dressing (title, takeaway, notes, type-only style, kind relabel for the legend); cycle highlighting without type-only edges; `render.readable` stats and summary; two collapse fixes (below); new goldens.

Out: `transform_graph` render, `render_graph`, `analyze_schema`/`infra`/`bpmn`/`openapi`/`git` renders (unchanged bytes; schema readability is `fold-partitions`); a configurable threshold; per-call threshold; draw spec changes; name-pattern folding; Mermaid output.

## 2. Decisions taken here (owner may reverse)

- D1 `detail` lives on the three code-analyzer tools only, not in the shared `renderShape` of `src/tools/m4-shared.ts` (which `transform_graph` also uses) and not on the five pipeline tools. Cost: about 40 tokens per tool, about 120 in total (8,835 to about 8,955 of 9,400; measure with `npm run tools:cost`). Adding it to all eight render-capable analyzers would cost about 320 and leave under 250 for later milestones.
- D2 The threshold is a constant (`READABLE_NODES = 60` in `src/graph/readable.ts`), not in `limits` and not a `DIAGRAM_MCP_*` variable. Limits are safety caps with trust rules and floors (`src/config.ts:187-210`); a picture preference does not belong there. Escape hatches per call: `detail: "full"`, `collapseDepth` (imports), `transform_graph`.
- D3 Every collapsed line shows its count, including `"1"`: an unlabelled line in a collapsed picture would read as "unknown", and the count invariant is checkable from the SVG alone.
- D4 Type-only edges are `dotted` (`1 5`), not `dashed` (`10 5`), because dashed is too close to the unresolved `5 3`. The legend tells them apart by relabelling `kind` to `type-only` on the render copy (the legend prints edge kinds; no draw-spec change). The alternative is a draw-spec addition (legend entry labels), a contract change.
- D5 Under `readable`, cycle highlighting ignores type-only edges with no separate flag; `detail: "full"` restores today's highlighting. Saves a parameter; the ignored count is in `render.readable.typeOnly` and a note.

## 3. Readable pass (new `src/graph/readable.ts`, pure, no I/O)

`readableCollapse(g, { by: 'path'|'group', threshold, explicitDepth?, deadline }) -> { graph, info }`:

1. `explicitDepth` given: one `collapse()` at that depth.
2. `g.nodes.length <= threshold`: return `g`, `notCollapsed: 'under-threshold'`.
3. Max depth: path = most folder segments of a collapsible node id (`maxFolderDepth`, moved here from `src/graph/render.ts`); group = longest group chain (same 64-step walk as `collapse`). Cap at 32. Zero: `no-folders` / `no-groups`, return `g`.
4. For d = max .. 1: `collapse(g, { by, depth: d })`; first result with `nodes <= threshold` wins; none: depth 1, `overThreshold`. Check `deadline` before each attempt; past it, throw `TIMEOUT` (the caller turns it into `skipped`; never a different depth from a time slice).
5. `info`: from/to counts, `boxes` (nodes with `attrs.collapsed`), `merged` (sum of `attrs.files` of boxes), `kept`, `internalWeight` (sum of `attrs.internalEdges` plus kept self-loops), `from.weight`.

Cost: at most 32 x O(N + E) with N <= 2,000 and E <= 20,000 (default limits), well under 50 ms; adversarial test: 2,000 nodes 32 folders deep, 20,000 edges.

Collapse fixes in `src/graph/transform.ts` (both also change `transform_graph collapse` output for odd inputs; no golden has such input, verify with the full golden run):

- A self-loop on a kept node is dropped silently today (`s === t`, no folder). Count it: new stat `keptSelfLoops` in the collapse stats and in `info.internalWeight`. Regression test.
- Weight `num(e.attrs.count) || 1` lets a negative or fractional `count` through. Use `Number.isSafeInteger(c) && c > 0 ? c : 1`.

## 4. Dress (new `src/graph/dress.ts`, pure)

`dress(g, facts) -> Graph` where `facts = { tool: 'imports'|'calls'|'types', rootName, info, cycles, typeOnly? }`. Reads only fixed positions: `edge.attrs.count` (collapsed graphs only), `edge.attrs.typeOnly`, `edge.unresolved`, `node.attrs.collapsed`. Never reads labels, ids or other attrs to build text; every text is a fixed template filled with integers and `rootName`.

- Graph `draw`: `title`, `takeaway`, `notes` per the spec templates; no `legend` key (auto).
- `rootName`: cut to 60 code points on a code point boundary with `…` (`Array.from`); cleaning is the draw pipeline's (`cleanLabel` at render). Empty after the frame's cleaning: the draw spec counts a cut; dress itself emits `Imports` without `: ` when `rootName` is empty or only whitespace and control characters (use the same `cleanLabel` to decide).
- Collapsed graph: every edge gets `label: String(weight)` (integer, `String()` never uses locale separators).
- Type-only edges (imports): `draw: { style: 'dotted' }`, `kind: 'type-only'`. Edge `draw` makes the graph draw mode; hash covers it.
- Numbers in text: `String(n)`; no `toLocaleString`.
- The saved IR is written before dressing (`saveGraph` already runs first in `src/imports/analyze.ts:183`, `src/calls/analyze.ts`, `src/types/analyze.ts`); dressing works on a copy.

Analyzers never draw: `dress` is called from the render functions, not from `build.ts` files. Renderers never parse code: `dress` reads IR only.

## 5. Cycles without type-only edges (`src/graph/render.ts`)

`highlightCycles(g, { ignoreTypeOnly })`: `buildView(g, { ignoreTypeOnly })` (filter exists, `src/graph/view.ts:30-36`); an edge with `attrs.typeOnly === true` is never marked when ignoring. When ignoring and at least one type-only edge is drawn, a second pass without the filter gives `cyclesWithTypeOnly` (one extra linear SCC). The highlight name prefix (`-hl<hash>`) logic is unchanged.

## 6. Wiring

- `src/graph/render.ts` `renderGraphWithCycles`: `RenderOptions.detail?: 'readable'|'full'` (absent = `full`, so `transform_graph` is untouched). `full`: today's code path line for line. `readable`: hide externals, `readableCollapse` by path (explicit `collapseDepth` passed through), then the render-cap collapse loop only if the result still does not fit (unchanged), `highlightCycles` ignoring type-only, `dress`, `renderGraph`. `RenderOutcome.readable?` carries `info` and the summary.
- `src/symbols/render.ts` `renderSymbolGraph`: same with `by: 'group'`; `RenderOutcome` shared.
- `src/tools/analyze-imports.ts`, `analyze-calls.ts`, `analyze-types.ts`: `detail: z.enum(['readable','full']).default('readable').describe('readable: past 60 nodes collapse with counts, plus title and legend; full: as drawn before')` (one describe text, shared constant); pass through `src/imports/analyze.ts`, `src/calls/analyze.ts`, `src/types/analyze.ts`, which also pass `rootName`.
- `src/tools/m4-shared.ts` `renderSummary`: add `readable` when present (key absent under `full`, so `full` summaries stay identical).
- `docs/knowledge/spec/analyze_imports.md` (and calls, types pages if present): one line each pointing to the new spec.

## 7. Goldens and existing tests

No existing golden file changes. The two analyzer render goldens are kept as the `full` proof: `test/e2e/m4.e2e.test.ts:92` (`m4.imports.ts-repo.graph.svg`) and `test/e2e/m7b.e2e.test.ts:101` (`m7b.calls.ts.graph.svg`) pass `detail: "full"`; IR goldens (`*.ir.txt`) are untouched by design. New goldens through `npm run snapshots:update -- --reason "readable code graphs: default analyzer renders"`: `test/golden/imports.ts-repo.readable.svg`, `calls.ts-repo.readable.svg`, `imports.nest-shape.readable.svg`, `imports.fastapi-shape.readable.svg`. Types has no render golden; add `types.java-tree.readable.svg` from `test/wide-graphs/fixtures.ts`.

Existing tests that render through the three tools with defaults and assert engine, cycles, highlighted counts or file names must add `detail: "full"` or update the expectation. Find them with `grep -rln "render: true\|render: {" test` plus a full run; list each edit in the commit message. Candidates: `test/e2e/m4.e2e.test.ts`, `test/e2e/m7b.e2e.test.ts`, `test/imports/analyze.test.ts`, `test/harness/analyzer-invariants.test.ts`, `test/e2e/plugin.e2e.test.ts`, `test/wide-graphs/*`, `test/truth/loss-is-unresolved.e2e.test.ts`. The invariants harness must also scan the readable SVG text for the canary (rule: invariants for every new output path).

## 8. Fixtures (synthetic; `~/trial-repos` is owner-only)

`test/helpers/readable-fixtures.ts` writes deterministic trees to a temp dir inside the test read root:

- nest shape: `packages/{common,core,microservices,websockets,testing,platform-express}/<sub>/<sub>/*.ts`, about 250 files, 4 levels, relative imports only, one runtime cycle and one `import type` cycle across packages, no externals (so `from.weight` equals the IR count sum);
- fastapi shape: `fastapi/` with `__init__.py`, subpackages `security/`, `dependencies/`, `openapi/`, `middleware/`, about 120 modules, absolute and relative imports (uses the package-root walk from `python-package-root`);
- small shapes for spec tests 7 to 15 (61-node edge cases, root-only files, self-loops, unresolved imports, calls with and without groups, hostile names, canary).

Generators use fixed lists, no randomness; seeded loops where size is needed.

## 9. Tests first

`test-writer` (Sonnet) writes `test/readable/*.test.ts` from the spec only, in the spec's order (1 to 20), before step 1. Unit tests of `readableCollapse` and `dress` (property: over seeded random path graphs, `merged + kept = from.nodes` and the count invariant hold at every depth) are added by the implementer in step 1.

## 10. Implementer steps (one commit at the end, title `Readable code graphs: ...`, tag `readable-code-graphs`; `npm run check:changed` after each)

1. Readable pass and collapse fixes (~25k): `src/graph/readable.ts`, `transform.ts` fixes, unit and property tests, adversarial timing. Spec tests 7 to 10.
2. Cycles and dress (~25k): `highlightCycles` option, `src/graph/dress.ts`, wiring in both render functions. Spec tests 4, 11, 14 to 17.
3. Tool surface (~15k): `detail` on three tools, summary, `rootName` pass-through, describe text, `tools:cost`. Spec tests 1 to 3, 12, 13, 19, 20.
4. Fixtures and goldens (~20k): nest and fastapi shapes, new goldens, existing-test edits, invariants harness. Spec tests 5, 6, 18; full `npm run check` on a quiet machine.

Helpers: test-writer before step 1; reviewer (Opus) after step 3 on the highest-risk part (section 12).

## 11. Size and budget

M. Estimate 130k tokens (main ~90k, test-writer ~20k, reviewer ~20k), from the draw-block plan (120k) plus the fixture work. Stop and report at 182k.

## 12. Risks (highest first)

- **Default change across three tools (highest; Opus review).** Every analyzer render moves to draw mode: frame, legend, ELK in `auto`, cycle counts without type-only edges. The reviewer checks: `full` is byte-identical (goldens, file names, summary), saved IR untouched, no tool outside the three changes, existing-test edits only add `detail: "full"` or reflect the decided default.
- **Nothing dropped.** The count invariant and `merged + kept` must hold for preserved nodes, self-loops, parallel edges, unresolved edges, `collapseDepth` given, and the render-cap loop running after the readable pass (that second collapse must report its own depth and keep the invariant against D). Every review finding becomes a regression test.
- **Kind relabel (D4)** changes the hash input in draw mode and could surprise a reader of the SVG `class` or legend; it happens only on the render copy. If the owner prefers a draw-spec legend label, that is a contract change in `draw.md`.
- **Engine switch to ELK** for most readable renders (draw mode prefers ELK within 200 nodes, 500 edges): layout differs from today's Graphviz pictures; ELK timing on 60 boxes with many lines is fine, but measure on the nest shape.
- **Collapse fixes** alter `transform_graph collapse` stats (new `keptSelfLoops`) and weights for odd inputs; existing transform tests must stay green.
- **Token budget**: about 120 tokens; if `tools:cost` shows more than 9,100, shorten the describe text before adding fields elsewhere.
- **Hostile root name** in a new text path (title): covered by spec test 16; the frame already cleans and escapes.
