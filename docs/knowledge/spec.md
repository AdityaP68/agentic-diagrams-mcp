# Tool contracts (spec)

Source of truth for the test-writer. Extended per milestone from brief §4. All tools are read-only in M1.

## Conventions

- Transport: MCP over stdio (newline-delimited JSON-RPC). stdout is protocol only; logs go to stderr.
- Success: `structuredContent` holds the result object; `content[0].text` is its JSON.
- Failure: `isError: true`, and `structuredContent.error = { code, message, path?, line?, expected?, got?, hint?, issues? }`. `got` is bounded (long strings truncated, containers summarized). No stack traces, file contents or internal paths.
- Error codes: `INVALID_INPUT`, `PATH_DENIED`, `NOT_FOUND`, `LIMIT_EXCEEDED`, `TIMEOUT`, `CANCELLED`, `NOT_IMPLEMENTED`, `INTERNAL`. One deadline covers the heavy part of a call: the wait for a worker slot, layout, PNG and publication (reading and parsing the input are bounded by the size caps, not by this deadline). Render and analysis workers share one pool of 2 slots; a render holds its slot from layout to PNG; at most 4 calls wait and the next one gets `LIMIT_EXCEEDED` with a retry hint; a cancelled request leaves the queue or stops its worker. Not interrupted by cancellation: parse workers of imports, calls and types (they stop at the call's deadline) and the `analyze_git` subprocess.
- Argument-schema violations (wrong `kind`, missing field) are rejected by the MCP layer before the handler runs.

## Configuration

`diagram-mcp.config.json` (optional, in the working directory or `DIAGRAM_MCP_CONFIG`), strict keys: `readRoots: string[]`, `outDir: string`, `limits: {maxNodes, maxEdges, maxFiles, maxFileBytes, timeoutMs}`. Env overrides: `DIAGRAM_MCP_READ_ROOTS` (path-delimiter list), `DIAGRAM_MCP_OUT_DIR`, `DIAGRAM_MCP_TIMEOUT_MS`. Defaults: read root = cwd, out dir `./diagram-out`, maxNodes 2000, maxEdges 20000, timeout 30 s. Startup fails with exit code 2 and a stderr message on bad config.

Output layout (M13, `docs/plans/m13-daily-record.md`): config key `outLayout` (`daily` or `flat`) and env `DIAGRAM_MCP_OUT_LAYOUT`. The default `daily` writes every file of a call into a folder named after the local date inside `outDir` (the day is fixed when the call first writes, so one call never spans two folders) and appends one JSON line per call that wrote files to `index.jsonl` in that folder; `flat` is the v1 layout with no record. The line (at most about 4 KB): `v`, local `time` with offset, `tool`, `ok` (and `error` code), `ms`, `client` (from the MCP handshake), `cwd`, `repo` (`branch`, `commit`, read from `.git` files without running git, strictly validated), `input` (the call's short scalar arguments; never graphs, specs, sources or parameters), `files` (name, kind, bytes, first 12 hex of the SHA-256; at most 20 listed), `stats` (the call's own counters). No labels, no file contents. The record is built by the server, written best effort (a failure never fails the call) and never returned to the agent; no tool definition or result changes. Reading back: a plain `graphFile` name is looked up today, then in the newest 60 day folders, then in the flat directory; `<date>/<name>` is accepted too. A day folder or `index.jsonl` that is a symlink is refused. The server never deletes old day folders.
Folders and the gallery (`docs/plans/diagram-trial.md`): `diagram-out/` (config `outDir`) holds only what the server writes for users: one folder per local day. Everything made while developing (trial repositories and runs, eval results, previews, perf results, test copies, coverage) is in the gitignored `work/`. `npm run gallery -- [--dir <outDir>]` writes `<outDir>/index.html` from the daily records: days newest first (at most 60), per diagram a thumbnail, the tool, time, links to the SVG, PNG and source files, and the failed calls per day. The page has no script and a policy allowing only local images; day and file names are checked against the names the server makes and all text is escaped; it contains no clock, so the same records give the same bytes. The server and the agent do not take part.
Failures and retries (`docs/plans/explicit-use.md`): in the daily layout a failed call appends one line to `failures.jsonl` in the day's folder (at most 1 MB per day): `v`, `time`, `tool`, `error` code, `ms`, up to 5 distinct `issues` (the path with index numbers replaced by `[]` and every key that is not a camelCase schema field name replaced by `*`, everything below `attrs`, `meta` or `params` masked; then a colon and a type word, the names of unrecognized keys (short identifiers), or `invalid`; schema message text is never copied because it can quote ids and labels; at most 80 characters, control, bidi and zero-width text dropped), `fixups`, `client`. Calls the SDK rejects before a handler runs (wrong enum or type) are recorded with code `INVALID_PARAMS` and no issues (the tool name is kept only when it is a registered tool). No inputs, labels or values. A normal record gains `fixups` when the server corrected the input. The one correction: a graph edge with `from` and `to` and neither `source` nor `target` is read as `source` / `target` (fix-up code `edge-from-to`); the IR stays strict and results are unchanged. `npm run usage:report -- [--dir <outDir>] [--days N]` reads both files as untrusted input (every value re-checked, symlinked day folders skipped, sizes capped, cuts reported) and prints calls, failures by cause (server faults, which must be 0; resource limits; caller input), failure rate, retries that recovered (a failure followed by a success of the same tool within 10 minutes), the most repeated mistakes and the failure rate per day with its trend. The loop that makes the server better over time is: record, report, fix the description, schema or skill, release; the server itself never learns or changes at runtime.
Explicit use: the `diagrams` skill's always-loaded description says to use it only when the user asks for diagram-mcp or its rendered output; its body carries the Graph IR edge shape and the spec shapes of sequence, gantt, bar and comparison-matrix so the common case needs no `diagram_catalog` or `validate_diagram` call.

Style (`docs/plans/line-style.md`): config key `style` (`classic` default, `line`) and env `DIAGRAM_MCP_STYLE`. `line` draws every diagram in monochrome line art: black page with white ink or white page with black ink (the tool's `theme` picks the variant), no fills, pill nodes, dotted group containers, 1 px rounded orthogonal edges with open arrowheads, monospaced node and edge labels (graph diagrams), one derived accent color for emphasis (highlights, never kinds), series colors derived in OKLCH at one lightness per page (`scripts/palette.mjs`), every text and line color at least 4.5:1 on its page, node sizes on a 4 px grid. Graph diagrams get the full look through ELK (`engine: auto` prefers ELK when the graph has edges and is within its caps, so the saved source is `.json`, not `.dot`; edgeless graphs still use Graphviz); Graphviz output uses the line colors, unfilled rounded boxes and open arrows but no pills or dots. In the black variant of the red-black tree the black nodes are drawn as white-outlined boxes, so "black" reads inverted. It is a property of the server process, not of a call (`setRenderStyle` is process-wide): no tool parameter, tool definitions and results are unchanged, and the style is part of the file-name hash so a style switch never reuses a stale file. Plugin users: set `DIAGRAM_MCP_STYLE=line` in the environment of the server or `{"style": "line"}` in `diagram-mcp.config.json`.

Trust model: a config file named by `DIAGRAM_MCP_CONFIG`, and the env vars, are trusted. A `diagram-mcp.config.json` merely found in the working directory may come from an untrusted repo, so its `readRoots`/`outDir` must stay inside its own directory (it can narrow, never widen). `outDir` may never be a symlink (any source), and its real path is resolved at load.

## Tools (M1)

### `diagram_catalog`

Input: `{ category?: string, status?: "planned" | "supported" }`. Output: `{ count, types: [{ id, title, category, engines: ("G"|"C"|"V"|"M")[], milestone, status }], notSupported: string[] }`. Honest status: everything is `planned` until a renderer ships.

### `validate_diagram`

Input: `{ kind: "graph", source: <Graph IR> }`. Output on success: `{ valid: true, nodes, edges, groups, unresolved }`. Failure: `INVALID_INPUT` with `path`/`expected`/`got` and up to 50 `issues`, or `LIMIT_EXCEEDED` when counts exceed the configured limits. Does not write files.

### `render_graph`

Input: `{ graph: <Graph IR>, engine?: "auto"|"graphviz"|"elk" (auto), format?: "svg"|"png"|"both" (both), theme?: "light"|"dark", rankdir?: "TB"|"LR"|"BT"|"RL", name?: /^[A-Za-z0-9._-]{1,48}$/, preview?: boolean (true) }`. `auto` picks ELK when the graph has groups and edges, otherwise Graphviz.

Output: `{ engine, files: [{ kind: "svg"|"png"|"source", path, bytes }], stats: { nodes, edges, groups, unresolved, pngWidth?, pngHeight?, durationMs }, preview?: { width, height } }` plus an MCP `image` content block (PNG, at most 800 px wide and 150 KB). The SVG is never returned inline.

Files: written only to `outDir` as `[<name>-]graph-<12 hex>.{svg,png}` plus the source (`.dot` for Graphviz, the ELK input graph as `.json` for ELK). The hash covers the IR, engine, theme, direction and `RENDER_VERSION`; identical input gives byte-identical files across runs and processes. Unresolved nodes and edges are drawn dashed with a distinct color.

Readability rules (both engines, every style; the IR is never changed):

- **Shared group-label prefix**: when the graph has at least 2 groups and every group label starts with the same path prefix ending in `/` (the longest such prefix, compared code unit by code unit) and every label is longer than it, each group box shows its label without the prefix and the prefix is written once as a caption at the top of the drawing. Otherwise labels are drawn as given and there is no caption.
- **Disconnected parts**: a component is a set of nodes joined by edges (direction ignored), where all nodes inside one top-level group (with its subgroups) count as joined. When the graph has at least 2 components and its first layout is more than 3 times as wide as tall or as tall as wide, it is laid out again with the components packed into rows, aiming at about 1.6 wide to 1 tall: components ordered by area (largest first, ties by first node in IR order), single unconnected nodes last in IR order. Every node, edge and group is still drawn; output stays deterministic. A graph whose first layout is within 3:1, or that has one component, is drawn exactly as before. Top-level groups that hold no node are not components (ELK draws them with the first part). Repacking is skipped above 1,500 nodes+edges with Graphviz and 400 with ELK (a second layout near the render caps would exceed the time limit; size decides, not time, so output is the same on every machine). A packed ELK drawing saves its source as `{ "id": "packed", "components": [<ELK graph>, ...] }`, one ELK input graph per component.

Render caps (checked before any work, `LIMIT_EXCEEDED` with a hint): Graphviz 1000 nodes / 2000 edges; ELK 200 nodes / 500 edges (`auto` falls back to Graphviz above the ELK cap). Group nesting is limited to 32 levels; ids must not contain control characters. At most 2 render workers run at once (others queue); one time budget (`limits.timeoutMs`) covers layout and PNG together; nothing is written unless layout and PNG both succeed.

Errors: `INVALID_INPUT` (IR), `LIMIT_EXCEEDED` (node/edge limits, render caps, PNG cap, worker out of memory), `TIMEOUT` (worker terminated at `limits.timeoutMs`), `PATH_DENIED` (output name/dir), `INTERNAL` (engine failure; details on stderr only).

### `analyze_filesystem`

Walks a directory (read-only, inside the configured read roots) and optionally renders it. Output never includes absolute paths other than the written file paths; entries are named relative to the analyzed root.

Input: `{ path?: string ("."), maxDepth?: int 1..64 (10), collapseBelow?: int 1..64, metric?: "size"|"loc"|"count" ("size"), loc?: boolean (false; implied by metric "loc"), respectGitignore?: boolean (true), render?: "tree"|"treemap"|"sunburst"|"none" ("tree"), format?: "svg"|"png"|"both" ("both"), theme?: "light"|"dark", name?: /^[A-Za-z0-9._-]{1,48}$/, preview?: boolean (true) }`.

Walk rules:

- `.gitignore` files are honored at every level with git semantics (negation, anchoring, directory-only patterns, `**`; deeper files override shallower ones; an ignored directory is not entered). `.git` is always skipped. Without `respectGitignore`, `.gitignore` files are not applied (`.git` and secrets are still skipped).
- Secret files and directories (see sandbox contract: `.env*`, `*.pem`, keys, `.ssh`, ...) are omitted and only counted in `skipped.secret`; their names are never reported.
- Symbolic links are not followed; they are counted in `skipped.symlink`. Sockets, FIFOs and devices are counted in `skipped.special`. Names containing control characters or look-alike separators are counted in `skipped.hostileName`.
- Files with a NUL byte in their first 8 KiB are binary: size counts, LOC is 0, counted in `skipped.binary` only for LOC purposes (the file still appears). Files larger than `limits.maxFileBytes` are not read for LOC (counted in `skipped.tooLarge`); they still appear with their size. Unreadable entries are counted in `skipped.unreadable`.
- LOC (when requested) is the number of lines: count of `\n` plus one if the file does not end with a newline; an empty file has 0.
- Language is derived from the file extension (case-insensitive); unknown extensions are `other`.
- Depth convention: the root is depth 0, its children depth 1. A directory at depth `d` is entered when `d <= maxDepth`. Directories deeper than `maxDepth` are not entered: they appear as nodes marked `unexplored`, and `truncated` contains `"maxDepth"`. More than `limits.maxFiles` files, or exceeding the time budget, stops the walk: `truncated` contains `"maxFiles"` / `"timeout"` and the partial result is returned (never an error, never silent).
- `truncated` values: `maxDepth`, `maxFiles`, `maxDirs` (more than `limits.maxFiles` directories), `timeout`, `gitignore` (a `.gitignore` over 256 KiB or 5,000 lines was skipped, so ignoring is incomplete; counted in `skipped.unreadable`) and `renderTimeout` (the render could not finish in the remaining budget; the tree JSON is still written and returned). Directories that were queued but not listed are marked `unexplored` in the tree JSON; a directory whose listing stopped early is marked `partial`. With a render, the walk gets 60% of `limits.timeoutMs` (measured from the start of the call) so a truncated walk can still be drawn.

Hostile names (control, zero-width, bidi override/isolate characters, look-alike separators, percent-encoded separators or dots, backslashes) are omitted and counted in `skipped.hostileName`. Secret detection uses the path below the read root (`.config/gh`, `.ssh`, ...), and `.git` is matched case-insensitively.

Ordering is deterministic: directories first, then files, each sorted by code-unit order of the name.

`collapseBelow: N` folds every directory at depth >= N into a single leaf node named `name (N files)` carrying the summed size, LOC and file count. Metrics `size` (bytes), `loc` and `count` (files) choose the quantity that drives areas and angles.

Output (structured): `{ root: string (basename), counts: { files, dirs, bytes, loc }, skipped: { ignored, secret, symlink, special, binary, tooLarge, unreadable, hostileName }, truncated: string[], languages: [{ language, files, bytes, loc }] (top 10 by metric), largest: [{ path, size, loc }] (top 10 files by metric), render: { kind, files: [{ kind: "svg"|"png"|"source", path, bytes }] , preview?: { width, height } } }`. The tree JSON (`fs-<kind>-<hash>.json`) is always written as the `source` file; SVG/PNG only when `render` is not `none`. `render.preview` (`{ width, height }`) and an MCP `image` block (PNG preview, at most 150 KB) are added when `preview` is true and a render happened; the preview PNG is produced even for `format: "svg"` (no PNG file is written then).

`.gitignore` files are ordinary files and are counted. `counts.files` counts files that were listed (not ignored, secret, symlink or special); `counts.dirs` counts entered directories including the root. `skipped.ignored` counts entries (files and directories, once per ignored directory, not its contents) removed by `.gitignore`.

Errors: `PATH_DENIED` (outside roots, secret path, symlink escape), `NOT_FOUND`, `INVALID_INPUT` (bad options, path is not a directory), `LIMIT_EXCEEDED` (render caps), `TIMEOUT`.

Render caps: at most 4,000 nodes in total (directories, files and `(other N)` entries together; rows for the tree view) are drawn. The largest nodes win and a node is drawn only if its parent is; the unselected children of a drawn directory are merged into one `(other N)` leaf with their summed totals, and `render.merged` reports how many nodes were folded. Text never overflows its tile: labels are truncated with an ellipsis or omitted (the tile keeps a `<title>` tooltip).

## Sandbox contract (library, used by all later tools)

- `resolveReadPath(p)`: only inside configured roots after symlink resolution; denies `..`, encoded/look-alike separators, backslashes, control chars, secret files (`.env*`, `*.pem`, keys, `.ssh`, `.aws`, ...). Outside-root paths never reveal existence (`PATH_DENIED`, not `NOT_FOUND`).
- Missing paths under an escaping symlink are also `PATH_DENIED` (no existence oracle). Hints never echo configured roots.
- `readFile(p)` / `listDir(p)`: the only supported way to read. They re-check secrets per entry (secret entries are omitted from listings), open with `O_NOFOLLOW`, and cap size on the open fd. Analyzers must not walk the filesystem with raw `fs` calls. Residual risk: a concurrent writer swapping a parent directory component between resolution and open.
- `resolveOutPath(name)` / `writeOutFile(name, data)`: plain filename `[A-Za-z0-9._-]`, allowed extensions only, inside `outDir`; refuse a symlinked `outDir`, symlink targets and hard-linked targets (`nlink > 1`).
- Secret policy: `.env*`, `*.env`, `.envrc`, keys/certs/tfstate, `id_*`, rc/credential dotfiles, `.ssh/.aws/.kube/.docker/.azure/.gnupg`, `.config/gh|gcloud`, `.git/config`, shell history, service-account JSON. Case-insensitive.
- Everything is capped (`assertWithin`) and time-boxed (`withTimeout`, `deadline`).

## Zero-egress contract

The launcher `bin/diagram-mcp.mjs` loads `scripts/no-network.cjs` before any dependency. Tests prove: no HTTP/auth/SSE/WebSocket packages or network builtins load on the stdio path; the server works under macOS `sandbox-exec (deny network*)`.

## Manual protocol check (optional, outside the repo)

`npx @modelcontextprotocol/inspector node bin/diagram-mcp.mjs` from a scratch directory. The Inspector is not a repo dependency (large, network-capable); the SDK-client e2e suite covers the same checks. Revisit in M10.

## Tool contracts in separate files (parallel milestones)

- `render_diagram` (M6): see `docs/knowledge/spec/render_diagram.md`; syntax notes per kind in `docs/knowledge/syntax/`.
- `export_mermaid` (M8): see `docs/knowledge/spec/export_mermaid.md`; per-type notes in `docs/knowledge/syntax/mermaid-<type>.md`; pinned Mermaid version and validator limits in `docs/knowledge/engine-notes/m8.md`.
- `render_data_structure` and `render_algorithm_trace` (M5): see `docs/knowledge/spec/render_data_structure.md` and `render_algorithm_trace.md`; syntax notes in `docs/knowledge/syntax/data-structure.md` and `algorithm-trace.md`; engine notes in `docs/knowledge/engine-notes/m5.md`.
- `analyze_imports`, `query_graph`, `transform_graph` (M4): see `docs/knowledge/spec/analyze_imports.md`, `query_graph.md`, `transform_graph.md`; resolution rules, benchmarks and limits in `docs/knowledge/engine-notes/m4.md`. `attrs.highlight` on nodes/edges (e.g. `cycle`) is drawn by `render_graph` and is part of the render content hash.
- `analyze_schema`, `analyze_infra`, `analyze_bpmn`, `analyze_openapi`, `analyze_git` (M7a): see `docs/knowledge/spec/analyze_common.md` (shared pipeline and IR conventions) and `analyze_schema.md`, `analyze_infra.md`, `analyze_bpmn.md`, `analyze_openapi.md`, `analyze_git.md`; supported syntax, benchmarks and the git threat model in `docs/knowledge/engine-notes/m7a.md`.
- `diagram_catalog`, `render_graph` (with `graphFile` and `items`) and the extended `validate_diagram` (M9): see `docs/knowledge/spec/authoring.md`; the catalog and its evidence are generated into `docs/knowledge/diagram-catalog.md`.
- `analyze_calls`, `analyze_types` (M7b): see `docs/knowledge/spec/analyze_calls.md` and `analyze_types.md`; node shapes, resolution rules, budgets and measurements in `docs/knowledge/engine-notes/m7b.md`.
