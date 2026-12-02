# Lifecycle kind and check engine core (build plan)

Status: done (2026-12-03), tag `lifecycle-kind`. Branch `lifecycle-kind` (cut from tag `member-rows`, b8ccfc3). Scope: `phase6-design-review.md` 2.3 part (1) and 2.5 lifecycle, section 3 row 12; fields from `authored-diagrams.md` B7, codes from C6; density caps from the card `docs/knowledge/anatomy/cards/lifecycle-state.md`. Contract for tests: `docs/knowledge/spec/lifecycle.md`. Size M. Estimate 150k tokens (ledger); planned below at 140k; stop and report at 210k. Highest risk (Opus review): spec text reaching check results, and the lowering (ids, labels, start node).

Acceptance (row 12): the order-lifecycle scenario (`test/scenarios/product-review.json`, `auth-order-lifecycle`) is drawn natively with a start dot and marked finals, no fake start box; engine tests green; check results carry no spec text; stats report spec counts (not "10 nodes for 9 statuses").

## 1. What was verified in the code (2026-12-02)

- Custom kinds draw straight to SVG in the worker (`KindDef.render`, `src/diagrams/common.ts:495`; `renderCustom`, `src/render/custom.ts`); none lowers to the IR and none has a general graph layout. `render_diagram` (`src/tools/m6.ts:46-110`) validates with `validateCustomDiagram` (`src/diagrams/index.ts:102`) and maps issues through `invalidSpec`.
- `validate_diagram` routes custom kinds through `validateAuthoring` (`src/authoring/validate.ts:71-75`) and returns `{ valid: true, kind }`; no severity, no registry, no counts anywhere in `src/`.
- Raw guard before zod exists (`rawLimits`, 20,000 values, depth 24, `common.ts:126-156`); no per-kind array pre-check.
- The IR `draw` vocabulary already has `circle`, `bullseye`, `diamond`, `rounded`, `badge`, `subtitle`, `description` and edge `style: dashed` (`src/ir/draw.ts`); `bullseye` with empty text is already a filled ring. Node `label` may be `""` (`src/ir/schema.ts:26`). `renderGraph(g, req, sandbox)` (`src/render/index.ts:309`) is callable from a tool.
- Tool definitions: `npm run tools:cost` 8,988 of 9,400 (headroom 412). `render_diagram` 383 tokens; its `kind` enum and its description both list `KIND_IDS`; `spec` is `z.unknown()`. `validate_diagram`'s `kind` is a free string.

## 2. Decisions taken here (owner may reverse; section 8)

