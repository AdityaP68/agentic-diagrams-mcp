# State machine readability: jump stubs, repeated finals, happy-path spine

Adds to the lifecycle kind (`docs/knowledge/spec/lifecycle.md`, `authored-kind-fixes.md`). Plan:
`docs/plans/state-machine-readability.md`. Everything here is opt-in: a spec without `layout` and without `jump` lowers
and draws byte-identically to today. Tool definitions do not change (cost stays 9,003).

## 1. Spec additions (strict objects)

```
top level:   layout?: { spine?: boolean, repeatFinals?: boolean }     // unknown keys rejected
transition:  jump?: true                                              // like `happy`, only the literal true
```

- R1 `layout` is a strict object; `{}`, `{ spine: false }`, `{ repeatFinals: false }` are valid and mean off. Unknown key
  (e.g. `layout.stubs`) is the usual strict-object `INVALID_INPUT` at `layout`. `jump: false` is rejected (as `happy: false`).
- R2 A transition with `jump: true` and `from === to`: issue at `transitions[i].jump`, message
  `a jump needs a target other than its own state`.
- R3 A transition with both `jump: true` and `happy: true`: issue at `transitions[i].jump`, message
  `a happy-path transition cannot be a jump`.
- R4 R2 and R3 are reported only when `from` and `to` are known state ids (one issue per bad value, as today). Both run in
  `render_diagram` and `validate_diagram` (schema errors, `INVALID_INPUT`, nothing written).

## 2. Lowering (the saved `.json` beside the picture is this IR; `render_graph` on it draws the same picture)

Terms: I(X) = transitions with `to === X`, in spec order. Sources(X) = distinct `from` values of I(X).
A state X is **repeated** when `layout.repeatFinals === true`, X has `type: "final"` and |Sources(X)| >= 2.

- R5 Canonical source of a repeated X: the `from` of the spine transition into X (section 3) if any; else of the first
  transition in I(X) with `happy: true` and no `jump`; else of the first transition in I(X) without `jump`; else of the
  first transition in I(X) (fallback, R11).
- R6 A transition is **drawn to a copy** when (a) it has `jump: true`, or (b) its target X is repeated and its `from` is
  not the canonical source of X. Exception (R11): the fallback transition is drawn to the real node.
- R7 Copy id: `@jump:<from>:<to>` (the two state ids). One copy node per distinct (from, to) pair; every transition of
  that pair drawn to a copy targets the same node. Ids are built from state ids only, never from text. All ids in the IR
  stay unique (state ids cannot hold `@` or `:`); the lowering throws an internal error on a duplicate.
- R8 Copy node fields, both cases `kind: "state"` (never a new kind: a second node kind would recolour states):
  - target is `final`: `label` = target label; `draw` = `{ shape: "bullseye", badge: "final" }` plus `tone` if the target
    has one. No `subtitle`, no `description`.
  - target is not final: `label` = `"to "` + target label; `draw` = `{ shape: "pill" }` plus the target `tone` if any.
    No badge, subtitle or description.
- R9 Node order: `@start`, the states in spec order (every state keeps its real node, also when all its arrivals are
  copies), then copy nodes in order of the lowest transition index that targets each.
- R10 Edges: unchanged in number and order (the `@start` edge, then one per transition). An edge drawn to a copy has
  `target` = the copy id; label, kind and style are as today.
- R11 Fallback: if every transition in I(X) would be drawn to a copy and X is not `initial`, the first transition in I(X)
  is drawn to the real node X instead (so no state floats unconnected), and check R20 reports it.
- R12 With `jump` absent and `layout.repeatFinals` not true, no copy node exists (only `@start` plus states).

## 3. Happy-path spine (`layout.spine: true`)

- R13 Selection: H = transitions with `happy: true`. Walk H from `initial` depth first, edges in spec order, iteratively;
  an edge to a state already on the current walk (including a self-loop) is a cycle edge and is ignored. On the
  remaining acyclic edges take the longest chain of states starting at `initial`; at each state the next edge is the
  first in spec order that reaches the maximum length. Spine edges = the `@start` edge plus the chain's transitions.
- R14 Branches stay thick but off the spine: for `reserving -> converting -> debiting` plus `reserving -> debiting`, the
  spine takes the longer chain via `converting`; `reserving -> debiting` keeps `draw.style: "thick"` without `spine`.
- R15 Each spine edge's `draw` is `{ style: "thick", spine: true }` (keys in that order). No other edge gets `spine`.
  Parallel happy transitions between the same pair: only the first in spec order is a spine edge.
