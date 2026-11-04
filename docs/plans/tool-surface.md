# Tool surface review (MCP design perspective)

**Update after the first round of fixes (done):** `list_diagram_types` and `get_syntax_guide` became `diagram_catalog`; `render_batch` became `render_graph` with `items` (and `render_graph` now also takes `graphFile`); the descriptions of the three spec-render tools, `analyze_calls`, `analyze_types`, `analyze_imports` and `validate_diagram` were cut to the essentials. Result: **18 tools, about 36,800 characters, about 9,200 tokens (from 20 tools and 10,500 tokens, -12%)**. The measurements below are the baseline before that round. **Second round (layer-stack session):** dropped redundant parameter descriptions (file-name prefix, preview), shortened the shared render descriptions and the `analyze_calls`, `analyze_types` and `query_graph` descriptions: **9,388 to 8,788 tokens (-6%)**. What is left is structure, not words: about 26,000 characters of input schemas, mostly render options repeated in nine analyzers plus `query_graph` and `transform_graph`. The next saving needs a behavior change (analyzers write IR files only, drawing goes through `render_graph` with `graphFile`; cycle highlighting and folder collapsing would have to move into `render_graph`), which should be decided with eval numbers from `npm run evals`.

Measured with `npm run tools:cost` (what `tools/list` puts in a client's context: name, description, input schema, annotations; about 4 characters per token). State at M9: **20 tools, about 42,000 characters, about 10,500 tokens, 170 parameters.**

## What the numbers say

| group                   | tools                                                                                                                                                                                              | ~tokens | note                                                                                                               |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------ |
| graph operations        | `transform_graph` (1,150), `query_graph` (1,030)                                                                                                                                                   | 2,180   | two largest tools: 14 and 8 flat parameters for 4 and N operations                                                 |
| analyzers               | `analyze_calls` 910, `analyze_types` 820, `analyze_imports` 670, `analyze_filesystem` 470, `analyze_git` 450, `analyze_infra` 430, `analyze_schema` 420, `analyze_openapi` 400, `analyze_bpmn` 330 | 4,900   | 9 tools, one pipeline (path in, Graph IR out, optional render)                                                     |
| render from a spec      | `render_data_structure` 640, `render_diagram` 610, `render_algorithm_trace` 540, `render_graph` 320, `render_batch` 265                                                                            | 2,375   | three descriptions spend 1,000 to 1,500 characters on per-kind syntax that `get_syntax_guide` now serves on demand |
| authoring and discovery | `export_mermaid` 370, `validate_diagram` 300, `list_diagram_types` 200, `get_syntax_guide` 200                                                                                                     | 1,070   |                                                                                                                    |

Where the weight is: (1) per-kind syntax inside tool descriptions (duplicated in the guides), (2) the render options (`render`, `engine`, `format`, `theme`, `rankdir`, `preview`, `renderExternals`, ...) repeated in every analyzer (8 to 12 of each analyzer's 10 to 20 parameters), (3) flat multi-operation schemas.

## What is good

- Names are verbs plus nouns that match user intent (`analyze_calls`, `render_data_structure`); a model that only sees the name list can pick correctly (matters because Claude Code defers MCP schemas behind a search step once they pass a size threshold).
- Read-only versus writing is annotated honestly; results are paths plus stats plus a small PNG, never large payloads; errors are structured.
- Authoring is self-correcting: guide, validate, render.

## What is too much

1. **Count against client limits.** 20 tools from one server is half of the 40-tool budget some clients enforce across all servers, and every extra tool dilutes selection among the model's other tools. Past about 10 to 12 tools per server, overlap, not schema size, is what hurts selection.
2. **Overlap by implementation, not by intent.** `render_diagram`, `render_data_structure`, `render_algorithm_trace` are the same action (draw this spec of kind K) split by which module draws it; `render_graph` and `render_batch` are one action with a count; `list_diagram_types` and `get_syntax_guide` are two views of one catalog. Nine analyzers are one action (analyze this path as K).
3. **Rendering inside every analyzer** violates the brief's own rule (analyzers never draw) and costs about 2,500 tokens of schema; it saves one round trip per use.
4. **Flat operation schemas** (`transform_graph`, `query_graph`) show the model parameters that belong to other operations.

## Recommendation: about 11 tools, in this shape

| tool               | replaces                                                                                 | shape                                                                                                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `diagram_catalog`  | `list_diagram_types`, `get_syntax_guide`                                                 | `{ type?, category?, status?, tool? }`: no type lists; a type returns its guide, example and `validateKind`                                                       |
| `validate_diagram` | same                                                                                     | unchanged                                                                                                                                                         |
| `render_diagram`   | `render_diagram`, `render_data_structure`, `render_algorithm_trace`                      | `{ kind, spec, ... }` where `kind` covers custom, data-structure and trace ids; per-kind syntax lives only in `diagram_catalog`; description about 300 characters |
| `render_graph`     | `render_graph`, `render_batch`                                                           | `{ graph \| graphFile \| items[] }`; accepts the IR files that analyzers save                                                                                     |
| `export_mermaid`   | same                                                                                     | unchanged                                                                                                                                                         |
| `analyze_code`     | `analyze_filesystem`, `analyze_imports`, `analyze_calls`, `analyze_types`, `analyze_git` | `{ kind, path, options }` with a discriminated `options` per kind                                                                                                 |
| `analyze_config`   | `analyze_schema`, `analyze_infra`, `analyze_openapi`, `analyze_bpmn`                     | same idea; these four share a pipeline and parameters already                                                                                                     |
| `graph_ops`        | `query_graph`, `transform_graph`                                                         | `{ op, graphFile, ... }` with per-op parameters                                                                                                                   |

That is 8 tools, about 5,500 tokens (roughly 45% less), with no capability removed. Keeping `analyze_calls` and `analyze_imports` as their own tools (the two most used, with distinctive parameters) gives 10 tools and keeps the most common intents one name away; I would start there.

## Risks of consolidating (why not simply do it)

- **Discriminated unions are harder for models than separate tools**: a model that sees `analyze_code { kind, options }` must know the kinds before it can call it, which costs a catalog lookup unless the description lists them. Separate tools are discoverable by name alone.
- **Eval before and after.** The 40-prompt dataset (`test/evals/prompts.json`, runner `npm run evals`) measures first-tool accuracy; run it on both surfaces from a terminal where `claude -p` works (it could not run inside this session) before choosing.
- **Breaking change** for anything already calling the current names (nothing outside this repo does yet; the plugin skill, commands, specs, goldens and the e2e tests name the tools and would change).
- Rendering separation adds one tool call per picture (the model chains `analyze` then `render_graph`); keep an opt-in `render: true` on the two most used analyzers if the extra turn proves costly.

## Suggested order

1. Cheap and safe now (no behavior change): shorten the three render descriptions to about 300 characters each (syntax is in the guide), drop render parameters nobody uses, split the flat schemas of `transform_graph` and `query_graph` per operation. Expected saving: about 2,500 tokens.
2. Merge `list_diagram_types` into `get_syntax_guide`/catalog and `render_batch` into `render_graph`: -2 tools.
3. Decide the analyzer consolidation with eval numbers in hand.

## Go/no-go criteria and rollback (for the consolidation above)

Decided before any code moves, so the result cannot be argued after the fact.

**Measure first.** Run `npm run evals` on the current surface three times (results vary), then on the merged surface three times. Add 8 prompts aimed at the merged tools (a config file, a git history, a call graph, a type diagram, a graph query, a transform, a picture from a saved IR, one that needs two tools in a row).

**Go** only if all hold on the merged surface: first-tool accuracy is at least the current mean minus 2 points and the worst of the three runs is no more than 5 points below the current worst; wrong-parameter errors per prompt (structured errors in the run logs) do not rise; tool cost is at least 25% lower (`npm run tools:cost`); turns per picture in the trial batch (`--tasks area:imports`, `area:calls`) rise by at most 0.3 on average.

**No-go** if any fails. Then keep the separate tools for the failing intent (the most used first: `analyze_calls`, `analyze_imports`) and merge only the groups that passed (the four config analyzers, `query_graph` with `transform_graph`).

**Rollback.** One commit per merged group, each tagged, so a group reverts alone. Old tool names stay as deprecated aliases for one release (same handler, description "Deprecated: use X", no schema), so the plugin skill, commands and any saved prompt keep working while the specs and e2e tests move to the new names; tests for the new names are written first. Aliases are removed only after a clean eval run without them.

**Guardrails during the work.** `test/harness/context-budget.test.ts` keeps the always-loaded files capped; the tool-definition size is asserted by a test with a ceiling (set to the new measured number), so it cannot drift back up unnoticed.
