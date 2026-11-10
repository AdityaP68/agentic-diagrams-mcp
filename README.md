# diagram-mcp

A fully local [MCP](https://modelcontextprotocol.io) server and Claude Code plugin that draws diagrams. It reads code inside a sandbox and draws what it finds (folder trees, import and call graphs, class and ER names, infrastructure, git history), and draws charts, data structures, algorithm traces and grid diagrams itself. It is strongest where the server builds the picture; for architecture, process and class pictures an agent writing Mermaid, D2 or Excalidraw by hand is currently easier to read, and the roadmap is about closing that gap (`docs/reviews/product-verdict.md`).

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
