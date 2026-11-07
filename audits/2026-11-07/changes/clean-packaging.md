# Task 5: stale compiled files no longer survive a build or enter the package (audit F5)

## Problem and invariant

`npm run build` ran `tsc` into an existing `dist/`, and `plugin-pack.mjs` copied the whole directory. Compiled files of removed sources shipped in the plugin. Invariant: the `.js` files in `dist/` and in `plugin/runtime/dist/` are exactly those compiled from `src/**/*.ts`.

## Before (captured before the edit)

`find dist -name '*.js'` = 192 files for 188 sources. Stale: `catalog-matrix.js`, `render/slots.js`, `tools/list-diagram-types.js`, `tools/m9.js`. New test file failed (no manifest module).

## Design decision

One source of truth, `scripts/dist-manifest.mjs` (`expectedDist`, `staleDist`). The build script deletes `dist/` first, compiles, then fails if the manifest differs; the pack script refuses (exit 2) on a stale or missing `dist/` before copying anything. Rejected: deleting the four files once (the audit says it does not fix the process), and a `.npmignore` style filter (hides the problem instead of detecting it).

## After

`npm run build` gives 188 files; repacked runtime has 188; `test/harness/dist-manifest.test.ts` (5 tests) and `test/e2e/plugin.e2e.test.ts` pass; typecheck and eslint clean.

## Verification and limits

The real-dist test only reads `dist/` (it does not rebuild, because tests run in parallel and a rebuild deletes `dist/` under other tests), so on a machine with an old `dist/` it fails with a pointer to `npm run build`. Not done: atomic swap of `plugin/runtime` and a clean-temp-install launch of all 18 tools (those belong to task 6). Not independently reviewed: tooling-only change with no input from analyzed repositories; say if you want a review.

## Design practice learned

Detect drift against a manifest derived from the source, in the step that consumes the output, not by cleaning once.

## Independent review (Opus, read-only), tasks 5 to 8 together

- Fixed: the manifest compared only `.js`, so a stale `.map` or asset would still be packed (now every file in `dist/` is compared); `.mts` maps to `.mjs`, `.cts` to `.cjs`, `.d.ts` sources expect nothing. Regression tests added.
