# Independent re-grade (Fable seat)

Every earlier judge and grader was Sonnet. This is a blind re-grade by a different model: grades were written
to disk before the earlier grades, the label maps or the round write-ups were opened. Same answers, same keys;
only the grader changed. The pictures were not re-read, so this checks the grading step, not the judge step.

Files: `work/review/regrade-fable/repo-scale-grades.json`, `bakeoff-sample-grades.json`, `bakeoff-sample.json`.

## Result in one paragraph

The scores and the ordering hold. Repository-scale round: the count of fully correct answers is identical
(hand 20, ours 17, reference tools 13 of 25). Bake-off sample: ours is last by a wide margin under both graders;
the three rival tools sit within a few points of each other and their order among themselves is not resolved
by either grader. Grader noise is small (3% to 6% of grades differ) and never changes which condition is last.

## Part 1: repository-scale round (25 questions x 3 conditions, all re-graded)

| condition           | Sonnet full | Fable full | Sonnet full + half | Fable full + half |
| ------------------- | ----------- | ---------- | ------------------ | ----------------- |
| hand (W)            | 20 = 80%    | 20 = 80%   | 80%                | 82%               |
| ours (Y)            | 17 = 68%    | 17 = 68%   | 70%                | 72%               |
| reference tools (X) | 13 = 52%    | 13 = 52%   | 52%                | 52%               |

Agreement: 73 of 75 grades (97%). Both disagreements are wrong versus partly, so the headline (answers in
full) does not move.

| answer                                                                                         | Sonnet | Fable  | who is right                                                                                                          |
| ---------------------------------------------------------------------------------------------- | ------ | ------ | --------------------------------------------------------------------------------------------------------------------- |
| ours, fastapi q4 (2 of 6 folders, none invented)                                               | wrong  | partly | Convention. The key defines full credit only. Sonnet's "partly needs most items" is the stricter, defensible reading. |
| hand, petclinic q1 (says customers-service, notes all services register with config/discovery) | wrong  | partly | Sonnet. The headline answer is not the key and the right fact is dismissed.                                           |

Ranking hand > ours > reference tools holds exactly. All seven "unsure" grades Sonnet listed came out the
same way in the blind re-grade.

## Part 2: bake-off (30 of 95 questions, 1 to 2 per set over all 19 sets, x 4 conditions = 120 grades)

| condition      | Sonnet, all 95 (full) | Sonnet, the 30 (full) | Fable, the 30 (full) | Fable, the 30 (full + half) |
| -------------- | --------------------- | --------------------- | -------------------- | --------------------------- |
| Excalidraw (X) | 91%                   | 27 = 90%              | 28 = 93%             | 95%                         |
| Mermaid (Z)    | 86%                   | 27 = 90%              | 29 = 97%             | 97%                         |
| D2 (W)         | 82%                   | 25 = 83%              | 27 = 90%             | 95%                         |
| ours (Y)       | 64%                   | 20 = 67%              | 21 = 70%             | 77%                         |

Agreement: 113 of 120 grades (94%). In all 7 disagreements Fable is the more lenient grader.

| answer                                                                    | Sonnet | Fable | who is right                                                                                                      |
| ------------------------------------------------------------------------- | ------ | ----- | ----------------------------------------------------------------------------------------------------------------- |
| Mermaid, grocery/exec q1 (title says four, boxes show five)               | half   | full  | Fable. Sonnet gave full marks to the D2 and Excalidraw answers that say the same thing; this is an inconsistency. |
| ours, order-service q5 (eight numbered steps)                             | zero   | half  | Sonnet. The key accepts the picture's numbering only if it totals 7.                                              |
| D2, compose/engineer q2 (api-gateway :8080, inferred)                     | half   | full  | Arguable. Content matches the key; the entry point is not marked in the picture.                                  |
| D2, compose/ops q1 ("probably 8080")                                      | half   | full  | Arguable, same reason.                                                                                            |
| Excalidraw, compose/ops q1 (every service publishes a port; 8080 a guess) | half   | full  | Fable. The derived key is "all 11 publish a port, entry is 8080", which is what the answer says.                  |
| ours, edit-distance q2 (ranges right, reason inferred)                    | half   | full  | Sonnet, if the test is what the picture shows: the reason is not in the picture.                                  |
| Mermaid, edit-distance q2 (same)                                          | half   | full  | Sonnet, same reason.                                                                                              |

## Does the ranking hold?

- Repository-scale (hand 80, ours 68, reference tools 52): yes, unchanged to the question.
- Bake-off (Excalidraw 91, Mermaid 86, D2 82, ours 64 to 66): the main finding holds. Ours is last, 20 to 27
  points behind the best rival under either grader, on the sample as on the full set.
- The order among Excalidraw, Mermaid and D2 does not hold as a finding. On the sample Sonnet has Excalidraw
  and Mermaid tied and Fable puts Mermaid one answer ahead. Treat the three as one group.

## Noise estimate

- Grader noise: 2 of 75 (3%) and 7 of 120 (6%) grades differ; none flips correct to wrong outright. Per
  condition the full-answer share moves by 0 points (repository-scale) and by 3 to 7 points (bake-off sample),
  always upward under Fable. A Sonnet-to-Fable swap is worth about one to two answers in 30.
- Sample size is the larger source of uncertainty. One question is 4 points in the 25-question round and about
  1 point in the 95-question round. Hand versus ours is 3 answers; ours versus reference tools is 4 answers.
  Excalidraw versus Mermaid versus D2 is 4 to 8 answers of 95, the same size as grader noise scaled up.
- Practical reading: gaps under about 7 points are not findings. Ours versus the rivals (18 to 27 points) and
  reference tools versus hand (28 points) are.

## Things the grader cannot fix

- Two repository-scale answers score as correct without evidence of reading: "none shown" for service loops
  when the picture has no service edges (reference tools and ours, petclinic q3).
- The flask loop question is a weak discriminator by design; the reference-tool answer passes only through the
  key's alternative.
- In the bake-off, "cannot tell" is the correct answer to the password question, so all four conditions score.
- The on-call watch-list question (event-mesh/ops q3) fails for all four conditions: it tests the brief, not
  the picture.
- Both rounds reuse one judge's answers. Judge-step noise (a different model reading the pictures) was not
  measured here.
