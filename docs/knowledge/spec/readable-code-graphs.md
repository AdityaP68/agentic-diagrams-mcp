# Readable code graphs

Analyzer renders of `analyze_imports`, `analyze_calls` and `analyze_types` are drawn readable by default: big graphs are collapsed to at most 60 boxes, merged lines show their counts, type-only imports get their own line style and are left out of cycle highlighting, and the picture gets a title, a legend and notes through the draw block (`docs/knowledge/spec/draw.md`). Plan: `docs/plans/readable-code-graphs.md`.

## Input

- New field `detail` on `analyze_imports`, `analyze_calls`, `analyze_types`: `"readable"` (default) or `"full"`. Any other value is `INVALID_INPUT` at path `detail`. It matters only when the call renders.
- `detail: "full"`: the SVG, PNG, file names and `render` summary are byte-identical to the output before this feature (no `render.readable` key).
- No other tool changes. `render_graph`, `transform_graph` (its `render` option included), `analyze_schema`, `analyze_infra`, `analyze_bpmn`, `analyze_openapi`, `analyze_git` give the same bytes as before, with one exception in `transform_graph collapse`, which shares the collapse code: a merged line's `attrs.count` is the sum of the merged edges' weights, where the weight is `attrs.count` when it is a positive safe integer and 1 otherwise (before, a count of 0, a negative, a fraction or a non-number could add that value or NaN); a self-loop on a node that stays as it is (no folder) is no longer dropped without a trace but counted in `stats.keptSelfLoops` (only when above 0); sums stop at `Number.MAX_SAFE_INTEGER`. No golden has such input.
- The saved IR (`graphFile`) is the same bytes for `detail: "readable"` and `"full"`. It never contains `draw`, edge labels added for counts, or collapsed boxes.

## Which graph is drawn

D = the analyzer graph after the existing hide options (`renderExternals`, `renderUnresolved`). N = number of nodes in D.

1. `analyze_imports` with `collapseDepth` given: D is collapsed by folder to that depth (as today); the picture is dressed as below.
2. Otherwise, N <= 60: D is drawn whole (`notCollapsed: "under-threshold"`).
3. Otherwise, collapse: `analyze_imports` by folder path; `analyze_calls` and `analyze_types` by group. Depths are tried from the deepest (the most folder segments in a node id, or the longest group chain; at most 32) down to 1; the first depth whose result has at most 60 nodes AND at most 40 lines (edges) is used. When no depth meets both, the depth with the fewest lines among those within 60 nodes is used (the deepest on a tie); when none is within 60 nodes, depth 1 is used and `overThreshold: true` is set.
4. Over 60 nodes and nothing to collapse by (no node id has a folder, or no node has a group): D is drawn whole with `notCollapsed: "no-folders"` (imports) or `"no-groups"` (calls, types).
5. The render caps still apply after this (status `skipped` with a reason, as today).

Nodes are never removed to reach the threshold: unresolved nodes, packages and nodes without a folder or group stay as they are ("kept"); every other node is merged into exactly one box.

## Result (`render.readable`, present only with `detail: "readable"` and a render)

```text
{ threshold: 60,
  collapsed?: { by: "path"|"group", depth, from: { nodes, edges, weight }, to: { nodes, edges },
                boxes, merged, kept, internalWeight, overThreshold?: true },
  notCollapsed?: "under-threshold"|"no-folders"|"no-groups",
  typeOnly?: { edges, cyclesWithTypeOnly },
  summary: string }
```

- Exactly one of `collapsed`, `notCollapsed`. When `collapsed`: `render.collapsedToDepth` equals `depth`; `render.shown` equals `to`.
- `merged + kept = from.nodes`; `boxes + kept = to.nodes`; `from` describes D.
- Weight of an edge: its `attrs.count` when that is a positive safe integer, else 1. `from.weight` is the sum over D's edges.
- **Count invariant**: the sum of all count labels in the SVG plus `internalWeight` equals `from.weight`. An edge whose two ends land in the same box, or a self-loop on a kept node, adds its weight to `internalWeight`.
- `typeOnly` present when D has at least one edge with `attrs.typeOnly: true` and the call highlights cycles: `edges` = drawn edges marked type-only, `cyclesWithTypeOnly` = cycles found when they are included. `render.cycles` and `render.highlighted` count cycles without type-only edges.
- `summary`, fixed form: `collapsed from F to T nodes (by path, depth D)` or `not collapsed: <code>`; then, when `typeOnly` is present, `; cycle highlighting ignored E type-only edges (C cycles with them)`. Only numbers and fixed words.

## The picture (`detail: "readable"`)

