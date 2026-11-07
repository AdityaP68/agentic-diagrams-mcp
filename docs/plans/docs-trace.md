# Plan: `npm run trace` (docs-site phase 0.5)

Source of truth: `docs/plans/docs-site.md` section 5.1. Budget about 120k output plus helper reports; stop and report at 1.4x. Tool surface stays frozen (no change to MCP schemas or descriptions). Nothing here costs agent runs: it only reads transcripts that already exist.

## What it does

`npm run trace -- --session <transcript.jsonl> [--out <dir>] [--stage <name>] [--delivered <file>]` reads one Claude Code transcript and the subagent transcripts beside it (`<session>/subagents/*.jsonl` with `.meta.json` for the role), and writes `calls.jsonl` (one line per tool call) plus a printed report. Default out dir `docs/site/_trace/`.

Privacy: a call line in `calls.jsonl` holds only tool name, role, stage, argument hash (sha256 of canonical JSON of the input, 12 hex), target (a path, or the MCP tool name), result size in bytes, error flag, token numbers and times. Never prompt text, file contents or result text. Targets that are not file paths or tool names are dropped.

## Prompts and inputs (owner request, 2026-11-04)

Every prompt and input used for each task and subtask is recorded, in a separate file `prompts.jsonl` beside `calls.jsonl` (same out dir), so the call table stays free of text and the prompts can be kept, diffed and reused on their own. One line per prompt:

- `kind`: `user` (a message typed by the owner, including pasted content), `agent-task` (the `prompt` of an `Agent` call: orchestrator to subagent), `agent-message` (a `SendMessage` between agents), `tool-input` (the input of a call to an MCP tool or to Bash/Edit/Write, only with `--inputs all`; default records MCP tool inputs only), `skill-args` (a `Skill` call).
- `from` / `to` (role names: `owner`, `main`, or the subagent's description), `stage`, `task` (the ledger task id when known), `callId` (the line in `calls.jsonl` it belongs to, by the same argument hash), `ts`, `hash` (sha256, 12 hex), `chars`, `text`.
- File contents are still never copied: tool inputs for `Write`/`Edit` keep path and sizes only, not the body. Everything else is verbatim.
- The file is local: `docs/site/_trace/` is added to `.gitignore` (prompts can hold pasted material). A published run copies chosen prompts by hand into the plan or report. The report adds a prompt table: per role, prompts, chars, and the repeated prompt prefixes (same first 200 chars sent to several agents), so shared boilerplate is visible.
- The agent prompts are also what the docs site's workflow track tunes (`code-docs` skill, role prompts): this file is the record of what each round used.

## Modules (all in `scripts/trace/`, pure functions, tested without files)

| file           | exports                                                                      | job                                                                                       |
| -------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `read.ts`      | `readCalls(mainText, subagents[])` -> `TraceCall[]`                          | pair `tool_use` with `tool_result`, tokens of the turn (last line per requestId), time    |
| `label.ts`     | `labelCall(call, history)` -> `'right' / 'wrong' / 'avoidable' / 'unplaced'` | M10 rules from the 5.1 table, in order                                                    |
| `used.ts`      | `markUsed(calls, delivered)` -> calls with `used`                            | M11: product traceable into the delivered docs (manifest, cited path, saved IR)           |
| `redundant.ts` | `findRedundancy(calls)` -> patterns with tokens                              | M12: re-read by one agent, same hash twice, re-render without change, failed call + retry |
| `stages.ts`    | `stageSplit(calls)`                                                          | M13: tokens and time per stage and role                                                   |
| `prompts.ts`   | `readPrompts(mainText, subagents[], opts)` -> `PromptRecord[]`               | owner messages, Agent/SendMessage/Skill prompts, MCP inputs, linked to calls by hash      |
| `report.ts`    | `renderReport(calls, prompts)` -> string                                     | per-tool table, top 5 redundant patterns, stage split, recommendations slot               |
| `../trace.ts`  | CLI                                                                          | args, files, writes `calls.jsonl`                                                         |

Shared type `TraceCall` is in `scripts/trace/types.ts` (written first, the test-writer may read it).

## Rules decided here (the table in 5.1 turned into code)

- Stage comes from `--stage` (whole run) or, per call, from the role: `inventory` for roles with "inventory" or "facts" in the description, `review` for "review" / "fact-check" / "critic" / "reader", `fix` for "fix", else `generate`. Main-thread calls are `generate` unless `--stage` says otherwise.
- Structure rule: `Grep` or `Glob` or `Bash` (`find`, `ls -R`, `tree`) more than 5 times by one agent in a row with no `analyze_*` call before them: `wrong` on the fifth and later. Any `analyze_*` / `transform_graph` / `query_graph` call is `right`.
- `Read` of a path already read by the same agent with no `Edit` or `Write` of it in between: `avoidable`. `Read` of a path listed in `_facts.json` facts (`--facts` file of paths): `avoidable`.
- Same tool and same argument hash as an earlier call: `avoidable` (the first stays `right`). `validate_diagram` followed by a successful render of the same source: `avoidable`. `diagram_catalog` with a `kind` the skill already documents (`--known-kinds`): `wrong`.
- Everything else is `unplaced` (goes to the hand-label sample). Local tools (`Bash` for build/test, `Edit`, `Write`, plan tools) are `right` by default: only calls about structure and facts are judged.

## Redundancy patterns (M12), each with tokens

`reread-same-agent`, `same-hash`, `rerender-no-change` (render with same argument hash as before), `failed-retry` (an error followed by the same tool within 5 calls: tokens of both), `cross-agent-read` (same path read by two or more agents). Tokens of a call are its turn's output plus the cache-write of its turn, split evenly across the tool calls in that turn. Share = pattern tokens over all tokens in scope.

## Used (M11)

Inputs: `--delivered <file>` listing delivered paths one per line (manifest entries, cited `path:line`). A call is used when its target is in the list, or it wrote a file in the list, or an MCP call's saved output path is in the list. Without `--delivered` every call is `used: null` and the report says so (no guess).

## Report

Per tool: calls, right / wrong / avoidable / unplaced, used share (or "n/a"), tokens, failures. Then top 5 redundant patterns with tokens and share, then stage split (tokens, time, calls per stage and role), then a line "recommendations: fill in by hand" (the script does not invent them).

## Tests (written first by the test-writer from this plan and 5.1, without reading the implementation)

`test/trace/*.test.ts` with small hand-written transcript strings built in `test/helpers/trace-fixtures.ts`: pairing and error detection, token split, last-line-per-requestId, subagent role from meta, privacy (no result text in the output, targets that are not paths dropped), each label rule, each redundancy pattern, used with and without `--delivered`, stage split, determinism (same input, byte-identical report), hostile lines (bad JSON, huge line, missing fields) never throw.

## Done when

Tests green, `npm run check` green, run on the previous session's transcript (`bf0badf2...`, with its one subagent) and the report shown to the owner. Tag `docs-trace`. Phase 1 (pilot) not started.

## Addendum: performance and task classes (owner request, 2026-11-04)

Goal: enough data per call and per task to benchmark the MCP and say which classes of task it handles well. Ledger task `docs-trace-perf`, budget about 70k plus one test-writer (about 70k); stop and report at 1.4x. Nothing new runs agents. Tool surface unchanged.

**Data sources.** The transcript gives round-trip time (`ms`), result bytes and tokens. The server's own daily record (`<out>/<day>/index.jsonl`, `failures.jsonl`, passed with `--server-dir`) gives server time `ms`, `ok`, scalar input and `stats` (nodes, edges when present). Server records are joined to MCP calls by tool name and time (the record's time inside the call's tool_use to tool_result window, plus or minus 2 s; each record used once, calls taken in order). A call keeps the join in the sidecar (like `src`), never as a new field of `TraceCall`.

**Modules (all in `scripts/trace/`)**

| file           | exports                                                | job                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `serverrec.ts` | `readServerRecords(text)`, `attachServer(calls, recs)` | parse index/failures lines (hostile input safe), join to calls                                                                                                                                                                                                                                                                                                                            |
| `perf.ts`      | `percentile(values, p)`, `perfByTool(calls)`           | per tool: calls, failure rate, p50 / p95 / max round trip and server ms, result bytes p50/max, tokens per call, share of time spent outside the server (round trip minus server)                                                                                                                                                                                                          |
| `classify.ts`  | `classOf(call)`, `sizeBand(nodes)`                     | task class from tool: `code-structure` (analyze_imports, calls, types, filesystem), `infra-config` (infra, schema, openapi, bpmn), `git-history`, `graph-transform` (transform, query), `hand-drawn` (render_diagram, render_graph), `data-structure`, `algorithm-trace`, `export-validate`, `catalog`, `other`; size band `small` up to 50 nodes, `medium` up to 500, `large`, `unknown` |
| `tasks.ts`     | `readTasks(mainText, subs, opts)`                      | one task per owner message: calls from that message to the next (subagent calls by time), tokens, ms, classes, `promptHash` (links to prompts.jsonl), outcome: `delivered` (last diagram call ok, no failure before), `retried` (ok after at least one failure), `abandoned` (last diagram call failed), `no-diagram`                                                                     |
| `benchmark.ts` | `buildBenchmark(calls, tasks)`                         | by class and size band: tasks, outcome counts, success rate, p50 / p95 task time, tokens per task, calls per task; by tool: the perf rows; header with run date, transcript count                                                                                                                                                                                                         |
| `report.ts`    | `renderReport(calls, prompts, bench?)`                 | adds "Performance" (per-tool table) and "Task classes" (benchmark table) sections                                                                                                                                                                                                                                                                                                         |

CLI: `--server-dir <dir>` (repeatable days), writes `benchmark.json` beside `calls.jsonl`. Benchmarks from several runs are compared by diffing `benchmark.json` (the file has no times or paths, only numbers and class names, byte-identical for the same input).

**Classification rule of thumb.** The class says what the user asked for, inferred from the first diagram-mcp tool of the task; a task with several classes is listed under each and counted once per class. Calls and tasks the rules cannot classify are `other` and printed with their count, never dropped.
