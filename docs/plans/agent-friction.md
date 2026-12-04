# Agent friction and authored discoverability (build plan)

Status: planned 2026-12-04, queue rows 24 (`agent-friction`) and 32 (`authored-discoverability`) as one item. Branch `agent-friction`, cut from the `sequence-frames` tag (04ff2e5); plan and spec re-checked against it (section 6). Contract for tests: `docs/knowledge/spec/agent-friction.md`. Queue estimates 70k + 40k = 110k; planned at 100k; stop and report at 154k. Highest risk (Opus review): the unknown-key hint path (schema walk, no input text in `hint`).

Done 2026-12-04, except the skill, command and page-writer text with its consistency test: that half is on branch `park/agent-friction-text` (commit 6c4c34c) until the owner allows regenerating `.claude/agents/docs-page-writer.md`.

Acceptance: unit tests on the error texts green; the consistency test (spec section 3) green; the catalog inline test (spec section 2) green; `npm run tools:cost` unchanged at 8,998 (at most 9,400); `npm run check` green.

## 1. Row 24 claims checked against the code (2026-12-04)

- True: `plugin/commands/diagram.md:8` asks for `diagram_catalog`, then `diagram_catalog` and `validate_diagram` before rendering. `docs/knowledge/syntax/graph-ir.md:3` says "Check it first with `validate_diagram`". The skill (`SKILL.md:58`) already says render directly: the policy conflicts.
- True: unknown keys do not list allowed keys. `src/errors.ts` `issuesFromZod` and `src/diagrams/common.ts` `issuesFromZod` pass zod's `Unrecognized key: "x"`; canvas (`canvas.ts:285`) says `a key of this object`. Only `render_data_structure` lists them (`src/ds/schema.ts:281`, `only these fields: ...`).
- Outdated: "every node as a labelled box" in `SKILL.md:70`, `graph-ir.md:50` and the `mermaidGraph`/`graphIr` notes in `src/catalog-tools.ts:45,60`. `draw.shape` has 13 shapes (`src/ir/draw.ts:12`), `draw.compartments` rows and crow ends (`head`/`tail`) exist; state machines have the `lifecycle` kind, lanes the `canvas` kind.
- Wrong: "use a horizontal `bar`" (`SKILL.md:69`): `BarSchema` (`src/diagrams/chart-xy.ts:71`) has no orientation; there is no horizontal bar.
- Half true: "reduce over 40 nodes" (`SKILL.md:67`). `analyze_imports`, `analyze_calls`, `analyze_types` (and `transform_graph` renders) collapse past 60 nodes by default (`detail: "readable"`, `src/graph/readable.ts:10`, `src/tools/m4-shared.ts`); `render_graph` with a hand-written IR does not collapse. Keep the advice for hand-written graphs only.
- Outdated: `diagram-types.md` "the PNG shows names only": analyze_types pictures draw field and method rows (member rows). `diagram-calls.md`: options and the five reason codes match the code (`depth` default 3, max 20); only the format changes (hand-off).
- Not in the skill: `lifecycle`, `canvas`, `draw` title and takeaway, `draw.shape`, member rows, sequence frames (`SKILL.md:44` still shows flat messages only; frames, inline notes, activation, `numbered`, `legend` landed in 04ff2e5 and `docs/knowledge/syntax/sequence.md` documents them).
- Row 32 true: `swimlane` is `analyzer('analyze_bpmn')` only (`catalog-tools.ts:118`); `state-machine` is `mermaidGraph` (boxes); `er-diagram` and `class-diagram` name analyzers plus `export_mermaid`, never the member-row route.
- Tests that pin current text: `test/m9/catalog.test.ts:77` (notes of `flowchart`, `decision-tree`, `state-machine`, `c4-context`, `mind-map` match `/box/`), `test/explicit-use/skill-and-evals.test.ts` (four shapes, under 9,000 bytes; skill is 6,876), `test/docs-guards/prompts.test.ts` (page-writer prompt embeds the skill verbatim with its sha256), `test/e2e/plugin.e2e.test.ts` (command front matter, tool names exist), `test/explicit-use/failures.test.ts` and `src/record.ts:202` (parse `expected` of unknown keys: so `expected` stays, the list goes in `hint`).

