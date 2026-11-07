# Scope and context

**Who this is for:** a developer who wants to know what diagram-mcp is, what it talks to, and what it is not allowed to touch.
**Last verified at commit:** `abf08cd`

## What the system is

diagram-mcp is a server for the Model Context Protocol (MCP, a standard way for an AI client to call tools). It runs as a local process and talks to its client over standard input and output ("stdio"), not over a network port. Standard output carries the protocol, so the server logs only to standard error (`src/index.ts:1`).

The client (for example Claude Code) asks for a diagram. The server reads source files from folders the user allowed, turns them into a small data structure called the Graph IR (described in `ir.md`), draws that structure to SVG and PNG files, and tells the client where the files are.

![A1: containers](diagrams/A1)

Diagram A1 shows the containers: the client, the launcher, the server core, the analyzers, the Graph IR contract, the renderers and worker threads, and the two places files are touched (the analyzed repository for reading, the output directory for writing). Both file paths go through one gate, the sandbox.

## What is inside the boundary

- One process started by `bin/diagram-mcp.mjs`. At start it loads configuration. If that fails it prints the error to standard error and exits with code 2 (`src/index.ts:10`, `src/index.ts:14`).
- A server named `diagram-mcp` (`src/server.ts:7`) that registers all tools once (`src/server.ts:12`).
- Worker threads, which are separate JavaScript threads started for heavy drawing work. They are part of the same process, not a separate service.

## What is outside the boundary

- The analyzed repository. It is read-only. A "read root" is a folder the configuration allows analyzers to read; nothing outside the read roots can be read (`src/sandbox.ts:3`).
- The output directory. Writing is allowed only there, using plain file names, and only on two paths: `writeOutFile` for result files, and `appendLine` for the two log files `index.jsonl` and `failures.jsonl` (`src/sandbox.ts:4`, `src/sandbox.ts:525`). Both stay inside the output folder and refuse symlinks and hard links. The one exception is `analyze_git`, which writes a small private git folder (a clean config, HEAD, the checked list of branches, tags and remote branches, and the shallow-commit list when there is one; the history itself is read in place) in the system's temporary folder and deletes it afterwards (`src/gitlog/exec.ts:62` to `src/gitlog/exec.ts:80`).
- The network. The project rule is that nothing needs the network at runtime. The repository ships a guard script that, when loaded into Node, makes most non-loopback network attempts throw an error with the code `ENETBLOCKED` (`scripts/no-network.cjs:5`, `scripts/no-network.cjs:13`). Loopback means the machine talking to itself (`localhost`, `127.0.0.1`, `::1`); that stays allowed because stdio tooling needs it (`scripts/no-network.cjs:24`). The guard cannot stop native add-ons, so it is defense in depth, not proof (`scripts/no-network.cjs:6`).

Exactness note on the network claim: the guard is described in its own header as "defense in depth". It patches JavaScript-level calls (sockets, DNS, HTTP, TLS, UDP, `fetch`). By its own comment it cannot stop native add-ons, and the operating-system sandbox is named as the hard proof (`scripts/no-network.cjs:6`, `scripts/no-network.cjs:7`). This page did not audit every dependency for network use.

## Claims

| Claim                                                                | Source                               | Identifier   |
| -------------------------------------------------------------------- | ------------------------------------ | ------------ |
| The entry point is a stdio MCP server                                | `src/index.ts:1`                     | stdio        |
| Configuration is loaded before the server is created                 | `src/index.ts:10`                    | loadConfig   |
| A configuration error ends the process with exit code 2              | `src/index.ts:14`                    | exit         |
| The server name is a constant                                        | `src/server.ts:7`                    | SERVER_NAME  |
| Reads are allowed only inside configured roots                       | `src/sandbox.ts:2`                   | roots        |
| Writes go to one output directory through writeOutFile or appendLine | `src/sandbox.ts:4`                   | writeOutFile |
| The network guard script is described as in-process defense in depth | `scripts/no-network.cjs:2`           | guard        |
| Non-loopback attempts throw ENETBLOCKED                              | `scripts/no-network.cjs:13`          | ENETBLOCKED  |
| Loopback host names are on an allow list                             | `scripts/no-network.cjs:24`          | LOOPBACK     |
| The guard cannot stop native add-ons                                 | `scripts/no-network.cjs:6`           | native       |
| The source tree has 188 files                                        | `docs/site/_inventory/facts.json:27` | src_files    |
