# Overview: what diagram-mcp is

**Who this page is for:** anyone meeting the project for the first time, including people who have not followed its build.

**Last verified at commit:** `abf08cd`

## What it is

diagram-mcp is a program that gives an AI assistant the ability to draw diagrams. It speaks the Model Context Protocol (MCP, a standard way for an assistant such as Claude Code to call tools offered by a separate program). The program runs as a local process and talks over stdio (standard input and output, so there is no web server and no open port). It ships with a Claude Code plugin (a bundle of slash commands, a skill and a launcher that Claude Code loads). See diagram O2.

It focuses on diagrams derived from code: folder trees, import graphs, call graphs, class and database diagrams, and infrastructure files. It also draws diagrams you describe, such as sequence diagrams, charts, and data-structure pictures. In total it registers 18 tools.

Its central idea is the **Graph IR** (intermediate representation: one fixed JSON shape for nodes, edges and groups). Analyzers read code and produce a Graph IR. Renderers turn a Graph IR into pictures. They never talk to each other directly, so either side can change without breaking the other. See diagram O1.

## How a call works

Claude Code sends a tool call to the server. The server hands it to the matching handler, which checks the input against configured limits, renders, and saves files into one output directory. The reply carries file paths, summary numbers and a small preview image, never a large inline drawing. For each render the source (a `.dot`, `.json` or Mermaid file) is saved beside the picture. See diagram O3.

## Built-in guarantees

- **Local only.** The launcher installs a guard before any dependency loads. When it is loaded, the guard makes most attempts to reach a non-loopback network address throw an error. It works at the JavaScript level only, so it cannot stop native add-ons; it is a safety net, and the operating-system sandbox is the hard proof. Graphviz and PNG drawing use WebAssembly (compiled code that runs inside Node.js) and the ELK layout engine is plain JavaScript, so no separate programs are needed.
- **Read-only analysis.** A sandbox limits reading to allowed folders and writing to one output directory.
- **Honest gaps.** Anything an analyzer cannot resolve is kept and marked unresolved instead of being dropped.
- **Settings.** An optional `diagram-mcp.config.json` and `DIAGRAM_MCP_*` environment variables set the folders, output directory and size limits. Most drawing tools cap a graph at 2,000 nodes by default (and the layout engines draw fewer: Graphviz 1,000, ELK 200); `analyze_calls` and `analyze_types` default to 5,000, and `analyze_imports`, `query_graph` and `transform_graph` apply only the hard cap of 50,000 nodes.

## What it is not

- Not a hosted service and not a web app: it has no network access at run time.
- Not a free-form drawing tool: it does not make illustrations, logos, UI mockups, maps, CAD or animation, and its output is static (no pan or zoom).
- Not a live database or profiler tool: databases are read from DDL files only.
- Not an editor of draw.io, Visio or Lucidchart files.
- Not a Chromium-based renderer by default; that path is planned for a later version.

The last four points come from the catalog's not-supported list and the project brief.

## Glossary

- **MCP (Model Context Protocol):** a standard way for an AI assistant to call tools offered by another program.
- **stdio:** "standard input and output", the plain text channel two programs on one computer use to talk, with no network involved.
- **Node.js:** the program that runs the JavaScript and TypeScript code of this project.
- **Graph IR (intermediate representation):** the one shared file format for "boxes and arrows" that every analyzer produces and every drawing step reads.
- **Analyzer / renderer:** an analyzer reads code and describes it as boxes and arrows; a renderer turns such a description into a picture.
- **SVG / PNG:** two picture formats; SVG is sharp at any size, PNG is a plain bitmap.
- **Graphviz, ELK:** two layout engines, programs that decide where boxes and arrows go on the page.
- **Mermaid:** a text notation for diagrams that many websites can draw.
- **WebAssembly (WASM):** compact code that runs inside Node.js, so no separate program has to be installed.
- **Loopback:** the computer talking to itself; it is the one kind of network use the guard allows.
- **Sandbox:** the code that checks every path a user or a repository supplies, so the server reads only allowed folders and writes only to its output folder. Exceptions: the server reads its own shipped files (fonts, WebAssembly, syntax notes), its settings file and its working folder's `.git` files directly, and `analyze_git` writes a small private git folder (a clean settings file, HEAD, the checked list of branches, tags and remote branches; not a copy of the history) in the system's temporary folder and deletes it afterwards.
- **Native add-on:** compiled code that plugs into Node.js and can bypass JavaScript-level checks.
- **Environment variable:** a named setting passed to a program from outside, for example `DIAGRAM_MCP_OUT_DIR`.
- **Zod:** a library that checks that data has the expected shape.
- **Tool / handler:** a tool is one action the assistant can request; its handler is the code that carries it out.

## At a glance

- Language and runtime: TypeScript on Node.js 24 or newer.
- Size at the time of the docs inventory: 188 source files, about 35,600 lines.
- Entry points: `bin/diagram-mcp.mjs` for the server, `plugin/server.mjs` for the plugin launcher.

## Claims

| Claim                                                                        | Source                       | Identifier           |
| ---------------------------------------------------------------------------- | ---------------------------- | -------------------- |
| The process entry connects the server to a stdio transport                   | src/index.ts:16              | StdioServerTransport |
| The server is built by one factory function                                  | src/server.ts:10             | createServer         |
| Handlers are written so they never throw; failures become structured results | src/server.ts:1              | never                |
| All tools are registered by one function                                     | src/tools/index.ts:14        | registerAll          |
| The launcher loads the zero-network guard before the server code             | bin/diagram-mcp.mjs:6        | no-network           |
| The guard raises ENETBLOCKED for non-loopback network attempts               | scripts/no-network.cjs:13    | ENETBLOCKED          |
| The plugin starts the server through a Node launcher file                    | plugin/.mcp.json:5           | server.mjs           |
| The Graph IR is the only contract between analyzers and renderers            | src/ir/schema.ts:1           | contract             |
| Default node limit is 2,000                                                  | src/config.ts:12             | maxNodes             |
| Config loading is one function, with an optional file and env overrides      | src/config.ts:76             | loadConfig           |
| The config file can be named by an environment variable                      | src/config.ts:80             | DIAGRAM_MCP_CONFIG   |
| The config file may set only readRoots, outDir, outLayout, style and limits  | src/config.ts:26             | strictObject         |
| render_graph accepts a batch of at most 12 graphs                            | src/tools/render-graph.ts:9  | MAX_ITEMS            |
| render_graph picks ELK for grouped graphs and Graphviz otherwise             | src/tools/render-graph.ts:61 | ELK                  |
| Writing goes through a sandbox method that refuses links                     | src/sandbox.ts:472           | writeOutFile         |
| PNG drawing uses a WebAssembly build of resvg                                | package.json:72              | @resvg/resvg-wasm    |
| The project requires Node.js 24 or newer                                     | package.json:8               | node                 |
