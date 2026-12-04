# Matrix styling (build plan)

Status: planned 2026-12-04, queue item 33. Contract for tests: `docs/knowledge/spec/matrix-styling.md`. Source: `work/excalidraw-trial/COMPARISON.md` gap 6 (brief 14 rated 2 against Excalidraw's 4: "plain table, no coloured cells, no symbols, no forbidden-pair links, no grouping, legend is a row"). Bar: `work/excalidraw-trial/out-clean/14.excalidraw.png` (coded coloured cells V/M/C/J/X, a legend, role bands, a role-by-role triangle with X and S cells); ours today `ours/14.png` (the agent put the legend, forbidden pairs and approval rules in fake rows). Queue estimate 60k; planned at 78k (the mandatory review and the pair panel); stop and report at 109k.

Done 2026-12-04 (tag `matrix-styling`): review found five low issues, all fixed with tests (spec C9); lead picture check passed. The `SKILL.md` line stays parked; PNG bold needs a bundled font (parked).

Acceptance (row 33): the ACCESS-MAP fixture (brief 14, invented data) shows allowed, forbidden and approval cells and forbidden role pairs by colour, symbol and legend in one `render_diagram` call; every check code has a positive and a negative fixture; every existing golden byte-identical; hostile, canary, bounds and determinism tests; `npm run tools:cost` unchanged (8,998).

## 1. Verified in the code (2026-12-04, HEAD 04ff2e5)

- `src/diagrams/comparison-matrix.ts` (116 lines): strict `{ title?, corner?, columns (1..12), rows (1..60) { label, cells } }`, one renderer, cell ids not in the SVG (tests need a seam). Kit kind in the worker (`renderCustom` name `m6`); hash from the parsed spec, so no zod `.default()`.
- `spec-aliases.ts` fixes `values`-as-`cells` and number cells before validation: a new top-level `values` key does not collide (the fixup is per row).
- Checks for kit kinds: `src/tools/m6.ts` (branch on `args.kind === 'sequence'`, `RENDER_ITEMS`) and `src/authoring/validate.ts` (line 94, `VALIDATE_ITEMS`). `CANVAS_COLOURS` imported straight from `canvas.ts` by `sequence-paint.ts` (the worker bundle accepts it).
- Goldens with matrix output: `m6.comparison-matrix.{light,dark}.svg`; `test/golden/style-parity.json`; tests under `test/m6/`, `test/m9/`, `test/e2e/render_diagram.e2e.test.ts`, `test/explicit-use/` (pin today's shapes).

## 2. Decisions (owner may reverse the ones marked [owner]; section 8)

- M1 [owner] **Extend `comparison-matrix`, no new kind** (RACI and access maps are matrices; 0 enum tokens).
- M2 [owner] **Codes by first token.** Cells stay strings; `values` declares codes and a cell whose first word is a code takes its colour and symbol (`"M D9"`, `"X"`). Agents already write cells this way (`ours/14.png`: `"R read"`, `"W write"`); no object cells, no new alias, no schema change to `cells`. A near miss (`"r:"`) is a live warning, not a guess. Alternative: object cells `{ value, text }` (more schema, more tokens per cell).
- M3 **Colour is never alone**: a coded cell always shows its symbol or its key in bold, so the grid reads in greyscale. Named colours only (canvas palette, contrast already pinned), no hex.
- M4 [owner] **Pairs as a row-by-row panel** beside the grid (Excalidraw section B), not lines between rows: lines over 60 rows cross everything. Pairs name rows by label; the value says X or S.
- M5 **Legend is drawn from `values`**, never authored separately, so it cannot disagree with the cells.
- M6 **Rich path is a separate function**: a spec without the new fields goes through today's `renderMatrix` untouched (byte identity by construction); the rich path has its own seam `layoutMatrix`.
- M7 **Checks on every matrix result** (old specs too, counts 0), spec-phase, in both tools, same as `sequence`.

## 3. Scope

In: schema and cross-reference refinements in `comparison-matrix.ts`; `src/diagrams/matrix-layout.ts` (seam, legend, groups, coded cells, symbol paths, pair panel, paint); `src/diagrams/matrix-checks.ts`; the `comparison-matrix` branch in `src/tools/m6.ts` and `src/authoring/validate.ts`; syntax note `docs/knowledge/syntax/comparison-matrix.md` (one example with codes, at most 1,500 tokens; drop "colors are not used"); the `comparison-matrix` section of `docs/knowledge/spec/render_diagram.md`; fixture `test/fixtures/comparison-matrix/access-map.json`; new goldens; one line per decision in `docs/decisions.md`.
Out: Mermaid export, column-by-column pairs, per-cell notes or footnote tables (Excalidraw C and D sections: use a second diagram), hex colours, heat-map scales, patching, a new tool input.

## 4. Tasks (`npm run check:changed` after each; full `npm run check` once before the commit, quiet machine)

| #   | task                                                                                                                                                         | src lines | tokens | model                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- | ------ | ------------------------ |
| 0   | test-writer: tests from the spec only, failing first (schema paths, every check row with its negative, seam rules D1-D7, old bytes, hostile, canary, bounds) | 0         | 18k    | Sonnet helper            |
| 1   | Schema: new fields, key rule, `Map` lookups for columns, rows and keys, adjacency of column groups, pair references; no defaults                             | ~70       | 9k     | Sonnet                   |
| 2   | `matrix-checks.ts`: six rules through the engine (`cap`); `checks` and warning in `m6.ts` and `validate.ts`                                                  | ~110      | 11k    | Sonnet                   |
| 3   | `matrix-layout.ts`: seam, legend flow, column-group row, bands, coded cells with symbol glyphs, number gutter, pair panel; old path untouched                | ~220      | 20k    | Sonnet                   |
| 4   | Syntax note (example keeps the walkable shape, section 6), `render_diagram.md` section, decisions, ACCESS-MAP fixture, goldens, `tools:cost`; lead eye check | ~10       | 7k     | Sonnet + Opus `lead`     |
| 5   | Opus review: cell-value rule, pair references and duplicates, byte identity, bounds, escaping of keys; each finding a regression test; fixes                 | ~30       | 10k    | Opus `reviewer` + Sonnet |
| 6   | Full check, commit `Matrix styling: ...`, tag `matrix-styling`, `STATE.md`                                                                                   | 0         | 3k     | Sonnet                   |

Total about 78k. Checkpoint after task 3: at 60k or more, stop and report.

## 5. Goldens and tests that may change

- Moves: none. `m6.comparison-matrix.*`, `style-parity.json` and every other golden stay byte-identical; a moved byte stops the task.
- New through `npm run snapshots:update -- --reason "matrix styling: ..."`: `test/golden/comparison-matrix.styled.{light,dark}.svg` (STYLED), `test/golden/comparison-matrix.access-map.light.svg`.
- Expectation edits: none expected. No existing test pins the exact matrix result shape (grep 2026-12-04), so the new `checks` key needs no edit. If one turns up, list it in the commit.

## 6. Agent-friction in the tree (re-checked 2026-12-04: 04ff2e5 plus its uncommitted code half; text half parked)

- Unknown-key hints are live: `parseSpec` (`src/diagrams/common.ts`) passes the kind schema to `issuesFromZod`, which walks it with `unknownFieldHint` (`src/ir/allowed-keys.ts`; follows only object, array and the optional/nullable/default/readonly/pipe wrappers). Task 1 must keep every new object a plain `z.strictObject` reached through `.optional()` and arrays only: no `union`, `transform`, `preprocess`, `lazy` or `record` on the way to `values[]`, `columnGroups[]`, `pairs` or `pairs.list[]`; cross-references stay in the top-level `superRefine` (as today). Otherwise the hint drops to the fallback and `test/matrix-styling/schema.test.ts` ("strict objects") goes red.
- `test/agent-friction/unknown-keys.test.ts` injects a key into every object of the guide example (first JSON block of `docs/knowledge/syntax/comparison-matrix.md`) and compares the hint with its own schema walk: green after task 4 rewrites that example, under the same rule. Run it in task 4.
- `src/catalog-tools.ts`: the `comparison-matrix` row (`custom(...)`) and `raci` (`NO_PLAN`) are unchanged by agent-friction and are not touched here; `test/agent-friction/catalog-inline.test.ts` pins every row's tools, guide and status, so do not change them.
- `src/errors.ts`, `sequence-spec.ts`, `canvas.ts`: not touched here.
- Parked, not built now: the `SKILL.md:47` matrix line ("`values` for coloured codes"). It goes with the parked skill text (`docs/loop/parked/agent-friction-text.md`, branch `park/agent-friction-text`, already noted there) because the skill is copied into `.claude/agents/docs-page-writer.md`. No test in `test/matrix-styling/**` reads the skill, so nothing stays red. The syntax note is not copied into `.claude/` and is built in task 4.

## 7. Risks (highest first)

1. **Byte identity** of old specs: guarded by M6 and the goldens; the rich trigger is tested with each new field alone.
2. **Text leaks into checks**: items carry codes, fixed hints and index paths only; canary through both tools and themes.
3. **Picture width** at 60 rows with a pair panel (about 1,800 px wide): benchmark the largest spec; PNG preview stays small through the existing scale.
4. **Result shape** (`checks` on every matrix result): no exact-shape test exists today; MCP clients that compare whole results see one new key.
5. **First-token rule surprises** (a cell `"X-ray"` is not X; a cell `"C"` meaning a grade is coded): stated in the syntax note with examples; near-code warning covers the common slip.

## 8. Owner points (defaults let the work proceed)

- OM1 Extend `comparison-matrix`, no new kind (M1): **yes**.
- OM2 Codes by first token of string cells (M2): **yes**. Alternative: object cells.
- OM3 Pairs as a row-by-row panel (M4): **yes**. Alternative: arcs between rows (rejected for clutter).
- OM4 Plan 78k against the queue's 60k: **accept**; cutting the pair panel saves about 15k but fails the acceptance.
- OM5 `checks` on every matrix result, old specs included (M7): **yes**.
