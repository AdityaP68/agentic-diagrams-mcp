# Authored diagrams: comprehension and anatomy

Product review. This file collects the authored-diagram pillar's evidence: the comprehension runs (W13h) and, later, the bake-off and mock results. Anatomy cards per kind are in `docs/knowledge/anatomy/cards/` (W13b), with sources in `docs/knowledge/anatomy/README.md`.

## W13h, first run on today's output (Phase 2, 2026-11-09)

**Method.** 12 scenarios from `test/scenarios/product-review.json` (7 authored, 3 code-derived, 2 given data; the grocery context drawn in two audience versions, so 13 pictures), 19 audience sets of 5 questions (95 in all), written from the scenario and an audience profile before any picture was drawn (`work/review/comprehension/questions.json`). A picture-maker agent (Sonnet) drew each scenario with the plugin's tools as an agent would, up to 3 tries, logging every call (`agent-log.json`, 13 PNGs in `pictures/`). A blind judge (Sonnet) saw only the questions without keys and the pictures (`judge/questions-only.json`), answered each question with a basis (seen, inferred, cannot tell) and a 5-second summary (`judge/answers.json`). A grader (Sonnet) scored each answer 0, 1 or 2 against the keys with a cause per lost point (`judge/grades.json`, `judge/summary.md`). The main thread spot-checked 4 grades (all fair). The compose keys were filled from the compose file of `spring-petclinic-microservices`, used instead of the scenario's `docker/awesome-compose`, which is not cloned.

**Result: 63 of 95 questions answered in full from the picture (66%), against the 85% target. 3 of 19 sets pass** (order lifecycle for an external reader, discount rules for business, revenue by region for business: a state machine, a decision table and a sorted bar chart, all kinds where the server owns the layout). Points 146 of 190 (77%).

| set                         | share | set                       | share  |
| --------------------------- | ----- | ------------------------- | ------ |
| grocery context, exec       | 80%   | order lifecycle, external | 100%   |
| grocery context, engineer   | 80%   | discount rules, business  | 100%   |
| order service, engineer     | 60%   | discount rules, engineer  | 60%    |
| checkout sequence, engineer | 80%   | request path, newcomer    | 60%    |
| purchase approval, business | 80%   | class model, newcomer     | **0%** |
| purchase approval, ops      | 80%   | class model, engineer     | **0%** |
| event mesh, engineer        | 60%   | compose stack, engineer   | 80%    |
| event mesh, ops             | 40%   | compose stack, ops        | 60%    |
| edit distance, learner      | 60%   | revenue regions, exec     | 80%    |
| revenue regions, business   | 100%  |                           |        |

**Why points were lost (32 answers):** missing in the picture 23, unreadable 7 (tangled routing), wrong in the picture 2, judge error 0.

1. Class pictures show no fields, types or multiplicity (8 questions; both class sets score 0). The IR has the members; the PNG drops them (already a Phase 1 finding, now measured).
2. The compose picture has no ports, exposure or entry point (3).
3. Audience detail the picture has no place for: who gets an escalation, what stops when a topic is down, an on-call watch list, unresolved-call counts (purchase approval, event mesh ops, request path).
4. Tangled routing around hubs (event broker, base classes) leaves consumers and parents only guessable (event mesh, order service, class model).
5. No takeaway title or values on the picture (revenue exec, discount engineer, edit distance, grocery exec).

Wrong in the picture: the order-service flow numbers 8 steps where the scenario has 7; the class-model engineer view draws controllers and repositories in the main picture.

**The judge found hard to read:** order platform (tiny labels, tangled), purchase approval (very wide, tiny text), event mesh (crossings), order lifecycle (wide), the Flask call graph, the edit-distance frames (small numbers).

**What the picture maker wanted and could not get** (from its log): edge styles, person, database, queue, gateway and start/end shapes, swimlanes, sequence frames (alt, opt, loop), number badges, class fields in the picture, horizontal bars. One version per audience was not made for purchase approval and event mesh (one picture served both sets), which costs the audience fit those scenarios test.

**Reading.** Only 3 of 19 sets pass, so the authored pillar's first number is well short of the target. The losses are mostly content the picture cannot hold (shapes, fields, ports, frames, takeaways) rather than layout, so the Phase 6 work list starts from the anatomy cards' "must have" elements, not from layout tuning. The Mermaid baseline on the same questions runs in Phase 3 (W5 bake-off).

**Limits.** One run, one judge model, questions and keys written by one agent, 5 questions per set (one miss drops a set to 80%). The judge read PNGs at full size; a person on a laptop sees less.

## Against local rivals on the same questions (Phase 3, 2026-11-09)

The W5 bake-off (`docs/reviews/market-comparison.md`) ran the same 19 sets with pictures made by an agent writing Mermaid, D2 or Excalidraw scenes, all rendered locally, judged blind and graded question by question across all four conditions. Our pictures were judged again in the same run.

| condition                       | answered in full | sets at 85% |
| ------------------------------- | ---------------- | ----------- |
| diagram-mcp (Phase 2 / again)   | 66% / 64%        | 3 / 4 of 19 |
| Mermaid, written by an agent    | 86%              | 9 of 19     |
| D2, written by an agent         | 82%              | 8 of 19     |
| Excalidraw, placed by an agent  | 91%              | 14 of 19    |

The W13h target (at least 15 points above model-written Mermaid) is missed by 37 points: diagram-mcp is 22 below. The losses confirm the reading above: our lost answers are mostly "missing in the picture" (22 of 34; rivals 6 to 9), the class model sets score 0 against 80-100% for every rival, and Excalidraw, with no layout engine, scored highest. Ties where the server owns the notation: order lifecycle, discount rules for the business reader, checkout sequence.
