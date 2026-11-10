# Product verdict (Phase 5 report)

Branch `product-review`, 2026-11-10. Plan: `docs/plans/product-review.md` (W11, W12, scorecard, final report). Evidence: every file under `docs/reviews/`; this page only synthesises it. Main thread Sonnet; scorecard, positioning, blind re-grade and the Phase 6 design review were written by Fable seats; engineering facts by a Sonnet helper.

## The verdict in five lines

1. **diagram-mcp scores 2.60 of 5 (52%)**, good to about plus or minus 0.3 (`scorecard.md`). Truth (4) and privacy, determinism (4) hold, with evidence. Authored diagrams, picture quality, real job, usability and claims score 2.
2. **Both pillar claims failed their tests.** Code-derived: hand-drawn 80%, ours 68%, reference tools 52% on the repository round (an independent Fable re-grade gives the same order). Authored: 64 to 66% of 95 questions against 82 to 91% for Excalidraw, D2 and Mermaid; 0 of 15 authored scenarios solved.
3. **The cause is shared, not per kind.** Five trial scenarios plus the order platform: 21 gaps, 11 of them in three or more scenarios (title, legend, second text line, emphasis, shapes, silent cuts, a check per kind, the look). Each new scenario added only 1 to 3 gaps of its own. A small shared base fixes most cases (`fable-multi-scenario-trial.md`).
4. **What to do:** change the claims today (text only), fix the trust and silent-loss defects (no owner decision needed), then build the shared picture base in the order of `docs/plans/phase6-design-review.md`, re-running the same tests that failed. Forecast if every re-run passes: about 3.7 of 5.

## Scorecard summary

| dimension (weight)                   | ours | note                                                    |
| ------------------------------------ | ---- | ------------------------------------------------------- |
| Real job, two personas per pillar 10 | 2    | 0 of 15 authored solve; never tested with real users    |
| Truth of code-derived 10             | 4    | precision 200/200, 149/150, 50/50, 28/28; 17 bugs found |
| Authored diagrams 15                 | 2    | 64-66% against target 85%                               |
| Picture quality 15                   | 2    | 2.14 against Excalidraw 2.86 on the one shared picture  |
| Agent reliability and cost 10        | 3    | first good picture in 1 call for 7 of 13                |
| Coverage and notation 10             | 3    | 71 of 95 with their notation, 20 boxes, 4 text only     |
| Usability 10                         | 2    | no CI gate, no accessible text, `.mmd` and `.dot` only  |
| Privacy, security, determinism 5     | 4    | 0 non-loopback sockets; TR1 and TR2 open                |
| Scale 5                              | 3    | fine to 10,000 files; big graphs drawn as strips        |
| Claims match reality 5               | 2    | 17 of 57 delivered, 9 overclaimed, 11 not delivered     |
| Engineering health 5                 | 3    | no licence, no CI, coverage and mutation not measured   |

Rivals on the dimensions measured for both (authored comprehension, reliability, privacy), weights re-normalised: Excalidraw 3.67, Mermaid 3.50, D2 3.50, ours 2.67. Rivals are not separable from each other; 55 to 70% of their cards is not measured. Limits: scores are mine and Fable's from the evidence files, not blind; the human panel was not run; noise is about 7 points on 95 questions, 10 on 25.

## Top 10 changes, ranked by gain on the weighted score per unit of effort

Full table with dimensions and tests: `scorecard.md`. Gains are estimates; only the named re-run confirms them. Sizes: S about 30-50k tokens, M 60-100k, L 120-150k.

| rank | change                                                                                                    | gain  | effort        |
| ---- | --------------------------------------------------------------------------------------------------------- | ----- | ------------- |
| 1    | Text-only truth pass: stop-claiming list, README, catalog in three counts, brief, skill                   | +0.10 | S             |
| 2    | `readable-code-graphs` with `cut-report`: auto-collapse near 60 nodes with counts, title and legend       | +0.20 | M + S         |
| 3    | `draw-block`: title, takeaway, legend, line styles, emphasis (fixes the hash that ignores `draw`)         | +0.13 | M             |
| 4    | Agent friction: errors list allowed keys, one `render` shape, skill text, tool-definition budget test     | +0.10 | S to M        |
| 5    | Usability quick set: stable file names, PNG scale, `<title>`, `<desc>`, text summary, cycles pass or fail | +0.10 | M             |
| 6    | `member-rows`: class fields, ER columns, ports (after the one-day painter spike)                          | +0.10 | M             |
| 7    | Authored kinds: `lifecycle-kind`, `architecture-kind`, `decision-table`                                   | +0.18 | 3 x M         |
| 8    | `limits-narrow-only`, `git-text-opt-in`, plus the Linux network check                                     | +0.05 | S + S         |
| 9    | Licence decision, CI with a Linux runner, coverage and mutation runs                                      | +0.05 | S to M, owner |
| 10   | Analyzer silent losses: `loss-is-unresolved`, `secret-name-files-only`, `python-package-root`             | +0.10 | S + M + M     |

