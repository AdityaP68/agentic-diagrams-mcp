# Local Diagram MCP: Project Brief

Source of truth for the `diagram-mcp` build. Items marked **[ASSUMPTION]** are decisions made on the owner's behalf; confirm or change them before M0.

---

## 1. Objective

Build `diagram-mcp`: a fully local MCP server (stdio) plus a Claude Code plugin (MCP + skill + commands) that generates a very wide range of diagrams, with a strong focus on code-derived diagrams (folder trees, import and call graphs, class and ER diagrams, data structures, infra topology).

Success means:

1. Zero network calls at runtime, provable by test.
2. Covers the diagram catalog in section 5, and says clearly what it does not cover.
3. Code-derived diagrams are computed by analyzers, not drawn from the model's memory.
4. Every task's token cost is recorded, with a rough counterfactual estimate without the harness.
5. A thorough, automated, repeatable test suite and an InfoSec-ready evidence pack.

## 2. Hard constraints

- **Zero egress at runtime.** No `fetch`, `http`, `https`, `net`, `dns`, telemetry or update checks in the runtime path, including dependencies.
- **No new heavyweight binaries in the default path.** No Java, no `dot` binary, no bundled Chromium. Graphviz via WASM, layout via ELK/dagre, PNG via resvg.
- **Optional Chromium path** for full-fidelity Mermaid. It uses an already-installed browser (Playwright's Chromium first, then Chrome, Edge, Brave), a throwaway profile, and DNS-blackholed networking. Off by default.
- **Supply chain:** pinned versions, lockfile committed, `npm ci --ignore-scripts`, every new dependency vetted (license, install scripts, network-call grep, maintainer and download sanity).
- **Read-only analyzers.** They never modify the analyzed repo.
- **Sandbox:** allowlisted read roots, a single configured output directory, path-traversal and symlink-escape checks, `.gitignore` respected, secret files (`.env*`, keys, `*.pem`) skipped, no file contents in labels, timeouts and node-count caps on everything.
- **Determinism:** same input gives byte-identical output (seeded layouts, stable ordering, content-hash filenames).
- **Dev machine:** M1 MacBook (arm64, macOS). CI-style checks should also pass on Linux (`unshare -n` for network denial).
- **Language:** TypeScript (strict), Node LTS. **[ASSUMPTION]** Python is only used for dev scripts if needed, never at runtime.

## 3. Architecture

```
analyzers (read-only)  ->  Graph IR (JSON)  ->  transform / query  ->  renderers  ->  files + summary
   filesystem, imports,      nodes, edges,        collapse, focus,      Graphviz-WASM, ELK,     SVG/PNG/PDF,
   calls, types, schema,     attrs, groups,       filter, cycles,       custom SVG, Vega-Lite,  saved source,
   infra, git, bpmn          provenance           paths, metrics        Mermaid text export     stats, small PNG preview
```

Rules:

- Analyzers never draw. Renderers never parse code.
- The IR is the only contract between them, defined once (zod schema, exported JSON Schema).
- Adapters may convert external analyzer output (Serena, code-review-graph) into the IR, so parsing is not duplicated.
- Tool results return a **file path, summary stats and a downscaled PNG**, never a large SVG inline.
- Source (`.dot`, `.mmd`, `.d2`, `.json`) is always saved next to the render for committing and diffing.
- Engine auto-selection: small and embeddable goes to Mermaid text export, large dependency graphs go to Graphviz-WASM or ELK, charts go to Vega-Lite, custom shapes go to the internal SVG kit.

## 4. MCP tool surface (v1)

Authoring: `render_diagram`, `validate_diagram`, `list_diagram_types`, `get_syntax_guide`, `render_batch`.
Graph IR: `render_graph`, `query_graph` (cycles, SCCs, fan-in/out, paths, orphans), `transform_graph` (collapse by folder, filter, focus node plus k hops, transitive reduction).
Analyzers: `analyze_filesystem`, `analyze_imports`, `analyze_calls`, `analyze_types`, `analyze_schema`, `analyze_infra` (helm, k8s, compose, terraform, ci), `analyze_git`, `analyze_bpmn`.
Structures: `render_data_structure`, `render_algorithm_trace`.

Annotations: analyzers are read-only. Renderers write only to the output directory. All tools return structured errors the model can act on (line numbers, expected vs got).

## 5. Diagram catalog

Legend: **G** Graphviz-WASM or ELK, **C** custom SVG kit, **V** Vega-Lite, **M** Mermaid (text export always, rendered only via the optional Chromium path).

### Technical

- **Code and repo:** folder tree, treemap, sunburst by LOC/churn (C, V); import graph with cycles, layers, orphans (G); call graph forward and reverse (G); class and interface diagram (G, M); React component and props tree (G); microfrontend module map (G); package dependency tree with conflicts (G); git branch and commit graph (C, M); churn and ownership heatmap (V).
- **Architecture:** layered, component and deployment (G, ELK); C4 context, container, component (G, M); network topology (G); queue and message topology (G); microservice dependency map (G).
- **Behavior:** sequence (C, M); flowchart and activity (G, M); state machine (G, M); BPMN and swimlane (G, C); request-path trace (C); decision tree (G).
- **Data:** ER from DDL or entities (G, M); schema dependency graph (G); OpenAPI endpoint tree (G); data lineage and pipeline DAG (G).
- **Infra and delivery:** Helm/K8s topology, docker-compose, Terraform graph, CI/CD DAG (all G).
- **Data structures (C or G records):** array, singly/doubly/circular linked list, stack, queue, deque; BST, AVL, red-black, heap (tree plus array), trie, B-tree, segment tree; graph, adjacency list and matrix, union-find; hash table, LRU cache, skip list.
- **Algorithm traces:** BFS/DFS order, recursion tree, DP table, sorting step frames, call stack snapshots.
- **Other:** gantt, roadmap, timeline (C, M); requirements traceability (G); regex railroad and grammar diagrams (C); Petri net (G); packet and bit layout (C).

### Non-technical

- **Business:** org chart (G); process and swimlane (G); gantt, roadmap, milestones (C, M); kanban (C, M); decision tree (G); RACI and stakeholder map (C); value chain and funnel (C, V).
- **Thinking:** mind map (G, M); concept map (G); fishbone (C); SWOT and 2x2 (C); quadrant chart (C, M); Venn and Euler (C); pyramid (C); cycle diagram (C); comparison matrix (C).
- **People:** user journey (C, M); family tree (G); relationship network (G); step storyboard (C).
- **Charts (V):** bar, line, area, scatter, pie, donut, heatmap, histogram, boxplot, radar, treemap, sunburst, sankey, chord, waterfall, funnel.
- **Education:** timeline, taxonomy tree, everyday-decision flowchart, learning path.

### Explicitly not supported

Illustration, logos, icons, photo-style art; pixel-accurate UI mockups; floor plans, maps/GIS, CAD, circuits, 3D, TikZ; animation or video (step frames only); editing or exporting draw.io, Visio or Lucidchart files; interactive pan/zoom (static output; an HTML wrapper is a stretch goal); live DB introspection (DDL files only); live profiling and flamegraphs (v2 from collapsed-stack files); graphs above about 2,000 nodes drawn in full (they are summarized and clustered).

### Known limits to document

- Static analysis misses reflection, runtime proxies, dynamic dispatch and most Spring DI wiring. Annotation-derived edges are supported, runtime-resolved ones are not.
- Language tiers: TS/JS, Java, Python get real resolution. Others use generic Tree-sitter with weaker call resolution.
- Mermaid beta diagram types change syntax between versions, so the Mermaid version is pinned.
- Mermaid rendered output and Graphviz/custom output look different. One engine per diagram type, chosen deliberately.

## 6. Milestones

Each milestone has acceptance criteria. Do not start the next milestone until the current one passes its criteria and its tests are green. **Each milestone ends with a git commit on `main` (see section 7.11).**

Token estimates are **fresh tokens** (input + cache-creation + output; cache reads tracked separately). "Harness" is the plan in section 7. "Baseline" is a plain Claude Code session with no CLAUDE.md, hooks, skills, subagents or ledger. These are pre-registered guesses. They get replaced by measured actuals (section 8).

| ID        | Milestone                                                                      | Harness est.  | Baseline est.           | Model plan                 |
| --------- | ------------------------------------------------------------------------------ | ------------- | ----------------------- | -------------------------- |
| M0        | Repo bootstrap and harness                                                     | 60-90k        | n/a (one-time overhead) | Sonnet, Opus for design    |
| M1        | Core: MCP skeleton, IR schema, sandbox, config, errors                         | 120-180k      | 250-350k                | Sonnet                     |
| M2        | Graph render path: Graphviz-WASM, ELK, resvg PNG, saved source, `render_graph` | 150-220k      | 350-500k                | Sonnet                     |
| M3        | Filesystem analyzer, folder tree, treemap, sunburst                            | 120-180k      | 250-380k                | Sonnet                     |
| M4        | Import-graph analyzer (TS/JS, Python, Java), `query_graph`, `transform_graph`  | 300-450k      | 700k-1.1M               | Sonnet, Opus for design    |
| M5        | Data-structure renderers and algorithm traces                                  | 250-380k      | 500-800k                | Sonnet, Haiku for fixtures |
| M6        | Custom SVG kit: sequence, fishbone, SWOT, venn, matrix, timeline, railroad     | 300-450k      | 600-900k                | Sonnet                     |
| M7        | Analyzers: calls, types, schema/DDL, infra, git, BPMN, OpenAPI                 | 450-700k      | 1.0-1.6M                | Sonnet, Opus for design    |
| M8        | Mermaid text export and optional Chromium render path                          | 150-220k      | 300-450k                | Sonnet                     |
| M9        | Shipped skill, slash commands, plugin packaging                                | 100-160k      | 200-300k                | Sonnet                     |
| M10       | Hardening: full test pass, network-denial proof, perf, evals, evidence pack    | 300-450k      | 600-900k                | Sonnet, Opus for review    |
| **Total** |                                                                                | **~2.3-3.5M** | **~4.8-7.3M**           |                            |

Estimated saving is roughly 2x, mostly from avoided re-exploration, avoided rework, and smaller main context. Treat that as a hypothesis, not a result.

### Acceptance criteria

**M0:** repo builds and lints; `CLAUDE.md`, hooks, skills, subagents, permissions and ledger all in place; a dry-run task produces a ledger entry; the no-network preload works.
**M1:** server starts over stdio and lists tools; IR zod schema and exported JSON Schema; sandbox rejects traversal, symlink escape and out-of-root reads; every error is structured; MCP Inspector smoke test passes.
**M2:** a hand-written IR renders to SVG, PNG and saved `.dot`; output byte-identical across 3 runs; 500-node graph renders within budget; PNG preview is under the size cap.
**M3:** tree and treemap for a fixture repo match golden files; `.gitignore` and secret skipping verified; depth, collapse and annotation options work.
**M4:** fixture repos with known cycles and layer violations produce exactly the expected IR; cycles highlighted; fan-in/out correct; `focus(node, k)` and folder collapse work; a 5k-file repo analyzes within budget.
**M5:** every structure in the catalog renders from JSON; property tests pass (valid BST, heap and AVL invariants hold in the drawn result); traces produce correct frame counts.
**M6:** each custom diagram has schema, renderer, golden test and a skill syntax note; text never overflows its box in any golden.
**M7:** each analyzer matches hand-verified ground truth on its fixture; unsupported constructs are reported as "unresolved", never silently dropped.
**M8:** Mermaid source export valid for all listed types (parse-checked); Chromium path works with Playwright's browser and makes no non-local request.
**M9:** skill triggers correctly on the eval prompts; plugin installs from a local path; slash commands work.
**M10:** all exit criteria in section 9 met; evidence pack generated.

## 7. Agentic harness

Goal: keep the main context small, make mistakes cheap to catch, and make every lesson durable.

### 7.1 Repo layout

```
diagram-mcp/
  CLAUDE.md                     # short, under ~150 lines; links out via @imports
  .mcp.json                     # dev-time MCP servers (local only)
  .claude/
    settings.json               # permissions + hooks
    agents/                     # subagents
    skills/                     # dev skills (not the shipped one)
    commands/                   # slash commands
  docs/
    PROJECT_BRIEF.md            # this file
    STATE.md                    # current milestone, next steps (auto-updated)
    knowledge/                  # offline reference (see 7.6)
    adr/                        # one short file per decision
    ledger/                     # tasks.jsonl, REPORT.md, calibration.md
    lessons.md                  # mistakes and fixes, append-only
  src/ test/ fixtures/ scripts/
  plugin/                       # the shipped plugin (MCP config, skill, commands)
```

### 7.2 CLAUDE.md contents (keep it short)

- One-paragraph project summary and the hard constraints from section 2.
- Commands: build, test, lint, typecheck, `npm run check` (fast gate), `npm run test:full`.
- Rules: plan before coding on any task over about 50 lines; one milestone at a time; write the test first from the spec; never edit golden files except via `npm run snapshots:update` with a stated reason; never add a dependency without running the `dep-vetting` skill; read `docs/STATE.md` first.
- Pointers: `@docs/knowledge/ir-schema.md`, `@docs/knowledge/engine-notes.md`, `@docs/lessons.md`.
- Budget rule: each task has an estimate in the ledger. If actual usage passes 1.5x the estimate, stop and report why before continuing.

### 7.3 Hooks (`.claude/settings.json`)

- **SessionStart:** print `docs/STATE.md`, `git status -sb`, and the last 20 lines of `lessons.md`.
- **PreToolUse (Bash):** block `curl`, `wget`, `npm install` (allow `npm ci --ignore-scripts`), `pip install`, `git push`, and `rm -rf` outside the workspace. Exit code 2 with a reason.
- **PreToolUse (Grep/Glob/Bash search):** keep the existing graph-before-search discipline so structural questions go to Serena or code-review-graph first.
- **PreToolUse (Write/Edit):** block edits to `package-lock.json`, `fixtures/**/expected/**` and `docs/ledger/tasks.jsonl` unless the sanctioned script is running.
- **PostToolUse (Write/Edit):** format, lint-fix and incremental `tsc --noEmit` on the changed file. Fast feedback means fewer repair loops.
- **Stop:** run `npm run check`. If it fails, exit 2 with the failures so the agent continues. Honor the stop-hook-active flag to avoid infinite loops. Then append the ledger entry.
- **SubagentStop:** log subagent token usage into the same task record.
- **PreCompact:** write current plan, open questions and next step into `docs/STATE.md` so nothing is lost on compaction.

Verify hook event names and payload fields against the installed Claude Code version before relying on them.

### 7.4 Subagents (`.claude/agents/`)

- **explorer** (Haiku, read-only: Read, Grep, Glob): answers "where is X / how does Y work" and returns a short summary. Keeps file reads out of the main context.
- **test-writer** (Sonnet): writes tests from `docs/knowledge/spec` and fixtures only, without reading the implementation. This avoids tests that mirror bugs.
- **reviewer** (Opus, read-only): adversarial review against a checklist: network calls, sandbox bypass, nondeterminism, unbounded resource use, label leakage of file contents, missing "unresolved" reporting. Runs at the end of each milestone.
- **dep-vetter** (Sonnet): for any proposed dependency, checks license, install scripts, network-call grep, size, maintainer activity, and transitive tree. Outputs a go/no-go with evidence.
- **fixture-builder** (Haiku): generates fixture repos and their hand-checkable expected IRs from a written description.

### 7.5 Dev skills (`.claude/skills/`)

- `add-renderer`: checklist for a new diagram type (spec entry, schema, renderer, golden test, catalog update, shipped-skill note).
- `add-analyzer`: same for analyzers, including ground-truth fixture and "unresolved" handling.
- `dep-vetting`: the compliance checklist (open source, pinned, grep for network calls, empirical traffic capture, scoped permissions).
- `svg-style-guide`: design tokens, fonts (system stack only), spacing, text measurement rules, color contrast, dark and light variants.
- `test-protocol`: which test layer for which change, how to update snapshots safely.
- `token-ledger`: how to fill the ledger and estimate the baseline.

### 7.6 Knowledge base (`docs/knowledge/`, offline)

- `spec.md`: tool contracts and examples (the test-writer's source of truth).
- `ir-schema.md`: IR definition with examples.
- `diagram-catalog.md`: section 5 as a machine-checkable matrix (each row maps to a renderer, test and skill note).
- `engine-notes.md`: quirks of viz-js, elkjs, resvg, Vega, web-tree-sitter, learned during the build.
- `vendor/`: trimmed offline copies of the API docs the agent needs (MCP SDK, viz-js, elkjs options, Vega-Lite spec, tree-sitter queries). The agent has no web access, so this replaces doc lookups.
- `pitfalls.md` and `lessons.md`: every repeated mistake becomes a one-line rule.

### 7.7 Memory

- `CLAUDE.md` is the stable memory. `lessons.md` and `docs/adr/` are the durable decision memory. `docs/STATE.md` is the working memory across sessions and compactions.
- Rule: after any correction from the user, the agent appends one line to `lessons.md` in the same turn.

### 7.8 MCP servers used during development

- Serena (LSP-backed semantic navigation and edits) and code-review-graph (AST structure, embeddings off).
- No web-capable MCP servers. Permissions deny `WebFetch` and `WebSearch`.
- Images: the agent reads rendered PNGs with the Read tool to check output visually.

### 7.9 Permissions

Allow: `Bash(npm run *)`, `Bash(npx vitest*)`, `Bash(npx tsc*)`, `Bash(git status|diff|log|add|commit*)`, file reads and edits inside the repo.
Deny: `WebFetch`, `WebSearch`, `Bash(curl*)`, `Bash(wget*)`, `Read(.env*)`, anything outside the workspace.

### 7.10 Working patterns for efficiency

- Plan mode first for each milestone. Approve the plan, then execute.
- One focused task per session. `/clear` between tasks; rely on `STATE.md` and `CLAUDE.md` to resume.
- Git worktrees for parallel milestones that don't share files (M5, M6 and M8 are independent after M2).
- Delegate exploration and fixture generation to Haiku subagents. Use Opus only for design decisions and the milestone review.
- Prefer small diffs and run the fast gate (`npm run check`) after each task, not the full suite.
- Headless runs (`claude -p`) for the repeatable evals in the test plan.

### 7.11 Git workflow (added by owner)

- The repo is a git repository on branch `main`, initialized at project start.
- **One commit per milestone, minimum**, made only after the milestone's acceptance criteria pass and `npm run check` is green. Commit message: `M<n>: <milestone title>` plus a short body listing what was added and the ledger variance. Tag the commit `m<n>` (e.g. `m0`).
- Intermediate task commits within a milestone are allowed and encouraged (`M<n>/<task-id>: ...`).
- Never commit `node_modules`, `out/`, `.env*`, or transcripts. Lockfile is committed.
- No `git push` (blocked by hook); the repo is local-only unless the owner adds a remote.
- Commits are made only at milestone boundaries the owner has approved in plan mode; the agent does not skip ahead.

## 8. Token ledger

Every task (a unit of work smaller than a milestone, roughly one PR) gets one line in `docs/ledger/tasks.jsonl`, written by the Stop hook plus a short agent-written note.

Fields:

```
task_id, milestone, title, started, ended,
model_mix,
estimate_fresh_tokens,            # set at plan time
fresh_input, cache_write, cache_read, output,
subagent_fresh_tokens,
actual_fresh_tokens,              # fresh_input + cache_write + output (+ subagents)
variance_pct,
baseline_est_fresh_tokens,        # see below
baseline_method,                  # "plan-time", "calibrated-multiplier", or "measured"
rework_loops, tests_added, notes
```

Source of numbers: the session transcript's per-message usage fields (verify the field names against the installed version). `ccusage` can cross-check totals, but only if it is vetted under the same checklist. Prefer a small in-repo script (`scripts/ledger.ts`) that reads the local transcript.

**Baseline estimate method.** The true counterfactual cannot be observed, so be honest about that:

1. **Until calibrated:** use the plan-time baseline from section 6, marked `plan-time`.
2. **Calibration:** pick three representative tasks (small, medium, large). Run each once with the harness and once in a clean worktree with no `CLAUDE.md`, hooks, skills or subagents, same prompt. Record both. Compute a multiplier per task class and store it in `docs/ledger/calibration.md`.
3. **After calibration:** `baseline_est = actual_fresh * class_multiplier`, marked `calibrated-multiplier`. Re-run calibration if the harness changes materially.
4. Report cache-read tokens separately. Do not mix them into "fresh" totals, because they dominate raw counts but cost far less.

`scripts/ledger-report.ts` generates `docs/ledger/REPORT.md`: per-milestone estimate vs actual vs baseline, variance, rework loops, and a running total. Convert to cost using the current published price sheet at report time; do not hardcode prices.

## 9. Post-implementation test plan

Principle: tests are derived from the spec and fixtures, written by the `test-writer` subagent without reading the implementation, then reviewed by the `reviewer`. A passing suite on code the tests were mirrored from proves little.

### 9.1 Layers

1. **Unit:** IR schema validation, graph algorithms (SCC, fan-in/out, shortest path, transitive reduction, focus and collapse), sandbox path logic, config parsing.
2. **Golden/snapshot:** normalized SVG (strip ids and timestamps) per diagram type and option set. Updating goldens requires an explicit reason string.
3. **Property-based** (fast-check): random trees, graphs and lists must render without throwing, and the drawn result must satisfy the structure's invariants (BST ordering, heap property, AVL balance, no overlapping node boxes, all edges attached to existing nodes, no text outside its box).
4. **Analyzer ground truth:** hand-verified expected IRs for fixture repos: TS monorepo with known cycles and a layer violation; Python package; Spring Boot sample (generated in-repo); React app with a component tree; Helm chart; SQL DDL; BPMN file; scripted git history. Measure precision and recall on edges. Anything unresolved must appear as "unresolved", never vanish.
5. **MCP protocol/e2e:** spawn the real server over stdio; list tools; call each with valid and invalid input; verify structured errors; use MCP Inspector in CI-style script.
6. **Visual regression:** render to PNG with resvg and compare against baselines with a small pixel tolerance; also fail on text overflow, tiny fonts and low contrast.
7. **Security:** traversal (`../`, absolute paths, encoded forms), symlink escape, huge files, deeply nested directories, hostile filenames (newlines, quotes, unicode, very long), malformed DDL/BPMN/YAML (entity expansion, billion-laughs), label injection into DOT/Mermaid source, secret files never read, no file contents in labels.
8. **Resource limits:** timeouts trigger cleanly, node and edge caps summarize instead of crash, memory stays under a ceiling on the largest fixture.
9. **Determinism:** same input rendered three times, plus across a fresh process, gives byte-identical output.
10. **Fuzz:** schema-aware fuzzing of tool inputs and of the DSL parsers for custom diagrams.
11. **Mutation testing** (Stryker) on IR, graph algorithms, sandbox and analyzers. Survivors get triaged.

### 9.2 Network-denial proof (the headline compliance test)

- **In-process guard:** a `--require` preload that throws on `net.connect`, `dns.*`, `http(s).request` and global `fetch`, loaded for the whole test run and inherited by child processes via `NODE_OPTIONS`. Any attempt fails the test with a stack trace, including attempts inside dependencies.
- **OS-level:** run the full e2e suite under `sandbox-exec` with `(deny network*)` on macOS, and `unshare -n` on Linux.
- **Empirical capture:** run the server through all tools while capturing traffic and open sockets; assert zero non-loopback connections. For the optional Chromium path, assert that only `file:` and `data:` requests occur.
- **Static:** grep the production dependency tree for network APIs and install scripts; record results in the evidence pack.

### 9.3 Performance budgets (initial targets on M1, adjust after measuring)

- 500-node Graphviz-WASM render: under 3 s.
- Import analysis of a 5,000-file repo: under 20 s.
- Folder tree of 50,000 files with ignore rules: under 5 s.
- Cold server start to first tool call: under 1.5 s.
- Peak memory on the largest fixture: under 1 GB.
  Track benchmarks over time. A regression above 20% fails the check.

### 9.4 LLM-in-the-loop evals (run sparingly; record their token cost too)

- About 40 prompts mapped to the expected tool and engine ("show import cycles in this repo", "draw a red-black tree of these keys", "make a SWOT for X").
- Skill trigger test: does the shipped skill load for diagram requests and stay out for unrelated ones.
- Self-correction test: feed deliberately invalid diagram source and check the model recovers using `validate_diagram` errors within two tries.
- Report pass rate per prompt category. Run headless with `claude -p` for repeatability.

### 9.5 Dogfooding

- Run the tool on its own repo and compare the generated import graph to the intended architecture.
- Run it on the real microfrontend and a Spring Boot service on the work machine (read-only), reviewing results for false edges and missing edges.
- Capture a list of "what the tool got wrong" and convert each into a fixture and a regression test.

### 9.6 Platform and install

- macOS arm64 (primary) and Linux (container or VM).
- Clean-machine install from the lockfile with `npm ci --ignore-scripts`; plugin installs from a local path; works with no network at all after install.
- Optional Chromium path tested against Playwright's browser, and against Edge or Chrome if present.

### 9.7 Exit criteria

- All tests green on a clean clone.
- Line coverage at least 90% on core, IR and sandbox; at least 80% overall.
- Mutation score at least 70% on IR, graph algorithms, sandbox and analyzers.
- Zero network attempts in the guard, the OS-level run, and the traffic capture.
- All performance budgets met.
- Eval pass rate at least 90% on tool selection; at least 85% on first-try valid diagram source.
- Every catalog row has a renderer, a golden test and a skill note, or is listed under "not supported".
- Reviewer subagent sign-off per milestone, with findings resolved or recorded as ADRs.
- Ledger report generated, with calibration done for at least three tasks.

### 9.8 Evidence pack for InfoSec

SBOM (`npm sbom`, local), license report, pinned dependency list with vetting notes, network-denial test output and traffic capture, static grep results, threat model (one page: file access, subprocesses, output directory), and the list of known limits from section 5.

## 10. Open decisions to confirm

1. TypeScript on Node LTS, as assumed.
2. Default output directory and allowlisted read roots (config file vs environment variables).
3. Whether the optional Chromium path ships in v1 or in v1.1.
4. Whether `analyze_*` tools accept Serena or code-review-graph output through adapters in v1, or only run their own Tree-sitter analysis.
5. Plugin distribution: local path only, or an internal registry.
