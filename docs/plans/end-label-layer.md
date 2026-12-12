# Plan: end labels on top, clear of boxes

Status: done 2026-12-12 (tag `end-label-layer`; six goldens moved through `snapshots:update`; Opus review: no HIGH or MEDIUM, 4 LOW fixed). Contract: `docs/knowledge/spec/end-label-layer.md`.
`guide-and-validate-text` (`ca05a6c`). Spec: `docs/knowledge/spec/end-label-layer.md`. Source: eye check of
`schema.ledger.dressed.svg` (`docs/loop/parked/schema-to-dressed-er-decisions.md`, picture leftovers).

## Verified facts (read-only, and a scratch model run on the current goldens)

- End labels are written inside each edge group, in the edge loop of `drawSvg` (`src/render/paint/paint.ts:331-343`);
  the body is `groups + edges + nodes` (`paint.ts:395`), so nodes cover them. Anchor: `pointAlong` (`paint.ts:41`),
  18 px or a third of a short route, 10 px to the left. `boxOf` (`paint.ts:162`) already holds every laid node box;
  mid-edge label boxes (`e.label`) and step marks are known in the same loop.
- End labels exist only in shape mode, so both engines reach this painter (`member-rows.md` section 1); `dot.ts` never
  draws them. `measureText` (`src/render/font.ts:138`) is deterministic and already used by tests.
- Goldens with an end label (`grep -l 'class="end-label"'` over `test/golden`, `fixtures`): exactly 6, the five
  `member-rows-sheet.*` and `schema.ledger.dressed.svg`. Scratch model of spec N1-N2 (script in the session scratchpad,
  reading the golden SVGs): ledger 7 of 28 labels under a box today, all 7 cleared by the right-side candidate, about
  7 more left touching mid-edge labels (`data-crowded="label"`); ELK sheets 1 label moves (1 px from its partner),
  Graphviz sheet 1 flips side. Adversarial renders (hub of 8 fks, both directions, self loop, 5 parallel edges; ELK
  and Graphviz, TB and LR): no label left under a box; only parallel and self-loop cases keep label-label overlap.
- Golden guards: `test/guide-and-validate-text/nothing-moves.test.ts` asserts no golden moves against
  `authored-retest-3` and will fail; the `member-rows`, `styles` and `routing-and-labels` guards already list the six
  as added or moved. `test/member-rows/painter.test.ts:397-475` pins today's spot on a plain two-node graph: unchanged
  by N3 (the first candidate is today's spot).

## Decisions

1. One layer after nodes for all end labels (P1-P3); nothing else changes paint order.
2. Search near the end (14 candidates: left then right, up to 36 px further, never past 45% of the route), first clear
   spot wins; otherwise least box overlap, then least label overlap (N1-N2). Never move layout, never drop text.
3. Report crowding as `data-crowded` in the SVG only; no tool result change (tool surface frozen).
4. Mid-edge labels and step marks are obstacles (they are text too); group titles are not.
5. Grid index plus a deterministic work cap (B1-B2), per rules "every loop has a cap".

## Tasks (estimates: output plus helper reports)

| #   | Task                                                                                                                                                                                                                                                                                                               | Est. |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---- |
| T1  | Tests first: `test-writer` (Sonnet) from spec section 5 into `test/end-label-layer/` plus `test/helpers/end-label-layer.ts`; red before T2 except T6, T13                                                                                                                                                          | 7k   |
| T2  | `src/render/paint/paint.ts` (and optional `src/render/paint/end-labels.ts`): collect end labels in the edge loop, place them after nodes (candidates, grid, cap, `data-crowded`), write the layer; benchmark 8,000 labels on a synthetic `Laid` in the scratchpad                                                  | 6k   |
| T3  | Guard: allow list of the six names in `test/guide-and-validate-text/nothing-moves.test.ts`; T12 guard file; then on a quiet machine (`uptime`): `npm run snapshots:update -- --reason "end-label-layer: end labels painted after nodes, nudged clear of boxes"`, then full `npm run check`; look at the ledger PNG | 3k   |
| T4  | Docs: one line in `member-rows.md` section 3 ("painted after nodes and nudged clear: `end-label-layer.md`"), one `docs/decisions.md` line, STATE byte-neutral, queue row done                                                                                                                                      | 2k   |
| T5  | Independent Opus review of the placement code (caps, determinism, hostile widths, frame offsets); each finding becomes a test                                                                                                                                                                                      | 7k   |
|     | Total                                                                                                                                                                                                                                                                                                              | 25k  |

Stop and report at 35k. Run `npm run check:changed` after T2 and T4; the full `npm run check` once before the commit.

## Acceptance

- Spec T1-T14 green; existing member-rows, schema-to-dressed-er, routing-and-labels and painter tests green unedited
  (only the nothing-moves allow list changes).
- Exactly the six goldens move, by `snapshots:update` with the reason above; `tools:cost` 9,003; always-loaded docs
  unchanged; no dependency or lockfile change.
- Eye check: in the re-recorded `schema.ledger.dressed` PNG every number is readable; the three named cases (the `1`
  above statement_lines/accounts/currencies, `0..*` under matches, the parent_id self-loop) are clear of boxes.

## Risks

- Mid-edge labels as obstacles mark about 7 ledger labels `crowded="label"`; they now paint over the mid labels
  instead of under the boxes. Acceptable (readable on halos); owner default O1.
- Behaviour change in default analyzer renders: `analyze_types` association multiplicities can move (positions only,
  no golden has one). Owner default O5.
- Page clip as box overlap uses the painter's own viewport; framed pictures add an offset that the test helper must
  read (frame-body `<svg>`). A wrong offset would show as T3 failures, not silent passes.
- The scratch model used the drawn (rounded) path, not the painter's raw points: exact moved counts may differ by one
  or two; the golden list does not.

## Owner defaults (taken; flip later if wanted)

- O1 Mid-edge labels and step marks are obstacles: yes.
- O2 Crowding reported in SVG (`data-crowded`), no result count: yes (a count is a tool-surface change).
- O3 Group titles are not obstacles: yes (the far-left currency line crossing "ledger" is a routing leftover).
- O4 No free spot: least-overlap candidate, not today's spot: yes.
- O5 Applies to every end label, analyzer renders included: yes.
