# Tool contracts (spec)

Source of truth for the test-writer. Extended per milestone from brief §4. All tools are read-only in M1.

## Conventions

- Transport: MCP over stdio (newline-delimited JSON-RPC). stdout is protocol only; logs go to stderr.
- Success: `structuredContent` holds the result object; `content[0].text` is its JSON.
- Failure: `isError: true`, and `structuredContent.error = { code, message, path?, line?, expected?, got?, hint?, issues? }`. `got` is bounded (long strings truncated, containers summarized). No stack traces, file contents or internal paths.
- Error codes: `INVALID_INPUT`, `PATH_DENIED`, `NOT_FOUND`, `LIMIT_EXCEEDED`, `TIMEOUT`, `NOT_IMPLEMENTED`, `INTERNAL`.
- Argument-schema violations (wrong `kind`, missing field) are rejected by the MCP layer before the handler runs.

## Configuration

`diagram-mcp.config.json` (optional, in the working directory or `DIAGRAM_MCP_CONFIG`), strict keys: `readRoots: string[]`, `outDir: string`, `limits: {maxNodes, maxEdges, maxFiles, maxFileBytes, timeoutMs}`. Env overrides: `DIAGRAM_MCP_READ_ROOTS` (path-delimiter list), `DIAGRAM_MCP_OUT_DIR`, `DIAGRAM_MCP_TIMEOUT_MS`. Defaults: read root = cwd, out dir `./diagram-out`, maxNodes 2000, maxEdges 20000, timeout 30 s. Startup fails with exit code 2 and a stderr message on bad config.

Trust model: a config file named by `DIAGRAM_MCP_CONFIG`, and the env vars, are trusted. A `diagram-mcp.config.json` merely found in the working directory may come from an untrusted repo, so its `readRoots`/`outDir` must stay inside its own directory (it can narrow, never widen). `outDir` may never be a symlink (any source), and its real path is resolved at load.

## Tools (M1)

### `list_diagram_types`

Input: `{ category?: string, status?: "planned" | "supported" }`. Output: `{ count, types: [{ id, title, category, engines: ("G"|"C"|"V"|"M")[], milestone, status }], notSupported: string[] }`. Honest status: everything is `planned` until a renderer ships.

### `validate_diagram`

Input: `{ kind: "graph", source: <Graph IR> }`. Output on success: `{ valid: true, nodes, edges, groups, unresolved }`. Failure: `INVALID_INPUT` with `path`/`expected`/`got` and up to 50 `issues`, or `LIMIT_EXCEEDED` when counts exceed the configured limits. Does not write files.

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
