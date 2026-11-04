# Agent experience and evaluation review — 15 October 2026

## Verdict

diagram-mcp is a useful local diagram artifact pipeline with unusually thoughtful boundaries and error handling. Its strongest agent benefit is moving parsing, graph operations, layout, rasterization and artifact storage out of model-generated scripts. It has credible evidence that an instructed Claude agent can deliver small diagrams in a few calls. It does **not** yet demonstrate general superiority over an agent writing Mermaid, reliable large-repository understanding, superior visual readability, or equal behavior across hosts.

My assessment is **7/10 for agent interface design, 6/10 for observed small-task usability, and 4/10 for the strength of evaluation evidence**. These are engineering judgments, not benchmark scores. A local developer preview is defensible once the main engineering checks pass; broad claims about production readiness, cost reduction or analyzer accuracy would outrun the evidence.

Scope: read-only source/trial inspection, existing report generation, MCP discovery/catalog calls and tool-definition measurement. No paid model runs, source fixes, dependency changes, full tests or rebuilds were performed by this reviewer. The working tree contains an unfinished folder-grouping/layout change. Measurements use the existing built server, which already exposes `analyze_types.groupBy`; they are not measurements of a clean release tag. The wider review owns fresh correctness and performance tests.

## What is well designed

- Tool names express useful intents: analyze imports/calls/types, query a saved graph, transform it, render it. This helps both humans and deferred tool search. Analyzers save IR; later calls can pass a filename instead of re-emitting an entire graph. See `src/tools/analyze-imports.ts:20`, `src/tools/render-graph.ts:43`, `src/graph/io.ts:1`.
- The Graph IR creates a reusable pipeline across analyzers and renderers. Query operations are genuinely useful to an agent: cycles, paths, fan-in/out, reachability and layer violations. Operations are already discriminated unions (`src/tools/query-graph.ts:28`, `src/tools/transform-graph.ts:30`). The old tool-surface plan's claim that these are wholly flat operation schemas is stale.
- Structured failures include error code, input path, expected value, bounded offending value and hints. Unknown failures do not leak stack traces to the client. `src/errors.ts:76` and `:102` are sound agent-facing design.
- Results preserve machine-readable structured content and a JSON text fallback. This follows the MCP compatibility recommendation; it is not inherently an unnecessary duplication bug. Whether both copies enter model context is host-dependent. [MCP structured content specification](https://modelcontextprotocol.io/specification/2025-06-18/server/tools#structured-content).
- PNG previews are bounded to 800 × 1,000 pixels and 150,000 bytes, with the larger artifact saved separately (`src/render/index.ts:54`). Batch graph rendering handles up to 12 items, reports per-item failure, and suppresses batch previews (`src/tools/render-graph.ts:8`, `:102`).
- Read/write annotations correctly acknowledge that analyzers create output files even while source repositories are read-only. Unresolved relationships and truncation are explicit instead of silently looking complete. Cancellation is propagated through request context.
- The plugin skill gives concrete examples, discourages unnecessary validation round trips, instructs the agent to narrow large graphs, and requires checking that rendering actually occurred (`plugin/skills/diagrams/SKILL.md:53`). Explicit invocation avoids surprise work. This is a preference enforced through instructions, not a security boundary in the server.

## Context overhead: measured, with the right interpretation

`npm run tools:cost` returned:

| Quantity                                             |                                                                Current measurement |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------: |
| Tools                                                |                                                                                 18 |
| Top-level parameters across tools                    |                                                                                173 |
| Serialized definition characters                     |                                                                             37,523 |
| Input schema characters                              |                                                                             26,880 |
| Description characters                               |                                                                              7,778 |
| Approximate total tokens, characters divided by four |                                                                              9,382 |
| Largest tools                                        | transform_graph ~1,148; query_graph ~1,027; analyze_calls ~830; analyze_types ~791 |

This is a rough **full-surface** size, not a tokenizer measurement and not the fixed cost of every conversation. It excludes prompt wrappers, skill text, images, responses and host-specific representation (`scripts/tool-cost.mjs:26`). The installed skill is another 5,666 bytes when loaded. The repository's 15 KB context-budget test concerns development instructions such as CLAUDE.md and STATE.md, not the installed user's runtime plugin (`test/harness/context-budget.test.ts:11`).

Current official Claude Code documentation says MCP tools are deferred by default. The 10% threshold applies to the optional `ENABLE_TOOL_SEARCH=auto` setting; provider, version and configuration can change this. Therefore the older local plan's universal threshold description should be revised. The current server has no MCP server instructions (`src/server.ts:11`), leaving discovery guidance dependent on the plugin skill and tool descriptions. [Claude Code tool-search configuration](https://code.claude.com/docs/en/mcp#configure-tool-search).

Historical controls estimate **417 extra first-turn input tokens**, with zero diagram calls in seven C-condition control runs. That is encouraging evidence for that particular host/configuration, not a portable guarantee. A catalog lookup can cost far more than idle installation:

| Read-only catalog request                     | Text response characters | Approximate text tokens |
| --------------------------------------------- | -----------------------: | ----------------------: |
| No arguments                                  |                   19,562 |                   4,891 |
| `status: supported`                           |                   16,735 |                   4,184 |
| `category: data-structure, status: supported` |                    3,813 |                     953 |
| `type: bst`                                   |                    5,122 |                   1,281 |
| `type: sequence`                              |                    2,304 |                     576 |
| `type: import-graph`                          |                    3,921 |                     980 |

The unfiltered catalog contains 108 rows, of which 94 are marked supported. Catalog rows, showcase kinds and separate rendering engines are different counts; do not advertise 108 fully rendered diagram types. Per-kind guides often include material for sibling kinds. A compact category list plus focused examples/schema would reduce lookup cost.

`transform_graph` returns inline IR by default up to 300 nodes+edges (`src/tools/transform-graph.ts:88`), whereas import/call/type analysis defaults inline IR off. A count cap is not a token cap: long labels, attributes and type members can make a small graph expensive. Prefer `inline:false` for file-based pipelines and enforce a serialized response-size budget. Preview bytes are transport cost, not text tokens; actual image-token consumption must be measured in each host. Claude Code's documentation confirms inline images may be scaled/compressed and original-byte handling depends on session settings. [Claude Code image results](https://code.claude.com/docs/en/mcp#images-in-tool-results).

## A reproduced agent-interface defect

**P1: a plausible wrong catalog argument silently succeeds with a much larger, unhelpful response.**

The historical BST trial first called `render_data_structure` with `params.values`, then called `diagram_catalog({kind:"bst"})`, then tried `params.insert`, and finally succeeded with `params.keys`. The actual trace is `work/trial/runs/2026-10-13T07-39-41-149Z-dia-bst-insert-C-1/stream.jsonl`; its summary is `docs/trials/results.jsonl:497`.

A fresh read-only MCP call reproduced the catalog behavior: `{kind:"bst"}` reports no error and returns all 108 rows, 19,562 text characters. The catalog expects `type`, unlike render tools which use `kind`; the unknown field is discarded before the handler chooses its unfiltered branch (`src/tools/diagram-catalog.ts:19`, `:33`). This creates an avoidable discovery failure that does not appear in the failed-call metric.

Fix by accepting a documented `kind` alias or rejecting unknown arguments with a corrective hint before stripping them. Add one protocol-level regression test. Keep all calls using one canonical field in examples. Estimated effort: half to one engineer-day including review.

The latest BST rerun completed in one diagram call after examples were improved. This is a real improvement, but one success does not establish a stable failure rate (`docs/trials/results.jsonl:503`).

## What the stored trials actually establish

Read-only commands used: `node scripts/trial/report.mjs` and `node scripts/trial/report.mjs --alone --since 2026-10-13`, plus direct aggregation of the stored JSONL.

| View                                        | Result                                                                             | Interpretation                                                                                                  |
| ------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| All comparable historical runs              | 140 valid, 200 failed excluded, 165 older-scoring runs excluded                    | Mixed history, not a release-quality aggregate. Most displayed failures are quota failures, not server crashes. |
| Eight diagram tasks with both A and C data  | 1 better, 7 equal, 0 worse on the report's quality rule                            | Small samples and structural scoring, not statistical proof of equivalence or superiority.                      |
| All C runs since 13 October                 | 15 valid runs, 13 tasks, 22 diagram calls, 2 INVALID_INPUT calls, 0 INTERNAL calls | Includes earlier failures and later corrected reruns.                                                           |
| Latest stored C run per task in that period | 13 tasks, 17 calls, 0 failed calls, 12 tasks with image artifacts                  | Descriptive latest-state snapshot, not an unbiased repeated trial.                                              |
| Latest-run wall time                        | Median 12.717 seconds; range 9.415–26.896 seconds                                  | Includes model and orchestration on this small workload. Not a load test or p95 promise.                        |

Recent source rows are `docs/trials/results.jsonl:491` through `:505`. PNG and SVG of one diagram are counted as two image artifacts: image counts are not distinct pictures or user-delivered outcomes.

The A/C evidence is mixed on efficiency. At equal scored quality, the historical sequence task used 66% more output tokens and roughly 116% more reported model cost with C; comparison-matrix cost was roughly 220% higher. The metrics-chart task used 57% fewer output tokens and 27% less cost with C. The caching caveat is real, and the samples are small. The defensible claim is reliable rendering infrastructure and saved artifacts, not universally cheaper diagram generation.

Several evidence gaps materially affect interpretation:

1. **A perfect graph score can accompany no picture.** `edit-flow-add-step` scores 1.0 with zero images (`docs/trials/results.jsonl:502`). Its prompt was subsequently changed to request a picture more explicitly; no rerun of that changed prompt is present. Completion must include artifact existence and rendered-image validity when a picture is requested.
2. **Petclinic 1.0 does not establish analyzer accuracy.** The latest JPA-class task used Grep and a hand-authored `render_graph` call, not `analyze_types` (`:505` and its raw stream). It demonstrates an agent-plus-renderer workflow. Separate analyzer-derived from agent-authored diagrams in reporting.
3. **Flask ground truth is incomplete for the requested class universe.** The Python truth code restricts class collection to `tree.body` (`scripts/trial/truth.mjs:170`), missing classes nested under conditional blocks. Latest output has all 18 truth edges plus ten extra edges; reported F1 is 0.783. The project's STATE records those extras as real TYPE_CHECKING classes. Reconcile and manually verify the truth before calling these ten analyzer false positives or claiming perfect accuracy.
4. **Semantic graph content is not visual correctness.** The artifact parser prioritizes saved JSON before DOT/Mermaid/SVG (`scripts/trial/artifacts.mjs:387`). Correct source plus an unreadable or incorrectly laid-out picture can still score highly. Text-only coverage for charts/matrices is also weak evidence for value-to-axis, date, order and label correctness (`scripts/trial/run.mjs:109`).
5. **No completed human readability ratings were found.** A rating sheet exists, but `docs/trials/ratings.jsonl` is absent. Structural F1 cannot answer whether the picture is readable or useful.
6. **No valid tool-selection evidence was found.** At inspection, all 193 files in `work/evals/results` contained only invalid rows. Many are apparent harness artifacts (exit/spawn failures); this is not evidence that 193 real model experiments failed. The current prompt set has 48 cases (28 positive, 20 negative), while docs still say 40. Do not infer selection accuracy from test coverage of the runner.
7. **The six analyzer-question comparisons often did not invoke an analyzer at all.** Their C median diagram calls are zero; condition C only appends explicit tool use to diagram tasks. Those results cannot quantify analyzer benefit.
8. **Revision provenance is insufficient.** Run summaries record model alias, seed and timestamps but not server source hash, dirty diff hash, skill/task/truth hashes or precise client/model revision (`scripts/trial/run.mjs:251`). Combining reruns after fixes obscures the state being evaluated. The default report classifies new-style results by presence of `seed`, not immutable experiment version (`scripts/trial/summary.mjs:116`).

The existing evaluation architecture is still a strong starting point: independent truth construction, shuffled A/C order, raw event retention, artifact-based scoring, no-diagram controls and a blinded rating workflow. It needs harder acceptance rules and versioned cohorts, not wholesale replacement.

## Appropriate expectations and host interoperability

Use it for offline artifact generation from known code/config formats, scoped dependency views, graph exploration, and repeatable charts/data-structure teaching aids. For a quick five-node explanation already rendered by the chat host, a Mermaid block may require less setup and fewer model turns. For full UML member compartments, C4 symbols, state start/end markers and decision diamonds, the current generic picture remains boxes; richer notation is present only in Mermaid export (`docs/evidence/known-limits.md:14`).

Code analysis supports JS/TS, Python and Java and is static/name-based. Runtime dispatch, callbacks, reflection, dependency injection, return-type inference and several module-resolution cases are intentionally unresolved. Expect an architectural aid, not a complete runtime execution graph or a language-server replacement. Use unresolved/truncation counts in the final user explanation (`docs/knowledge/spec/analyze_calls.md:56`).

Protocol portability and product portability are different. The server uses standard stdio MCP, image content and structured results; the packaged skill, slash commands and `${CLAUDE_PLUGIN_ROOT}` launcher integration are Claude-specific (`plugin/.mcp.json:1`). Other local MCP hosts need explicit Node command, read roots and output configuration. A remote host cannot automatically access the laptop's files or saved local paths. There are no MCP resources, prompts, output schemas or roots negotiation in the inspected source; these are optional capabilities, not protocol violations. No multi-host results were found.

Add concise server instructions so non-plugin hosts receive invocation and pipeline guidance. Add optional output schemas for stable result contracts, verify resource/path presentation per host, and consider intersecting client-provided roots with explicit server allowlists. Do not automatically broaden filesystem authorization. The present cwd-based root fallback requires careful setup in clients with different working-directory behavior (`src/config.ts:76`, `:124`).

Maintenance risk: schema-rejection recording accesses the SDK's private `_requestHandlers` map (`src/tools/recording.ts:77`). Pinned dependency versions and protocol regression tests mitigate this; SDK upgrades need explicit recording and unknown-field tests.

## Recommended validation workflow and work estimates

These estimates are engineering effort for an engineer familiar with this code, not measured implementation times or commitments. They overlap with the main release plan and must not be added blindly to its estimates.

| Priority | Deliverable and acceptance                                                                                                     | Estimated effort                                        |
| -------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| P1       | Fix catalog kind/type silent success; protocol regression; clearer syntax example                                              | 0.5–1 day                                               |
| P1       | Versioned trial records; correct Flask truth; required-picture and delivered-artifact checks; analyzer/authored classification | 2–4 days                                                |
| P1       | Native diagram readability review: 2 independent raters, representative small/wide/grouped cases, label/edge/notation checks   | 1–2 days of setup plus rating time                      |
| P2       | Compact catalog/guide responses; serialized response budgets; evaluate inline defaults and preview tradeoffs                   | 1–3 days                                                |
| P2       | Three-host smoke matrix: discovery, read roots, one analyzer, render, preview, cancellation, bad input and restart             | 2–4 days with hosts available                           |
| P2       | Valid selection evals and matched A/C runs, retaining failures and reporting per-cohort uncertainty                            | 2–3 days setup/analysis; external quota time additional |
| P3       | Experiment with tool consolidation only after a measured baseline                                                              | 2–4 days per candidate surface                          |

Suggested experiment sequence:

1. Freeze one source/skill/config revision and repaired truth; run protocol/syntax checks and the free showcase. Define success as correct requested content **and** valid requested artifact **and** acceptable readability.
2. Run the 48 selection prompts in an isolated environment, recording precise host/model and deferred/eager mode. Negative cases must cover ordinary non-diagram requests and requests that mention diagrams without naming diagram-mcp, matching the explicit-use policy. Positive cases should allow reasonable catalog discovery and measure end-to-end completion in addition to first decisive tool.
3. Use eight representative paired tasks × two conditions × five repetitions = 80 runs for an initial comparison. Include simple Mermaid-friendly flow/sequence, numerical chart, code imports, class inheritance, wide grouped graph, data structure, and regenerated artifact. Preserve randomized ordering and compare both baselines as rendered deliverables. This is a screening sample, not a universal reliability certification.
4. Track time to first valid picture, total wall time, input/output/cache/image tokens, calls, unnecessary calls, invalid inputs, undisclosed truncation, structural precision/recall, semantic value accuracy, and blinded visual ratings. Report failures by cause and success denominator; infrastructure failures are separately categorized but visible.
5. Repeat the winning subset on a second model and second host. Add increasing repository/graph sizes and concurrent calls to the main performance matrix. Repeat enough requests for percentile latency claims; do not label 13 heterogeneous samples a p95 benchmark.

Do not consolidate tools solely to reduce the headline count. Nested unions already help graph operations; explicit analyzer names aid search. Removing every analyzer's render option saves definition space but adds a model round trip to common requests. Compare that tradeoff using total time to a useful picture and actual host token usage. The best near-term gains are silent-input correction, smaller discovery responses, credible completion metrics and readable code graphs.

## Reproduction notes

Measurements can be reproduced without model usage via `npm run tools:cost`, the two report commands above and a local MCP client calling `tools/list` and `diagram_catalog`. The catalog reads do not render or modify source. All token estimates in this review use characters/4 unless explicitly identified as tokens recorded by a model run. Official external sources were consulted on 15 October 2026; host behavior can change, so pin client versions for published claims.
