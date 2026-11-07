# Task 7: catalog and version metadata describe what exists (audit F7)

## Problem and invariant

`diagram_catalog` (live API) listed Vega-Lite (`V`) as the engine of 21 rows, including all supported charts, though no Vega engine ships (charts use the custom SVG kit); its size statement said "~2,000 nodes drawn in full" while the real render caps are Graphviz 1,000/2,000 and ELK 200/500; package version `0.0.0` disagreed with the server and plugin manifest (`0.1.0`). Invariant: engines name only engines that exist, the size statement is built from `RENDER_LIMITS`, and server, package and plugin versions are equal.

## Before (captured before the edit)

`test/catalog/metadata-contract.test.ts`: 3 of 4 tests red (21 rows with `V`; statement without the caps; versions `0.0.0` vs `0.1.0`).

## Design decision

`V` removed from the `Engine` type; its rows now say `C` (the kit that draws them, or would draw the planned ones). The size line is a template over `RENDER_LIMITS` so it cannot drift. `package.json` set to `0.1.0`, lockfile root synced by `npm install --package-lock-only --offline` (only the two root version lines changed; not edited by hand). `docs/knowledge/diagram-catalog.md` regenerated with `catalog:matrix`. Rejected: a full support registry merging `SUPPORT`, `PLANNED` and engines (larger refactor; the contract test already pins the observed mismatches).

## After

4 of 4 contract tests pass; `test/catalog test/authoring test/m9 test/m12 test/harness` pass except two `context-budget` failures from another session's uncommitted `docs/rules.md` edit.

## Verification and limits

Planned rows' engines are still a plan (only existence of `V` is checked), and whether each supported row's `C` or `G` matches the real renderer is not tested row by row. `docs:preflight` was not green (dirty tree, load average), so the tool-surface hash was not re-confirmed here; tool schemas and descriptions were not touched.

## Design practice learned

Live metadata needs a contract test against the code it describes; a plan-era constant becomes a public lie once the plan changes.

## Independent review (Opus, read-only), tasks 5 to 8 together

- Sound: no import cycle (nothing under `src/render` imports the catalog), tool-surface hash unaffected (only the tool result changed), lockfile root and manifests agree.
- Accepted, not fixed: `docs/evidence/sbom.cdx.json` still says 0.0.0 (generated evidence, regenerate at release), `docs/plans/company-rollout.md` and `docs/plans/cleanup-audit.md` mention the old version; importing `render/index` adds roughly 70 ms to importing the catalog.
