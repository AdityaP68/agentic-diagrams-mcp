# Lifecycle weight and colour (build plan)

Status: planned 2026-12-12 (lead), re-checked 2026-12-16 against tag `harness-efficiency` (9410c1f, row 51 and the
harness row landed). Queue row 52, estimate 60k, stop and report at 84k. Contract:
`docs/knowledge/spec/lifecycle-weight-and-colour.md` (its "Conventions" block is binding for the test-writer). Source:
`work/excalidraw-trial/COMPARISON-3.md` brief 10 (ranked item 5). Branch `lifecycle-weight-and-colour` from tag
`harness-efficiency`. Row 51 added `panels` to the same files; this row touches different fields only (layout, state,
edge draw, density) and never panels, legend, notes or the frame.

Acceptance: (1) box finals, `jumpsInto`, `toneArrows`, `densityReason` per spec W1-W19; (2) Graph IR `EdgeDraw.tone`
painted by ELK and Graphviz, schema exported; (3) no existing golden moves, three added, one registry entry; (4)
tools:cost 9,003, tool definitions byte-identical, always-loaded docs unchanged (`ir-schema.md` not edited: `draw.md` is
the contract), no new dependency, no style token added (spec hashes unchanged); (5) Opus review of the edge-tone paint
path and the repeat rule, findings as tests; (6) the lead looked at the light and dark PNGs of the worked example.

## 1. Verified in the code (tag `harness-efficiency`, read-only, 2026-12-16)

- `LifecycleSchema` (`src/diagrams/lifecycle.ts`): strict `Layout { spine, repeatFinals }` (line 53), `State` with
  `tone` (line 30), top-level `noFinalReason: label(120)` (line 73) is the pattern for `densityReason`; `panels` (row 51)
  sits after `layout` and is not touched.
- `planLifecycle` (`src/diagrams/lifecycle-layout.ts` line 105): repeated finals are one loop over states using
  `arrivals`, inside `if (layout?.repeatFinals === true)`, which also builds `spineInto`. Drift fix: T2 hoists
  `spineInto` out of that `if` and runs the loop when `repeatFinals` is on OR any state has `jumpsInto`; the per-state
  condition becomes W7. `canonicalSource`, R11 fallback (skips the initial state), copy order and ids reused as is.
- `lowerLifecycle` (`src/diagrams/lifecycle-lower.ts`): `SHAPES.final = 'bullseye'` (line 48); state draw built at
  lines 91-101; final copy draw inline at line 120; non-happy edge draw at lines 149-155 (`LoweredEdge.draw` type at
  line 29 gains `tone`; W10 adds it after `style`). Panels are the last key of graph `draw` (line 178), untouched.
- `lifecycle-density` (`src/diagrams/lifecycle-checks.ts` ~line 179) runs for all three audiences (no `audiences`
  filter); `lifecycle-final-marked` returns early on `noFinalReason` (line 162): same idiom for `densityReason`.
- Stats (`src/tools/lifecycle-render.ts`): `jumps` = `plan.copies.length`, so the two new copies count there; no new
  stat key. File names come from `contentHash` of the lowered IR, so `densityReason` cannot reach them.
- `EdgeDrawSchema` (`src/ir/draw.ts` line 174) has no tone; `MEdge` mapping in `src/render/model.ts` ~line 252 (add
  `tone` after `spine`). `edgeLook` (`src/render/draw/tokens.ts` line 55, `MarkerId = 'e'|'u'|'h'|'m'`) is shared by the
  ELK painter (`src/render/paint/paint.ts` ~line 262) and Graphviz (`src/render/dot.ts` line 101, which writes
  `color=` whenever `look.color !== t.edge`; Graphviz colours the arrowhead itself).
