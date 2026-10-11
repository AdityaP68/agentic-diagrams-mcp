# Plan: explicit use, fewer retries, a usage report (owner request, 2026-10-12)

Owner direction after the SDLC trial: the plugin is used **only when the user asks for it**; the agent's job is to hand over and manage context accurately; retries must fall as usage grows; a simple diagram must still pay for itself; and the way it "gets better over time" is a recorded, analysed, fixed loop.

## What the trial showed (docs/trials/results.jsonl, 84 runs, one model, one repetition)

- Without being told, the agent never called a diagram tool (0 of 10 diagram tasks); told to (condition C) it did in 8 of 10. It hand-writes Mermaid otherwise and says it did not render it.
- 3 of 8 runs with the tools had a failed call; two were the same mistake: `edges` written with `from` / `to` (the sequence spec uses those names) where the graph wants `source` / `target`. The tool description only said `edges: [...]`.
- The skill demands `diagram_catalog`, then `validate_diagram`, then the render tool, and says "one retry usually suffices": the workflow itself costs 3 to 4 turns plus the host's `ToolSearch`. Extra cost per simple diagram was 1 to 4 cents.
- Failed calls are not recorded at all: the M13 record only keeps calls that wrote files, so the server cannot see its own retries.

## Design

1. **Say the shape once** (prevention at the source): the `graph` description names the node and edge fields (`edges: [{ source, target, label? }]`).
2. **Accept the obvious alias** (`src/graph/aliases.ts`): at the one place untrusted graphs are parsed (`parseGraph`), an edge that has `from` / `to` and neither `source` nor `target` is read as `source` / `target`. Nothing else is rewritten, the IR stays strict, the input object is not mutated, and the fix-up is noted in the request so the record shows it (`fixups: ["edge-from-to"]`). No change to tool results.
3. **Record failures** (`failures.jsonl` in the day's folder, plus `fixups` on the normal record): tool, error code, up to 5 normalized issue patterns (`edges[].source: string`: index numbers replaced by `[]`, keys that are not schema field names masked, message text never copied), time, ms. No inputs, no labels, no file content. Capped at 1 MB per day. Flat layout and the day-folder rules are unchanged; a call that fails now leaves one failure line (it used to leave nothing).
4. **Usage report** (`scripts/usage-report.ts`, `npm run usage:report -- [--dir <outDir>] [--days N]`): per tool calls, failures, failure rate, recovered retries (a failure followed by a success of the same tool within 10 minutes), top error codes, top issue patterns, fix-ups applied, and a per-day failure rate so the trend is visible. Pure `summarize(lines)` function, tested.
5. **Explicit use only**: the skill description becomes short and says to use the skill only when the user names diagram-mcp (or asks for its rendered output); the body drops the mandatory `diagram_catalog` and `validate_diagram` steps for the common kinds, carries the Graph IR edge shape and compact spec shapes for sequence, gantt, bar and comparison-matrix, and says: render directly, on `INVALID_INPUT` fix the named `path` and retry once. `diagram_catalog` stays for the rest.
6. **Evals follow the policy**: positive prompts now name diagram-mcp; eight implicit twins (`<id>-implicit`) must NOT call a diagram tool.
7. **Trial**: two large-graph tasks (import graph of axios `lib/`, module import graph of flask) where hand-writing is impractical; tasks and truths tested by `trial:selftest`.

Out of scope: learning inside the server (it is offline and deterministic by design: the loop is record, report, human or agent fix, release); changing tool names or the 18-tool surface; a `disable-model-invocation` flag (the owner may still say "use diagram-mcp" in words).

## Tests (first, from the spec)

Alias: converts, leaves both-present and non-objects alone, no mutation, hostile keys (`__proto__`), cap respected, deterministic. Failure record: shape, bounds (5 issues, 80 chars, no control characters, indices normalized), no labels or values, size cap, flat layout writes nothing, `fixups` on the normal record. Usage report: counts, retry pairing, trend, empty and malformed lines tolerated. Tool definitions: the `graph` description names `source` and `target`; the context budget still passes. Skill: description under 300 characters and contains "diagram-mcp"; body mentions `source`/`target`. Evals: every positive names diagram-mcp, twins have empty `expect`.

## Steps

| Step | What                                                              | Est  |
| ---- | ----------------------------------------------------------------- | ---- |
| 1    | Tests for alias, failure record, report, skill and evals          | 25k  |
| 2    | Alias, description, failure record, request notes                 | 20k  |
| 3    | Usage report script                                               | 15k  |
| 4    | Skill rewrite, evals, trial tasks, docs, lessons                  | 25k  |
| 5    | Independent review (Opus), regression tests, gate, commit and tag | 55k  |
| Sum  |                                                                   | 140k |

## Review (independent, Opus)

HIGH: schema message text and free-form keys reached the failure record (sequence participant ids, `attrs` keys, quotes inside ids): replaced by a fixed vocabulary and masked paths. MEDIUM: the usage report read files as trusted (re-checked now, symlinked day folders skipped, `Map`-safe, linear pairing, cuts reported); the alias differed between graph tools (now one place for all inline graphs, not for saved files); an eval contradicted the skill; one trial truth disagreed with its prompt. LOW: unregistered tool names, unmeasured shown as zero, overall run cap restored, the double wrap of the SDK handler (the table entry is replaced instead). Each has a regression test in `test/explicit-use/`.
