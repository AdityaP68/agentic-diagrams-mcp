# Process kind (build plan)

Status: done 2026-12-10 (tag process-kind). Planned 2026-12-04, queue item 27, re-scoped by `authoring-canvas.md` K1 / OK1: a thin semantic layer (a `process` spec with BPMN node types and the C4 checks, lowered to a canvas spec). No lane layout code, no spike. Contract for tests: `docs/knowledge/spec/process.md`. Sources: `authored-diagrams.md` B5, C4, D5. Queue estimate 50k (K1); planned at 55k; stop and report at 77k. Runs after `matrix-styling` (row 33) is committed; drop it if the retest (35) shows the canvas is enough (K1).

Acceptance (row 27, re-scoped): the PURCHASE fixture (lanes, two boundary events, rework, outcomes) renders in one `render_diagram` call; every live C4 code has a positive and a negative fixture; every existing golden byte-identical; hostile, canary, bounds and determinism tests; tool definitions at most 9,400 (measured 8,998 on 2026-12-04, about +4 here).

## 1. Verified in the code (2026-12-04, branch `matrix-styling`, HEAD 9f431c0)

- `render_diagram` (`src/tools/m6.ts`): `kind: z.enum(KIND_IDS)` and the description lists `KIND_IDS`; `spec: z.unknown()`. Canvas branches to `renderCanvas` (`src/tools/canvas-render.ts`) before `validateCustomDiagram`; lifecycle branches after it.
- `renderCanvas` takes a raw spec (full or patch), parses it, calls `renderCustom({ name: 'canvas', payload: { spec, theme, budgetEnd }, stem, hashParts, sourceText, ... })` and reads `stats.findings` (all canvas phases) from the worker. A process renderer can call `renderCustom` the same way with the lowered spec and its own stem, hash and source; `resolveSpec`/`readBase` are not needed.
- `src/checks/engine.ts` already has `RunOptions.cap` (canvas uses it); `canvasChecks(spec, theme, layout?)`, `canvasSummary`, `canvasStats` exported from `canvas-checks.ts`.
- `parseCanvas` and the `Id` rule `^[A-Za-z0-9_-]{1,64}$` (no `@`): lowered ids need prefixes, hence process ids are capped at 56.
- Canvas has `tail: "circle"`, `exit: "s"`, `style: "thick"`, shapes `bullseye`, `diamond`, `pill`, `box`; no `queue` shape (mapped to a dashed pill).
- `validate_diagram` (`src/authoring/validate.ts`) branches per kind after `validateCustomDiagram`.
- Catalog: `src/catalog.ts` rows (`rows('behavior', ['C'], 'canvas', ['canvas'])`), `src/catalog-tools.ts` (`swimlane` inline `asKind('canvas')`, `bpmn` noInline names "flowchart or canvas"), generated `docs/knowledge/diagram-catalog.md` (`npm run catalog:matrix`, pinned by `test/m9/catalog.test.ts`), `test/agent-friction/catalog-inline.test.ts` pins the tool groups (lines 54-55) and inline routes (line 164: swimlane -> canvas).
- `plugin/skills/diagrams/SKILL.md` does not list kinds (line 15 is generic); nothing there needs a change for a new kind.

## 2. Decisions (owner may reverse the ones marked [owner]; section 8)

- P1 [owner] **Placement by longest path, bumped on collision** (spec section 2): lane = row, column = 1 + the largest predecessor column, rework and message flows ignored, back edges cut by a spec-order DFS; a taken cell pushes the node right. Deterministic, no options. Alternative: let the agent give `col` hints (more schema, more tokens).
- P2 [owner] **Boundary events are not boxes.** The event's one outgoing flow leaves the host's lower border (`exit: "s"`) with a circle tail, thick line, label = event label plus `(after X, continues)`. This puts the event on the task border with existing canvas parts. Alternative: a canvas change for real border circles (out of a thin layer).
- P3 **Legend generated from the features used**, fixed words, never authored; canvas legend checks then cannot fire (lowering invariant, tested).
- P4 **One edge per flow, same index**, so canvas edge paths map back to `flows[k]` without a table; boxes map through `boxNode`.
- P5 **Canvas layout findings are reported with canvas codes and process paths** (spec section 5); unmapped paths go to `(root)`, never dropped.
- P6 [owner] **Saved source is the process spec**, not the lowered canvas; patching a process picture is out (send the full spec again). Alternative: also save the lowered canvas so an agent can finish by canvas patch.
- P7 [owner] **`audience` field (default `business`)** exists only to run `process-wait-has-sla` for `ops` (C4). Alternative: drop the field and run that check for everyone as `info`.
- P8 [owner] **Catalog: new row `process`; `swimlane` keeps its inline route to `canvas`** (pinned by `catalog-inline.test.ts`). Switch `swimlane` (and the `bpmn` noInline text) to `process` after the retest (35).
- P9 Current default style and font (canvas K12); the look for process kinds stays the parked owner question (queue row 27 note).

## 3. Scope

