# Market comparison and same-task bake-off (W5)

Product review, Phase 3, 2026-11-09. Question: where does diagram-mcp stand against the tools people actually use? Owner rule for this phase: rivals run **completely locally**, each at its best output (`docs/plans/product-review.md`, owner answers of 2026-11-09, Phase 3).

Evidence: matrix `work/review/bakeoff/matrix/matrix.md` and `matrix.json` (44 rows); bake-off pictures, logs and judging in `work/review/bakeoff/` (`mermaid/`, `d2/`, `excalidraw/`, `judge/`, `grading/`, `scores.json`); local engines and how they were installed in `docs/reviews/review-tools.md`.

## Headline

- **On the same 95 comprehension questions, every local rival beat today's diagram-mcp by a wide margin**: an agent writing Excalidraw scenes 91%, Mermaid 86%, D2 82%, diagram-mcp 64% (66% in the Phase 2 run; the 2-point gap between our two runs is the judge noise). The plan's target was diagram-mcp at least 15 points **above** model-written Mermaid; it is 22 points below.
- **The rivals did not win on layout. They won on content**: titles that state the point, legends, notes, field compartments, ports, line styles, shapes, numbered steps. Excalidraw, which has no layout engine at all (the agent placed every box by hand), scored highest. Our lost answers are 22 of 34 "missing in the picture"; the rivals lost 6 to 9 each to that cause.
- **None of the rival pictures was wrong** (0 "wrong in picture" for all three, 3 for ours). On these 12 small scenarios an agent that reads the code itself gets the facts right; the code-derived pillar's advantage (truth at repository scale, unresolved reporting, determinism) was not what these questions tested, and the October trials found the same tie on edge accuracy (`docs/reviews/agent-cost.md`).
- **Where diagram-mcp holds its own**: kinds where the server owns the notation (state machine, decision table, sequence), 5 of 5 like the rivals. Where it loses most: class models (0% vs 80-100%: no fields in the picture), architecture views with many edges (order service, event mesh), compose (no ports).

## The bake-off

**Method.** The 12 scenarios and 95 questions of the Phase 2 comprehension run (`docs/reviews/authored-diagrams.md`, W13h), so the numbers compare directly. One Sonnet picture maker per rival, each told to play a capable agent without the plugin and make each picture as good as its engine allows, with the scenario's `request`, `input` and audiences only (no must-show list, no questions), code read directly from the corpus, up to 3 render attempts with the PNG opened each time. Engines, all local with the network blocked (`work/review/bakeoff/render.mjs`): Mermaid 11.17 (mermaid-cli, headless Chrome), D2 0.1.33 (D2.js WASM, ELK), Excalidraw scenes exported by `@excalidraw/utils` (the route the community Excalidraw skills use). One blind Sonnet judge per condition, with the same prompt as Phase 2, saw only neutrally named pictures (`set-NN.png`) and the questions; our Phase 2 pictures were judged again the same way. Two Sonnet graders, split by question set, graded **all four conditions question by question** against the Phase 2 keys, with the conditions relabelled W, X, Y, Z so the grader did not know which tool drew which (`judge/grading-label-map.json`).

| condition                    | answered in full | share   | points  | sets at 85% | lost answers: missing / unreadable / wrong / judge / key | pictures readable: yes / with effort | render attempts (13 pictures) | first try good |
| ---------------------------- | ---------------- | ------- | ------- | ----------- | -------------------------------------------------------- | ------------------------------------ | ----------------------------- | -------------- |
| diagram-mcp, Phase 2 judging | 63/95            | 66%     | 146/190 | 3/19        | 23 / 7 / 2 / 0 / 0                                       | 7 / 6                                | 20                            | 7              |
| diagram-mcp, judged again    | 61/95            | 64%     | 144/190 | 4/19        | 22 / 8 / 3 / 1 / 0                                       | 7 / 6                                | (same pictures)               |                |
| Mermaid                      | 82/95            | **86%** | 174/190 | 9/19        | 6 / 5 / 0 / 0 / 2                                        | 6 / 7                                | 24                            | 7              |
| D2                           | 78/95            | **82%** | 170/190 | 8/19        | 9 / 5 / 0 / 2 / 1                                        | 8 / 5                                | 23                            | 7              |
| Excalidraw                   | 86/95            | **91%** | 179/190 | 14/19       | 6 / 1 / 0 / 1 / 1                                        | 12 / 1                               | 24                            | 4              |