- Drift fix (markers): lifecycle pictures are shape mode. There arrowheads come from `legacy(ids)` in `paint.ts`
  (~line 359, `e`,`u` then `h`,`m` when used) plus `endMarkers().defs(paint: Record<EndKey, string>)` in
  `src/render/draw/ends.ts` (`EndKey = 'e'|'u'|'h'|'m'`, `KEYS` set checked by `endMarkerId`). T3 adds keys `w` (warn)
  and `b` (bad) to `MarkerId`, `EndKey`, `KEYS` and both def writers, appended after `m`, written only when used, in
  shape mode and the plain draw branch alike.
- Drift fix (colours): `hlStroke`/`redStroke` are style tokens reached as `m.theme.tokens.kit.hlStroke|redStroke`
  (values in `src/render/styles/classic.ts`, `line.ts`; contrast-gated in `KIT_LINES`, `contrast.ts` line 194). Classic
  light `#b45309`/`#b91c1c`, dark `#fbbf24`/`#fca5a5`; line light `#227702`/`#c62828` (green, hence W13).
- Drift fix (W13): `shapeBacked` exists only on the style spec (`src/render/styles/spec.ts` line 131, set in
  `line.ts`); `Theme` (`src/render/theme.ts`) does not carry it. T3 adds a non-token `Theme.shapeBacked: boolean`, set
  where the theme is resolved from the style (theme.ts ~line 80). Not a token, so `style-spec-hashes.json` stays.
- `contentHash` (`src/render/index.ts` ~lines 243-257): edge `'d'` part appends head/tail, endLabels, `'spine'` only
  when present; `tone` goes last, same rule.
- `render_graph` takes `graph: z.unknown()` (`src/tools/render-graph.ts` line 37): the IR schema is not part of the
  tool definitions, so `EdgeDraw.tone` leaves tools:cost and `TOOLS_SHA` unchanged.

## 2. Decisions ([owner] = reversible default taken, not asked)

- D1 Box finals are opt-in now; default after the next trial. [owner]
- D2 Box finals are page-coloured (`neutral`), not grey: no grey fill exists in the IR vocabulary, and adding one is a
  style-token change that moves the spec-hash pins. Badge `final` kept so shape and colour are not the only cue. [owner]
