# STATE

**Current milestone:** M2 complete (tag `m2`). Next: M3 (filesystem analyzer, folder tree, treemap, sunburst).
**Status:** `render_graph` renders Graph IR to SVG, PNG and saved source with Graphviz-WASM or ELK, deterministic, inside worker threads with timeout, concurrency cap and render caps. 272 tests green (one Linux-only case skipped on macOS), including a render run under macOS `sandbox-exec (deny network*)`.

## Next steps

1. Plan M3 in plan mode and write the plan into `docs/plans/M3.md` (the plan file under `~/.claude/plans` is outside the workspace, so the write guard blocks it). Wait for approval.
2. M3 needs a treemap/sunburst renderer: custom SVG kit (no new dependency expected) or Vega-Lite (new dependency: vet with `node scripts/vet-deps.mjs`, ask the owner to install).
3. Use `readFile`/`listDir` from `src/sandbox.ts` for all filesystem access in analyzers (they re-check secrets per entry); respect `.gitignore`; cap files/depth/time.
4. Start a ledger task per step (`npm run ledger -- start <task-id>`) so variance is per task.

## Known follow-ups

- Auto engine selection thresholds (`RENDER_LIMITS`, `LARGE_GRAPH`) come from measurements on one machine; revisit at M10 with the performance budgets.
- Real catalog statuses in `src/catalog.ts` stay `planned` until dedicated tool flows exist; `render_graph` renders any Graph IR today.
- Linux `unshare -n` run still untested (skipped on macOS).

## Open questions

- None.
