# Plan: mcp findings from docs-pilot round 1

Source: gate packet `docs/site/_gate/docs-pilot.md` (findings F7 to F10, owner tag `mcp`). Rule of the pilot: one track changes per round, and the tool surface stays frozen (`docs/ledger/tool-surface.json`: no tool schema or description change). Ledger task `docs-mcp-fixes`.

## What the findings turned out to be

| id  | finding                                                                           | cause found                                                                                                                                           | disposition                                                                                                                                              |
| --- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F7  | `analyze_calls` shows the dispatcher as one node                                  | design limit: name-based resolution; `register(ctx)` inside `for (const register of fns)` is a loop variable (`dynamic-receiver`, kept as unresolved) | **Skill text** (this change): say it and read the unresolved reasons. A data-flow pass for loop variables is a new analyzer feature: owner decision      |
| F8  | `analyze_types` finds 0 types in the zod IR, rejects a file path                  | design limit: zod schemas are values, not types; the tool is documented as directory-only (`src/fs/analyze.ts:72`)                                    | **Skill text**: point it at real types. Accepting a file path or reading `z.object` is a feature and would change the described contract: owner decision |
| F9  | hairball imports, 6 of 35 bar labels, tiny pie slices, wide C4                    | mostly diagram choice by the writers (35 vertical bars, 88% slice); the skill already says reduce above 40 nodes, but subagents did not load it       | **Skill text**: chart limits and spec shapes. Renderer changes (thin labels differently, "other" slice) change goldens: owner decision                   |
| F10 | 5 of 32 diagram-mcp calls failed (spec shape, group id collision, directory path) | callers guessed spec fields; failures are already classified in `failures.jsonl`                                                                      | **Skill text**: spec shapes named. Better error hints are a code change with new tests: owner decision                                                   |

Nothing here was a defect in the code. No source file changed, so no golden, no schema and no tool description changed; the tool-surface hash must still equal `7bdf801a...c807` (checked with `docs:preflight`).

## Changed in this round

- `plugin/skills/diagrams/SKILL.md`: two rules (analyzer limits; chart limits and spec shapes).

## Decisions for the owner (each needs eval or trial numbers first)

1. Resolve calls through loop variables over a literal array of imported functions (F7).
2. Let `analyze_types` take a file, or read zod object schemas as types (F8).
3. Renderer: "other" bucket for pie, label thinning policy for bars (F9).
4. Error hints naming the expected spec fields on a failed `bar` or `pie` call (F10).

Note for round 2 (workflow track): the writer prompts must load the `diagrams` skill text, since the subagents never saw it; that is a `workflow` change and stays out of this round.
