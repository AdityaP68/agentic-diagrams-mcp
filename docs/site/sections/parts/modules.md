# Modules: the src folders

**Who this is for:** a developer who has just opened `src/` and wants to know what lives where.
**Last verified commit:** `abf08cd`

## What is in src/

`src/` holds 188 TypeScript files and about 35,600 lines (counts from `analyze_filesystem` and `analyze_imports`; see `docs/site/_inventory/facts.json`). It has 27 folders plus a handful of loose files at the top.

The loose files are the spine of the server. `index.ts` is the process entry: it reads the config and starts a stdio MCP server. `server.ts` builds the server and hands it to the tool registry. `config.ts` loads settings. `sandbox.ts` is the gate for every user-supplied path; the server reads its own shipped files and the config file directly. Other loose files cover errors, request context, worker slots, tool-call recording and the diagram catalog.

The rule that shapes the folders: analyzers never draw, renderers never parse code, and the Graph IR in `src/ir` is the only contract between them.

- **Tools:** `src/tools` has one file per tool (or per group) plus a registry. Every MCP tool is registered here.
- **Contract:** `src/ir` holds the Graph IR schema.
- **Graph helpers:** `src/graph` loads and saves IR files, runs queries and transforms, and starts a render.
- **Analyzers (read code or config, emit IR):** `fs`, `imports`, `calls`, `types`, `symbols` (shared symbol table), `parse` (Tree-sitter WASM, TypeScript, JavaScript, Python, Java), `schema` (SQL), `infra`, `bpmn`, `openapi`, `gitlog`.
- **Shared analyzer pipeline:** `src/m7a` (file discovery, worker pool, safe YAML). The name carries a milestone code that the project wants to remove (`docs/plans/naming-cleanup.md`).
- **Renderers:** `render` (Graphviz WASM, ELK, resvg PNG), `diagrams` (custom SVG kinds such as charts, sequence, gantt), `ds` (data structures and algorithm traces), `mermaid` (Mermaid export and validator).
- **Guidance:** `authoring` (guides behind `diagram_catalog` and `validate_diagram`) and `catalog-status` (per-area availability flags).

Two other folders hold milestone codes in their names: `src/render/m5` and the files in `src/catalog-status`.

## Diagrams

- P1, folder tree of `src/`, one level deep (32 nodes): `diagram-out/2026-11-04/parts-src-tree-fs-tree-1eea4911f1d1.svg`.
- P2, lines of code per folder as a treemap: `diagram-out/2026-11-04/parts-src-loc-fs-treemap-cf98659b79b9.svg`.

Folders at depth 1 are folded into one box each so the pictures stay readable.

## Claims

| Claim                                                             | Source                    | Identifier            |
| ----------------------------------------------------------------- | ------------------------- | --------------------- |
| The process entry loads the config before starting the server     | src/index.ts:3            | loadConfig            |
| The server factory creates an MCP server named from constants     | src/server.ts:11          | McpServer             |
| One function registers every tool                                 | src/tools/index.ts:14     | registerAll           |
| The Graph IR is the only contract between analyzers and renderers | src/ir/schema.ts:1        | contract              |
| Every user-supplied path goes through the sandbox                 | src/sandbox.ts:1          | Sandbox               |
| The filesystem analyzer backs analyze_filesystem                  | src/fs/analyze.ts:1       | analyze_filesystem    |
| The call-graph analyzer backs analyze_calls                       | src/calls/analyze.ts:1    | analyze_calls         |
| The git analyzer backs analyze_git                                | src/gitlog/analyze.ts:1   | analyze_git           |
| The src/m7a folder is the shared pipeline for several analyzers   | src/m7a/run.ts:1          | pipeline              |
| The render folder orchestrates a graph render                     | src/render/index.ts:1     | Orchestrates          |
| The custom diagram kinds have one registry                        | src/diagrams/index.ts:1   | Registry              |
| The data-structure code serves two tools                          | src/ds/render.ts:1        | render_data_structure |
| The Mermaid exporter validates before emitting                    | src/mermaid/index.ts:1    | validate              |
| Catalog guides back diagram_catalog                               | src/authoring/guides.ts:1 | diagram_catalog       |
