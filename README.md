# agentic-diagrams-mcp

A fully local [MCP](https://modelcontextprotocol.io) server and Claude Code plugin that draws diagrams. It reads code inside a sandbox and draws what it finds (folder trees, import and call graphs, class and ER names, infrastructure, git history), and draws charts, data structures, algorithm traces and authored diagrams (processes, state machines, sequences, matrices) itself.

The server and plugin ids are still `diagram-mcp` (tool names look like `mcp__diagram-mcp__render_diagram`); only the repository carries the longer name.

## Status

Early but working: 18 tools, about 9,600 automated tests, byte-identical output, no network at runtime. Built in the open as a local-only project; nothing here is published to a package registry.

| Area                                                     | State                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Code-derived pictures (trees, imports, calls)            | Solid. Analyzers are read-only and sandboxed.                                                                                                                                                                                                                                      |
| ER and class pictures from code                          | Good. Rows per member, crow-foot ends, domain colours, dashed cross-schema links.                                                                                                                                                                                                  |
| Charts, data structures, algorithm traces                | Solid, drawn by the server.                                                                                                                                                                                                                                                        |
| Authored diagrams (process, lifecycle, matrix, sequence) | Good and improving: side panels, wrapped bands, spine and jump stubs for dense state machines, live checks. In our own side-by-side tests against hand-drawn Excalidraw pictures the server scored about 3.75 of 5 against 4.5, and the remaining gap is what the roadmap targets. |

## Examples

Pictures the server drew (the same files are the regression goldens in `test/golden/`; PNGs here are scaled down).

**A process in lanes**, wrapped into bands, with a checklist and rules beside it. An agent writes the spec; the server lays it out and checks it.

![Dispute process](docs/images/process.dispute-polish.light.png)

**A state machine** with a straight happy path, jump stubs for far targets, and side panels.

![Transfer state machine](docs/images/lifecycle.transfer-panels.light.png)

**A comparison matrix** (who may do what) with a pairs panel and an approval chain.

![Access matrix](docs/images/comparison-matrix.access-rules-flow.light.png)

**An ER diagram from code**, read from SQL by `analyze_schema` and dressed by `render_graph`.

![Ledger ER](docs/images/schema.ledger.dressed-panels.png)

| Import graph from code                               | Sequence diagram                               | Chart                                               | Data structure                    |
| ---------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------- | --------------------------------- |
| ![Imports](docs/images/imports.ts-repo.readable.png) | ![Sequence](docs/images/m6.sequence.light.png) | ![Bar chart](docs/images/m11.bar-grouped.light.png) | ![BST](docs/images/m5.ds.bst.png) |

## What it can create

98 diagram types are listed in `docs/knowledge/diagram-catalog.md` (machine-checked): 74 drawn with their own notation, 20 drawn as plain boxes and lines through `render_graph`, 4 exported as Mermaid text only, and 14 planned.

- **From code:** folder tree, treemap, sunburst, import graph, call graph, class diagram, ER diagram and schema dependency, git graph, OpenAPI endpoint tree, Docker Compose, Kubernetes, Helm, Terraform, CI/CD pipelines, BPMN and swimlane.
- **Authored (you or an agent write the spec):** process in lanes, lifecycle (state machine), canvas (free placement), comparison matrix, sequence, layer stack, gantt, timeline, railroad, fishbone, SWOT, two-by-two, Venn, pyramid, cycle.
- **Graph-based (boxes and edges):** architecture, component, deployment, network, microservice, C4 levels, flowchart, decision tree, org chart, mind map, concept map, family tree and more.
- **Charts:** bar, line, area, scatter, pie, donut, heatmap, histogram, boxplot, radar, treemap, sunburst, sankey, chord, waterfall, funnel.
- **Data structures and algorithm traces:** array, linked lists, stack, queue, trees (BST, AVL, red-black, heap, trie, B-tree, segment tree), graphs, union-find, hash table, LRU cache, skip list; BFS/DFS, recursion tree, DP table, sorting frames, call stack.

Design rules:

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

- **Next:** a fourth side-by-side retest against hand-drawn pictures, then architecture and audience views, a decision table, folding of large partitions and code-base cleanup. Done recently: side panels and a step chain on lifecycle and graph pictures, small final states and coloured failure arrows in state machines (opt-in), dashed cross-schema foreign keys, and shared tooling that makes each step faster.
- **Then:** architecture and audience views, a decision table, folding of large partitions, cleanup of the code base, and a themed "board" look.
- **Planned diagram types** (no renderer yet): package dependency tree, React component tree, microfrontend module map, churn heatmap, request path trace, data lineage, packet layout, requirements traceability, Petri net, RACI, stakeholder map, value chain, storyboard.
- **Open decisions** (owner): a `draw` input on `render_graph` for saved graph files, PNG scale 2 through a named config file, higher column caps, fonts and icons, Excalidraw export.

## Quick start (clone and run)

You need Node 24 or newer (`.nvmrc` says 24; with nvm run `nvm install && nvm use`) and git. Run everything from the repository root; if your path contains spaces, quote it. The server itself never touches the network; the one-time `npm ci` needs the npm registry.

```bash
git clone https://github.com/AdityaP68/agentic-diagrams-mcp.git
cd agentic-diagrams-mcp
npm ci --ignore-scripts
npm run build
```

Check the build by starting the server; it prints `[diagram-mcp] ready (stdio)` and waits for an MCP client (stop it with Ctrl-C):

```bash
npm start
```

### Use it from Claude Code (as an MCP server)

```bash
claude mcp add diagram-mcp -- node "$(pwd)/bin/diagram-mcp.mjs"
```

Then ask Claude for a diagram by name, for example: "use diagram-mcp to draw the import graph of this repo" or "use diagram-mcp to draw this checkout process as a swimlane diagram". The checked-in `.mcp.json` does the same when you open Claude Code inside this folder.

### Use it as a Claude Code plugin (skill and slash commands)

```bash
npm run plugin:pack
claude plugin marketplace add "$(pwd)"
claude plugin install diagram-mcp@diagram-mcp-local
```

Or try it for one session without installing: `claude --plugin-dir plugin`. The skill only acts when you ask for diagram-mcp by name; the slash commands (`/diagram`, `/diagram-imports`, `/diagram-tree` and others, in `plugin/commands/`) are the quick way in.

### Use it from any other MCP client

Point the client at a stdio server: command `node`, argument the absolute path of `bin/diagram-mcp.mjs`, working directory wherever the code you want drawn lives.

### Where things go

- Pictures are written under `diagram-out/<date>/` in the working directory (change it with `DIAGRAM_MCP_OUT_DIR`); each tool result gives the path.
- The server only reads files under its readable roots, by default the working directory. To analyze a repository elsewhere, set `DIAGRAM_MCP_READ_ROOTS` to that path (see Configuration).

### Troubleshooting

- `npm ci` fails with an engine error: you are on an older Node; `node -v` must be 24 or higher.
- A tool says a path is outside the readable roots: add the folder to `DIAGRAM_MCP_READ_ROOTS`, or start the client from that folder.
- Nothing shows in the client: run `npm start` in a terminal; any startup error is printed there. Rebuild after pulling (`npm run build`).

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
