# Agent workflow, reliability and cost (W6)

Product review, Phase 2, 2026-11-09. Question: how often does an agent get a good picture on the first try, at what cost, and what makes it fail? This is the **before** baseline. The plan's experiments (a) readability guard, (b) error messages that list allowed keys, (c) skill text aligned, (d) tool-surface consolidation all change `src/` or the skill, which the review does not touch: they move to the Phase 6 plans with the numbers below as their "before". `npm run evals` (tool selection, first-try validity) and new trial batches are owner-run (list at the end).

Sources: `npm run tools:cost`, `npm run usage:report` (all daily records), `docs/trials/results.jsonl` (507 runs, of which the seeded, successful ones are used), the W13h picture-maker log (`work/review/comprehension/agent-log.json`), and a replay of the known failure classes through the real server (`work/review/cost/replay*.mjs`, results in `work/review/cost/out/`).

## Headline

- **First try works most of the time, and every failure seen is caller input that recovers on the next call.** Picture maker on 13 authored and code scenarios: 7 good on the first call, 5 on the second, 1 on the third (median 1). Usage records: 52 diagrams, 6 failed calls, all `INVALID_INPUT`, all recovered within 10 minutes, 0 server faults.
- **The expensive failure is the silent one: a picture that renders but cannot answer the reader's questions.** The blind comprehension run answered 66% of 95 questions from the pictures (target 85%; `docs/reviews/authored-diagrams.md`, W13h). A 300-node graph renders as a 1341 x 4000 PNG with no warning. Class pictures drop every field. None of these show up as a failed call, so no current metric sees them.
- **The plugin does not win on edge accuracy against an agent alone; its case has to be made on the picture.** In the October trials both reach mean F1 0.97 on diagram tasks; with the plugin the run costs more (mean $0.067 vs $0.048) and takes one more turn, but writes 28% fewer output tokens. No readability ratings have been recorded yet, so the trials say nothing about the pictures.

## Tool surface

18 tools, **8,788 tokens** of definitions (`npm run tools:cost`). In the trial records the first-turn input with the plugin is about 500 tokens above the agent alone (median 16,144 vs 15,649; Claude Code defers tool schemas, so this is the listing, not the full definitions). Deferred loading frequency is not measurable from the records (no field for it).

## Trials so far (seeded, successful runs; October 11-14 plus two on November 8)

| mode    | condition                  | runs  | mean F1 | mean cost       | mean turns | mean output tokens | diagram calls | failed diagram calls |
| ------- | -------------------------- | ----- | ------- | --------------- | ---------- | ------------------ | ------------- | -------------------- |
| diagram | A (agent alone)            | 26    | 0.97    | $0.048          | 4.2        | 1,817              | 0             | 0                    |
| diagram | C (plugin, told to use it) | 42    | 0.97    | $0.067          | 5.1        | 1,318              | 1.5           | 4 (`INVALID_INPUT`)  |
| facts   | A                          | 29    | 0.92    | $0.044          | 2.7        | 1,464              |               |                      |
| facts   | C                          | 31    | 0.92    | $0.045          | 2.7        | 1,382              |               |                      |
| control | A / C                      | 7 / 7 |         | $0.019 / $0.023 | 2.0 / 2.0  | 262 / 254          |               | no over-triggering   |

Caveats: the runs predate charts, hardening, line style, wide graphs and the authored kinds; F1 is by name match against a truth, which favours exact tools on both sides; one model (Sonnet), small samples. The two November runs were triggered by mistake during this phase (`scripts/trial/run.mjs --help` has no help flag and ran 2 real trials, about $0.19; pitfall added to `docs/knowledge/pitfalls.md`).

## Picture maker (W13h, 13 scenarios, today's build)

