---
name: diagrams
description: Draw diagrams with the local diagram-mcp tools. Use when the user asks to draw, visualize, map, chart or diagram something - import or dependency graphs, call graphs, class diagrams, ER or schema diagrams, folder trees and treemaps, git history, Kubernetes/Docker/Terraform/CI topology, OpenAPI endpoint trees, BPMN, flowcharts, architecture or C4 diagrams, sequence diagrams, data structures (trees, lists, hash tables), algorithm traces, SWOT, timelines, Gantt, mind maps, org charts. Not for plain explanations, code edits or tasks without a picture.
---

# Diagrams (diagram-mcp)

Everything runs locally and offline. Results are files in the output directory plus a small PNG preview: report the file paths, the summary numbers and anything unresolved or truncated; never paste SVG.

## Pick the tool

| The user wants                                              | Call                                                                                    |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| A picture of THEIR code, data or infra                      | an analyzer (below), pointed at a directory inside the read roots                       |
| Something they describe (process, architecture, idea, plan) | write the spec yourself: `diagram_catalog` then `validate_diagram` then the render tool |
| A data structure or algorithm run                           | `render_data_structure` / `render_algorithm_trace`                                      |
| Several graphs at once                                      | `render_graph` with `items` (up to 12)                                                  |
| Not sure what exists                                        | `diagram_catalog` (filter by `category`, `tool`, `status`)                              |

Analyzers: `analyze_filesystem` (folder tree, treemap, sunburst), `analyze_imports` (import graph, cycles), `analyze_calls` (call graph; use `mode: "forward"` or `"reverse"` with an `entry` on big code bases), `analyze_types` (class and interface diagram, `mermaid: true` for Mermaid text), `analyze_schema` (SQL to ER or dependency order), `analyze_infra` (compose, Kubernetes, Helm, Terraform, CI), `analyze_openapi`, `analyze_bpmn`, `analyze_git`. Their output is a Graph IR file you can reduce with `transform_graph` (filter, collapse by folder, focus on a node and its neighbours) and inspect with `query_graph` (cycles, fan-in/out, paths, orphans) before drawing with `render_graph`.

Hand-written diagrams: `render_graph` for node-and-edge diagrams (flowchart, architecture, org chart, network, tree), `render_diagram` for the custom kinds (sequence, fishbone, SWOT, Venn, comparison matrix, timeline, railroad, 2x2, pyramid, cycle, Gantt) and for charts (bar, line, area, scatter, pie, donut, histogram, boxplot, heatmap, radar, waterfall, chart-funnel, chart-treemap, chart-sunburst, sankey, chord), `export_mermaid` when the user wants Mermaid source to paste elsewhere.

## Workflow

1. If the type is unclear, call `diagram_catalog`. Types marked `planned` are not available: say so (charts and a few others are planned for a later version) and offer the closest supported one.
2. For anything you author, call `diagram_catalog` with the type first: it gives the exact input format, limits and a valid example. Then `validate_diagram` with the `validateKind` it names; fix the reported `path` / `expected` and retry (one retry usually suffices) before rendering.
3. For analyzers, start with the narrowest useful `path`. Large repositories: draw a subdirectory, use `externals: false`, or reduce with `transform_graph` first. If the result says `truncated` or `render.status: "skipped"`, tell the user what was cut and offer a narrower view.
4. Report: files written (paths), counts, `unresolved` (with reasons: these are things the analysis could not determine, not errors), and what the picture does not show. Offer next steps (zoom into a subtree, highlight cycles, switch engine or theme).

## Rules

- Paths must be inside the read roots; output goes only to the output directory. Never ask for a path outside them; if a call is denied, say which root is allowed.
- Analyzers are read-only and skip secrets, ignored files and symlinks; they never put file contents in labels. Do not try to work around skipped files.
- Keep user text out of code: put labels in the spec fields, never build file names or paths from them.
- `render_graph` draws every node as a labelled box (groups as clusters): for flowchart decision diamonds, state-machine start/end states or C4 shapes, offer `export_mermaid` too and say which one the user is looking at.
- Do not call a diagram done until the tool result confirms it rendered; if a render is skipped for size, say so instead of describing an image that does not exist.
