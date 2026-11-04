# Tools and diagram kinds

**Who this is for:** someone choosing which MCP tool to call, or looking for where a tool is defined.
**Last verified commit:** `abf08cd`

## The 18 tools

The server registers 18 tools. `registerAll` in `src/tools/index.ts` calls ten register functions; several of those files register more than one tool.

- **Guidance:** `diagram_catalog` (syntax notes and examples per kind), `validate_diagram` (check input before drawing).
- **Graph IR:** `render_graph` (draw an IR with Graphviz or ELK), `query_graph` (cycles, fan, paths, layers), `transform_graph` (collapse, filter, focus, reduce), `export_mermaid` (Mermaid source).
- **Code analyzers:** `analyze_filesystem`, `analyze_imports`, `analyze_calls`, `analyze_types`, `analyze_git`.
- **Config and data analyzers:** `analyze_schema` (SQL DDL), `analyze_infra` (compose, Kubernetes, Helm, Terraform, CI), `analyze_bpmn`, `analyze_openapi`.
- **Drawn from a spec:** `render_diagram` (custom SVG kinds), `render_data_structure`, `render_algorithm_trace`.

Results return file paths, stats and a small PNG preview, not inline SVG. Analyzer results are saved as IR JSON beside the render.

## Diagram kinds

`render_diagram` accepts 28 kinds: sequence, fishbone, swot, venn, comparison-matrix, timeline, railroad, two-by-two, pyramid, layer-stack, cycle, gantt, bar, line, area, scatter, pie, donut, histogram, boxplot, heatmap, radar, waterfall, chart-funnel, chart-treemap, chart-sunburst, sankey, chord. Specs are strict: unknown keys are rejected, and errors name the path, what was expected and what arrived. Call `diagram_catalog` with a kind for its spec format.

## Cost per tool (P5 skipped)

Only a total is recorded in the repo files: about 8,800 tokens for all 18 tool definitions (`docs/STATE.md`). `npm run tools:cost` prints per-tool numbers but they are not saved in a file I may read, so there is no per-tool chart.

## Claims

| Claim                                               | Source                                 | Identifier             |
| --------------------------------------------------- | -------------------------------------- | ---------------------- |
| The registry calls all register functions in a loop | src/tools/index.ts:15                  | register               |
| diagram_catalog is registered in its own file       | src/tools/diagram-catalog.ts:13        | registerTool           |
| validate_diagram is registered by name              | src/tools/validate-diagram.ts:10       | validate_diagram       |
| analyze_filesystem is registered by name            | src/tools/analyze-filesystem.ts:10     | analyze_filesystem     |
| analyze_calls is registered by name                 | src/tools/analyze-calls.ts:33          | analyze_calls          |
| analyze_types is registered by name                 | src/tools/analyze-types.ts:10          | analyze_types          |
| render_data_structure is registered by name         | src/tools/render-data-structure.ts:13  | render_data_structure  |
| render_algorithm_trace is registered by name        | src/tools/render-algorithm-trace.ts:13 | render_algorithm_trace |
| export_mermaid is registered by name                | src/tools/m8.ts:15                     | export_mermaid         |
| render_diagram is registered by name                | src/tools/m6.ts:46                     | render_diagram         |
| render_diagram accepts a fixed list of kind ids     | src/tools/m6.ts:51                     | KIND_IDS               |
| analyze_schema shares a pipeline helper             | src/tools/m7a.ts:110                   | analyze_schema         |
| analyze_infra shares a pipeline helper              | src/tools/m7a.ts:129                   | analyze_infra          |
| analyze_bpmn shares a pipeline helper               | src/tools/m7a.ts:147                   | analyze_bpmn           |
| analyze_openapi shares a pipeline helper            | src/tools/m7a.ts:159                   | analyze_openapi        |
| analyze_git is registered directly                  | src/tools/m7a.ts:184                   | analyze_git            |
| Tool definitions cost about 8,800 tokens in total   | docs/STATE.md:4                        | tokens                 |