## 2. Decisions taken here (owner may reverse; section 8)

- F1 Allowed keys go in `hint` (and so the headline), not `expected`: usage-report patterns stay stable and `hint` is never recorded.
- F2 Keys come from walking the zod schema along the issue path (zod 4 `_zod.def`: object shape, array element, optional/nullable/default/readonly/pipe-in), bounded and memoized, in a new `src/ir/allowed-keys.ts`; both mappers take an optional `schema` argument; unresolved means a fixed fallback text. The `sequence` kind has no `def.schema` since 04ff2e5 (`KindDef` `parse` variant, items parsed one by one): `sequence-spec.ts` passes `Top` and the item schema (`Message`, `InlineNote`, `FrameShell`) to `issuesFromZod` in `parseSequence`/`prefixed`, and exports them for the consistency test.
- F3 Catalog rows keep `tools` and `guide`; a new `inline` pointer names the authored route (spec C4). No behaviour change for existing `diagram_catalog` calls, only added keys.
- F4 One call policy everywhere: render directly; on INVALID_INPUT fix the named path and retry once; `diagram_catalog` only when the format is unknown; `validate_diagram` only to check without drawing.
- F5 Commands other than `diagram.md` become one hand-off line: "Use the diagrams skill: `<tool>` on $ARGUMENTS (defaults ...)". The skill's report step already covers what they listed; analyzer-specific report lines that are not in the skill move into its Rules (unresolved reason codes of calls, emails never shown).

## 3. Text changes (0 definition tokens)

- `SKILL.md`: line 44 sequence shape names frames in one clause (`{ "frame": "alt|opt|loop|...", "guard?", "messages", "else?" }`, `{ "note", "over" }`, `activate`/`deactivate`; about 200 bytes; spec G8); Pick-the-tool rows for `lifecycle` (state machines) and `canvas` (lanes, free placement); one line on `draw` (title, takeaway, `shape`, member rows); fix lines 67, 69, 70 as in section 1; policy per F4. Under 9,000 bytes.
- `graph-ir.md`: line 3 per F4; line 50 rewritten (shapes draw, `kind` picks the fill and the Mermaid shape); a short member-rows example (`draw.compartments`, `head`/`tail` crow ends); `state-machine` row points to `lifecycle`, `process-flow` lanes to `canvas`.
- `plugin/commands/*.md` per F5; `diagram.md` line 8 per F4. `scripts/docs/prompts/page-writer.md`: re-embed skill text and hash (not generated; edit in the same task).
- `docs/knowledge/diagram-catalog.md`: regenerate with `npm run catalog:matrix` (generated doc, not a golden).

## 4. Tasks (in order; `npm run check:changed` after each; full `npm run check` once before the commit, quiet machine)

| #   | Task                                                                                                                                                                                                                                    | src lines | Tokens | Who                  |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------ | -------------------- |
| 0   | test-writer, from `spec/agent-friction.md` only, failing first: `test/agent-friction/unknown-keys.test.ts`, `catalog-inline.test.ts`, `guide-consistency.test.ts`                                                                       | 0         | 24k    | Sonnet helper        |
| 1   | `src/ir/allowed-keys.ts`; `hint` in both `issuesFromZod` (schema passed at `context.ts`, `graph/io.ts`, `mermaid/index.ts`, `config.ts`, `common.ts`, lifecycle, canvas, `sequence-spec.ts` `parseSequence`/`prefixed` + schema export) | ~90       | 19k    | Sonnet               |
| 2   | `Support.inline`/`noInline`, routes and notes (spec C4, C6; other analyzer-only rows get `inline` `render_graph` or `noInline`), `guideFor` and list output; `catalog.test.ts:77` expectation edit; regenerate the matrix               | ~50       | 14k    | Sonnet               |
| 3   | Text: skill, graph guide, commands, page-writer prompt (section 3)                                                                                                                                                                      | 0         | 16k    | Sonnet               |
| 4   | Opus review of task 1 (hostile keys, `__proto__`, union fallback, determinism, bounds) and of the skill text; each finding a regression test; fixes                                                                                     | ~20       | 20k    | Opus `lead` + Sonnet |
| 5   | `tools:cost` recorded, full `npm run check`, `decisions.md` lines (F1, F3, F5), commit `Agent friction: ...` tag `agent-friction`, `STATE.md`, queue row status                                                                         | 0         | 8k     | Sonnet               |

