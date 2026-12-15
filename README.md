# agentic-diagrams-mcp

A fully local [MCP](https://modelcontextprotocol.io) server and Claude Code plugin that draws diagrams. It reads code inside a sandbox and draws what it finds (folder trees, import and call graphs, class and ER names, infrastructure, git history), and draws charts, data structures, algorithm traces and authored diagrams (processes, state machines, sequences, matrices) itself.

The server and plugin ids are still `diagram-mcp` (tool names look like `mcp__diagram-mcp__render_diagram`); only the repository carries the longer name.

## Status

Early but working: 18 tools, about 9,600 automated tests, byte-identical output, no network at runtime. Built in the open as a local-only project; nothing here is published to a package registry.

| Area                                                     | State                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Code-derived pictures (trees, imports, calls)            | Solid. Analyzers are read-only and sandboxed.                                                                                                                                                                                                                                      |
| ER and class pictures from code                          | Good. Rows per member, crow-foot ends, domain colours, dashed cross-database links still to come.                                                                                                                                                                                  |
| Charts, data structures, algorithm traces                | Solid, drawn by the server.                                                                                                                                                                                                                                                        |
| Authored diagrams (process, lifecycle, matrix, sequence) | Good and improving: side panels, wrapped bands, spine and jump stubs for dense state machines, live checks. In our own side-by-side tests against hand-drawn Excalidraw pictures the server scored about 3.75 of 5 against 4.5, and the remaining gap is what the roadmap targets. |

## What it can create

98 diagram types are listed in `docs/knowledge/diagram-catalog.md` (machine-checked): 74 drawn with their own notation, 20 drawn as plain boxes and lines through `render_graph`, 4 exported as Mermaid text only, and 14 planned.

- **From code:** folder tree, treemap, sunburst, import graph, call graph, class diagram, ER diagram and schema dependency, git graph, OpenAPI endpoint tree, Docker Compose, Kubernetes, Helm, Terraform, CI/CD pipelines, BPMN and swimlane.
- **Authored (you or an agent write the spec):** process in lanes, lifecycle (state machine), canvas (free placement), comparison matrix, sequence, layer stack, gantt, timeline, railroad, fishbone, SWOT, two-by-two, Venn, pyramid, cycle.
- **Graph-based (boxes and edges):** architecture, component, deployment, network, microservice, C4 levels, flowchart, decision tree, org chart, mind map, concept map, family tree and more.
- **Charts:** bar, line, area, scatter, pie, donut, heatmap, histogram, boxplot, radar, treemap, sunburst, sankey, chord, waterfall, funnel.
- **Data structures and algorithm traces:** array, linked lists, stack, queue, trees (BST, AVL, red-black, heap, trie, B-tree, segment tree), graphs, union-find, hash table, LRU cache, skip list; BFS/DFS, recursion tree, DP table, sorting frames, call stack.

- **Offline.** The server makes no network calls at runtime; a guard blocks them and tests prove it.
- **Read-only analysis.** Analyzers only read files under allowed roots and write results to one output directory.
- **Repeatable.** The same input gives byte-identical output.
- **No heavy binaries.** Graphviz and PNG rendering run as WebAssembly; layouts use ELK or Graphviz.

Each tool returns the path of the picture, a few statistics and a small PNG preview. The source (`.dot`, `.mmd` or `.json`) is saved next to the picture.

## Tools

| Group             | Tools                                                                                                                                                          |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Draw              | `render_graph`, `render_diagram`, `render_data_structure`, `render_algorithm_trace`, `export_mermaid`                                                          |
| Check and explore | `diagram_catalog`, `validate_diagram`, `query_graph`, `transform_graph`                                                                                        |
| Analyze code      | `analyze_filesystem`, `analyze_imports`, `analyze_calls`, `analyze_types`, `analyze_schema`, `analyze_infra`, `analyze_openapi`, `analyze_bpmn`, `analyze_git` |

`diagram_catalog` lists every diagram kind and gives the syntax of each; the specs are in `docs/knowledge/spec/`.

## Roadmap

Plans live in `docs/plans/`; the order is decided by what makes authored diagrams read like hand-drawn ones.

- **Next:** smaller final states and coloured failure arrows in state machines; dashed cross-database links in ER pictures; shared tooling that makes each step faster. Side panels (notes, legends, key-value, tables and a step chain) now work on lifecycle and graph pictures too.
- **Then:** architecture and audience views, a decision table, folding of large partitions, cleanup of the code base, and a themed "board" look.
- **Planned diagram types** (no renderer yet): package dependency tree, React component tree, microfrontend module map, churn heatmap, request path trace, data lineage, packet layout, requirements traceability, Petri net, RACI, stakeholder map, value chain, storyboard.
- **Open decisions** (owner): a `draw` input on `render_graph` for saved graph files, PNG scale 2 through a named config file, higher column caps, fonts and icons, Excalidraw export.

## Install as a Claude Code plugin (from this checkout)

Needs Node 24 (see `.nvmrc`).

```bash
npm ci --ignore-scripts
npm run build
npm run plugin:pack
```

Then add this folder as a local marketplace and install `diagram-mcp@diagram-mcp-local` (`claude plugin marketplace add <this folder>`), or try it without installing with `claude --plugin-dir plugin`.

The skill only acts when you ask for diagram-mcp by name; the slash commands (`/diagram`, `/diagram-imports`, `/diagram-tree` and others, in `plugin/commands/`) are the quick way in.

## Configuration

An optional `diagram-mcp.config.json` and `DIAGRAM_MCP_*` environment variables (the variables win):

| Setting        | Variable                 | Default                     |
| -------------- | ------------------------ | --------------------------- |
| Output folder  | `DIAGRAM_MCP_OUT_DIR`    | `diagram-out`               |
| Readable roots | `DIAGRAM_MCP_READ_ROOTS` | the working directory       |
| Output layout  | `DIAGRAM_MCP_OUT_LAYOUT` | `daily` (a folder per date) |
| Look           | `DIAGRAM_MCP_STYLE`      | `classic` (or `line`)       |
| Time limit     | `DIAGRAM_MCP_TIMEOUT_MS` | see `src/config.ts`         |
| Config file    | `DIAGRAM_MCP_CONFIG`     | `diagram-mcp.config.json`   |

A config file found in the working directory can only narrow things: it cannot widen the readable roots or the output folder, and it can lower limits (node caps, time limit, down to a floor) but never raise them; a warning is printed when it lowers them. A file named with `DIAGRAM_MCP_CONFIG` is yours and may raise limits.

## Develop

```bash
npm run check        # typecheck, lint, unit tests: run after each change
npm run test:full    # check, build, schema check, format check
npm run gallery      # an HTML page of every diagram the server has written
```

Goldens in `test/golden/` change only through `npm run snapshots:update -- --reason "..."`.

## Where things are

| Path                         | What is there                                                                          |
| ---------------------------- | -------------------------------------------------------------------------------------- |
| `src/`                       | server, tools, analyzers, renderers (analyzers never draw; renderers never parse code) |
| `plugin/`                    | the shipped plugin: skill, slash commands, server launcher                             |
| `docs/STATE.md`              | where the project stands and what is next (read this first)                            |
| `docs/knowledge/`            | tool specs, the Graph IR, the diagram catalog, syntax notes                            |
| `docs/evidence/`             | the evidence pack for a security review                                                |
| `docs/plans/`                | plans, including the cleanup audit                                                     |
| `CLAUDE.md`, `docs/rules.md` | working rules for the coding agent                                                     |
