# Docs pilot: checkpoint 1 (after round 2 and two re-checks)

State: gate packet `docs/site/_gate/docs-pilot.md` FAIL (expected). Tags `docs-round-2`, `docs-round-2-recheck`, `docs-round-2-recheck-2`. Tokens used about 845k of 1.0M.

Why stop: the machinery (guards, isolation, agent definitions, critics) works; each rewrite of security text still produced wrong sentences (round 2: 11, re-check 1: 4 of 14, re-check 2: 3 of 5). Pilot plan section 8: no round 3 without the owner. The docs should be reworked after the MCP fixes, when behavior and names (milestone codes) are stable.

## Open items (owner decides)

| id          | what                                                            | cost estimate                |
| ----------- | --------------------------------------------------------------- | ---------------------------- |
| F1 HIGH     | verify the second-round fixes with one small fact-check         | 30k                          |
| F14         | 7 of 14 diagrams fail the critic (width, kind, "m7a" in labels) | 60-80k, after naming cleanup |
| F4 / M3     | answer rate 0.567 (target 0.8): wider pages and question bank   | 120k                         |
| F13         | 31 undefined terms                                              | 30k                          |
| F12 / F15   | fact-checker over budget, whole-tree searches: prompt change    | small                        |
| M10-M13     | not measured                                                    | needs a plan                 |
| isolation   | report not ok (historical Bash hits)                            | decision                     |
| MCP F7 / F8 | loop-variable calls, `analyze_types` on a file                  | `src/` work                  |

Page caveats already added from the audit (F1 output confinement, F7 engine caps, F8 secret check anchor); when the MCP fixes land, update those sentences.
