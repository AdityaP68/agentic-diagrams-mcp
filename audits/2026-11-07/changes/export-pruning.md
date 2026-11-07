# Task 8: export pruning, with the evidence that nothing needed removing

## Problem and invariant

The audit asked for unused exports and optional scripts to be pruned, each removal with a reachability rationale and no shotgun deletion. Invariant after this task: every `src/` export is referenced somewhere beyond its own declaration, and every script file named in `package.json` exists.

## Before (captured before any edit)

Enumeration with a throwaway reference counter over `src`, `test` and `scripts` (no new dependency; knip and similar are not installed): 0 exports with no reference at all. The three from `docs/plans/cleanup-audit.md` D1 (`isKind`, `GraphInput`, `TERM`) are already gone, and `tsc --noUnusedLocals --noUnusedParameters` is clean and enabled in `tsconfig.json` (D2 done earlier). 232 exports are used only inside their own file (mostly zod schemas, types and `render*` functions of the chart kinds). Four script files are not reached from `package.json` or the code: `scripts/chart-preview.ts`, `graph-preview.ts`, `svg-to-png.mjs` (documented manual preview aids) and `vet-deps.mjs` (the `dep-vetting` workflow, named in `docs/PARALLEL.md` and plans).

## Decision

No deletion. The four scripts are manual entrypoints the audit says to keep; the 232 own-file exports are over-exposed, not dead, and removing the `export` keyword from them is cosmetic churn with a risk of breaking tests that import them (43 are used by tests) and no behavior gain. Added a guard instead: `test/harness/dead-exports.test.ts` fails if an export becomes completely unreferenced or a package script points to a missing file.

## After

2 of 2 guard tests pass; typecheck and eslint clean. No `src/` change, so no behavior or output change.

## Verification and limits

The counter is textual (word match), so a same-named identifier elsewhere hides a dead export (false negative); a dynamic access by string is invisible to it (could flag a live export, none did). Narrowing the 232 own-file exports is left as an optional cleanup, not done.

## Design practice learned

Measure before pruning: the audit list was partly stale, and the useful output was a guard against regrowth, not a deletion.

## Independent review (Opus, read-only), tasks 5 to 8 together

- Fixed: the guard now also reads `export { a, b as c }` lists. Still textual: any occurrence of the name (comment, string, same-named local) counts as a reference, so a dead export with a common name (`run`, `Status`) cannot be flagged; `export const a = 1, b = 2` checks only `a`.
- Correction to my wording: `graph-preview.ts` and `svg-to-png.mjs` are documented only in their own headers and `docs/plans/cleanup-audit.md`; they are manual aids, kept by the audit's rule, not documented ones.
