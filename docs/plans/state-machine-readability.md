# Plan: state-machine-readability (queue row 45, 80k)

Status: done 2026-12-11 (spike variant M; review: no HIGH/MEDIUM, 3 LOW fixed with a regression test; ELK 200-node cap kept (O7); eye check go, leftovers parked).

Contract: `docs/knowledge/spec/state-machine-readability.md`. Source: `work/excalidraw-trial/COMPARISON-2.md` (brief 10,
gap 3, proposal row 4). Branch `state-machine-readability` from tag `atomic-output-writes` (8cdb342).

Goal: a dense lifecycle reads like the Excalidraw board (`work/excalidraw-trial/out-clean/10.excalidraw.png`): the happy
path is one straight column, repeated finals and far targets are small reference boxes beside their source instead of
long bundles across the sheet. Everything is opt-in; no existing picture moves.

## Verified facts (2026-12-11, read by the lead)

- Spec schema: `src/diagrams/lifecycle.ts:31-49` (State, Transition with `happy: z.literal(true)`), `:56-69` top level,
  `:70-108` cross-reference rules (`addIssue(ctx, path, message)`). User state ids match `^[A-Za-z0-9_-]{1,64}$` (`:27`),
  so an id with `@` or `:` can never collide with a state id.
- Lowering: `src/diagrams/lifecycle-lower.ts:4` `START_ID = '@start'`; `:82-143` one node per state in spec order, one
  edge per transition in spec order; happy edges are `kind: "happy path"`, `draw.style: "thick"` (`:105-114`).
- Render: `src/tools/lifecycle-render.ts:32-48` lowers, then `renderGraph` with `engine: 'elk'`, `rankdir: 'TB'`; the
  saved source is the lowered IR (`:45`), and `render_graph` on it must draw the same picture (lifecycle spec section 2).
  So every layout hint must live in the IR, not in a render option.
- ELK input: `src/render/elk.ts:59-127` `buildElkGraph`; root options `:91-109` (layered, model order, MODEL_ORDER cycle
  breaking only without groups `:104`, thoroughness 30 for labelled draw graphs `:108`); edges carry no `layoutOptions`
  today (`:110-125`), so adding them only for flagged edges leaves every other ELK source byte-identical.
- IR edge draw: `src/ir/draw.ts:144-151` (`style, step, emphasis, head, tail, endLabels`), copied to the model at
  `src/render/model.ts:239-249`.
- Legend trap: `src/render/draw/legend.ts:172-193` gives each node kind its own fill and legend entry once two or more
  untoned kinds exist. A new node kind for stubs would recolour every untoned state. Stubs therefore keep `kind: "state"`.
- Test seam: `src/render/geometry.ts:31` `graphGeometry(graph, { engine: 'elk' })` returns node rects by IR index and
  edge points; SVG nodes carry no ids.
- Tool cost: `test/styles/tool-surface.test.ts:17` pins `TOKENS_BEFORE = 9003` exactly. Spec fields of `render_diagram`
  are not in any input schema, so new lifecycle fields cost 0 tool tokens. Do not touch tool descriptions.
- Checks: `src/diagrams/lifecycle-checks.ts:97` `LIFECYCLE_RULES`; emit cap = states + transitions (spec C3).
- Fixture `test/fixtures/lifecycle/transfer.json`: 22 states, 52 transitions, 6 finals. Finals with 2+ distinct sources:
  `rejected` 5 (transitions 1,2,9,13,16,20), `cancelled` 2 (5,8), `expired` 2 (6,17). Non-final bundles: `reversing` 6
  sources, `stuck` 4, `returning` 4. Happy path branches at `reserving` (`->converting->debiting` and `->debiting`).
- Goldens pinned unchanged: `test/member-rows/goldens-unchanged.test.ts:54-57,78-79` (lifecycle order and transfer).
- Current picture: `test/golden/lifecycle.transfer.light.svg` (after authored-kind-fixes, `work/excalidraw-trial/akf-10.png`
  right half); 1:1.7 tall, happy path zig-zags across three columns, 5 arrows into Rejected cross half the sheet.

## Decisions (lead; owner defaults recorded, all opt-in)

- D1 Spec fields, not tool params: top-level `layout: { spine?: boolean, repeatFinals?: boolean }` and transition
  `jump: true`. Tool cost unchanged (9,003).
