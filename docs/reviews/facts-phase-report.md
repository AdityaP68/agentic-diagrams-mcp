# Product review, Phase 1 (facts): report

Branch `product-review`, 2026-11-08. Plan: `docs/plans/product-review.md` (W1, W2, W3, W13a). Owner answers to section 9 are recorded at the end of that section.

## What was delivered

| workstream                            | deliverable                                                                                                                                                            | headline                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| W1 claims ledger                      | `docs/reviews/claims-ledger.md`                                                                                                                                        | 57 claims: 17 delivered, 15 partial, 9 overclaimed, 11 not delivered, 5 untested. Safety and engineering claims hold; picture and catalog claims are the weak ones ("95 supported" includes 20 box conventions and 4 text-only kinds; class and ER pictures drop members and columns the IR has); the brief still lists engines never built (Vega-Lite, PDF, D2, Chromium path). Nothing promises anything for authored diagrams. 8 wording changes proposed.                                                                                                |
| W2 scenarios and jobs                 | `test/scenarios/product-review.json` (frozen), `docs/reviews/jobs-and-users.md` (draft)                                                                                | 30 scenarios: 15 authored (5 for two audiences), 11 code, 4 given data; all 7 audiences and all 13 first-wave authored kinds covered; 16 marked for the bake-off. Pre-registered prediction: 9 solve, 14 partly, 4 no, 3 "Mermaid is enough"; **0 of 15 authored scenarios solve today**.                                                                                                                                                                                                                                                                    |
| W3 independent review, Stages 2 and 3 | `docs/reviews/independent-workflow-review.md` (Stages 2, 3, cross-category pass), `docs/reviews/notation-fidelity.md`, pictures in `work/review/stage2/` and `stage3/` | Doc-ready pictures come from kinds where the server owns the layout (data structures, traces, kit kinds: median D 4); kinds drawn through the general graph layout score D 2 or less above about 20 nodes. 8 failure classes, each fixable in one shared place; top 10 improvements ranked. New defects: ER without columns, Helm `{{…}}` names counted as resolved, CI folder giving an empty picture with success, `render: true` versus `"both"` across analyzers, unstable kind colours, AVL labels cut silently, git history as a 1501 x 3999 diagonal. |
| W13a anatomy sources                  | `docs/knowledge/anatomy/README.md`                                                                                                                                     | Method, rules per area, a sources-to-kind table for the 13 first-wave kinds, audience defaults (labelled proposals), a list of rules software can check, licensing notes. 34 sources, 21 read directly; **28 statements still marked unverified** (DMN completeness and overlap, UML frames, ISO 42010, the perception studies, KPI trees, Google Cloud icon terms): these are read against primary sources per card in W13b.                                                                                                                                |

## Defaults used (section 9 decisions not blocking Phase 1)

2: no reference tools installed. 3: no rival plugins installed. 4: no browser sign-ins (no moodboard work yet). 5: raters not needed yet. 6: Phase 4 is proposed now, not started.

## How the work was done

Main thread (Opus): W1, W2, Stage 2 (42 pictures opened and scored), the Stage 3 spot-check and unopened kinds, the cross-category pass, notation fidelity, all write-ups. After the owner's mid-phase direction, helpers ran on Sonnet: Stage 3 runs and first scores (calibrated with Stage 1 and 2 examples; four of its scores spot-checked, all within one point), the W13a source research, and a verification pass on those sources. Each helper wrote only its own files.

## Measurement

`npm run trace -- --session 7fe51b04-1497-466c-982b-360355cb793a` (before the commit): **249 calls, 759,210 tokens** (input plus cache write plus output, as the trace counts). By role: main 153 calls and 456k, Stage 3 helper 39 and 141k, research helper 22 and 99k, verification helper 35 and 64k. **Images opened: 86** (main 57, Stage 3 helper 29), plus 0 tool previews (every render used `preview: false`).

Ledger (`npm run ledger -- usage` on the transcript): output **140k (main) + 42k (helpers) = 182k** against the Phase 1 estimate of about 410k (0.44x). Fresh tokens including cache re-creation: 767k. Per workstream (ledger records; helpers overlapping in time are attributed to the task that was open when they ran): Stage 2 61k output plus 181k helper fresh tokens (the Stage 3 and research helpers started during it); Stage 3 23k plus 107k; anatomy 2k plus 16k. W1 and W2 were not recorded separately (their entries were superseded by the next `ledger start`); their output is inside the 140k.

Machine load during the runs: load average 6 to 34.

## Owner steps (cannot run in a session)

1. W2: dogfooding on the two work repositories and five user conversations (script in `docs/reviews/jobs-and-users.md` section 6).
2. Evals: `npm run evals` from a normal terminal (claims rows 44, 49).
3. `npm run net:linux` on Linux (claims row 13).
4. For Phase 2: approve installing the W4 reference tools in a scratch environment (section 9 decision 2) and the trial batches for W6.

## Next: Phase 2 (truth and cost)

W4 analyzer truth against reference tools (needs decision 2), W6 evals and trials (owner runs), W7 scale, W13b anatomy cards (verifying the 28 open statements) and the first comprehension run on today's output (W13h). Phase 4 (design research and mocks) can run in parallel in its own session.
