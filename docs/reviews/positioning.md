# Positioning (W11): what diagram-mcp is, what it is not, what to stop claiming

Product review, Phase 5, 2026-11-10, Fable seat. Evidence only from this repository (no web). Every number has its file. Aligned with `docs/plans/phase6-design-review.md` (build names and owner decision O13 are used below).

## Where the working hypothesis stands

The plan's hypothesis was "the diagram engine for agents: diagrams computed from your code, and diagrams your agent designs, that show what they must, fit the audience, are checked against the code, stay private, the same bytes every time". Tested against the evidence:

| part of the hypothesis                | verdict    | evidence                                                                                                                                                                 |
| ------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| computed from your code, better       | **failed** | repository-scale round: hand 80%, ours 68%, reference tools 52% (25 questions); Fable blind re-grade identical, 20 / 17 / 13 (`repo-scale-round.md`, `regrade-fable.md`) |
| diagrams your agent designs           | **failed** | 64-66% of 95 questions against Excalidraw 91%, Mermaid 86%, D2 82% (`market-comparison.md`); 0 of 15 authored scenarios solve (`jobs-and-users.md`)                      |
| show what they must, fit the audience | not built  | 68 required elements the renderer cannot draw; no audience input anywhere (`truth-and-cost-phase-report.md`, claims row 47)                                              |
| stay private                          | **holds**  | 0 non-loopback sockets, 0 file-content hits on a hostile repository (`trust.md`)                                                                                         |
| the same bytes every time             | **holds**  | two full hostile runs differ only in the timing file (`trust.md`); claims row 12 delivered                                                                               |

So the honest product today is the last two rows plus accurate analysis. The first two rows are the roadmap, not the pitch.

## One-line pitch

**diagram-mcp is the private, repeatable way for a coding agent to get facts about a codebase and a picture of them: it reads code inside a sandbox, makes no network call, says what it could not resolve, and returns the same bytes every time.**

One sentence that must follow it wherever the pitch is used, until the re-runs pass: "Its pictures are not yet better than what an agent draws by hand in Mermaid, D2 or Excalidraw; that is what the next releases are for."

## Three proof points that survive

1. **Nothing leaves the machine, and it is proven, also on hostile input.** `net:capture`: 20 calls over all 18 tools, 0 non-loopback sockets. Hostile repository: 22 calls run twice, 0 file contents in any output, 14 of 14 SVGs valid, max 2.6 s per call, no crash. None of the 44 tools in the market matrix ships a network guard or a capture test. Source: `trust.md`. Limits to state: Linux check never run (claims row 13); TR1 (a config file in the analyzed repo can raise every limit) is open.
2. **What it reports about code is right.** Hand-checked precision 200/200 JS imports, 149/150 Python imports, 50/50 TS calls, 28/28 Python calls; agreement with madge and dependency-cruiser 0.977 to 1.000 on four JS and TS corpora; types 49/49 and 69/69 on two Java repositories. Source: `analyzer-truth.md`. Limits to state: call recall 91% (TS) and about 75-80% (Python); 17 bugs, 5 of them silent losses, so "everything unresolved is reported" is true only after `loss-is-unresolved` ships.
3. **Same bytes, bounded time, every cut counted.** Byte-identical across two full runs (`trust.md`); under 5 s at the median up to 10,000 files and under 0.5 GB on a loaded machine; 188 calls, 0 errors, every cut in `truncated` (`scale.md`). Limits to state: at 50,000 files the deadline is reached and output then varies between runs; "rendered" is not "readable" above about 60 nodes.

Also true, smaller: kinds where the server owns the layout are doc-ready and match the rivals (data structures, algorithm traces, the thinking kit: median 4 of 5, `independent-workflow-review.md`; state machine, decision table and sequence 5 of 5 like every rival, `market-comparison.md`). First good picture in 1 call for 7 of 13 scenarios, 0 server faults (`agent-cost.md`).

## Not for

- **A whiteboard or hand editor.** No editing; exports are `.mmd` and `.dot` only (`usability.md`).
- **The best-looking architecture or process picture today.** An agent writing Excalidraw, Mermaid or D2 answers 16 to 27 points more questions (`market-comparison.md`); ours scored 2.14 against the Excalidraw rival's 2.86 on the one shared picture (`visual-quality.md`).
- **Class and data-model pictures with members.** Fields and columns are in the IR but not in the picture: 0% on both class sets (`authored-diagrams.md`, claims rows 22 and 54).
- **A one-call overview of a big repository.** Defaults give a 1,022 x 3,997 hairball on nest; the agent must know to collapse (`repo-scale-round.md`, `scale.md`).
- **"Who calls whom" between microservices**, Spring wiring, reflection, or languages other than TS/JS, Python and Java (`repo-scale-round.md` item 4, claims rows 34 and 35).
- **A CI gate.** No CLI, no exit code, no IR diff (`usability.md` gap 1); dependency-cruiser and madge do this today.
- **Saving tokens or money.** $0.067 against $0.048 per run, same accuracy (F1 0.97); about 134k against 151k tokens at repository scale (`agent-cost.md`, `repo-scale-round.md`).
- **Accessible or slide-ready output.** No `<desc>` or text summary, PNG at 1x, hashed file names that break links (`usability.md`).
- **Adoption inside a company as it is.** UNLICENSED, Node 24 only, no CI, Linux unverified, coverage not measured (`engineering-health.md`).

