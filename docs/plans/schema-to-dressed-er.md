# Plan: dressed ER from analyzer IR

Status: done 2026-12-11 (review: no HIGH/MEDIUM, 4 LOW fixed with regression tests K10-K13; tool definitions unchanged; eye check go, hidden end numbers became queue row 48).

Queue row 46, estimate 60k. Spec: `docs/knowledge/spec/schema-to-dressed-er.md`. Source: `work/excalidraw-trial/COMPARISON-2.md` brief 08 (gap 5, proposal row 5); working files `work/excalidraw-trial/retest/08/` (`build.cjs` is the row-building script the helper had to write), pictures `ours2/08.png` vs `out-clean/08.excalidraw.png`.

## Verified facts

- Dressing already exists and is pure: `dressMembers(graph, analyzer, { threshold: 40, rowsPerNode: 40 })`, `src/graph/dress-members.ts:310`; `RowsInfo.reason` enum at :32; called only by analyzer renders, `src/m7a/run.ts:185` (schema, infra) and `src/symbols/render.ts:150` (types).
- Its merge is dressed-wins: `{ ...n.draw, ... }` at :343, `{ ...e.draw, ...patch }` at :358, `endLabels: { ...e.draw?.endLabels, head }` at :282. Analyzer IRs carry no `draw`, so the order never mattered until now.
- `member-rows.md` section 7: "`render_graph`, `transform_graph` ...: no dress; bytes unchanged". Decision `docs/decisions.md:48`: the undressed picture comes from `render_graph` on the saved IR. So auto-dressing in `render_graph` would reverse a decision; an opt-in field does not.
- The trial helper's script (`retest/08/build.cjs`) rebuilt exactly what dress builds (rows from `col.`/`flags.`, crow ends from `sourceCard`/`targetCard`) only because it needed `graph.draw` (title, takeaway, notes) plus node subtitles and emphasis, which only `render_graph` accepts.
- Graph draw schema: `GraphDrawSchema`, `src/ir/draw.ts:108-115` (has `legendLabels` max 24, `authored-kind-fixes.md` section 3). `ROLE_NAMES` at `src/ir/draw.ts:40` (person, frontend, edge, service, workflow, messaging, store, ...). Role slots 1..6 and fills: `shapes-and-ends.md:37`; classic has 7 `fills.kind` entries (`src/render/styles/classic.ts:28`, dark :157), so 6 distinct role fills.
- Schema analyzer groups one group per schema: `src/schema/index.ts:217-220` (`group:schema:<name>`, label = schema name). The ledger DDL of the trial has one schema, so "domain by schema" alone would not have coloured brief 08; domains therefore follow groups, which an agent can edit.
- Render file-name hash covers drawing fields, not attrs or provenance (`src/render/index.ts:185`); the dressed graph is what gets hashed, plus `dress` itself as a draw field.
- `render_graph` calls `renderGraph` at `src/tools/render-graph.ts:110` (items) and :137 (single); `transform_graph` renders via `renderGraphWithCycles` at `src/tools/transform-graph.ts:167`. The `graph` param description (`render-graph.ts:41`) lists draw fields.
- `npm run tools:cost`: 18 tools, 9,003 (limit 9,400). Always-loaded docs are at the 15,000-byte budget: `ir-schema.md` is not touched (precedent: `legendLabels` is not listed there either).
- Existing goldens of dressed analyzer renders: `test/golden/schema.shop.rows.svg`, `infra.compose-ports.rows.svg` (from `test/member-rows/sheets.test.ts:154-168`); `test/readable/other-tools-unchanged.test.ts` pins `render_graph` hashes; `test/member-rows/review-findings.test.ts:65` compares analyzer vs `render_graph` pictures.

## Decisions

1. **Where dressing happens:** in the IR render path of `render_graph` (single and items) and `transform_graph` render, before layout, only when `graph.draw.dress` is present; analyzer comes from `provenance.analyzer`. The analyzer emits nothing new; analyzer renders are unchanged.
2. **Surface:** one IR field `graph.draw.dress?: { numbers?: boolean, domains?: boolean }`; no new tool param. Cost: about 10 words in the `render_graph` `graph` description (well under the 397-token headroom) and one line in the catalog `graph-ir` entry.
3. **Merge on this path is author-wins per key** (new option of `dressMembers`, analyzer path keeps its call unchanged). This also makes dress idempotent, so the saved dressed `.json` re-renders to the same bytes.
4. **Domain fill:** one fill per top-level group, only when 2 or more groups hold dressed nodes; group input order picks roles `person, frontend, service, workflow, messaging, store` (slots 1..6) with `shape: box`; legend words come from group labels through `legendLabels` (author items win). Reuses role fills and legend: no new style tokens, no contrast pairs.
5. **Numbers:** `numbers: true` adds `1`, `0..1`, `0..*` end labels on schema fk edges next to the crow ends; off by default. Analyzer renders never show numbers.
6. **Currency-line bundling:** parked (layout/routing change, not cheap; the agent can already drop or restyle lookup edges, as `build.cjs` did with `style: dotted`).
7. **Legend "fk" kind words:** not in scope (kind entries may not be relabelled, L2); parked with the legend-words item.