- Collapsed boxes: boxes that share a label are labelled with the tail of their folder path (as many segments as it takes to tell them apart, at least 2); every box carries the subtitle `N files` (`1 file`). Counts and path segments only.
- Edge labels: each line of a collapsed picture carries its weight as decimal digits, no separators or spaces (`"1"`, `"12"`, `"1200"`); a weight of 1 is drawn as `"1"`. An uncollapsed picture gets no new edge labels.
- Title (`g.frame-title`), the fixed facts first so that a cut (title: 2 lines, draw spec) only ever takes the end of the root name: `Imports: <root>`, `Calls: <root>` or `Types: <root>`; when collapsed `Imports (depth D): <root>` (and so for calls, types). `<root>` is the analyzed folder name, cleaned like labels and cut to 60 code points with `…`; empty after cleaning, the title is the word alone (`Imports`, or `Imports (depth D)` when collapsed).
- Takeaway (`g.frame-takeaway`): always present. Under the threshold: `N nodes, M lines.` (`, K unresolved` before the full stop when K > 0), integers only. When collapsed or `no-folders`/`no-groups`:
  - collapsed: `F nodes shown as T: M merged into B boxes; numbers on lines count U.` with U = `import statements`, `call sites`, `relations`; with `overThreshold` the sentence `Over 60 boxes: use collapseDepth or transform_graph focus.` (imports) or `Over 60 boxes.` (calls, types) comes FIRST, followed by a space and the sentence above. In a narrow picture the frame (3 lines, draw spec) may cut the end of the takeaway with an ellipsis; the advice is never the part that goes.
  - `N nodes, not collapsed: no folders.` / `... no groups.`
- Type-only edges (`attrs.typeOnly: true`, imports only) have class `draw_style_dotted` and dash `1 5` (ELK) or `1,5` (Graphviz). An unresolved type-only edge keeps the unresolved dash and colour. A type-only edge is never highlighted.
- Legend (`g.frame-legend`, rules of the draw spec): when both type-only and other resolved edges are drawn, entries `style:solid` (label `import`) and `style:dotted` (label `type-only`). `unresolved`, `emphasis:highlight` and `kind:*` entries follow the draw spec.
- Notes (`g.frame-notes`), in this order, each only when its condition holds: `Highlighted: K cycles.` (K = `render.cycles` > 0); `Dotted lines are type-only imports, left out of cycle highlighting (C cycles with them).` (`typeOnly` present and `typeOnly.edges` > 0: with no dotted line drawn, for example when every type-only import shares a folder pair with a runtime import, there is nothing to explain).
- No text from file contents appears anywhere: titles, takeaways, notes and count labels contain only fixed words, numbers and the root folder name; box labels are folder, file or group names cleaned by the label pipeline.
- Engine: draw-mode rules apply (`engine: "auto"` picks ELK within its caps).

## Determinism and bounds

- Same input, same bytes (SVG, PNG, file names, `render.readable`) on every run.
- At most 32 collapse attempts per render; the readable pass runs inside the call's time budget; running out gives `status: "skipped"` with a `TIMEOUT` reason, never a different depth.

## Test list (black box, in this order)

1. `detail: "x"` is `INVALID_INPUT` at `detail`, on each of the three tools.
2. `detail: "full"` reproduces the existing goldens `m4.imports.ts-repo.graph.svg` and `m7b.calls.ts.graph.svg` byte for byte, same file names, no `render.readable`.
3. Saved IR bytes equal for `readable` and `full`; the IR has no `draw`.
4. Small graph (<= 60 nodes): `notCollapsed: "under-threshold"`, title present, no count labels, `render.shown` equals D.
5. Nest-shaped synthetic TypeScript tree (about 250 files, 4 folder levels, no external imports): `collapsed.by: "path"`, `to.nodes <= 60`, every edge label matches `^[0-9]+$`, count invariant holds with `from.weight` = sum of IR edge `attrs.count`, `merged + kept = from.nodes`, title is `Imports (depth D): <root>` where D = `collapsed.depth`.
6. Fastapi-shaped synthetic Python package (about 120 modules, nested packages with `__init__.py`): same checks as 5.
7. Depth choice: a tree where depth 3 gives 61 nodes and depth 2 gives 40 picks 2; a tree that is still over 60 at depth 1 gives depth 1 and `overThreshold: true` plus the over-60 sentence in the takeaway.
8. 61 files in one folder with no subfolders: collapsed at depth 1 into one box; 61 files at the root (no folders): `notCollapsed: "no-folders"`, all 61 boxes drawn.
9. Unresolved nodes and kept nodes are never merged: a fixture with 70 files and 3 unresolved imports keeps 3 unresolved boxes.
10. Self-loop and same-box edges count in `internalWeight` (invariant still holds).
11. `collapseDepth: 1` with `readable`: that depth used, counts drawn, title has `(depth 1)`.
12. Calls: a synthetic project with more than 60 functions in files: `collapsed.by: "group"`, invariant holds; a calls graph over 60 nodes without groups: `notCollapsed: "no-groups"`.
13. Types: same as 12 with `groupBy: "folder"`.
14. Type-only: a fixture with a runtime cycle and a cycle that exists only through `import type`: `render.cycles` = 1, `typeOnly.cyclesWithTypeOnly` = 2, type-only edges carry `draw_style_dotted` and no highlight, legend has `style:dotted` labelled `type-only`, the note is present, `summary` names both numbers.
15. Unresolved type-only edge keeps the unresolved dash.
16. Hostile root folder name (C0, U+202E, `<script>`, 200 code points) and hostile folder names: SVG well-formed, PNG renders, text escaped, title cut with `…`.
17. Canary: a unique string inside a source file never appears in the SVG, the summary or the notes.
18. Same call twice: identical SVG, PNG, file names and `render.readable`.
19. `render_graph`, `transform_graph` with `render: true`, `analyze_schema` with render: output unchanged (existing goldens and file names).
20. Tool-definition budget test stays green (cap 9,400).