Total 101k. Tool-cost delta: 0 (no description or input text changes; `diagram_catalog` and `validate_diagram` descriptions untouched). If `tools:cost` moves, stop and report.

## 5. Tests

- New (spec sections 1 to 3): error texts per case list E1-E6; catalog inline C1-C6 over every supported row; consistency G1-G7 over the skill, the commands and the graph guide (in-process: tool names and input keys from the registrations, field keys from the zod schemas; no stdio spawn needed if a registration helper exists, else reuse the `listTools` of `test/harness/tool-definition-budget.test.ts`).
- Expectation edits allowed, each listed in the commit: `test/m9/catalog.test.ts:77` (only `mind-map` keeps `/box/`), canvas tests that assert hint `unknown key` (grep `test/canvas`), any exact `message` assertion on unknown-key errors. No golden changes expected; if one moves, stop.

## 6. Overlap with `sequence-frames` (row 31): re-checked against 04ff2e5

- `src/catalog-tools.ts`: the `sequence` row is now `{ ...custom('sequence'), note: ... }`. Keep that note byte for byte; `sequence` needs no `inline` (spec C6). No other row changed.
- `docs/knowledge/diagram-catalog.md`: only the sequence note changed; regenerate with `npm run catalog:matrix` after task 2, never by hand.
- `src/diagrams/common.ts`: `issuesFromZod` and `rawLimits` unchanged; `KindDef` became a union (`schema` or `parse`). Task 1 must handle the `parse` variant: sequence errors come from `sequence-spec.ts`, so that file is touched after all (task 1; `sequence-layout/paint/checks.ts`, `src/tools/m6.ts`, `validate-diagram.ts`, `docs/knowledge/syntax/sequence.md` still untouched).
- `SKILL.md:44`: still flat messages; task 3 adds frames (section 3, spec G8). Skill is still 6,876 bytes.
- Error texts: `test/sequence-frames/schema.test.ts` (`refused`) and `test/m6/gt-validation.test.ts` assert issue paths and codes only, never the unknown-key `message`/`hint`; `test/explicit-use/failures.test.ts` pins `expected` patterns, which stay (E3). Sequence `checks` hints (fixed table) are a separate channel and unchanged. Run `test/m6` and `test/sequence-frames` after task 1.
- `tools:cost` still 8,998 at 04ff2e5 (measured).

## 7. Risks (highest first)

- Hostile key text reaching `hint`: the list is built from the schema only; test with bidi and `__proto__` keys. The existing zod `expected` already quotes raw keys in `errors.ts`/`common.ts` (canvas does not); out of scope, flagged for the reviewer.
- zod internals (`_zod.def`) change on upgrade: walk behind one function with a fallback, tested on every schema kind used.
- Hand-off commands lose detail an agent relied on: the eval prompts (`test/evals`) are not run here; owner batches decide.
- Skill growth: 6,876 bytes now, cap 9,000; budget about 1,000 bytes of net additions.
- `server-instructions` (row 28) depends on this item and repeats the policy: keep F4 wording short so it can be reused.

## 8. Owner points (defaults let the work proceed)

- O1 Commands as one-line hand-offs (F5). Default yes; alternative keep the report lines in each command.
- O2 `state-machine`, `swimlane`, `er-diagram` keep their primary tool and gain an `inline` pointer (F3). Default yes; alternative make `lifecycle`/`canvas` the primary tool (changes what `diagram_catalog type: state-machine` returns).
- O3 Allowed-key hints also for the config file and env errors. Default yes (our schema, no user text).
- O4 `bpmn` gets `noInline` ("reads BPMN XML; for a hand-drawn process use flowchart or canvas"). Default yes.
