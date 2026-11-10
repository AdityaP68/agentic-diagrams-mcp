# M7a analyzers: common contract

Applies to `analyze_schema`, `analyze_infra`, `analyze_bpmn`, `analyze_openapi`, `analyze_git`. Per-tool details are in `analyze_<name>.md`. The IR itself is defined in `docs/knowledge/ir-schema.md`.

## Behavior shared by all five

- Read-only. Files are read only through the Sandbox (read roots, symlinks not followed, secret files skipped and only counted, `.gitignore` honored in directory mode, hostile names counted). Output is written only to the output directory.
- `path` (default `"."`) is a file or a directory inside a read root. A single file is analyzed whatever its name or extension (and its failure to read or parse is a structured error for `path`-is-a-file reads: `LIMIT_EXCEEDED` for too large, `INVALID_INPUT` for binary, `PATH_DENIED`, `NOT_FOUND`). A directory is walked (depth 64) and files are selected by extension/name (listed per tool). Files over `limits.maxFileBytes` are skipped and counted (`files.skipped.tooLarge`), binary files (NUL in the first 8 KiB; UTF-16 files with a BOM are decoded) are skipped and counted (`binary`).
- Analyzers never invent information: anything that cannot be resolved becomes a node or edge with `unresolved: true` and a `reason` (a fixed code per tool, listed in the tool spec); constructs that produce no IR entity are counted in `unsupported` by kind; files or documents that fail to parse are counted in `parseErrors`.
- IR conventions: an edge goes from the entity that depends on / refers to something (source) to that thing (target); the edge `kind` names the relation. Ids are `<scheme>:<scope>:<name>`; every hostile character (control, bidi, zero-width, line separators, lone surrogates) in a name is written as `\u{hex}`; ids longer than 200 chars end in `~<8 hex>`. Group ids start with `group:`. Labels and attr strings are capped (labels 200 code points, attr values 500).
- Only names are captured: no file contents (SQL defaults, comments, string literals, script bodies, env values, Secret/ConfigMap data, variable defaults, credentials). Credentials inside URLs (`scheme://user:pass@host`) are removed.
- Deterministic: same input gives a byte-identical IR file (`<stem>-<12 hex sha256 of the content>.json`) in any directory and any process. Files are processed in code-unit order of their relative path; the IR contains relative paths only, never absolute paths.
- Output file: `[<name>-]<stem>-<hash>.json` (stem `schema`, `infra`, `bpmn`, `openapi`, `git`), compact JSON that validates against the Graph IR schema, usable by `render_graph`, `query_graph`, `transform_graph` (`graphFile`).
- Caps: nodes and edges are capped at `limits.maxNodes` / `limits.maxEdges` (and the IR schema caps); beyond them entities are not emitted and `truncated` contains `"maxNodes"` / `"maxEdges"`. `truncated` may also contain `"timeout"`, `"maxFiles"` (more than 5000 candidate files read), `"maxTotalBytes"` (64 MiB read), the walk's values (`maxDepth`, `maxDirs`, `gitignore`) and tool-specific ones. Parsing runs in a worker that is killed at the time limit (`TIMEOUT`); memory is capped per worker (`LIMIT_EXCEEDED`).

## Common input

`{ path?, respectGitignore? (true), render? ("none"|"svg"|"png"|"both", default "none"), theme? ("light"|"dark"), rankdir? ("TB"|"LR"|"BT"|"RL", TB), preview? (true), name? (/^[A-Za-z0-9._-]{1,48}$/), ...tool options }` (`analyze_git` has no `respectGitignore`).

## Common output

```
{ analyzer, root,                         // root: basename of the analyzed path
  files: { analyzed, byKind?, skipped: { ignored, secret, symlink, special, hostileName, binary, tooLarge, unreadable, unclassified } },
  counts: { nodes, edges, groups },
  unresolved: { nodes, edges, byReason: { <reason>: <count> } },   // each unresolved node counts once; an unresolved edge counts only when its target is not an unresolved node with the same reason (so one missing item is never counted twice). analyze_types counts edges, analyze_calls counts call sites (see their specs)
  unsupported: { <construct>: <count> },
  parseErrors: { count, items: [{ file, line?, code }] },   // items: at most 20; code only, never source text
  truncated: string[],
  ...tool-specific fields,
  ir: { path, bytes },
  render?: { engine, files: [{ kind, path, bytes }], pngWidth?, pngHeight?, preview? } | { error: { code, message, ... } },
  durationMs }
```

`render` is present only when requested. Rendering uses `render_graph` internally (same engines and caps). If the render cannot be done (render caps, time) the result is still returned with `render.error` and the IR file stays saved. When a preview is produced an MCP `image` block (PNG, at most 150 KB) is appended. Argument errors are `INVALID_INPUT`; `PATH_DENIED` / `NOT_FOUND` as in the sandbox contract.

Parse error codes are short constants (for example `BAD_INDENT`, `ALIAS_LIMIT`, `TOO_DEEP`, `DTD_NOT_ALLOWED`, `XML_TOO_DEEP`, `XML_MALFORMED`, `HCL_UNBALANCED_BRACES`, `SQL_UNBALANCED_PARENS`); they are never derived from, and never quote, file contents.