- R16 No happy transition leaves `initial` (after ignoring self-loops): no edge gets `spine`, the picture is drawn as
  without the option, and check R19 reports it. With `layout.spine` absent or false, no edge ever has `spine`.
- R17 (changed after spike: tolerance confirmed, measured 0-0.5 px) Geometry (draw-mode ELK, top to bottom, via
  `graphGeometry` on the lowered IR): every spine edge is one vertical segment (all route points share x within 0.5 px)
  and the centres of its two end nodes share x within 1 px. So the `@start` dot and every spine state stand in one
  column.

## 4. Graph IR field `draw.spine` (edge)

- R23 (changed after spike) `EdgeDraw.spine`: optional literal `true` (`false`, strings, numbers rejected; strict object
  as before). Exported in `schema/graph-ir.schema.json`. Presentation only: counts toward draw mode like any other edge
  draw field, adds no text to the draw byte cap. Graphviz and Mermaid ignore it. When at least one edge has `spine`,
  the ELK input gets, and only then: (a) `elk.layered.priority.straightness: "100"` on each spine edge; (b) root
  `elk.layered.nodePlacement.strategy: "NETWORK_SIMPLEX"`; (c) fixed ports on spine nodes (R24). A graph with no spine
  edge gets none of these, so its ELK source and picture are byte-identical to today. Alignment (R17) is promised for a
  lifecycle spine (one simple chain, no groups); elsewhere it is best effort, no error.
- R24 (new after spike) Ports on a spine node (a node at either end of a spine edge): `elk.portConstraints: "FIXED_POS"`
  and one 0x0 port per edge end on that node. Outgoing ends sit on the SOUTH side, incoming ends on the NORTH side
  (top to bottom). The spine end of each side sits at the side centre. The other ends of that side are split: an end
  whose other endpoint is a sink (a node with no outgoing edge: finals, copies) goes to the right half, every other end
  to the left half; within a half, ends are ordered by the other endpoint's IR node index, then edge index, and spread
  evenly with equal gaps, never on the centre or the corners. A self-loop counts as non-sink (left). Port ids are
  internal to the ELK input and are mapped back to node and edge indexes; they never appear in the IR, SVG or result.
  Off-spine edges may still cross the spine (accepted, eye check; better side rules are parked).
- R25 (new after spike) A graph with a spine edge is never split into packed components (`packElk`); it is laid out
  whole even when it would otherwise count as too elongated.

## 5. Checks and result

| Code                      | Severity | Path                  | When                                                                                            | Hint (exact)                                                                                                      |
| ------------------------- | -------- | --------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `lifecycle-spine-empty`   | warn     | `layout.spine`        | `layout.spine === true` and no happy transition leaves `initial` (self-loops ignored); one item | `No happy-path transition leaves the initial state, so nothing is lined up; mark the main path with happy: true.` |
| `lifecycle-jump-fallback` | info     | `transitions[i].jump` | per R11 fallback transition `i` that has `jump: true`; one item each                            | `Every way into this state is a jump; this one is drawn as a normal arrow so the state stays connected.`          |

- R19, R20: the two rows above. They run for every audience, in `render_diagram` and `validate_diagram`, and follow the
  existing ordering, limit and `total` rules. A repeated-final fallback where the first transition has no `jump` emits
  nothing.
- R21 `render_diagram` `stats` gains `jumps` (number of copy nodes) only when >= 1, and `spine` (number of spine states,
  `@start` not counted) only when spine edges exist. `states`, `finals`, `choices`, `transitions` stay spec counts.
  `validate_diagram` stats are unchanged.
- R22 Hostile text: copy labels hold only the target label or `"to "` + it (cleaned and capped by the existing label
  path); no spec text in any id, check item, warning or stat. The lifecycle CANARY with `layout: { spine: true,
repeatFinals: true }` and `jump: true` on one transition leaks nothing; the analyzer-invariants lifecycle fixture gains
  the same fields (valid IR, unique ids, deterministic bytes).

## 6. Off by default and caps

- R18 `test/fixtures/lifecycle/transfer.json` and the order fixtures render byte-identical SVG and IR to the existing
  goldens; adding `layout: {}` or `layout: { spine: false, repeatFinals: false }` changes no byte.
- Caps: copy nodes <= transitions (240), so IR nodes <= 1 + 60 + 240. Spine length <= states (60). Every pass is linear
  over states and transitions, iterative (no recursion), indexed with `Map`; it runs inside the call's time budget.

## 7. Worked example (golden fixture `test/fixtures/lifecycle/transfer-readable.json`)

`transfer.json` plus `"layout": { "spine": true, "repeatFinals": true }` and `"jump": true` on transitions 31
(`unknown -> reversing`), 32 (`unknown -> stuck`, timeout) and 40 (`recall_requested -> returning`).