| scenario                  | calls to final | failed calls           | catalog lookups | slowest call |
| ------------------------- | -------------- | ---------------------- | --------------- | ------------ |
| grocery context, exec     | 1              | 0                      | 0               | 378 ms       |
| grocery context, engineer | 2              | 1 (edge `style`)       | 0               | 343 ms       |
| order service             | 2              | 0 (re-layout)          | 0               | 1,761 ms     |
| checkout sequence         | 1              | 0                      | 1               | 406 ms       |
| purchase approval         | 3              | 1 (group id = node id) | 0               | 1,786 ms     |
| event mesh                | 2              | 1 (edge `style`)       | 0               | 552 ms       |
| order lifecycle           | 1              | 0                      | 1               | 688 ms       |
| discount rules            | 1              | 0                      | 1               | 680 ms       |
| request path (calls)      | 1              | 0                      | 0               | 1,478 ms     |
| class model (types)       | 2              | 0 (retry for fields)   | 0               | 1,549 ms     |
| compose stack (infra)     | 1              | 0                      | 0               | 911 ms       |
| edit distance (trace)     | 1              | 0                      | 1               | 848 ms       |
| revenue regions (chart)   | 2              | 0 (sorting)            | 1               | 761 ms       |

21 render calls, 3 failed, 7 catalog lookups. Retries that were not failures (4) were the agent trying to make a readable picture: re-layout, fields, sorting. Two of them did not succeed (attempt 3 of purchase approval was worse; class fields never appear in a PNG).

**What the agent wanted and the tools do not have** (from the log, each asked for at least once): edge styles (dashed, sync vs async), person, database, queue, gateway and start/end shapes, swimlanes, alt/opt/loop frames in sequences, number badges, class fields in the picture, horizontal bars.

## What an agent gets back on failure (replay)

| failure class                         | message the agent sees                                                          | lists the allowed choices?                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| unknown edge key (`style`)            | `Invalid graph: ... edges[0]: Unrecognized key: "style"`                        | **no**: does not say which keys an edge takes, or that line style is not supported |
| group id equals a node id             | names the id and the shared-namespace rule                                      | n/a, clear                                                                         |
| bar with `data`, `horizontal`         | `spec.categories` and `spec.series` required; `data`, `horizontal` unrecognized | partly: names the required keys                                                    |
| pie with an object                    | `spec.slices` expected array                                                    | no shape example                                                                   |
| bad `rankdir`                         | enum list `TB, LR, BT, RL`                                                      | yes                                                                                |
| `analyze_calls` forward with no entry | `mode "forward" needs an entry`, expected format given                          | yes                                                                                |
| 300 nodes, 600 edges                  | **success**, 1341 x 4000 PNG, no warning                                        | silent                                                                             |

**Skill and schema disagree:** the skill (`plugin/skills/diagrams/SKILL.md:69`) tells the agent to "use a horizontal `bar`", but the bar spec has no orientation field; `spec.horizontal` is one of the six recorded mistakes in the usage report. Other recorded mistakes: `spec.data` (twice), `spec.categories`/`series`/`slices` shape, `groups[].id`.

## Before numbers for the Phase 6 experiments

| experiment                                        | before (today)                                                                            | measure after                                                |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| (a) readability guard, collapse at about 60 nodes | 300-node graph: success, no warning; W13h 7 of 32 lost answers were "unreadable"          | warning or collapse on the same replay; comprehension share  |
| (b) errors list allowed keys                      | edge `style` failed 2 of 13 scenarios; 6 of 6 recorded failures are key or shape mistakes | failed calls per scenario on the same 13                     |
| (c) skill aligned with schemas                    | skill advises a horizontal bar that does not exist                                        | `spec.horizontal` count in usage report goes to 0            |
| (d) tool-surface consolidation                    | 18 tools, 8,788 tokens                                                                    | per `docs/plans/tool-surface.md` go/no-go, with eval numbers |

## Owner-run steps (cannot run inside a session)

1. `npm run evals` three times from a normal terminal (tool selection and first-try validity; never run so far).
2. Trial batches by area on today's build, one at a time with `--budget 1`: `node scripts/trial/run.mjs --tasks area:<name> --repos-dir ~/trial-repos --budget 1` for `class-diagrams`, `import-and-call-graphs`, `folder-trees`, `schema-and-infra`, `graph-drawing`, `specs-and-charts`, `data-structures` (list first with `--dry`), then `npm run trial:pictures`.
3. Readability ratings on the trial sheet (`docs/trials/README.md`, "Readability needs people"): the only way the trials can say anything about the pictures.
