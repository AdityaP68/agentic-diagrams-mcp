# Task 6: one release verdict that says what was and was not measured (audit F6)

## Problem and invariant

Release confidence exceeded measurement: the format check failed on tracked files, coverage and mutation were never measured, and nothing recorded which gates ran. Invariant: a release verdict is PASS only if every required gate passed on a clean tracked tree; gates that cannot run are listed as NOT MEASURED in the verdict itself.

## Before (captured before the edit)

`npx prettier --check .` failed on 8 files (6 tracked: `docs/knowledge/diagram-catalog.md`, `docs/plans/docs-site.md`, `docs/plans/docs-trace.md`, `scripts/trace/report.ts`, `test/helpers/trace-fixtures.ts`, `test/layout/back-edges.test.ts`; 2 untracked files of other sessions, left alone). No command combined the gates. New test failed (module missing).

## Design decision

`scripts/release-check.mjs` with a pure `runRelease(deps)` so tests use fakes. Fixed order: typecheck, lint, format:check, schema:check, build, plugin:pack, docs:preflight (tool-surface hash), test:unit, docs:leaks; then coverage and mutation if their provider packages exist. A failing step does not stop the rest (the record shows everything that is wrong). Dirty tracked tree exits 2 without running anything. Record written to `work/release-check.json`. Rejected: silently skipping missing tools (the audit's exact complaint) and installing the tools here (new dependency needs vetting and owner OK).

## After

`test/harness/release-check.test.ts` (5 tests) passes; tracked files are Prettier-clean; typecheck and eslint clean. The script itself was not run end to end (it runs the whole suite); the owner runs `npm run release:check` on a quiet machine.

## Verification and limits

Not done, owner decisions: install the coverage and mutation tools, widen `stryker.config.json` `mutate` to analyzers (brief asks for it; run cost unknown), a CI workflow (no remote, actions must be pinned), a Linux network run. `plugin:pack` rewrites `plugin/runtime` (gitignored dist part only changes), so the dirty check runs before it.

## Design practice learned

A gate that can be silently skipped is not a gate: make the verdict string carry the omissions.

## Independent review (Opus, read-only), tasks 5 to 8 together

- HIGH, fixed: the main guard compared a symlink-resolved URL with an unresolved argv path, so a run through a symlinked path printed nothing and exited 0 (a CI wrapper would read PASS); now `realpathSync(argv[1])`, tested through a symlink.
- HIGH, fixed: git failures gave an empty dirty list, so a tarball or broken `.git` counted as clean; git calls are now injected, and a failing git exits 2 "NOT EVIDENCE" with nothing run.
- MEDIUM, fixed: untracked files were ignored, so an untracked `src/x.ts` was built and tested as if it were HEAD; the dirty check now includes untracked files (side effect: other sessions' untracked files make the verdict "not evidence" until committed, stashed or ignored).
- MEDIUM, fixed by removing `docs:preflight` from the required steps: its branch (`main`), load-average and tag-history rules made the verdict depend on the machine, and it re-ran `npm run check`. The tool-surface hash stays covered by `test/docs-guards/preflight.test.ts` inside `test:unit`.
- Accepted: the stale packed copy `plugin/runtime/dist` is rebuilt by `plugin:pack`, nothing compares it with `dist/` afterwards.