Per set (answered in full, of 5):

| set                         | diagram-mcp (P2 / again) | Mermaid | D2  | Excalidraw |
| --------------------------- | ------------------------ | ------- | --- | ---------- |
| grocery context, exec       | 4 / 4                    | 3       | 4   | 5          |
| grocery context, engineer   | 4 / 3                    | 4       | 5   | 5          |
| order service, engineer     | 3 / 3                    | 5       | 5   | 5          |
| checkout sequence, engineer | 4 / 5                    | 5       | 5   | 5          |
| purchase approval, business | 4 / 3                    | 5       | 5   | 5          |
| purchase approval, ops      | 4 / 4                    | 4       | 5   | 5          |
| event mesh, engineer        | 3 / 3                    | 4       | 3   | 5          |
| event mesh, ops             | 2 / 2                    | 2       | 3   | 4          |
| order lifecycle, external   | 5 / 5                    | 5       | 4   | 5          |
| discount rules, business    | 5 / 5                    | 5       | 5   | 5          |
| discount rules, engineer    | 3 / 4                    | 5       | 4   | 5          |
| request path, newcomer      | 3 / 2                    | 5       | 3   | 3          |
| class model, newcomer       | **0 / 0**                | 5       | 5   | 5          |
| class model, engineer       | **0 / 0**                | 4       | 4   | 4          |
| compose stack, engineer     | 4 / 3                    | 5       | 3   | 3          |
| compose stack, ops          | 3 / 2                    | 4       | 2   | 2          |
| edit distance, learner      | 3 / 4                    | 4       | 4   | 5          |
| revenue regions, exec       | 4 / 4                    | 4       | 4   | 5          |
| revenue regions, business   | 5 / 5                    | 4       | 5   | 5          |

**Why the rivals won (from the grades, the judges' notes and the makers' logs):**

1. **Free content beats fixed fields.** Every rival picture could carry a title that states the takeaway, a legend, notes, a subtitle and labels on every line, because the agent writes the whole picture. Our specs have no place for most of that (the W13h list: takeaway titles, ports, escalation owners, watch lists, number badges). The anatomy cards' 68 missing elements (`docs/knowledge/anatomy/cards/`) are the same list seen from the other side.
2. **Notation that the reader expects**: Mermaid's class diagram has field compartments with types and multiplicities (both class sets 0% for us, 80-100% for every rival); its sequence diagram has alt/opt frames; Excalidraw and D2 drew person, database and queue shapes and dashed async lines.
3. **Hand layout is not the handicap we assumed.** The Excalidraw agent placed every element on a grid it planned itself; its pictures were the most readable (12 of 13 "yes"). Readability came from fewer, better-placed elements and labels, not from a layout engine.
4. **Retries were spent on readability.** All makers retried for looks (wider labels, direction, splitting), and the rivals could change anything; our maker's retries could change only what the spec exposes (Phase 2: attempt 3 of purchase approval was worse, class fields never appear).

**Fairness and limits.**

- One run per condition, one judge model (Sonnet), keys written by one agent, 5 questions per set (one miss drops a set to 80%). The two judgings of our pictures differ by 2 points; the rival margins are 16 to 27 points.
- The rivals had slightly more attempts: Mermaid got one extra attempt on two pictures when it was sent back to open five pictures it had skipped (24 attempts against our 20). The Excalidraw maker did not reopen two finals; the main thread opened one (order lifecycle, clean).
- The scenarios are small (an agent can read the whole input). The code pillar's claim is truth at repository scale (`docs/reviews/analyzer-truth.md`, `docs/reviews/scale.md`); that is not tested by these questions, and an agent writing Mermaid by hand from a 3,000-file repository is not tested here either.
- Cost was not equal: the rival makers used about 190k (Mermaid), 185k (D2) and 225k (Excalidraw) tokens for 13 pictures, the Excalidraw one writing a layout script; diagram-mcp's maker in Phase 2 used less (its share of the 276k for four helpers). Agent cost per good picture belongs in the owner-run trials (`docs/reviews/agent-cost.md`).
- 7 of the plan's 16 bake-off scenarios have no questions yet (code-repo-modules, code-helm-objects, code-er-private, data-swot-selfhosted, auth-clickstream-pipeline, auth-bank-capabilities, auth-subscription-kpis): a second round needs questions first.
- Specialist code tools were run where installed: code2flow on the Flask request path gives a readable grouped call graph with a legend (`work/review/bakeoff/specialist/`), not judged (one picture). PlantUML was not installed (the jar download was declined).

