# What is inside the program's source folder

**Who this is for:** anyone, programmer or not, who wants to know what the project's main code folder holds and where each kind of work happens.
**Last verified commit:** `abf08cd`

## The short version

The project is a program that draws diagrams when an AI assistant asks it to. Its code sits in one folder called `src/`. It holds 188 files written in TypeScript (a programming language) and about 35,600 lines of code, spread over about 26 sub-folders plus a few loose files at the top.

The design rule that shapes the folders is simple: the parts that read your code never draw anything, the parts that draw never read your code, and a shared plain description of a graph (the "Graph IR", explained below) is the only thing passed between them.

## Where does each kind of code live?

![Tree of the source folder showing its sub-folders and the loose files at the top.](../../img/P1.png)

Where does each kind of code live? Each box is one folder, or one loose file at the top, of the program's source; read the names to see which folder holds analyzers, drawing code or tool definitions.

In plain words, the folders fall into groups:

- **The front door.** A few loose files start the program, read the settings, and guard which folders the program may look at. One of them, the "sandbox", checks every folder path that a user supplies; the program reads its own shipped files, the settings file and, to note the branch and commit in its daily record, the working folder's `.git` files directly (`src/record.ts:320`).
- **Tools.** One file per tool (or per small group of tools) lists everything the assistant can ask for. A registry gathers them all in one place.
- **The shared description.** One folder defines the Graph IR, the agreed format that analyzers write and drawing code reads.
- **Readers ("analyzers").** These look at a project and describe it: its folders, which file uses which, who calls whom, what types exist, database layouts, deployment files, process diagrams, web-service descriptions and the history of changes. A shared parsing folder understands source code in several languages.
- **A shared workshop for readers.** One folder, whose name is an old build-stage code, finds files, runs work in parallel and reads configuration files safely. The project plans to rename it.
- **Drawers ("renderers").** One draws graphs (using Graphviz, ELK and a PNG converter), one draws chart-like pictures from a short description, one draws data structures and step-by-step algorithm runs, and one writes Mermaid text.
- **Guidance.** One folder holds the help text the assistant can read before it draws, and one holds flags saying which diagram types are available.

Two folders still carry old build-stage codes in their names (`src/m7a` and `src/render/m5`); other folders only have files with such codes. The project has a plan to rename them.

## Which parts are biggest?

![Treemap of the source folder where each box is a folder sized by lines of code.](../../img/P2.png)

Which parts are biggest? Each box is a folder, and its area is its number of lines of code (35,623 lines in all); larger boxes hold more code.

Counts come from the project's own folder-analysis tool; folders are folded into one box each so the picture stays readable.

## Glossary

- **TypeScript:** a programming language that adds checks on top of JavaScript.
- **Source folder:** the folder that holds the code people write, as opposed to generated or test files.
- **Tool (MCP tool):** one action the assistant can ask the program to do, such as "draw this".
- **MCP server:** a program that offers tools to an AI assistant through a standard protocol.
- **stdio:** the program talks to the assistant through its standard input and output, like a text conversation, not over the network.
- **Analyzer:** code that reads a project and describes it without changing anything.
- **Renderer:** code that turns a description into a picture.
- **Graph IR:** a plain list of items and the links between them; the only format shared between analyzers and renderers.
- **Sandbox:** a gatekeeper that only lets the program read folders you have allowed.
- **Tree-sitter:** a tool that understands the structure of source code.
- **WebAssembly (WASM):** a compact format that lets programs written in other languages run inside this one without installing extra software.
- **Worker pool:** a small set of helpers that do jobs side by side.
- **Registry:** a list that gathers every tool in one place.
- **Graphviz, ELK:** two programs that decide where boxes and arrows go in a diagram.
- **Mermaid:** a text format for diagrams that many websites can draw.

## For maintainers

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
