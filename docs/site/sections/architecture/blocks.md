# Building blocks

**Who this is for:** a developer about to change or extend the code and who needs a map of the folders.
**Last verified at commit:** `abf08cd`

## The rule that shapes the code

Analyzers read code and produce a Graph IR. Renderers take a Graph IR and draw it. Analyzers never draw and renderers never parse code; the Graph IR is the only thing passed between them (project rule in `CLAUDE.md`). Everything that touches the disk goes through the sandbox (see `concepts.md`).

## Blocks

A "module" below means a folder under `src/`. The source tree has 188 files and about 35,600 lines (from the dependency analysis in the facts file).

| Block              | Folder                                                                                                                | Job                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Process and server | `src/index.ts`, `src/server.ts`                                                                                       | start, load config, connect stdio                                                  |
| Tool registry      | `src/tools`                                                                                                           | one file per tool (or tool group); `registerAll` calls each `register`             |
| Sandbox and config | `src/sandbox.ts`, `src/config.ts`                                                                                     | the only file gate; limits and roots                                               |
| Graph IR           | `src/ir`                                                                                                              | the zod schema, the contract                                                       |
| Graph operations   | `src/graph`                                                                                                           | load and save IR, query, transform (collapse, filter, focus, reduce), render entry |
| Parsing            | `src/parse`, `src/symbols`                                                                                            | Tree-sitter compiled to WebAssembly, symbol tables                                 |
| Analyzers          | `src/imports`, `src/calls`, `src/types`, `src/fs`, `src/schema`, `src/infra`, `src/bpmn`, `src/openapi`, `src/gitlog` | each reads one kind of input                                                       |
| Renderers          | `src/render`, `src/diagrams`, `src/ds`, `src/mermaid`                                                                 | Graphviz and ELK layout, resvg PNG, custom SVG kit, Mermaid export                 |
| Concurrency        | `src/worker-slots.ts`, `src/render/pool.ts`                                                                           | limit and time-box worker threads                                                  |

Two folders have build-stage codes in their names (their paths are in the claim table below); the project plans to rename them.

![A2: import graph of src, collapsed by folder](diagrams/A2)

Diagram A2 is the real import graph of `src`, collapsed to one node per folder. The render marks import cycles. The analysis found 2 cycles over 6 files before collapsing.

![A3: call graph forward from the dispatcher](diagrams/A3)

Diagram A3 could not show the dispatch. The call analyzer found `registerAll` but drew a single node with no edges, because `registerAll` calls each `register` through a loop variable, and the analyzer cannot resolve a call whose receiver is dynamic. The analyzer reported 447 such unresolved call sites in `src/tools` (they are counted, not hidden).

## How the registry works

`registerAll` takes a tool context and loops over a fixed list of `register` functions, calling each one (`src/tools/index.ts:14`, `src/tools/index.ts:27`). Each tool file calls `server.registerTool` with a name, a description and an input schema. For example `render_graph` is registered in `src/tools/render-graph.ts:32` and accepts up to 12 graphs per call (`src/tools/render-graph.ts:9`).

![A4: types in src/graph](diagrams/A4)

Diagram A4 shows the interface types of `src/graph`. The Graph IR types themselves are defined with zod (a validation library) and inferred, and the type analyzer found no class or interface in `src/ir`, so the IR is not drawn as a class diagram here. See `ir.md`.

## Claims

| Claim                                                                 | Source                               | Identifier        |
| --------------------------------------------------------------------- | ------------------------------------ | ----------------- |
| registerAll is the single place tools are registered                  | `src/tools/index.ts:14`              | registerAll       |
| Each registered function is called with the same context              | `src/tools/index.ts:27`              | register          |
| createServer builds the server and registers tools                    | `src/server.ts:10`                   | createServer      |
| render_graph is registered under that name                            | `src/tools/render-graph.ts:31`       | render_graph      |
| A render_graph call is limited to 12 items                            | `src/tools/render-graph.ts:9`        | MAX_ITEMS         |
| The Sandbox class is the file gate                                    | `src/sandbox.ts:131`                 | Sandbox           |
| SlotPool bounds concurrent worker work                                | `src/worker-slots.ts:22`             | SlotPool          |
| The graph validation entry is GraphSchema                             | `src/ir/schema.ts:98`                | GraphSchema       |
| runInWorker runs a render job in a worker                             | `src/render/pool.ts:22`              | runInWorker       |
| The graph render entry strongly-connected-component step finds cycles | `src/graph/render.ts:17`             | stronglyConnected |
| The source tree has 188 files                                         | `docs/site/_inventory/facts.json:27` | src_files         |