In: `src/diagrams/process.ts` (schema, raw pre-check), `process-lower.ts` (placement, boxes, edges, legend, path maps), `process-checks.ts` (seven rules through the engine with `cap`), `src/tools/process-render.ts` (lower, `renderCustom` with the canvas worker, map findings, result); `KIND_IDS` entry in `src/diagrams/index.ts` and the `validateCustomDiagram` parse branch; `process` branches in `src/tools/m6.ts` and `src/authoring/validate.ts`; catalog row in `src/catalog.ts` and `src/catalog-tools.ts`, regenerated `diagram-catalog.md`; syntax note `docs/knowledge/syntax/process.md` (one valid example, at most 1,500 tokens, first JSON block walkable for `unknown-keys.test.ts`); one line per decision in `docs/decisions.md`; goldens.
Out: pools and message flows between pools, data objects, compensation, event subprocesses, signal and escalation events, full BPMN XML import or export (`analyze_bpmn` stays), patches on process pictures, audience views, Mermaid export, any change to `src/diagrams/canvas*.ts` or `src/render/canvas/`.

## 4. Tasks (`npm run check:changed` after each; full `npm run check` once before the commit, quiet machine)

| #   | task                                                                                                                                                                                            | src lines | tokens | model                    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------ | ------------------------ |
| 0   | test-writer: tests from the spec only, failing first (schema paths, placement facts, every check row with its negative, mapping, invariant, hostile, canary)                                    | 0         | 13k    | Sonnet helper            |
| 1   | `process.ts`: schema, type-gated fields, boundary rules, pre-check; `KIND_IDS`, parse branch                                                                                                    | ~120      | 7k     | Sonnet                   |
| 2   | `process-lower.ts`: rank graph, DFS back edges, ordered placement with bump, too-wide issue (called by `parseProcess`, spec C3), boxes, edges, legend, `boxNode`, `mapCanvasFindings` (spec C2) | ~150      | 9k     | Sonnet                   |
| 3   | `process-checks.ts` and `process-render.ts`; `m6.ts` and `validate.ts` branches; finding map                                                                                                    | ~170      | 10k    | Sonnet                   |
| 4   | Catalog row, `catalog:matrix`, syntax note, decisions, PURCHASE goldens, `tools:cost`; lead eye check of the PURCHASE picture                                                                   | ~15       | 6k     | Sonnet + Opus `lead`     |
| 5   | Opus review: placement bounds and determinism, id prefixes, path map (no text in results), invariant; each finding a regression test; fixes                                                     | ~25       | 8k     | Opus `reviewer` + Sonnet |
| 6   | Full check, commit `Process kind: ...`, tag `process-kind`, `STATE.md`                                                                                                                          | 0         | 2k     | Sonnet                   |

Total about 55k. Checkpoint after task 3: at 42k or more, stop and report.

## 5. Goldens and tests that may change

- Moves: none expected. Canvas code is not touched; every existing golden stays byte-identical (a moved byte stops the task).
- New through `npm run snapshots:update -- --reason "process kind: purchase approval"`: `test/golden/process.purchase.light.svg`, `process.purchase.dark.svg`.
- Expectation edits (list them in the commit): `test/agent-friction/catalog-inline.test.ts` tool-group list gains `render_diagram,validate_diagram|process`; catalog counts in `diagram-catalog.md` (regenerated); any loop over `KIND_IDS` that pins its length.

## 6. Overlap with the matrix-styling work in progress

`matrix-styling` edits `src/tools/m6.ts` (a `comparison-matrix` checks branch), `src/authoring/validate.ts` (same) and `src/diagrams/comparison-matrix.ts` / `matrix-*.ts`. This plan adds a `process` branch to the first two files: start only after that commit lands, then re-check section 1 (branch order in `m6.ts`, the `checks` result wiring, `RENDER_ITEMS` / `VALIDATE_ITEMS`) and the `tools:cost` baseline (matrix expects 8,998 unchanged). Both append to `docs/decisions.md`. No other shared file.

## 7. Risks (highest first)

1. **Placement quality.** Longest-path columns with bumps can make wide pictures (PURCHASE is 7 columns) and long back arrows; the canvas router handles routing, but the picture is only as good as the grid. Lead eye check in task 4; the retest (35) judges.
2. **Text leaks through the path map** (a canvas finding carrying a lowered id or label): items carry codes, fixed hints and mapped index paths only; canary through both tools.
3. **Lowering produces an invalid canvas spec** (caps, label lengths, id rule): guarded by the type caps in section 1 (boundary label 36, `after` 24, ids 56) and the property test.
4. **Heuristic verb check** (`process-step-verb-object`) misfires on some labels: warn only, fixed suffix list, examples in the syntax note.
5. **Result shape** adds a new kind only; no existing result changes.

## 8. Owner points (defaults let the work proceed)

- OP1 Longest-path placement, no column hints (P1): **yes**.
- OP2 Boundary events as a circle tail on the host's lower border, not separate boxes (P2): **yes**.
- OP3 Saved source is the process spec; no patching of process pictures (P6): **yes**.
- OP4 `audience` field only for the ops SLA check (P7): **yes**. Alternative: no field, check as `info` for all.
- OP5 `swimlane` stays routed to `canvas` until the retest (P8): **yes**.
- OP6 Plan 55k against the queue's 50k: **accept**.
- Parked, not built: a skill line naming the `process` kind waits with the parked skill text (`docs/loop/parked/agent-friction-text.md`, branch `park/agent-friction-text`); it needs the same owner OK to regenerate `.claude/agents/docs-page-writer.md`. Add one line there when this item is committed. Nothing in this plan reads `SKILL.md`.
