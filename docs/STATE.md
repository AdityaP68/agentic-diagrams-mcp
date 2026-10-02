# STATE

**Current milestone:** M1 complete (tag `m1`). Next: M2 (graph render path).
**Status:** MCP stdio server with `list_diagram_types` and `validate_diagram`; Graph IR + exported JSON Schema; sandbox, config trust model and structured errors; 221 tests green (one Linux-only case skipped on macOS), including a run under macOS `sandbox-exec (deny network*)`.

## Next steps

1. Plan M2 (Graphviz-WASM, ELK, resvg PNG, saved source, `render_graph`) in plan mode and wait for approval. Write the plan into the repo (e.g. `docs/plans/M2.md`): the plan file under `~/.claude/plans` is outside the workspace, so the write guard blocks it.
2. M2 needs new deps (viz-js, elkjs, resvg-wasm or @resvg/resvg-js): run `node scripts/vet-deps.mjs` first and ask the owner to install (hooks block `npm install` for the agent).
3. Add a `ledger start <task-id>` per task so per-task variance is real (M0 and M1 were recorded as whole-milestone totals).

## Open questions

- None.
