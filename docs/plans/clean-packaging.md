# Plan: clean packaging (audit task 5, finding F5)

**Problem.** `npm run build` runs `tsc` without cleaning `dist/`, and `scripts/plugin-pack.mjs` copies all of `dist/` into the plugin. Compiled files of renamed or deleted sources (now 4: `catalog-matrix.js`, `render/slots.js`, `tools/list-diagram-types.js`, `tools/m9.js`) survive and ship.

**Invariant.** The set of `.js` files in `dist/` (and so in `plugin/runtime/dist/`) equals exactly the set compiled from `src/**/*.ts`. A stale file can neither survive a build nor be packed.

**Design.** (1) `scripts/dist-manifest.mjs`: `expectedDist(root)` (every `src/**/*.ts` mapped to `.js`) and `staleDist(root, dir)` (files in the directory not expected, and expected files missing). (2) `scripts/build.mjs`: remove `dist/`, run `tsc -p tsconfig.build.json`, then fail if the manifest differs; `npm run build` calls it. (3) `plugin-pack.mjs` refuses with exit 2 when `dist/` has stale or missing files, and verifies the same on its copy. Not done: atomic swap of `plugin/runtime` (pack already removes and rewrites it; a crash leaves it incomplete and the e2e test catches that), and a clean-install launch test (task 6).

**Tests first** (`test/harness/dist-manifest.test.ts`): stale file in a temp tree is reported; missing file is reported; matching tree is clean; the real repo `dist/` after `npm run build` has no stale file; pack refuses a stale dist (temp copy of the script inputs).