## Kept, improved, cut: all 95 catalog kinds

Source: `docs/knowledge/diagram-catalog.md` (95 supported), claims rows 30 to 32 and 54 to 56, `notation-fidelity.md`, picture medians in `independent-workflow-review.md`. Build names are from the design review's order.

| verdict                                                                     | kinds (count)                                                                                                                                                                                                                | why                                                                                                                           | what happens                                                                                                                      |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Keep, core**                                                              | data structures: array, three linked lists, stack, queue, deque, bst, avl-tree, red-black-tree, heap, trie, b-tree, segment-tree, graph, adjacency-list, adjacency-matrix, union-find, hash-table, lru-cache, skip-list (21) | strongest category, median 4; the server builds the structure, invariants hold                                                | fix silent AVL label cut (`cut-report`)                                                                                           |
| **Keep, core**                                                              | algorithm traces: bfs-dfs-trace, recursion-tree, dp-table, sorting-frames, call-stack-snapshot (5)                                                                                                                           | median 4; no rival has them                                                                                                   | none                                                                                                                              |
| **Keep, core**                                                              | call-graph (1)                                                                                                                                                                                                               | best Stage 1 result; precision 50/50 and 28/28                                                                                | highlight the entry node                                                                                                          |
| **Keep**                                                                    | kit kinds: layer-stack, fishbone, swot, two-by-two, venn, pyramid, cycle, comparison-matrix, gantt, timeline, railroad (11)                                                                                                  | fixed layouts, median 3.5 to 4; comparison-matrix carried the decision table (rated 4)                                        | board look later                                                                                                                  |
| **Keep, convenience**                                                       | charts: bar, line, area, scatter, pie, donut, heatmap, histogram, boxplot, radar, chart-treemap, chart-sunburst, sankey, chord, waterfall, chart-funnel (16)                                                                 | median 3 to 3.5, tied with rivals on the revenue sets; not a reason to choose the product                                     | studio chart treatment; horizontal bar; fix slot 5-6 contrast                                                                     |
| **Improve, core (code)**                                                    | import-graph, class-diagram, er-diagram, schema-dependency, folder-tree, treemap, sunburst, git-graph, openapi-endpoint-tree (9)                                                                                             | the facts are right, the pictures median 2 to 2.5 (git history, wide API: 1); members and columns missing; strips and slivers | `readable-code-graphs`, `member-rows`, `python-package-root`, `fold-partitions`, `git-text-opt-in`                                |
| **Improve, core (infra)**                                                   | docker-compose, k8s-topology, helm-topology, terraform-graph, ci-cd-dag (5)                                                                                                                                                  | Helm: 25 of 29 nodes `{{…}}` counted as resolved; empty CI folder returns success; no ports                                   | `loss-is-unresolved`, `member-rows` (ports)                                                                                       |
| **Improve (notation)**                                                      | sequence, bpmn, swimlane (3)                                                                                                                                                                                                 | sequence lacks alt/opt frames ("Mermaid is enough"); lanes median 1                                                           | frames; lanes after a spike                                                                                                       |
| **Rebuild as authored kinds**                                               | c4-context, c4-container, c4-component, component-diagram, deployment-diagram, microservice-map, queue-topology, network-topology, layered-architecture, flowchart, process-flow, state-machine (12)                         | today plain boxes, median 2 to 2.5; this is where the bake-off was lost                                                       | `draw-block`, `shapes-and-ends`, then `architecture-kind`, `lifecycle-kind`, a process kind; until then list as "boxes and lines" |
| **Cut from "supported"** (relabel "boxes and lines through `render_graph`") | decision-tree, org-chart, mind-map, concept-map, family-tree, relationship-network, taxonomy-tree, learning-path (8)                                                                                                         | "kind is a convention, not a shape" in the catalog's own note; no tree, radial or generation layout; wide org chart median 1  | return when shapes and a tree layout exist; decision goes table-first (review 2.5)                                                |
| **Cut from "supported"** (relabel "Mermaid text only, no picture")          | roadmap, kanban, quadrant-chart, user-journey (4)                                                                                                                                                                            | `export_mermaid` only: no SVG or PNG comes out (claims row 32)                                                                | back to "planned" for pictures; keep the text export                                                                              |