- D2 Repeated finals: with `layout.repeatFinals`, a final state reached from 2+ distinct source states keeps its real
  node for one source (the canonical source: first happy transition into it, else first in spec order); every other
  source gets its own copy. Copy = same label, shape (bullseye), badge `final`, tone; no description, no subtitle.
- D3 Far targets: explicit per transition (`jump: true`). The lowering cannot know edge length before layout; a second
  ELK pass would double layout time and the IR would no longer be the single source. Automatic "longer than X" is parked.
  A jump stub reads `to <label>`, shape `pill`, target tone, no badge, no description.
- D4 Ids: `@jump:<from>:<to>`, one stub per (source, target) pair; parallel transitions of that pair share it. Built from
  ids only; a uniqueness guard throws on a duplicate (cannot happen; it is the rules.md final guard).
- D5 Stubs are ordinary IR nodes (`kind: "state"`), so `render_graph`, Mermaid and DOT show them as plain nodes with no
  special handling. No legend entry: the `to` label and the repeated final explain themselves (taste, owner may revisit).
- D6 Spine: the longest simple chain of happy transitions from `initial` (cycle edges dropped, ties by spec order), plus
  the `@start` edge. Spine edges get the new IR field `draw.spine: true`; `buildElkGraph` adds straightness and
  direction priorities to those edges only (exact options fixed by the task-1 spike). Off-spine happy edges stay thick.
- D7 `draw.spine` is presentation only: ignored by Graphviz and Mermaid in this item (DOT `weight` parked).
- D8 Two new checks: `lifecycle-spine-empty` (warn) and `lifecycle-jump-fallback` (info). Two new validation errors
  (jump to self, jump on a happy transition).
- D9 Groups by money state: parked. Clusters turn off MODEL_ORDER cycle breaking (`elk.ts:104`) and the money states are
  not contiguous on the flow, so clusters would fight the spine; tone + `legend` already colour money state.
- D10 Parked leftovers 1 and 7 (`docs/loop/parked/routing-picture-leftovers.md`) belong to the canvas router
  (`canvas.transfer-states`), not the lifecycle kind: out of scope, stay parked.

## Tasks (estimates: main-thread output plus helper reports)

1. ELK spike in the scratchpad (no `src/` edit): take `buildElkGraph` output for the readable fixture, add edge options
   (`elk.layered.priority.straightness`, `elk.layered.priority.direction`) and if needed root
   `elk.layered.nodePlacement.strategy: NETWORK_SIMPLEX` only when a spine edge exists; measure spine x spread and
   sheet aspect. Gate: every spine edge one vertical segment. If no combination reaches it, stop and report. 6k
2. Tests from the spec (test-writer, black box, one writer): `test/state-machine-readability/*.test.ts`, fixture
   `test/fixtures/lifecycle/transfer-readable.json`, helpers in `test/helpers/state-machine-readability.ts`. 12k
3. Spec schema and validation (`lifecycle.ts`), stub lowering and spine selection (`lifecycle-lower.ts`, new pure
   helper `src/diagrams/lifecycle-layout.ts` for canonical choice and spine). 16k
4. IR `draw.spine` (`src/ir/draw.ts`, `schema:export`, `model.ts`, `elk.ts` edge options). 10k
5. Checks and result: two rules in `lifecycle-checks.ts`, `stats.jumps` and `stats.spine` in `lifecycle-render.ts`
   and `validate.ts`. 6k
6. Docs: `docs/knowledge/syntax/lifecycle.md`, a pointer in `docs/knowledge/spec/lifecycle.md`, one clause in
   `docs/knowledge/ir-schema.md` (context budget: keep it to a few words), `docs/knowledge/spec/draw.md`,
   `docs/decisions.md` line. 6k
7. Goldens via `npm run snapshots:update -- --reason "state-machine-readability: readable transfer lifecycle"`; lead
   eye check against `ours2/10.png` and the Excalidraw board. 6k
8. Independent Opus review of task 3 (ids, canonical choice, spine on cycles and branches, hostile labels); each
   finding becomes a regression test. 12k
9. Full `npm run check` on a quiet machine, commit `State machine readability: ...`, tag `state-machine-readability`. 4k

Total 78k; stop at 112k (1.4x).

## Tests (from the spec; numbers are spec rule ids)

