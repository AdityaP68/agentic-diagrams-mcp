# Trials: does diagram-mcp pay for itself?

Plan and rationale: `docs/plans/trial-sdlc.md`. This file is how to run it. The trial tooling does not know about diagram-mcp (a condition is a set of `claude` arguments in `test/trials/conditions.json`), so it can be reused to compare any two ways of working, for example for the context-harness project.

## What is compared

| Condition | Setup                                                                                                                                                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A         | the same model and flags, no diagram plugin (read, grep, shell, scripts)                                                                                                                                                                   |
| B         | A plus the `diagrams` skill and the 18 tools (the server runs with the repository as its only read root and a private output folder, daily layout)                                                                                         |
| C         | B plus one sentence on diagram-mode tasks telling the agent to use the diagram tools. B measures whether the agent picks the tools by itself; C measures the tools when they are used. Report: `npm run trial:report -- --base A --with C` |

Both use `--setting-sources project --strict-mcp-config --permission-mode dontAsk` with an allowlist of read-only tools, so your own user-level skills, plugins and MCP servers are out of the measurement and nothing can write outside the throwaway clone.

## Repositories (pinned commits in `test/trials/tasks.json`)

axios (JavaScript, ES modules), flask (Python), spring-petclinic (Java, JPA, SQL, CI), GoogleCloudPlatform/microservices-demo (Kubernetes manifests of 12 deployments), and this project at tag `m13` (TypeScript, has git history). Ground truth is computed from the files by code that shares nothing with diagram-mcp (`scripts/trial/truth.mjs`: regular expressions, Python `ast`, the `yaml` parser, `git`), and `npm run trial:selftest` proves the scoring on every task. Four truths were also cross-checked by hand with grep.

## Tasks

23 scored tasks and 3 control prompts. 18 scored tasks are code-derived questions on the five repositories (onboarding, design, implementation, review, debugging, release, maintenance, documentation); two of them are large import graphs (axios `lib/`, 72 files and 175 edges; this project's `src/render/`, 23 files and 64 edges) where writing the diagram by hand is error-prone. 5 are **communication** tasks on fixture files in `test/trials/workspace/` (meeting notes, a flow description, a release plan, metrics, an ADR): action items for a follow-up meeting, a release schedule with dependencies, a sequence diagram for a demo, a revenue chart for slides, a comparison diagram for an ADR. 12 scored tasks are in diagram mode (the agent must produce a diagram; the artifact is scored by coverage of the entities the truth names). The 3 control prompts need no picture (any diagram tool call there is wasted). For the communication tasks the baseline A is the realistic alternative: the agent writes Mermaid or plain text itself. Every scored task ends with `ANSWER: [...]` so answers are compared as sets (precision, recall, F1) without a judge.

## Run it (from a normal terminal; `claude -p` does not work inside a Claude session)

Put the repositories outside cloud-synced folders (iCloud Documents makes the sync daemons compete with the runs):

```bash
npm run trial:setup -- --repos-dir ~/trial-repos
npm run trial:selftest
node scripts/trial/probe.mjs --repos-dir ~/trial-repos      # a few cents: flags, auth, 18 tools, skill, fixed cost
node scripts/trial/run.mjs --tasks pilot --conditions A,B --repos-dir ~/trial-repos --model sonnet   # 4 runs
npm run trial:report
```

Then, after reading the pilot's cost per run:

```bash
node scripts/trial/run.mjs --tasks all --conditions A,B,C --repeat 1 --repos-dir ~/trial-repos --budget 2   # screening: 26 tasks x 3
npm run trial:report -- --base A --with C   # the tools when they are used (B: whether the agent picks them)
node scripts/trial/run.mjs --tasks <the interesting ones> --conditions A,B --repeat 5 --repos-dir ~/trial-repos   # depth
```

`--budget` caps each run in dollars. Results: `docs/trials/results.jsonl` (one line per run: tokens by kind, cost, turns, time, tool calls, diagram calls, F1, coverage); raw streams in `diagram-out/trial/runs/`.

## Reading the report

Quality first (F1, and coverage for diagram tasks), then cost, time and turns. `diagram errors B` counts failed calls of our tools (retries the agent had to make); it should be 0. Five points of F1 and 10 to 25 percent of cost are noise at one repetition. The control section shows over-triggering and the fixed price of the plugin on a prompt that does not use it. Decision rules: a tool or diagram type stays in the default surface when it wins on quality or on cost in most of its tasks and never loses badly on the other; otherwise it is demoted (still reachable through `diagram_catalog`). A task where A already reaches F1 1.0 cheaply is evidence that the diagram tools are overkill for that question.

## Limits to keep in mind

Answers are set questions, so they favor exact tools; they say nothing about how readable a picture is (a handful of diagrams should be rated by hand: open `diagram-out/trial/runs/<id>/out/`). Readability of a picture cannot be scored by a program: open the artifacts of the diagram tasks (the run folder under `diagram-out/trial/runs/`) and rate a handful by hand, side by side. Git-history questions need history, which only the `self` clone has. One model, one machine: rerun on your daily model before deciding.
