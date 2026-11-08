# W4 analyzer truth: JS and TS (axios, express, nest, this repository)

Written by the main thread from the helper's hand-back (the helper's own write was blocked). Data: `out/`, `ref/` (madge, dependency-cruiser), `fix/a`..`g` with `out-fix/` (minimal fixtures), `ts-oracle.cjs` and `types-oracle.cjs` (TypeScript checker oracles), compare scripts and samples (`*-sample.json`, `*-compare.json`).

Method: imports normalised to file-to-file sets relative to the analysed directory, externals and unresolved excluded; references madge 8.0.0 and dependency-cruiser 16.10.4 (`--ts-pre-compilation-deps`). Calls against a TypeScript-checker oracle on `src/`, excluding calls into nested functions (347 of 3,008 oracle edges; skipped by design). Hand checks: sorted edges, every k-th, source line opened.

## analyze_imports (vs madge; dependency-cruiser identical everywhere)

| repo | Jaccard | note |
| --- | --- | --- |
| axios `lib` | 0.977 | 171 both, 0 ours-only, 4 ref-only (B1) |
| express | 1.000 | |
| nest `packages/core` | 0.636 raw, 0.994 in scope | 585 of 587 ref-only edges leave the analysed directory |
| this repo `src` | 1.000 | |

Hand-checked precision 200/200. Recall 100% (express, self), 97.7% (axios), 99.8% (nest). Wall time 253-550 ms.

## analyze_calls

- vs TS oracle on `src`: 2,422 both, 64 ours-only, 59 oracle-only: precision 97.4% (the 64 are defensible), recall 91.0%, Jaccard 0.952.
- 50-edge sample 50/50; 20-function caller sample 88/88. Forward depth 3 from `analyzeCalls`: 101 both, 2 ours-only, 8 oracle-only.
- express vs code2flow: 6 of 11 distinct pairs shared; ours 7 resolved edges vs its 10 (see B5).

## analyze_types

Classes 23/23, interfaces 292/292, extends 13/13. Associations 156 ours vs 163 oracle, 149 both; the 7 ours-only are real; the 14 oracle-only sit inside intersection, indexed-access, nested-literal or function types.

## Bugs (each with a minimal fixture in `fix/`)

- **B1 imports**: `src/sandbox.ts:36` secret-name rule `(^|\.)env$` also hides any directory named `env`; axios `lib/env/data.js` is lost, 4 false unresolved edges whose reason blames `.gitignore`.
- **B2 imports**: a relative import that leaves the root and re-enters it (`../../../core/x` with root `core`) is `outside-root` (2 edges, nest).
- **B3 calls**: re-exports (`import {f} from './a'; export {f}`) not followed: about 50 oracle edges lost in our own `src`; reverse mode misses callers (`valueOf` 2 of 9, `n` 23 of 41).
- **B4 calls**: shadowing not scope-aware: a local `list` in a nested callback turns a module-level `list()` into `computed-callee`.
- **B5 calls**: `app.x = function` and `X.prototype.y = function` are not nodes: 116 of express's 158 edges are attributed to `(module)`.
- **B6 types and imports**: the tree-sitter grammar errors on a member named `abstract`; `analyze_types` then renames the field to `boolean` with an empty type. The syntax-error count shows in types and imports, only imports names the file, calls says nothing.
- **B7**: `(await import(x)).f()` not resolved.
- **B8**: `Error`, `Pick`, `Omit` bases reported unresolved `not-found`.

Confidence: high for imports and types; medium for calls (express has no checker oracle; the 4,400 unresolved call sites were not audited one by one).

Main-thread spot-check: B1 regex confirmed in `src/sandbox.ts:36`.

Not done: peak memory, axios calls, Next.js and NestJS-app corpus items.