- Schema: R1-R4 accept and reject cases with exact paths and messages; old specs parse unchanged.
- Lowering: R5-R12 on small specs (exact node and edge lists, ids, labels, draw); transfer-readable counts (10 stubs,
  33 nodes, 53 edges, 10 spine edges).
- Spine: R13-R16 (branch, cycle, self-loop, no happy path, parallel happy edges); geometry R17 with `graphGeometry`.
- Off by default: R18 (IR and SVG bytes of `transfer.json` and the order fixtures equal the existing goldens).
- Checks: R19-R20; result stats R21; hostile canary R22 (labels only through `to ` + label; no spec text in checks,
  warnings, stats, ids); invariants: extend `test/harness/analyzer-invariants` lifecycle fixture with `layout` + `jump`.
- IR: R23-R25 (`draw.spine` strict literal, schema export; ELK source of a graph without spine byte-identical; spine
  node ports and the sink-right side rule; spine graphs never packed).

## Acceptance

- All spec rules have a passing test; `npm run check` green; `schema:check` green; tool cost 9,003.
- Existing goldens byte-identical (goldens-unchanged tests pass untouched).
- New golden: spine states share one column (R17); the Rejected, Cancelled, Expired bundles are gone; eye check rates
  it above the current 2.5 (height measured and reported; changed after spike: no height criterion).

## Goldens

- Added: `test/golden/lifecycle.transfer.readable.light.svg`, `test/golden/lifecycle.transfer.readable.ir.json`.
- Moved: none. Not golden but regenerated: `schema/graph-ir.schema.json` (new `draw.spine`).

## Risks

- ELK may not keep a 10-state chain straight with 50 other edges (task-1 gate). Fallback options are the owner's
  (accept near-straight, or a fixed-position layout path later); no post-layout node shifting (breaks routing).
- Copies of finals duplicate nodes visually (COMPARISON-2 taste risk); opt-in limits it to authors who ask.
- `draw.spine` is a new IR surface: strict literal, no text, so no hostile-text path; review still checks ELK sources
  of non-spine graphs stay byte-identical.
- `ir-schema.md` is loaded every session; the context-budget test may need the clause trimmed.

## Owner decisions (parked, defaults in force)

- O1 Default on for `spine` / `repeatFinals` after a trial (default now: off).
- O2 Automatic far-target jumps by measured edge length (default: explicit `jump` only).
- O3 A legend entry for stubs (default: none).
- O4 Groups by money state as clusters (default: parked, D9).
- O5 DOT `weight` for `draw.spine` in `render_graph` engine `dot` (default: ignored).

## Spike results (2026-12-11, coordinator; scratchpad `smr-spike/`, elkjs 0.12.0, transfer fixture, graphGeometry)

- Edge straightness 100 plus root NETWORK_SIMPLEX: every spine edge vertical, but node centres drift 17-78 px (fails
  R17). Brandes-Koepf / favorStraightEdges: 10 bends, 504 px. Rejected.
- Variant M (adopted; replaces "edge priorities only" in D6 and R23): straightness 100 on spine edges + root
  NETWORK_SIMPLEX + FIXED_POS 0x0 ports on spine nodes (spine ports at the side centre, other ends spread over the left
  and right halves). Plain / with stubs: 10 of 10 straight, 0 spine bends, centre offsets 0-0.5 px, all-edge bends
  172 / 140 (baseline 134 / 102), 1664x3845 / 1524x3652, 0.9 / 0.37 s, deterministic. No spine: byte-identical.
- Decisions: R17 keeps 1 px. `packElk` (`src/render/elk.ts:236` reads `e.sources[0]` as a node id): spine graphs are
  never packed (R25), so ports never reach it. Side rule (R24): ends to sinks (finals, copies) right, others left,
  ordered by the other endpoint's node index; residual spine crossings accepted, a better rule is parked (O6).
- Counts: R5/R6 are right; `failed` (sources `reversing`, `stuck`) adds `@jump:stuck:failed`: 10 copies, 33 nodes.
- Aspect: still tall (about 1:2.4 with stubs); the "not taller than today" eye criterion is dropped; aspect is parked
  with O1 (the spine trades width for a straight column).
- Budget: task 4 grows by about 6k (ports and the side rule); total about 84k, stop at 112k.
- O6 (owner, parked): a smarter side rule for off-spine ends (default: sink-right).
