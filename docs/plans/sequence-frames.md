# Sequence frames (build plan)

Status: done 2026-12-04, tag `sequence-frames` (planned 2026-12-03, queue item 31; follow-ups in section 10). Branch `authoring-canvas` after `canvas-routing` (30b) or a branch cut from tag `canvas-core` (no shared file with 30b except `src/tools/m6.ts` and `validate-diagram.ts`: merge order 30b first). Contract for tests: `docs/knowledge/spec/sequence-frames.md`. Source: `work/excalidraw-trial/COMPARISON.md` gap 3 (brief 07: banner notes instead of frames, no activation or timing marks, no outcome colour, labels crossing lifelines; Excalidraw picture `out-clean/07.excalidraw.png` is the bar: tabbed alt/opt boxes with dashed else dividers, an activation bar, green/red/orange outcome arrows, a legend, step numbers, `[10 ms]` marks). Queue estimate 120k; planned at 118k; stop and report at 168k.

Acceptance (row 31): the card-authorization brief (07) fixture shows approve, decline, timeout and retry as framed branches with guards, an activation bar, outcome colours and a legend, in one `render_diagram` call; every live code has positive and negative fixtures; every existing sequence golden byte-identical; hostile-text and canary tests; tool definitions unchanged.

## 1. What was verified in the code (2026-12-03, tag `canvas-core`)

- `src/diagrams/sequence.ts` (215 lines): strict schema `{ title?, participants (1..24), messages (0..200) {from,to,text,kind?}, notes? (0..50) {over, text, after?} }`, drawn by the kit in the worker (`renderCustom` name `m6`); no layout seam, coordinates not integer (gap growth divides). Hash and file name come from the parsed spec (`hashParts: [kind, theme, v.spec]`), so a zod `.default()` would rename old files.
- `render_diagram` (`src/tools/m6.ts`) returns `{ kind, files, stats: { drawn, width, height, truncatedLabels }, warnings?, preview? }` for kit kinds; canvas and lifecycle branch out first. `validate_diagram` returns `{ valid: true, kind }` for kit kinds.
- `src/checks/engine.ts` `runChecks` takes `RunOptions.cap` (canvas K11). `CANVAS_COLOURS[name][theme] = { fill, stroke, text }` in `src/diagrams/canvas.ts` passes contrast in both themes.
- Mermaid export has its OWN `SequenceSpec` (`src/mermaid/specs.ts`, note field `afterMessage`, not `after`): the "shared contract" already differs, so the render kind can grow without touching the exporter.
- Goldens holding sequence output: `m6.sequence.{light,dark}.svg`, `line-style.sequence.line-{light,dark}.svg`, `m8.sequence.mmd`. Tests: `test/m6/*` (`gt-specs.ts` has `sequence`, `sequence-no-messages`).

## 2. Decisions (owner may reverse the ones marked [owner]; section 9)