## Tasks (estimates, output plus helper reports)

| #   | Task                                                                                                                                                                                                                                                       | Est. |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| T1  | Tests first: `test-writer` (Sonnet) from the spec section 9 into `test/dressed-er/` (no milestone codes); ledger fixture DDL with two schemas (`ledger`, `recon`), 10-12 tables, defaults/checks/comments canaries, at `test/fixtures/member-rows/ledger/` | 15k  |
| T2  | `src/ir/draw.ts`: `dress` strict object in `GraphDrawSchema`; `npm run schema:export`                                                                                                                                                                      | 4k   |
| T3  | `src/graph/dress-members.ts`: `merge: "author"` option, numbers, domains (group ancestry, role and shape, `legendLabels`), `RowsInfo` gains `reason: "no-facts"`, `domainsUnfilled`, `domainLabelsDropped`; analyzer call sites untouched                  | 14k  |
| T4  | Wire: `src/tools/render-graph.ts` (single and items) and `src/tools/transform-graph.ts` render path; `rows` in results; description words; catalog `graph-ir` line                                                                                         | 7k   |
| T5  | Golden `schema.ledger.dressed.svg` via `npm run snapshots:update -- --reason "new dressed ER golden"`; look at the PNG beside `out-clean/08.excalidraw.png`                                                                                                | 4k   |
| T6  | Docs: `member-rows.md` section 7 line (render_graph dresses only with `draw.dress`), `draw.md` line 17 pointer, one `docs/decisions.md` line, STATE                                                                                                        | 3k   |
| T7  | Independent Opus review of `dress-members.ts` changes (merge order, hostile attrs, caps); each finding becomes a test                                                                                                                                      | 12k  |
|     | Total                                                                                                                                                                                                                                                      | 59k  |

Stop and report at 84k (1.4x).

## Tests

Spec section 9, items 1-12, plus: analyzer-invariants harness extended with a `render_graph` + `dress` case on the schema fixture (no file text, valid IR, unique ids, determinism); `test/member-rows/sheets.test.ts`, `goldens-unchanged`, `other-tools-unchanged` and `review-findings` stay green untouched.

## Acceptance

- Brief 08 is reproducible without a script: `analyze_schema` → read saved IR → add `graph.draw` (title, takeaway, notes, `dress: { numbers: true }`) and node subtitles/emphasis → `render_graph` gives rows, PK/FK marks, crow ends, numbers, per-domain fills when the IR has 2+ groups.
- Without `dress`, every existing golden, file name and pinned hash is byte-identical; `npm run check` green; `tools:cost` <= 9,400; context budget test green with `ir-schema.md` unchanged.

## Goldens

- Added: `test/golden/schema.ledger.dressed.svg` (light, ELK because grouped).
- Moved: none. `schema.shop.rows.svg`, `infra.compose-ports.rows.svg` and all `render_graph` goldens must not move.

## Risks

- Domain fills reuse role slots: the legend keys are `role:*`; an author who also uses roles for meaning shares fills with domains (F4 keeps their node, but two meanings can share a colour). Accepted for v1; noted in the spec.
- Author-wins merge differs from the analyzer path's merge; kept as an option so analyzer bytes cannot move. Reviewer to check both paths.
- `provenance` is author-controlled: a hostile IR can claim `schema` and feed any `col.` text. Same trust level as `compartments` it could send directly; covered by the hostile tests.
- ELK layout with 2 domain groups may still give long currency lines (bundling parked).

## Owner decisions (parked, conservative defaults in place)

- O1 Numbers default: off (as recommended in COMPARISON-2 row 5). Flip = `numbers` absent means true.
- O2 Domain fill default inside `dress`: on, only with 2+ groups (no change to any picture without `dress`). Recommend keep.
- O3 Analyzer renders (`analyze_schema` with 2+ schemas) also get domain fills by default: not done (would move behaviour of a default render). Recommend a later trial.
- O4 Currency/lookup line bundling: parked.

## Amendment (loop, 2026-12-11)

Decision 1 is narrowed: tool definitions stay byte-identical (`npm run tools:cost` stays 9,003; no words added to the
`graph` description). `graph.draw.dress` is documented in the syntax guide `diagram_catalog` returns and in
`docs/knowledge/spec/draw.md`; a tool-text mention waits for the owner's tool-surface decision.

## Clarifications (2026-12-11)

Spec section 10 (K1-K9) settles the nine test-writer questions. One test edit: `test/schema-to-dressed-er/ir.test.ts` unknown-key loop pins `draw.dress.<key>` exactly (K3). W6 is tested as idempotence (K1); no IR file is saved beside renders.
