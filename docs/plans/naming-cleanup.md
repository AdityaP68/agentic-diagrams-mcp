# Plan (later): replace milestone codes in names with descriptive names

Owner rule (2026-10-08): nothing in the repository should be named by a milestone code (`m5`, `M11`, `m7b`): someone who did not follow the build cannot know what it means. New work already follows this (`docs/rules.md`); this document is the audit of what exists and the plan to fix it as its own piece of work, because it touches hundreds of paths and imports.

## Audit (counts from `git ls-files` and grep, 2026-10-08)

| Where                  | What carries a code                                                                                                                                                                                     | Size                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Source modules         | `src/m7a/` (8 files), `src/render/m5/` (8), `src/render/custom/m5.ts`, `m6.ts`, `src/tools/m4.ts`, `m4-shared.ts`, `m5.ts`, `m6.ts`, `m7a.ts`, `m7b.ts`, `m8.ts`, `src/catalog-status/m3..m11.ts` (9)   | 35 files                                        |
| Identifiers in source  | `M6Stats`, `M6Payload`, `M5Payload`, and about 170 lines of comments naming a milestone                                                                                                                 | 56 files, 173 lines                             |
| Tests                  | directories `test/m5`, `m6`, `m7a`, `m7b`, `m9`, `m10`, `m11`, `m12`, `m13`, `test/fixtures/m6`, `m11`; helpers `m4-*`, `m5*`, `m6`, `m7a-*`, `m7b`, `m8-*`; e2e files; describe names; about 450 lines | about 60 paths, 139 files mention a code        |
| Goldens                | prefixes `m5.` (27), `m6.` (24), `m8.` (16), `m11.` (38), `m7a.` (5), `m7b.` (4), `m4.` (4)                                                                                                             | 118 files (changed only via `snapshots:update`) |
| Docs                   | `docs/plans/M2.md` .. `m13-*.md` (14), `docs/knowledge/engine-notes/m4..m8.md` (6), `vet-m2/m4-m7/m10` reports (3), `docs/history/m11-m12.md`, plus about 740 lines mentioning codes                    | 86 files                                        |
| Ledger                 | `docs/ledger/m1..m13-plan.json` (14) and task ids `M<n>-T<k>` in `tasks.jsonl` (append-only, hook-protected)                                                                                            | 14 files + history                              |
| Tags and commit titles | tags `m0`..`m13` (15), commit titles `M<n>: ...` (history is immutable)                                                                                                                                 | 15 tags                                         |
| Agent harness          | `.claude` skills and agents, `CLAUDE.md`, `docs/rules.md`, `docs/lessons.md` (about 90 "(M6)"-style prefixes), plugin text                                                                              | few files, many lines                           |

(`.claude/worktrees` and `plugin/runtime` are generated or merged leftovers, not part of the audit.)

## Proposed names (one per milestone, what it is)

| Code | Name                       | Code | Name                       |
| ---- | -------------------------- | ---- | -------------------------- |
| m0   | harness-bootstrap          | m7b  | call-and-type-analyzers    |
| m1   | core (ir, sandbox, config) | m8   | mermaid-export             |
| m2   | graph-rendering            | m9   | authoring-and-catalog      |
| m3   | filesystem-analyzer        | m10  | hardening-and-evidence     |
| m4   | import-analyzer            | m11  | charts                     |
| m5   | data-structures            | m12  | contract-hardening         |
| m6   | custom-diagrams            | m13  | daily-record               |
| m7a  | schema-and-infra-analyzers | new  | line-style (already named) |

Source modules get the name of what they contain, not the milestone (for example `src/m7a/` becomes `src/analysis-jobs/` after checking what it holds; `src/render/m5/` becomes `src/render/data-structures/`; `src/tools/m6.ts` becomes `src/tools/render-diagram.ts`; `catalog-status/m3.ts` and the others become one file per area or a single table).

## How (when it is scheduled)

1. A script (`git mv` plus a rewrite of imports, goldens references and doc links) driven by the table above, run per area (source, tests, goldens, docs, ledger) with the full gate after each: goldens are moved with `git mv` (bytes unchanged), so the golden rule ("only `snapshots:update` changes goldens") is kept: no bytes change.
2. Comments and identifiers that name a milestone are reworded to say what they mean (a test of "no `M<n>` in comments of `src/`" is added at the end).
3. Docs: plans and notes keep their content under new names; `docs/history/` holds the build story by milestone for anyone who wants it; links are checked by a test.
4. Ledger: new ids from now on (the existing `tasks.jsonl` lines stay as history; the report tool maps old ids to names through the table above).
5. Tags: add descriptive tags next to the old ones (for example `charts` beside `m11`); keep `m0`..`m13` as aliases unless the owner wants them removed. Commit titles are history and stay.
6. Acceptance: the full gate green; `git ls-files | grep -E "(^|[/._-])[mM][0-9]+[ab]?([/._-]|$)"` returns nothing; no import or doc link broken; the plugin pack and the clean-clone run work.

Estimate: about 150k tokens (mostly mechanical, with a review of the script and of the module renames); risk is moderate (many imports), so it runs on a quiet tree, one area per commit.

## Decisions for the owner (when this is scheduled)

Keep the old tags as aliases? Rename `src/m7a/` and `src/render/m5/` now or only the tests and docs first? Reword `docs/lessons.md` prefixes (an append-only archive) or leave them with a note?