`style-registry` and `shapes-and-ends` (2 x L) rank low by ratio but ranks 6 and 7 depend on them. Rank 8 and 10 go first in sequence because they need no design decision.

## Stop claiming (now)

Full table with locations in `positioning.md`. The short list: better at repository scale; "Supported: 95" (71 / 20 / 4 instead); class and ER pictures show members; "config can only narrow access" (true for roots, false for limits); "everything unresolved is reported"; big graphs "collapsed and summarised"; Mermaid export "parse-checked"; Vega-Lite, PDF, D2 source, Chromium, Serena, second language tier; "use a horizontal bar"; cheaper or more accurate than an agent alone; any promise about authored diagrams, audiences or content checks. The claim may grow back only after its re-run passes (`positioning.md`, last section).

## Decisions and the defaults I am using

The owner said to continue without asking, so these defaults are in force and are recorded so they can be overturned. Detail in `docs/plans/phase6-design-review.md` section 4.

| id  | question                           | default in force                                                           |
| --- | ---------------------------------- | -------------------------------------------------------------------------- |
| O1  | git commit subjects in pictures    | off by default (`git-text-opt-in`)                                         |
| O2  | analyzer renders may change        | yes, via `snapshots:update` with a reason; raw `render_graph` unchanged    |
| O3  | auto-collapse threshold            | 60 nodes, `detail: "full"` opts out                                        |
| O4  | one painter for shapes             | shared painter after a one-day spike; fallback ELK-only with `ignoredDraw` |
| O5  | `draw` in IR version 1             | additive, trimmed (no audience, frame, flow first)                         |
| O6  | audiences                          | one per call first                                                         |
| O7  | decision tree                      | not in the first build; decision table only                                |
| O8  | word-list checks                   | `info` level until under 10% false positives                               |
| O9  | tool-definition cap                | 9,400 tokens, tested                                                       |
| O10 | style registry order               | before shapes, in a worktree                                               |
| O11 | parser version bump                | not now                                                                    |
| O12 | check errors                       | never block a render; at most 10 items in a result                         |
| O13 | "wins at repository scale" wording | removed now                                                                |

Still open and nominal: look default for process and decision kinds (board or studio; both liked), rater count (5 to 10 humans or AI-only), authored-plan E1 to E7 (defaults in `authored-diagrams.md`).

## Owner-run steps (not run in any session)

1. `npm run evals` three times (tool selection and skill triggering; cannot run inside a session).
2. Trial batches with `--budget 1` (`node scripts/trial/run.mjs --tasks changed --repos-dir ~/trial-repos --budget 1`); list with `--dry` first.
3. `npm run net:linux` on a Linux machine.
4. Install coverage and mutation tools (`docs/evidence/exit-criteria.md`), run `npm run coverage` and `npm run mutation`, record the numbers; a quiet-machine run of the full `npm run check` and the scale rerun.
5. Send the panel kit (`work/review/panel/`) to 5 to 10 raters, or accept AI-only scores.
6. Dogfooding and about five conversations with the intended users (the real-job score has none).
7. Licence decision, and optionally `plantuml.jar` for a fourth rival.
8. Browser sign-ins, if wanted for more moodboard material (never entered by the session).
9. Merge of the review-page branch `claude/peaceful-edison-3428c2`: only on the owner's say.

## What this review could not show

AI judges only (two Sonnet judges, a Fable re-grade of a sample); one maker per condition; ratings on trial scenarios not blind; the human panel, the evals and the Linux check never ran; rival behaviour on usability is general knowledge; the repository round has 25 questions and noise near 10 points, so "behind by 12" is inside it while "ahead by 10" (the pass mark) is clearly outside; no repository above 10,000 files was drawn.

## Measurement

`npm run trace -- --session 7fe51b04-1497-466c-982b-360355cb793a` (run at the start of Phase 6): session total **2,057 calls and 9,344,166 tokens** (input plus cache write plus output). The end of Phase 4 was 1,402 calls and 6,175,657 tokens, so everything since then (repository-scale round, panel kit, two Fable trials, blind re-grade, engineering health, Phase 6 design review, positioning and scorecard, this page) is **about 655 calls and 3.17M tokens**. The trace does not split Phase 5 from the earlier rounds because those were committed as their own pieces, and it cannot separate helper seats cleanly. Fable seats (harness counts, not their own estimates): picture trial about 90k, multi-scenario trial about 115k, positioning and scorecard 157k, with the Phase 6 review and the blind re-grade each near the 150k aim; Fable's own estimates ran low against the harness. Images opened in this phase: not counted exactly; the main thread opened few, the trial seats opened every picture they made (about 20 in the multi-scenario trial, 9 in the picture trial). Ledger: `fable-picture-trial` opened, closed with this commit.

## Next

Phase 6, build order (16 milestones) in `docs/plans/phase6-design-review.md`: first commit is the text-only truth pass (rank 1), then milestones 1 to 6, which need no owner decision. Tests first from specs, an Opus review per risky milestone, `npm run check` before each commit and tag.
