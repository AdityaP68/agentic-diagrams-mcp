# STATE

**Current milestone:** M3 complete (tag `m3`). Next: M4 (import-graph analyzer for TS/JS, Python, Java; `query_graph`, `transform_graph`).
**Status:** `analyze_filesystem` walks a directory read-only (gitignore with git semantics, secrets/symlinks/special files skipped and counted, hostile names counted, caps with reported truncation) and renders a folder tree, treemap or sunburst (custom SVG kit, no new rendering dependency). 361 tests green (one Linux-only case skipped on macOS).

## Next steps

1. Plan M4 in plan mode and write the plan into `docs/plans/M4.md` (the plan file under `~/.claude/plans` is outside the workspace, so the write guard blocks it). Wait for approval.
2. M4 needs a parser. Candidates: web-tree-sitter (WASM) with grammars for TS/JS, Python and Java. Vet with `node scripts/vet-deps.mjs` (grammar WASM files are separate packages), check licenses, and ask the owner to install.
3. Use `Sandbox.readFile/listDirDetailed` for all file access and reuse `walk()` (gitignore, secret skipping, caps). Unresolved imports must be IR nodes/edges with `unresolved: true` and a reason.
4. Process: run `.claude/skills/pre-review-checklist` before the reviewer; benchmark adversarial inputs before setting caps; `ledger start <task-id>` per task; report at 1.4x; use the `test-writer` subagent for ground-truth tests (it found 4 real spec/implementation gaps in M3).

## Known follow-ups

- Auto engine thresholds (`RENDER_LIMITS`, `LARGE_GRAPH`) and walker speed (100k files with LOC: 9 s) come from one machine; revisit at M10.
- Catalog statuses: `folder-tree`, `treemap`, `sunburst` are `supported`; the rest are `planned`. `render_graph` renders any Graph IR.
- Linux `unshare -n` run is still untested (skipped on macOS).
- The sunburst of very wide directories (100k tiny files) is mostly an `(other N)` arc; acceptable but not pretty.

## Open questions

- Should the write guard allow `~/.claude/plans/*` so plan mode works without the `docs/plans/` workaround? (Security setting; not changed.)
