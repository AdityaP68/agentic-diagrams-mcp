# Plan: release checks (audit task 6, finding F6)

**Problem.** Release confidence exceeded what was measured: the format check failed on tracked files, coverage and mutation are unmeasured (tools not installed), the mutation scope omits analyzers although the brief asks for them, no CI, and no single command says what was and was not verified.

**Invariant.** One command, `npm run release:check`, runs every gate in a fixed order and writes `work/release-check.json` (commit, dirty flag, per-step status). A release verdict is `PASS` only if every required step passed on a clean tracked tree; steps that cannot run (coverage and mutation tooling absent) are listed as `NOT MEASURED`, never as passed or silently omitted, and the verdict then reads `PASS (with unmeasured: ...)`. Exit codes: 0 pass, 1 a step failed, 2 the run is not evidence (dirty tree).

**Done here (no new dependency).** (1) Prettier on the tracked files that failed the check (format only). (2) `scripts/release-check.mjs` plus a pure `runRelease(steps, deps)` that tests drive with fakes. Steps: typecheck, lint, format:check, schema:check, build, plugin:pack, docs:preflight (tool-surface hash), test:unit, docs:leaks; optional: coverage and mutation, detected by the provider package in `node_modules`.

**Owner decisions (not done).** Install coverage and mutation tools (`dep-vetting`, commands in `docs/evidence/exit-criteria.md`); widen the mutation scope in `stryker.config.json` to analyzers (which directories, run cost); CI workflow (there is no remote yet, and actions must be pinned); Linux network run.

**Tests first** (`test/harness/release-check.test.ts`): all pass gives PASS; a failing step gives exit 1 and later required steps still run and are recorded; missing optional tool gives NOT MEASURED and is in the verdict; dirty tracked tree gives exit 2; step order is fixed; the record has commit and per-step status.
