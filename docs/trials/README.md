# Trials: does diagram-mcp draw what is asked, in few calls, and does it look good?

Plan and rationale: `docs/plans/diagram-trial.md` (and `docs/plans/trial-sdlc.md` for the first, broader trial). This file is how to run it. The trial tooling does not know about diagram-mcp (a condition is a set of `claude` arguments in `test/trials/conditions.json`), so it can be reused to compare any two ways of working, for example for the context-harness project.

## The usual check (cheap): the plugin alone

diagram-mcp's job is to draw a diagram on demand. The check that matters is whether it does that with no failed calls, in few turns, and whether the picture looks good. How the agent behaves without the plugin is not a concern here, so the default run is condition C only on 12 tasks, one run each (about a dollar notionally, a dozen runs of the plan quota):

```bash
npm run trial:setup -- --repos-dir ~/trial-repos
node scripts/trial/run.mjs --tasks smoke --repos-dir ~/trial-repos --budget 1
npm run trial:report -- --alone --since 2026-10-13
```

(`--alone` shows only the plugin's runs, `--since` only the runs from that time on; without them old runs of the optional comparison are mixed in.) The report then shows, per task, the quality of the diagram (edges and nodes against the truth), the images produced, the diagram-tool calls, the **failed calls** (the retries to drive towards zero), turns and output tokens. A run stops by itself, recording nothing, when the plan limit or the login is gone. Whether it looks good is judged by eye: `npm run trial:pictures -- --since 2026-10-13T07:30` builds one page with every task's picture and score (`open work/trial/pictures/index.html`). Each run keeps its own files in the `out` folder of its run folder, under the day's date: the pictures are the `.png` and `.svg` files there, the `.json` is the saved source and `index.jsonl` the record.

The comparison with the agent working alone (conditions A and C below) is optional and expensive; run it only for a reason, on a few tasks.

## Run by batch: only what a change touched

`test/trials/areas.json` maps source paths to the tasks that exercise them (class diagrams, import and call graphs, folder trees, schema and infra, graph drawing, specs and charts, data structures). After a change, run only those:

```bash
node scripts/trial/run.mjs --tasks changed --dry --since <git ref>      # which tasks (uncommitted files when no --since)
node scripts/trial/run.mjs --tasks changed --repos-dir ~/trial-repos --budget 1
node scripts/trial/run.mjs --tasks area:class-diagrams --repos-dir ~/trial-repos --budget 1
```

A change in shared code (server, sandbox, config, IR, skill) or in a source path no area lists runs the smoke set; docs and tests run nothing. `test/trial/areas.test.ts` fails when a source folder is in no area. The free, model-less look at every diagram kind is `npm run showcase` (builds nothing; run `npm run build` first); it draws about 70 diagrams through the real server into `work/showcase/out/index.html`.

## What is compared

| Condition | Setup                                                                                                                                                                                                            |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A         | the same model and flags, no diagram plugin: the agent reads, greps, runs scripts and writes diagrams itself (Mermaid, DOT, text)                                                                                |
| B         | A plus the `diagrams` skill and the 18 tools, not told to use them (tool selection is measured by `npm run evals`; B is optional here)                                                                           |
| C         | B plus one sentence on diagram tasks telling the agent to use the diagram tools. This is the main comparison: A against C. The server runs with the repository as its only read root and a private output folder |

All use `--setting-sources project --strict-mcp-config --permission-mode dontAsk` with an allowlist of read-only tools, so your own user-level skills, plugins and MCP servers are out of the measurement and nothing can write outside the throwaway clone.

## Tasks (`test/trials/tasks.json`, field `group`)

- **diagram** (22, the primary set): code-derived diagrams of five repositories at three sizes (import graphs of 16, 40, 64 and 175 edges, a folder tree, a class diagram of JPA relations, ER, Kubernetes map, a data-structure drawing), described-in-words diagrams from fixture files in `test/trials/workspace/` (flowchart, org chart, state diagram, architecture, mind map, sequence, Gantt, chart, comparison matrix, action-item board), and two **edit** tasks (a diagram file plus a change request).
- **analyzer** (6): questions where an analyzer should beat reading (cycles, dependents, impact, inheritance, JPA relations).
- **control** (3): prompts that need no picture; any diagram tool call there is wasted.
- **questions** (7): plain questions no tool can help with; kept for completeness, not part of the default run.

Ground truth is computed from the files by code that shares nothing with diagram-mcp (`scripts/trial/truth.mjs`: regular expressions, Python `ast`, the `yaml` parser, `git`), and `npm run trial:selftest` proves the scoring on every task.

## How a diagram is scored

From what the run left behind, not from what the agent says: the files of the server's last render or export call plus whatever the agent wrote by hand (earlier renders and saved analyzer graphs are not the delivered picture). `scripts/trial/artifacts.mjs` reads our Graph IR, Mermaid (flowchart, state, sequence, class, ER), DOT and Graphviz SVG into nodes and edges and matches them to the truth by name. **Quality** = edge F1 where the truth names edges, otherwise the share of its entities found. The `ANSWER:` line (what the agent claims) is scored separately as **claim**; a gap between the two is a finding. Also reported: images produced, output tokens, turns, cost, and `retries` (failed calls of our tools).

## Run it (from a normal terminal; `claude -p` does not work inside a Claude session)

Put the repositories outside cloud-synced folders. `trial:setup` rewrites the `workspace` fixtures every time: run it again after the fixtures change.

```bash
npm run trial:setup -- --repos-dir ~/trial-repos
npm run trial:selftest
node scripts/trial/run.mjs --tasks smoke --repos-dir ~/trial-repos --budget 1      # the usual check: C only, 12 runs
node scripts/trial/run.mjs --tasks <a few ids> --conditions A,C --repeat 2 --repos-dir ~/trial-repos --budget 1   # optional comparison with the agent alone
npm run trial:report
```

`--tasks` takes `pilot`, `default`, `all`, a group name or a comma-separated list of ids. For every task and repetition the order of the conditions is shuffled with `--seed`, so prompt caching does not favour one condition. A run that prints nothing for 3 minutes is stopped (a stalled connection); none lasts over 15 minutes. `--budget` caps each run in dollars. The runs use your Claude plan quota.

Results: `docs/trials/results.jsonl` (one line per run; runs of the first trial have no `seed` and are left out of the report unless you add `--all`). Everything else of a run is in `work/trial/runs/<run id>/`: `stream.jsonl` (the raw events), `out/` (what the server wrote, in its daily folder), `artifacts/` (what the agent wrote by hand).

## After the scoring code changes

`npm run trial:rescore` shows, free of any model call, which stored diagram scores would change when recomputed from the run folders in `work/trial/runs/`; `npm run trial:rescore -- --write` rewrites `results.jsonl` (the old file is kept in `work/trial/`). Only scores derived from the artifacts change; what was measured during the run does not.

## Reading the report

`npm run trial:report` (add `-- --with B` for the other condition): diagram tasks first, then analyzer questions, controls, readability ratings, errors and failed runs. Failed runs are never averaged in. A gap in quality above 0.05 is a difference; at equal quality compare output tokens and turns (steady) before cost (moved by caching). The control section shows over-triggering and the fixed price of having the plugin installed. Errors are split by cause: server faults (`INTERNAL`) must be 0; every `INVALID_INPUT` is a description or schema to improve.

## Readability needs people

```bash
npm run trial:sheet                       # work/trial/rating/sheet.html (add -- --mermaid-cdn to draw Mermaid in your browser)
node scripts/trial/sheet.mjs --import ~/Downloads/ratings.json
```

The sheet shows the pictures of A and C under random letters with four questions each; the key stays in `work/trial/rating/key.json` until you import. Ratings go to `docs/trials/ratings.jsonl` and appear in the report.

## Limits to keep in mind

One model, one machine, small samples (use `--repeat 3` or more before believing a difference of a few points). Answers and edge scores favour exact tools; they say nothing about how a picture looks, which is why the sheet exists. Git-history questions need history, which only the `self` clone has. The trial measures diagrams, not code generation. Rerun on your daily model before deciding.