- L1 **Lower, do not draw in the kit.** A state machine needs a layered layout with cycles; the kit has none. The kind lowers to Graph IR + `draw` and goes through `renderGraph` (ELK, shared painter, `rankdir` TB). The saved source is the lowered IR (re-renderable with `render_graph`). Analyzers never draw and renderers never parse: the lowering is pure and sits in `src/diagrams/`.
- L2 **Start node `@start`.** User state ids match `^[A-Za-z0-9_-]{1,64}$`, so `@` cannot occur; state ids are kept unchanged in the IR, no other prefix is needed. Ids are never derived from labels or other free text.
- L3 **Start dot by one painter rule:** a `circle` whose label is empty after cleaning is painted solid (`colour.ink`, minimum circle). Fallback F1 if any existing golden contains such a circle: a circle labelled `start`, no painter change (spec section 2 updated in the same task).
- L4 **Audience is a spec field** (`audience`, default `engineer`), not a tool input: 0 definition tokens. Per-element `audiences`, `views`, `notes`, regions and composite states are out (design review 2.3 part 3).
- L5 **Draw despite check errors.** `render_diagram` draws whenever the schema passes and returns `checks` plus a fixed warning; `validate_diagram` returns `valid: counts.error === 0`. Schema problems stay `INVALID_INPUT`.
- L6 **One severity per code.** C6's `lifecycle-deterministic` is split: guard-less duplicates are `error`; equal guards or one missing guard are the new `lifecycle-guard-overlap` (`warn`), as 2.5 requires (only guard-less duplicates may be errors).
- L7 **New `lifecycle-density`** (`warn`, one per exceeded measure, never drops) carries the card's density caps; `choice` states are pseudostates and are not counted.
- L8 **`lifecycle-state-names` is `info`** (word-list rule, 2.3) with a fixed 30-word English list in the spec.
- L9 **Final states may have outgoing transitions** (the card's own good example: Cancelled to Refunded); no check on them.
- L10 **`validate_diagram` returns at most 100 items**, not "all": the schema caps bound findings at about 660, which could cost about 10k tokens; `total` and `counts` still count everything. Render results: 10.
- L11 Schema-enforced C6 codes (`lifecycle-initial-per-region`, `lifecycle-transition-event`) live in the card text only (2.3); the spec says which schema path enforces each.

## 3. Scope

In: `src/checks/engine.ts` (shared core); `src/diagrams/lifecycle.ts` (schema, raw pre-check), `lifecycle-checks.ts` (rules), `lifecycle-lower.ts` (IR); `KIND_IDS` and a lowered-kind branch in `src/diagrams/index.ts`; the `render_diagram` branch in `src/tools/m6.ts`; `checks` in `src/authoring/validate.ts`; the empty-circle painter rule; catalog row `lifecycle` (category `behavior`), `SUPPORT` entry, syntax note `docs/knowledge/syntax/lifecycle.md` (spec format and one valid example, at most 1,500 tokens); card pointer; new goldens; one line per decision in `docs/decisions.md`.

Out: decision kind (row 15), architecture kind, audience profiles and views, Mermaid export of lifecycle, `ref`, composite states, regions, a new tool, any new tool input.

## 4. Engine core

- **Result format** (spec section 3): `checks: { counts: { error, warn, info }, items: [{ code, severity, path, related?, hint }], total }`. `path` and `related` are built only from field names and numeric indexes; `hint` is the registry's fixed string; nothing else is a string.
- **Registry:** `Rule = { code, severity, hint, audiences?, run(input, emit) }`, pure, one module per kind, registered in a `Map` by code; the engine checks codes are unique at load. Rules receive a prepared input with indexes built once (`Map` state id to index, outgoing adjacency `Map<index, index[]>`, `(from, event)` key `Map` with a `\u0000` separator built by `String.fromCodePoint(0)`). No `find`, `includes`, `indexOf` or spread over spec arrays inside loops; never a plain object indexed by a spec string.
- **Caps after all work:** rules emit into one array (each rule capped at states + transitions emits); then one stable sort by (severity rank, code, path with numeric indexes); then counts and `total`; then the cut (10 render, 100 validate). Worker or rule order never changes output.
- **Deadline:** one slice of the call budget, `min(250 ms, remaining)`, checked between rules and every 1,024 loop steps; on expiry the remaining rules are skipped and `checks-incomplete` (`info`) is added. Injectable `now` for the unit test.

## 5. Schema and lowering

- Schema and lowering exactly as spec sections 1 and 2. Text fields use the existing `label(max)`; ids the strict `Id` regex; cross references and choice rules in `superRefine` with exact paths; duplicate ids through `uniqueIds`.
- **Over-cap before parsing:** existing `rawLimits`, then a raw pre-check on the unknown object (`Array.isArray(spec.states) && length > 60`, same for 240 transitions, read with `Object.hasOwn`) returning one issue, before `safeParse`.
- **Labels:** composed only by concatenating validated spec text with fixed punctuation (` [`, `] / `, one ` (`...`)` group joined by `, `, `after `); a transition with `after` is edge kind `timeout` (legend: transition, timeout), no generic legend suffix; the existing IR cleaning and painter escaping apply. Business and external labels never contain guard, action or internalName.
- **Bounds:** 60 states, 240 transitions, so the IR is at most 61 nodes and 241 edges, far under the renderer caps; ELK runs inside the existing render time budget and slot.

## 6. Tool-cost delta

`lifecycle` enters `KIND_IDS`: +12 characters in the `render_diagram` enum and +11 in its description, so `render_diagram` goes from 383 to about 389 tokens and the total from 8,988 to **about 8,994 (406 left)**. The schema text costs 0 definition tokens: `spec` stays `z.unknown()` and the format is served on demand by `diagram_catalog` from the syntax note (budget 1,500 tokens per card read). No description word, no new input, nothing to free first. If the measured delta exceeds 20 tokens, stop and report.

## 7. Goldens

- **Moves:** none. Every existing golden (shape and ends sheets, member-rows sheets, `m6.*`, `m11.*`, render_graph goldens) stays byte-identical; any moved byte stops the task (and triggers F1 if it comes from the painter rule).
- **New** through `npm run snapshots:update -- --reason "lifecycle kind: ..."`: `test/golden/lifecycle.order.{light,dark}.svg` (the scenario spec, external audience), `test/golden/lifecycle.order.engineer.light.svg`, `test/golden/lifecycle.order.ir.json` (the lowered IR).
- **Tests that may need expectation edits** (list each in the commit): catalog counts and listings (`test/catalog/`), gallery or loops over `KIND_IDS` that call `drawDiagram` (lifecycle is not drawn by the kit; `drawDiagram` throws a clear error for it), `test/scenarios/` expectations for `auth-order-lifecycle`.

## 8. Tasks (in order; `npm run check:changed` after each; full `npm run check` once before the commit, quiet machine)

| #   | task                                                                                                                                                                            | src lines | tokens | model                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------ | ----------------------------------- |
| 0   | test-writer: tests from `spec/lifecycle.md` only, failing first (sections 3 to 7: every positive and negative row, CANARY, determinism, over-cap, engine seam); one writer      | 0         | 24k    | Sonnet helper                       |
| 1   | `src/checks/engine.ts`: types, registry, sort, counts, cut, deadline, emit caps; unit seam                                                                                      | ~90       | 12k    | Sonnet                              |
| 2   | `lifecycle.ts`: schema, raw pre-check, cross references; `KIND_IDS`, lowered-kind registry and `validateCustomDiagram` branch; `drawDiagram` error for lowered kinds            | ~120      | 16k    | Sonnet                              |
| 3   | `lifecycle-checks.ts`: the 8 rules over prepared indexes; `validate_diagram` `checks`, `stats`, `valid`                                                                         | ~130      | 16k    | Sonnet                              |
| 4   | `lifecycle-lower.ts`; `render_diagram` branch (lower, `renderGraph` with ELK and TB, stem, spec-count stats, `checks`, warning); painter empty-circle rule (grep goldens first) | ~150      | 24k    | Sonnet                              |
| 5   | Catalog row, `SUPPORT`, syntax note, card pointer, scenario spec as fixture, new goldens, `decisions.md` lines, `tools:cost` measured and recorded                              | ~60       | 14k    | Sonnet                              |
| 6   | Opus review of the check result path and the lowering (canaries, ids, determinism, bounds, deadline); each finding a regression test; fixes                                     | ~50       | 28k    | Opus `lead`/reviewer + Sonnet fixes |
| 7   | Full `npm run check` and `npm run test:full`, commit `Lifecycle: ...` and tag `lifecycle-kind`, `STATE.md`                                                                      | 0         | 6k     | Sonnet                              |

Total about 140k (main-thread output plus helper reports) against the 150k estimate. Checkpoint after task 4: at 105k or more, stop and report before task 5.

## 9. Risks (highest first)

1. **Spec text in results (Opus review).** Controls: items hold only codes, fixed hints and index paths; no id is echoed; the CANARY fixture runs through both tools and every audience; `warnings` are fixed strings with numbers only.
2. **Painter rule moves a golden** (L3). Task 4 greps every fixture and IR for an empty-label circle before changing the painter; F1 otherwise.
3. **Two render paths in one tool.** `render_diagram` gains a branch with a different stats shape for one kind; the spec fixes the shape and the result tests pin it.
4. **ELK time and picture width** on 60 states and 240 transitions: benchmark the adversarial spec (complete graph within caps, long labels) before the commit; a timeout is reported, never a different picture.
5. **Word list false positives** (L8): `info` only, so no fix round is forced.

## 10. Owner points (defaults let the work proceed)

- OL1 Draw despite check errors; `validate_diagram` `valid` is false on errors (L5): **yes**.
- OL2 Audience as a spec field, default `engineer` (L4): **yes**. Alternative default `business` (shorter labels).
- OL3 New codes `lifecycle-guard-overlap` and `lifecycle-density` beyond C6's eight (L6, L7): **yes**.
- OL4 `validate_diagram` capped at 100 items instead of all (L10): **yes**.
- OL5 Final states may have outgoing transitions (L9): **yes**.
- OL6 Start as a solid dot through the empty-circle painter rule (L3): **yes**, fallback F1.