- D3 Arrow colour only for `warn` and `bad` targets, never happy edges; `good` and levels stay ink. [owner]
- D4 Edge tone is a Graph IR field (`warn | bad`), not a lifecycle-only paint trick, so the saved IR redraws the same.
  No legend entry for edge tone (the target state's tone entry names it). [owner]
- D5 `jumpsInto` is per state with one value `"allButOne"`, any state type; under 2 sources it is a silent no-op.
- D6 `densityReason` silences `lifecycle-density` entirely (as `noFinalReason` does for `final-marked`). [owner]
- D7 Guides: `docs/knowledge/syntax/lifecycle.md` and `graph-ir.md` gain one short line each (tool results, not
  definitions); `render_graph` description not touched (it would change the tool definitions).
- D8 (new) `shapeBacked` reaches the painter as a `Theme` boolean, not by passing the style spec into `edgeLook`.

## 3. Tasks (output tokens incl. helper reports)

| #   | task                                                                                                                      | est |
| --- | ------------------------------------------------------------------------------------------------------------------------- | --- |
| T0  | plan + contract (lead), re-check 2026-12-16                                                                               | 8k  |
| T1  | test-writer (one black-box writer) from the spec: W1-W25, fixture `transfer-weighted.json`, one registry entry (below)    | 14k |
| T2  | lifecycle: schema keys, `planLifecycle` hoist + W7 condition, lowering of box finals and edge tone, density early out     | 9k  |
| T3  | IR + paint: `EdgeDraw.tone`, `MEdge.tone`, schema export, `contentHash`, `edgeLook`, `w`/`b` markers, `Theme.shapeBacked` | 9k  |
| T4  | guides (two lines) and spec pointers (`lifecycle.md`, `draw.md`, `state-machine-readability.md`)                          | 3k  |
| T5  | goldens (step below), `golden:pairs` PNGs, lead eye check of light and dark, record the picture size                      | 5k  |
| T6  | independent Opus review of T3 and the W7 repeat rule; findings as regression tests                                        | 6k  |
| T7  | fixes, `npm run gate`, commit and tag with `loop:commit`, STATE, decisions, parked note                                   | 4k  |
| T8  | buffer (allowed-key hint texts, worked-example recount)                                                                   | 2k  |
|     | total                                                                                                                     | 60k |

Golden registry (T1, in `test/helpers/golden-moves.ts`, append after `harness-efficiency`; no guard lists to edit):

```text
{ item: 'lifecycle-weight-and-colour', base: 'refs/tags/harness-efficiency', moved: [],
  added: ['test/golden/lifecycle.transfer.weighted.dark.svg', 'test/golden/lifecycle.transfer.weighted.ir.json',
          'test/golden/lifecycle.transfer.weighted.light.svg'] }
```

The item's guard is `test/lifecycle-weight-and-colour/goldens-and-surface.test.ts` (W23, W24) using
`goldenProblems(ITEM, readGoldenChanges(baseOf(ITEM)), { exact: true })` per the harness-efficiency contract.

Golden step (T5, quiet machine, `uptime` first): `npm run snapshots:update -- --reason "lifecycle weight and colour:
three new goldens of transfer-weighted" --files test/lifecycle-weight-and-colour/goldens-and-surface.test.ts` (plus the
example test file if the goldens are written there); then `git diff --name-status refs/tags/harness-efficiency -- test/golden
fixtures` plus untracked must list exactly the three `A` names above; `npm run golden:pairs -- --base
refs/tags/harness-efficiency` for the PNGs; then one `npm run gate` (a guard red in the writing run is expected, judge
on the gate run). Commit: `npm run loop:commit` (dry run), check the list (src, test incl. fixture and goldens, schema,
docs/knowledge, this plan, `docs/snapshot-changes.md`), then `npm run loop:commit -- --apply --message-file <file>
--tag lifecycle-weight-and-colour`.

## 4. Picture size (the tall shape)

The readable golden (same spec without the four features, light) is 1639x3976; the trial picture was 1706x3978.
`toneArrows` and `densityReason` change no geometry (colour, class and marker only; `densityReason` never reaches the
IR). `finalShape: "box"` and `jumpsInto` do: a box final is smaller than a bullseye sized around its label (ring gap
12), and `jumpsInto` adds two small pill copies and moves two arrivals. Expect a slightly smaller or equal width and a
similar height; not predicted by hand, not asserted. The tall shape comes from the 10-edge spine and is not addressed
by this row. T5 records the measured size here and in the parked note.

## 5. Risks

- Worked-example counts (spec section 7) are hand-computed; toned edges (16: 12 warn, 4 bad) re-checked against the
  fixture on 2026-12-16; copies and edges are confirmed by T1 against the rules before the goldens.
- Tests that assert the exact allowed keys of `layout` or `EdgeDraw` texts need the new names (T8; none found on
  2026-12-16 that pin the full list).
- `kit.redStroke` in classic is close to the `highlight` red; lifecycle uses no highlight, a plain IR could mix them.
- `ir-schema.md` (always loaded, byte size pinned by four guards) lists edge draw fields and will not name `tone`.
- Guide size: if a test caps `syntax/lifecycle.md` or `graph-ir.md`, the one line is shortened, never the cap raised.

## 6. Owner defaults (parked in `docs/loop/parked/lifecycle-weight-and-colour-decisions.md`)

1. Box finals opt-in; default after the next trial (D1).
2. Box finals white (`neutral`) with the `final` badge, not grey (D2).
3. Arrows coloured for `warn` and `bad` targets only, happy path stays ink (D3).
4. No legend entry for coloured arrows (D4).
5. `densityReason` silences the density warning fully (D6).
6. The tall shape stays (section 4); a wider layout is a separate row if wanted.