## The market (summary of the matrix)

44 tools in five groups, with stars, licence and last push from the GitHub API on 2026-11-09. Dead or replaced: Sourcetrail, githubocto repo-visualizer and the Structurizr CLI and Lite (archived), CodeSee (shut down); no official "Diagrams" plugin in Anthropic's directory or real "repo-cartographer" could be verified.

| pillar                   | closest rivals                                                                                                                                                                                                       | where they beat diagram-mcp                                                                                                         | where diagram-mcp beats them                                                                                                           |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| code-derived             | dependency-cruiser (CI layer rules), madge (circular checks), Emerge (interactive metrics), GitDiagram (LLM-drawn, hosted, about 18.8k stars)                                                                        | CI rule enforcement and baselines (dependency-cruiser); zero-setup web flow (GitDiagram)                                            | many languages and kinds (calls, types, ER, infra, OpenAPI, BPMN, git), unresolved reporting, deterministic bytes, MCP-native, offline |
| authored                 | Mermaid (renders in GitHub Markdown), Excalidraw with its MCP and skills (about 5.7k and 5.2k stars), draw.io with drawio-mcp (about 5.8k), D2 (looks), PlantUML (UML and C4 fidelity), Structurizr (model to views) | content and notation freedom (this bake-off), native embedding (Mermaid), editability afterwards (Excalidraw, draw.io), polish (D2) | no Chrome or Java, deterministic, validated input, data-structure and algorithm-trace kinds, one tool for both pillars                 |
| MCP servers in our space | hustcc/mcp-mermaid and similar Mermaid-to-image servers (Chromium), Kroki-based servers (uml-mcp, kroki-mcp), excalidraw-mcp, drawio-mcp                                                                             | simplest path from model-written source to an image                                                                                 | reads code, no Chromium, no public render server                                                                                       |

Privacy column (who sends code or diagram text off the machine): `docs/reviews/trust.md`, "Against the rivals".

## What this means for Phase 6

1. **The authored pillar needs content capacity before polish**: a title and takeaway line, a legend, notes and callouts, line styles, shapes (person, database, queue, gateway, start/end), class compartments with fields, sequence frames, ports on infra nodes. This is the anatomy cards' must-show list; the bake-off now gives it a measured cost (about 20 to 27 points of comprehension).
2. **Keep what the server owns**: the kinds where it matched the rivals (state machine, decision table, sequence) have notation the server enforces; extend that approach instead of adding free-form drawing.
3. **Make the code pillar's advantage visible on tasks that need it**: repository-scale questions (hundreds of files, unresolved edges, drift) are where an agent writing Mermaid by hand should fail; the second bake-off round should include them, or the claim stays unproven.
4. **Re-run this exact bake-off as the Phase 6 acceptance test**: same 95 questions, same judge and grading setup (`work/review/bakeoff/`), target at least 85% and at least the best rival.

## Should we port parts of mermaid-cli? (owner question, 2026-11-09)

Short answer: **not the CLI; take the ideas, and optionally the renderer behind an off-by-default switch.**

- **What mermaid-cli is**: a thin wrapper that starts headless Chrome (puppeteer), loads Mermaid's JavaScript in a page and screenshots the SVG. Mermaid itself needs a real browser layout engine to measure text; it does not run in plain Node. Porting the CLI means shipping or finding a Chromium, which the project brief rules out for the default path ("no bundled Chromium"); the brief already plans an **optional Chromium path, off by default** (v1.1, not built yet).
- **What made Mermaid score well is not its code path**: the layout engines it uses (dagre, ELK) are ones diagram-mcp already has (`elkjs`, Graphviz WASM); its win came from notation and content (class compartments with fields, alt/opt frames, notes, labels on every edge). Excalidraw, with no layout engine at all, scored higher still.
- **What is worth taking**: Mermaid's notation decisions (MIT licence, so reading its grammar and renderer for how it draws class compartments, sequence frames, state notes is fine), turned into our own renderers and spec fields; and the optional Chromium render of our own `.mmd` export, which would give full Mermaid fidelity to users who already have a browser, without changing the default.
- **Cost of the optional path**: a user-installed browser, about 1 to 2 s per render, a second rendering stack to test; the plan's M8 acceptance (no non-local request, Playwright's browser) still applies.