Totals: keep 54 (38 core or kit, 16 charts), improve 17, rebuild 12, cut from the supported count 12. The catalog header changes from "Supported: 95" to three counts (claims ledger wording change 2): drawn with its notation 71, boxes and lines 20, Mermaid text only 4. The 14 planned rows stay planned; none should be promoted before the gates below pass.

## What to stop claiming (now, text only)

| stop saying                                                                                               | where                                          | why                                                                                              |
| --------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| better at repository scale, or "built for diagrams derived from code" as a strength                       | brief 1, README line 3, any pitch              | the claim failed: 68% against 80% by hand (O13: remove now, put back when a re-run shows it)     |
| "Supported: 95"                                                                                           | catalog header, brief 5                        | 20 are box conventions, 4 give no picture                                                        |
| class and ER pictures show fields, methods, columns                                                       | `analyze_types`, `analyze_schema` descriptions | names only in the picture; 0% on both class sets                                                 |
| "a config file found in the working directory can only narrow access"                                     | README, CLAUDE.md decisions                    | true for roots and output, false for limits (TR1) until `limits-narrow-only` ships               |
| "anything that cannot be resolved is an unresolved node"; "every cut is reported" as an absolute          | `analyze_infra` description, brief             | 5 silent losses, unreported label cuts and shrunk trees (`analyzer-truth.md`, `scale.md`)        |
| big graphs are collapsed and summarized                                                                   | brief 5, `render.ts` comment                   | collapse starts at the engine cap (1,000 or 200), can collapse to one box reported as `rendered` |
| Mermaid export is "parse-checked"                                                                         | tool description, brief                        | our own structural check of a pinned subset, not Mermaid                                         |
| Vega-Lite, PDF, D2 source, Chromium path, Serena adapters, second language tier, annotation-derived edges | brief 3 and 5                                  | never built (claims rows 9, 14, 15, 17, 34, 35)                                                  |
| "use a horizontal bar"; "the skill only acts when asked by name"                                          | SKILL.md, README                               | the first does not exist; the second was never measured (evals not run)                          |
| cheaper or more accurate than an agent alone                                                              | anywhere                                       | tie on accuracy, 40% more cost per run in the October trials                                     |
| any promise about authored diagrams, audiences or content checks                                          | nowhere yet: keep it that way                  | 0 of 15 scenarios solve; say "planned" until the bake-off re-run reaches 85%                     |

## README rewrite proposal

**New opening paragraph (replaces lines 1 to 10):**

> diagram-mcp is a fully local MCP server and Claude Code plugin that lets a coding agent analyze a codebase and draw it without anything leaving your machine. It reads files only inside the folders you allow, never copies file contents into a picture, makes no network call (a guard blocks them and a test proves it), and gives byte-identical output for the same input. What it reports about imports, calls, types, schemas and infrastructure files matches reference tools on the repositories we checked, and anything it cut is listed in the result. It is strongest where it builds the picture itself: data structures, algorithm traces, sequence, charts and grid diagrams. For architecture, process and class pictures an agent writing Mermaid, D2 or Excalidraw by hand is currently easier to read; closing that gap is the roadmap below.

**Outline:**

1. **What it is** (the paragraph above) and **what it is not** (five lines from "Not for": no editor, no CI gate yet, TS/JS, Python and Java only, Node 24, macOS-tested).
2. **What you can rely on today**: the three proof points with their numbers and limits, each linked to `docs/evidence/` or `docs/reviews/`.
3. **What it draws**: three lists with counts, never one total: drawn with its own notation (71), boxes and lines (20), Mermaid text only (4). Link to the catalog.
4. **Known limits**: big graphs need `transform_graph` collapse; class and ER pictures show names only (members are in the IR and the `.mmd`); call recall 91% and about 75-80%; a repo config can raise limits (until fixed); git subjects are repository text.
5. **Tools** (the present table), **Install**, **Configuration** (present text, with the "only narrow" sentence corrected).
6. **Roadmap, with the test that ends each item**: readable code graphs by default (repository round at least 80% and above hand), member rows, title and legend, shapes, authored kinds (bake-off at least 85% and at least the best rival).
7. **Develop** and **Where things are** (present text; move build-process docs out of the reader's first screen).

## When the pitch may grow back

- "Better than drawing by hand at repository scale": after the repository round re-run reaches at least 80% and is clearly above hand, with a 10,000+ file repository added (`repo-scale-round.md`).
- "Diagrams your agent designs": after the 95-question bake-off re-run reaches 85% and at least the best rival (`market-comparison.md`).
- "Works on Linux", "used only when asked": after `npm run net:linux` and three `npm run evals` runs (owner steps, never run).