- S1 [owner] **Extend the existing `sequence` kind, no new kind.** Frames belong to sequence diagrams; a second kind would split the catalog and cost enum tokens. Every new field is optional; a spec without them parses to the same object and draws the same bytes.
- S2 [owner] **Frames are nested items in `messages`, not index ranges.** An item is a message, a frame (`{ frame: "alt", guard, messages: [...], else: [{ guard, messages }] }`) or an inline note (`{ note, over }`). Nesting is balanced and frames cannot cross by construction, so "unbalanced nesting" and "frame crossing" are impossible (schema shape, stated in the spec) instead of live checks; the agent never counts message indexes. Paths are tree paths (`messages[2].else[0].messages[1]`).
- S3 **Activation by message flags** (Mermaid's `+`/`-`): `activate: true` opens a bar on the target, `deactivate: true` closes the sender's innermost bar. Branch-aware: each `else` branch of `alt`/`critical` starts from the frame-entry state; after the frame the state is the last branch's. Checks catch the mistakes.
- S4 [owner] **Rich mode.** The new label placement (left at the arrow's start, a page-colour backing behind any lifeline it crosses) and all new marks apply only when the spec uses a new feature (spec section 3 lists the triggers). Old specs keep today's centred labels and bytes. Alternative: rich placement for all specs, moving 4 goldens through `snapshots:update`.
- S5 **Named colours only** (canvas palette, `stroke` for lines and labels, `fill`/`text` for notes): no hex, so no contrast codes. Legend authored (canvas K7) with the same three honesty codes.
- S6 [owner] **No patching for sequence.** Full send only: a 60-message spec is about 3k tokens and messages have no ids; ids on every item would double the spec. Revisit after the retest (35).
- S7 [owner] **Mermaid export of frames is out** (follow-up about 15k: `alt/else/opt/loop/par/and/critical/option/break/end`, `activate`). `export_mermaid` rejects the new keys as unknown keys, as today.
- S8 **Checks are spec-phase only**, run in both tools; clipping stays in `stats.truncatedLabels`. Every sequence result (old specs too) gains `checks`; files and `stats` of old specs are unchanged. `validate_diagram` gains `{ valid: counts.error === 0, kind, checks }`.
- S9 **Layout seam:** `layoutSequence(spec, theme)` is factored out of `renderSequence` with the same arithmetic in the same order (goldens are the guard); frames, bars and rich labels add rows and rects only when used.

## 3. Scope

In: `src/diagrams/sequence.ts` (schema, raw pre-check, flatten), `sequence-layout.ts` (seam, frames, bars, rich labels), paint stays in `sequence.ts`; `src/diagrams/sequence-checks.ts`; `checks` in the `render_diagram` kit path for `sequence` (`src/tools/m6.ts`) and in `validate-diagram.ts`; syntax note `docs/knowledge/syntax/sequence.md` (at most 1,500 tokens, one example with frames; drop the "Not supported" line items that now exist); catalog row text; fixture `test/fixtures/sequence/card-authorization.json`; new goldens; one line per decision in `docs/decisions.md`.
Out: Mermaid export of frames (S7), patching (S6), hex colours, `create`/`destroy` lifelines, participant shapes (actor, database), `ref` frames, a new tool or tool input.

## 4. Tasks (`npm run check:changed` after each; full `npm run check` once before the commit, quiet machine)

| #   | task                                                                                                                                                                                                        | src lines | tokens | model                    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------ | ------------------------ |
| 0   | test-writer: tests from `spec/sequence-frames.md` only, failing first (schema, over-cap, every check row, layout invariants on the seam, old-spec bytes, hostile, canary, determinism); one writer          | 0         | 24k    | Sonnet helper            |
| 1   | Schema: item union by own key (`frame`, `note`, else message), depth and count pre-check, flatten to rows with paths; `after` over flattened messages; no `.default()`                                      | ~120      | 14k    | Sonnet                   |
| 2   | `sequence-checks.ts`: ten rules through the engine (`cap`); `checks` and warning in `render_diagram` and `validate_diagram`                                                                                 | ~130      | 16k    | Sonnet                   |
| 3   | `layoutSequence` refactor (goldens unchanged first, commit nothing yet), then frame rows, tabs, dividers, spans, activation bars, rich labels with backing, colours, time marks, numbers, legend            | ~230      | 30k    | Sonnet                   |
| 4   | Syntax note, catalog text, decisions lines, card-authorization fixture (content from `BRIEF.md` 07, invented data), goldens via `snapshots:update`, `tools:cost` measured; lead eye check vs `out-clean/07` | ~20       | 12k    | Sonnet + Opus `lead`     |
| 5   | Opus review: tree paths and check results (canary), activation state across branches, byte identity of old specs, bounds; each finding a regression test; fixes                                             | ~40       | 18k    | Opus `reviewer` + Sonnet |
| 6   | Full check, commit `Sequence frames: ...`, tag `sequence-frames`, `STATE.md`                                                                                                                                | 0         | 4k     | Sonnet                   |

Total about 118k. Checkpoint after task 3: at 90k or more, stop and report.

## 5. Goldens

- Moves: none. `m6.sequence.*`, `line-style.sequence.*`, `m8.sequence.mmd` and every other golden stay byte-identical; any moved byte stops the task (task 3 runs the golden tests right after the refactor, before adding features).
- New through `npm run snapshots:update -- --reason "sequence frames: ..."`: `test/golden/sequence.frames.{light,dark}.svg` (FRAMES fixture), `test/golden/sequence.card-authorization.light.svg`.
- Tests that may need expectation edits (list each in the commit): exact-shape assertions on sequence `render_diagram` / `validate_diagram` results in `test/m6/` (new `checks` key), catalog text tests.

## 6. Tool-cost delta (cap 9,400; 8,998 measured after the canvas)

**0 tokens.** `sequence` is already in `KIND_IDS`; `spec` is `z.unknown()`; no description word changes. The format lives in `docs/knowledge/syntax/sequence.md`, served on demand by `diagram_catalog`. If `npm run -s tools:cost` moves at all, stop and report. Rows 32-35 keep the full 402 tokens of headroom.

## 7. Risks (highest first)

1. **Byte identity of old specs** through the refactor (S9). Controls: refactor first, goldens and `gt-specs` green before any feature; rich triggers tested with `numbered: false` and `legend: []` (not triggers).
2. **Spec text in results.** Items carry codes, fixed hints and tree paths only; the canary runs through both tools and both themes.
3. **Activation semantics across branches** (S3): the rule is fixed in the spec with fixtures; Opus review checks it against the drawing.
4. **Picture width** with nested frames over 24 participants: frames inset 10 px per level, depth capped at 4; benchmark the over-cap-minus-one spec (24 participants, 200 messages, 50 frames, depth 4) under the render timeout.
5. **Result-shape change** (`checks` on every sequence result) may break exact-equality tests; edits listed in the commit.

## 8. Not verified

Whether the worker's stats channel can carry layout facts (not needed: all codes are spec-phase). Whether `CANVAS_COLOURS` can be imported into the worker bundle without pulling canvas code (else move the table to `common.ts` in task 3; no behaviour change).

## 9. Owner points (defaults let the work proceed)

- OS1 Extend `sequence`, no new kind (S1): **yes**.
- OS2 Frames as nested items, not index ranges (S2): **yes**.
- OS3 Rich label placement only when new features are used, old pictures unchanged (S4): **yes**. Alternative: everywhere, 4 goldens move.
- OS4 No patching for sequence (S6): **yes**.
- OS5 Mermaid export of frames deferred (S7): **yes**; about 15k when wanted.
- OS6 `checks` added to every sequence result, old specs included (S8): **yes**.

## 10. Picture follow-ups (from the golden check, none blocking)

- An opaque note hides the activation bar it overlaps (the idempotency note over the card authorization bar).
- Divider dashes are painted over activation bars.
- A guard pushed right of a bar leaves a wide gap after the frame tab (second `break` frame).
- Not drawn, compared with the Excalidraw 07 picture: side panels (latency budget, response codes), participant colours, thick emphasis on the happy path. For `authored-retest` or a later item.
