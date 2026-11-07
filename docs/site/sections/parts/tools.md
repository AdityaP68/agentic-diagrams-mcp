# The 18 tools and the diagram kinds

**Who this is for:** anyone who wants to know what the assistant can ask this program to do, and a maintainer looking for where each tool is defined.
**Last verified commit:** `abf08cd`

## What a tool is

A tool is one action the AI assistant can request, like "show me the folder structure of this project" or "draw a bar chart". The program offers 18 of them. Results come back as file paths, summary numbers and a small preview image, never as a huge block of drawing code. Reading tools also save their findings as a Graph IR file (a plain list of items and links) next to the picture, so a later step can reuse it.

## The tools, by purpose

- **Help before drawing:** `diagram_catalog` (syntax notes and examples for every diagram type) and `validate_diagram` (checks your input without drawing).
- **Working with a graph:** `render_graph` (draws a graph), `query_graph` (answers questions such as "are there circular dependencies?"), `transform_graph` (shrinks or focuses a graph) and `export_mermaid` (writes Mermaid text).
- **Reading code:** `analyze_filesystem` (folders and sizes), `analyze_imports` (which file uses which), `analyze_calls` (which function calls which), `analyze_types` (classes and interfaces) and `analyze_git` (history of changes).
- **Reading other files:** `analyze_schema` (database layouts), `analyze_infra` (deployment files such as Docker, Kubernetes, Terraform and automation pipelines), `analyze_bpmn` (business-process files) and `analyze_openapi` (web-service descriptions).
- **Drawing from a description you write:** `render_diagram` (28 picture kinds), `render_data_structure` (lists, trees and similar) and `render_algorithm_trace` (a step-by-step run of a simple algorithm).

## The 28 picture kinds

`render_diagram` draws: sequence, fishbone, swot, venn, comparison-matrix, timeline, railroad, two-by-two, pyramid, layer-stack, cycle, gantt, bar, line, area, scatter, pie, donut, histogram, boxplot, heatmap, radar, waterfall, chart-funnel, chart-treemap, chart-sunburst, sankey and chord. The description you give must be exact: unknown fields are rejected, and an error says where the problem is, what was expected and what arrived. Ask `diagram_catalog` for any kind to get its format and an example.

## Cost per tool

No per-tool chart was made. The repository records only a total: about 8,800 tokens (the unit an AI assistant counts text in) for all 18 tool definitions together. An `npm run tools:cost` command prints per-tool numbers, but they are not saved in a file this page could check.

## Glossary

- **AI assistant:** a program such as Claude that can use tools to do work for you.
- **MCP:** a standard way for an assistant to discover and call tools.
- **Graph IR:** the shared plain format, a list of items and links, that readers write and drawers read.
- **Analyzer:** a tool that reads something and describes it without changing it.
- **Circular dependency:** two or more parts that each need the other, directly or through others.
- **Mermaid:** a text format for diagrams that many websites can draw.
- **Docker, Kubernetes, Terraform:** common ways of describing how software is deployed.
- **BPMN:** a standard notation for business processes.
- **OpenAPI:** a standard way of describing a web service.
- **Token:** a small piece of text; assistants are billed and limited by how many they read.
- **Registry:** a single list of everything available.

## For maintainers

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