- Copies (10), in node order: `@jump:scheduled:cancelled`, `@jump:scheduled:rejected`, `@jump:screening:rejected`,
  `@jump:in_review:rejected`, `@jump:in_review:expired`, `@jump:reserving:rejected`, `@jump:unknown:reversing`,
  `@jump:unknown:stuck`, `@jump:recall_requested:returning`, `@jump:stuck:failed` (changed after spike: `failed` is a
  final with two sources, transitions 46 and 50). Canonical sources: `rejected` <- `created` (transitions 1 and 2 both to
  the real node), `cancelled` and `expired` <- `awaiting_auth`, `failed` <- `reversing`.
- Counts (changed after spike): 33 nodes, 53 edges, `stats.jumps` 10, `stats.spine` 10, no `lifecycle-jump-fallback`, no `lifecycle-spine-empty`.
- Spine: `@start`, `created`, `awaiting_auth`, `screening`, `reserving`, `converting`, `debiting`, `submitted`,
  `in_transit`, `completed`, `closed` (10 spine edges); `reserving -> debiting` thick, not spine.
- Goldens: `lifecycle.transfer.readable.light.svg` and `lifecycle.transfer.readable.ir.json` (new; written only by
  `npm run snapshots:update`). No existing golden moves.

Small cases the test-writer should also build: a final reached from 2 sources with no happy arrival (canonical = first in
spec order); the same with the second arrival happy (canonical = that one); a non-final state whose only arrival is a
jump (R11 + R20); a happy cycle `a -> b -> a` plus `b -> c` (spine `a, b, c`); a happy self-loop on `initial` only (R16

- R19); two parallel happy `a -> b` (R15).

## 8. Clarifications (2026-12-11, settled after the first test pass; they add to or replace the rules named)

- C1 (R1) An unknown key inside `layout` is reported at `layout.<key>` (e.g. `layout.stubs`), as the shared
  `issuesFromZod` does for every strict object. Tests assert that path exactly.
- C2 (R2, R3) The message is the issue's `expected` text, exactly, like every other lifecycle cross-reference issue. The
  top-level error message containing it is not part of this contract (assert it only if the existing lifecycle tests
  already assert the same for other cross-reference messages).
- C3 (R2, R3, R4) A transition with `jump: true`, `happy: true` and `from === to` gets exactly one issue at
  `transitions[i].jump`, with the R2 message (`a jump needs a target other than its own state`).
- C4 (R20) The sentence "A repeated-final fallback where the first transition has no jump emits nothing" is removed: a
  canonical arrival is never a jump, so the case cannot occur. Test only reachable fallbacks.
- C5 (R22) `test/harness/analyzer-invariants.test.ts` covers analyzers only; do not add the lifecycle there. The new tests
  cover the same properties for the readable fixture and the CANARY variant: the saved IR parses with the Graph IR
  schema, ids are unique, two renders are byte-identical, no canary text outside labels.
- C6 (R23) "adds no text to the draw byte cap" is removed (a boolean holds no text); no test.
- C7 (R24) Exact port placement, node width `w`, height `h`, coordinates relative to the node, tolerance 0.5 px:
  NORTH ends have y = 0, SOUTH ends y = h (test the side by y only; `elk.port.side` may or may not be set). The spine
  end of a side is at x = w/2. A half holding k non-spine ends places them at x = j * (w/2) / (k + 1) (left half) or
  x = w/2 + j * (w/2) / (k + 1) (right half), j = 1..k, in increasing order of (other endpoint's IR node index, edge
  index). A side with no spine end (the first and last spine nodes) uses the same halves. Sink = a node with no
  outgoing edge in the IR. ELK children are in IR node order and ELK edges in IR edge order (as today). Port ids appear
  only inside the ELK input; tests may search IR, SVG and result text for them as delimited tokens.
- C8 (R25, replaces the aspect proxy) Seam: `mayPack(model, 'elk')` in `src/render/pack.ts` returns `false` for the model
  that `buildModel` makes from a graph with at least one `draw.spine` edge, and is unchanged for the same graph without
  `spine`. Drop the "aspect > 3" test.
- C9 (R17) The extra lifecycle geometry case (a spine with branches and back edges) stays.
- C10 (R17) The overall x spread of all spine node centres (including `@start`) is at most 2 px (each spine edge still
  1 px per R17).

Later addition: `jumpsInto: "allButOne"` on a state repeats any state like `repeatFinals` does for finals (W7 of `lifecycle-weight-and-colour.md`, which also adds box finals, tone-coloured arrows and `densityReason`).
