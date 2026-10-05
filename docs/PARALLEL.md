# Parallel milestone protocol

Used when several milestones are built at once, each by its own agent in its own git worktree and branch. The owner merges branches one at a time into `main`.

## File ownership (the seams)

Each milestone `mN` (m5, m6, m8, ...) edits ONLY:

| Area                        | Files                                                                                                                                                                  |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tool registrations          | `src/tools/mN.ts` (and new files under `src/tools/` named for your tools)                                                                                              |
| Worker renderers (pure SVG) | `src/render/custom/mN.ts` (and helper modules under `src/render/mN/` or `src/<area>/`)                                                                                 |
| Catalog statuses            | `src/catalog-status/mN.ts` (ids must exist in `src/catalog.ts`; do not edit `catalog.ts`)                                                                              |
| Tests                       | `test/<area>/...`, `test/e2e/<tool>.e2e.test.ts`, `test/golden/<prefix>.*` (use a prefix unique to your milestone)                                                     |
| Docs                        | `docs/knowledge/spec/<tool>.md` (tool contract), `docs/knowledge/engine-notes/mN.md`, `docs/knowledge/syntax/<kind>.md` (user-facing syntax notes), `docs/plans/mN.md` |

Do NOT edit: `src/server.ts`, `src/tools/index.ts`, `src/tools/context.ts`, `src/render/index.ts`, `src/render/jobs.ts`, `src/render/pool.ts`, `src/render/custom/index.ts`, `src/render/custom.ts`, `src/sandbox.ts`, `src/errors.ts`, `src/config.ts`, `src/ir/schema.ts`, `package.json`, `package-lock.json`, `docs/knowledge/spec.md`, `docs/lessons.md`, `docs/ledger/*`, `docs/STATE.md`, `CLAUDE.md`, `.claude/*`, `scripts/*` (except new files you add), `test/helpers/*` (add new helper files with your prefix instead). If you need a change in one of these, stop and report it in your final message; the owner applies it at merge.

## Shared building blocks (already in `main`)

- `src/tools/context.ts`: `ToolContext`, `safe()`, `parseGraph()`, `addPreview()`.
- `src/render/custom.ts` `renderCustom()` + `src/render/custom/index.ts`: run a pure SVG renderer inside a killable worker, then PNG, validated writes, content-hash names (`renderCustom` is the normal path for M5/M6).
- `src/render/index.ts` `finishRender()`, `renderGraph()`; `src/render/font.ts` (`measureText`), `labels.ts` (`layoutLabel`, `cleanLabel`), `svg.ts` (`esc`, `n`), `theme.ts` (tokens), the Graph IR (`src/ir/schema.ts`).
- `src/sandbox.ts`: the only way to touch the filesystem (reads: `readFile`/`listDirDetailed`; writes: `writeOutFile`).
- Worker code constraint: modules reached from `src/render/custom/mN.ts` run under Node type stripping in tests and must be pure: no enums, no parameter properties, no value imports of `src/errors.ts` or `src/sandbox.ts`, no fs.

## Rules every agent follows

1. Read `CLAUDE.md`, `docs/PROJECT_BRIEF.md` (sections 2, 5, 9), `docs/lessons.md`, `docs/knowledge/spec.md`, `docs/knowledge/engine-notes.md` first. Run `.claude/skills/pre-review-checklist/SKILL.md` on your own diff before the reviewer.
2. No new dependencies. If one seems necessary, stop and report (vet with `node scripts/vet-deps.mjs`; the owner installs).
3. Tests first from the spec; use the `test-writer` role for ground-truth tests where independence matters. Property tests with fast-check for structure invariants. Goldens only through `SNAPSHOT_REASON` (the `snapshots:update` script); name golden files with your prefix.
4. Hostile-input test for every sink; benchmark adversarial inputs before choosing limits; everything bounded and reported (never silent truncation).
5. Determinism: byte-identical output (3 runs plus a fresh process); content-hash file names via `renderCustom`.
6. Each tool gets an e2e test over stdio, including a run under `sandbox-exec` with network denied on macOS (see `test/e2e/render.e2e.test.ts`).
7. `npm run test:full` must pass in your worktree (run `npm ci --ignore-scripts` is NOT needed if `node_modules` is symlinked or present; do not run `npm install`).
8. Budget: your plan states an estimate. Judge usage by output tokens plus subagent tokens (not cache writes). At 1.4x the estimate, STOP and report to the owner.
9. Spawn a narrow Opus reviewer (about 25 tool calls) on your changed files before finishing; fix findings with regression tests.
10. Commit on your branch (`git add -A && git commit`), message `M<n>: <title>` with the Co-Authored-By trailer; no tag, no push, no merge. The owner merges and tags.
11. Final message: files changed, tool contracts, tests added, findings fixed, spec/ledger/lessons text the owner must merge (put lessons as short lines in your final message), anything blocked.

## Merge protocol (owner)

Merge one branch at a time; after each merge run `npm run test:full`, append the milestone's lessons to `docs/lessons.md`, fold its `docs/knowledge/spec/*.md` into the index in `docs/knowledge/spec.md`, record the ledger (`docs/ledger/`), update `docs/STATE.md`, tag `mN`.
