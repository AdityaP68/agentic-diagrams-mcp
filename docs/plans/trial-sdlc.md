# Trial plan (proposal, to be decided with the owner): does diagram-mcp pay for itself across the SDLC?

Question: for the work a developer does in each SDLC phase, does using diagram-mcp (skill + 18 tools) give a better result, or the same result for fewer tokens and less time, than the same agent without it? The answer decides what stays in the default tool surface, which diagram types are worth documenting, and whether the skill is too eager.

## Conditions

| Id  | Setup                                                                                  | Why                                       |
| --- | -------------------------------------------------------------------------------------- | ----------------------------------------- |
| A   | Claude Code, plugin NOT installed (grep, read, and a text answer)                      | The baseline every task is compared with  |
| B   | Claude Code with the plugin (skill, commands, all tools)                               | The product as shipped                    |
| C   | later: a lean profile (fewer tools exposed) if B shows tool-definition cost dominating | Tests the tool-surface decision with data |

## What is measured per run (all from the run's transcript and result JSON; no self-reporting)

- Cost: input, cache-read, cache-creation and output tokens, USD as reported, number of tool calls, wall time.
- Fixed overhead: tokens of tool definitions and skill descriptions in B (the price of having the plugin installed in a session where it is not used).
- Correctness: tasks with checkable ground truth are scored by a script (for example "the cycles found equal the known cycles", "the dependents listed equal the known dependents", "the services drawn equal the compose services"). Judgment tasks are scored blind by the owner on a 1 to 5 scale (diagram removed from the answer's file names so condition A and B look alike).
- Value: would the owner keep the artifact (yes or no) and did the picture show something the text did not (yes or no).
- Over-triggering: control prompts that need NO picture ("explain this function"): B must not call a diagram tool; every call there is pure waste.

ROI per task = quality (score) and cost (tokens, time) of B against A. A type or tool is kept when it wins on quality or on cost in most of its tasks and never loses badly on the other; otherwise it is demoted from the default surface (still reachable through `diagram_catalog`).

## Breadth: the SDLC phases and candidate tasks (one task per row first)

| Phase                   | Task examples (each on a real repository)                                                              | Likely tools                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------- |
| Onboarding              | "Give me the architecture of this repo", "where does module X sit"                                     | analyze_imports, filesystem, render |
| Design and planning     | "Sequence diagram of the login flow", "ER diagram from these migrations", "compare 3 options (matrix)" | analyze_schema, render_diagram      |
| Implementation          | "What breaks if I change function F" (reverse call graph), "break this import cycle"                   | analyze_calls, query_graph          |
| Code review             | "Show the modules this PR touches and who depends on them"                                             | git, imports, transform_graph       |
| Testing and quality     | "Where are the hotspots (churn x size)", "test pyramid of this repo"                                   | analyze_git, charts                 |
| Debugging and incidents | "Trace what runs from this entry point", "which services does this alert touch"                        | analyze_calls, analyze_infra        |
| Release and operations  | "Draw the CI pipeline", "Kubernetes or compose topology", "release timeline"                           | analyze_infra, gantt                |
| Documentation           | "Diagram for the README", "ADR figure", "chart of last quarter's numbers"                              | render_graph, charts                |
| Maintenance             | "Where is the weight in this repo (treemap)", "types and their relations"                              | filesystem, analyze_types           |

Known gaps to record honestly (no tool today): a diff-aware view (only git history), test coverage maps, runtime traces.

## Length: depth, only where the screening shows promise

1. Screening pass: 9 tasks x 2 repositories (different language and size) x 2 conditions x 1 run = 36 runs. A 4-run pilot first measures the real cost per run and fixes the budget.
2. Depth pass on the phases that look promising or surprising: 5 repetitions per task and condition (variance), terse and detailed prompt styles, and a cheaper model for B (does Haiku or Sonnet with the tools match Opus without them? That is where the ROI can be large).
3. Control prompts (no picture needed) in every phase.

## Mechanics (what I would build; nothing runs inside a session because `claude -p` fails there)

- `test/trials/tasks.json`: task id, phase, repository, prompt, checker (script id or "owner score"), condition list.
- `scripts/trial/run.mjs`: runs each task and condition from a normal terminal with `claude -p --output-format json`, in a throwaway checkout, A with the plugin disabled and B with `--plugin-dir plugin`, saves result JSON and transcript, writes `docs/trials/results.jsonl`.
- `scripts/trial/report.mjs`: per phase and per tool: median tokens, time, score, win rate, over-trigger rate; a table the owner can read in a minute.
- Checkers for the auto-scorable tasks; a blind sheet for the rest.

## Decisions needed from the owner

1. Which repositories (2 to 3, with a size and language spread, ideally ones you know well so you can judge the answers)?
2. Budget ceiling for the screening pass, after the 4-run pilot.
3. Are all nine phases in scope for screening, or the five you meet most often?
4. Which model do you actually use day to day (the cost comparison should use it)?
