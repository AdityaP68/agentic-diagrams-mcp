# Product review after v1: does diagram-mcp solve the problem, how does it compare, and how do we make the pictures great

Status: **Phase 4 done, waiting for the owner's go for Phase 5** (Phase 1 done 2026-11-08, report `docs/reviews/facts-phase-report.md`; Phase 2 done 2026-11-09, report `docs/reviews/truth-and-cost-phase-report.md`; Phase 3 done 2026-11-09, report `docs/reviews/market-phase-report.md`; Phase 4 done 2026-11-10, report `docs/reviews/design-phase-report.md`).

## 0. The questions this plan answers

1. **Problem.** Who has a diagram problem that an agent cannot already solve by writing Mermaid, and does diagram-mcp solve it for them?
2. **Promise against delivery.** What do the brief, README, skill and catalog promise, and what does the product actually do (measured, not claimed)?
3. **Truth.** Are code-derived diagrams correct (precision and recall against ground truth), on real repositories of real size?
4. **Market.** How does it compare with the top open-source projects, MCP servers, Claude plugins and SaaS tools in the same space, on the same tasks?
5. **Agent cost.** How many calls, failures and tokens per finished picture, against the cheapest alternative (the model writes Mermaid or D2 itself)?
6. **Look.** Do the pictures look like something a person would put in a design doc, a slide or a README in 2026, and what does it take to get there?
7. **Next.** What to build, fix, cut and stop claiming before calling it a product, in what order, at what cost.
8. **Authored diagrams.** When the agent writes the content (architecture block diagrams, business logic, processes, decisions), does the MCP know what each kind must show, fit it to the audience, check it, and ground it in the code where code exists?

Every workstream below ends in evidence (files, numbers, pictures) and a verdict, not opinions.

**Direction (owner, 2026-11-08): two equal pillars.**

- **(1) Code-derived diagrams,** computed by the analyzers.
- **(2) Authored diagrams:** the agent writes the content and may refer to the code. The MCP must hold, as data, what each kind needs to show and how to present it to each audience: executives, business, engineers, newcomers, operations.

Both pillars must look great. The plan treats them equally: the scenarios, the bake-off and the scorecard are split half and half, and W13 is the workstream for pillar 2.

## 1. What we already know (starting position, from Stage 1)

| area              | finding                                                                                                                                                                                                                                      | evidence                                                            |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Heavy lifting     | Real only for code: import resolution (767 imports, 0 unresolved on `src`), cycles, call graphs with an entry. Everything else is a renderer for JSON the model writes.                                                                      | Stage 1 review, Part A                                              |
| Readability       | Analyzers draw up to the engine cap (1,000 nodes), so "draw this repo" returns a 2400 x 156 px strip marked `rendered`.                                                                                                                      | `src/graph/render.ts:106`, `src/render/index.ts:65`                 |
| Class diagrams    | Names only, no fields or methods, no UML arrowheads (the data is extracted and is in the Mermaid export).                                                                                                                                    | Stage 1, code table                                                 |
| Notation          | 20 of the 95 "supported" catalog rows are labelled boxes by convention only (flowchart, state machine, C4, org chart, mind map, ...): no diamonds, start dots, person shapes or cylinders.                                                   | `docs/knowledge/diagram-catalog.md` notes column                    |
| Instructions      | Skill recommends horizontal bars that do not exist; `/diagram` asks for 3 lookup calls the skill says are not needed.                                                                                                                        | Stage 1, Part A                                                     |
| Style             | Clean but generic (Graphviz and matplotlib defaults, about 2015): pale fills, 1 px outlines, tiny arrowheads, dashed grids. A style is a closed union spread over five files; adding a look means editing every renderer.                    | Stage 1 Part B; `docs/plans/render-styles.md`                       |
| Promises not kept | The brief (section 3) lists PDF output and Vega-Lite; neither exists. The Chromium path for full Mermaid fidelity is deferred to v1.1. Exit criteria 2, 3, 6, 9 are not measured or not run (coverage, mutation, evals, ledger calibration). | `docs/PROJECT_BRIEF.md` section 3, `docs/evidence/exit-criteria.md` |
| Strengths         | Offline and deterministic, honest `unresolved` reporting, small results, strict specs with exact error paths, colour-blind-safe chart palette, `layer-stack`.                                                                                | Stage 1, "do not touch"                                             |

## 2. Workstreams

Each workstream has: the question, the method, the measures, the deliverable, who runs it, and a token budget (output plus helper reports, stop and report at 1.4x, as `docs/rules.md` says). "Owner" means it costs the owner's plan or needs a normal terminal; everything else can run inside a session.

### W1. Promise audit (claims ledger)

- **Question:** which claims are true, partly true, not true, or not yet tested?
- **Method:** extract every claim from `docs/PROJECT_BRIEF.md` (sections 1 to 6, 9), `README.md`, `plugin/skills/diagrams/SKILL.md`, the slash commands, tool descriptions and the catalog. One row per claim: wording, source line, test or evidence that proves it, verdict (delivered, partial, not delivered, overclaimed, untested), and the fix (build it, test it, or reword it).
- **Known rows to start with:** PDF and Vega-Lite (brief section 3), "95 supported" (20 are box conventions), "big graphs are collapsed by folder" (only above 1,000 nodes), "class and interface diagram with fields and methods" (picture has neither), "skill triggers correctly" (evals never run), "Mermaid valid" (structural checker, not Mermaid).
- **Deliverable:** `docs/reviews/claims-ledger.md`, plus a short list of wording changes for README, skill and tool descriptions.
- **Budget:** about 40k. In session.

### W2. Problem, users and jobs to be done

- **Question:** who needs this, for which job, and would they pick it over "ask Claude for Mermaid"?
- **Personas and jobs** (to confirm or cut):
  - New engineer onboarding to a repository: "show me how this is put together" (imports, calls, folders, layers).
  - Reviewer or tech lead: "did this change add a cycle or break a layer rule" (query_graph, layer rules, a diff of two graphs).
  - Architect writing a design doc: "architecture overview, sequence of the new flow, ER of the schema", slide quality.
  - Platform or infra engineer: "what talks to what" from compose, Kubernetes, Terraform, CI.
  - Security-sensitive company: "diagrams of private code with nothing leaving the machine" (the real moat).
  - Docs writer and educator: data structures, algorithm traces, charts.
  - Non-engineers (PM, business, operations): processes with roles, approval and pricing logic, customer journeys, KPI trees, roadmaps, org charts and RACI.
  - Executive or customer audience for any of the above: the same system explained in 9 boxes or fewer, with a one-sentence takeaway.
- **Split:** half of the 30 scenarios are authored diagrams, where the agent writes the content (architecture, business logic, processes). A third of those authored scenarios also ask for the same diagram for two different audiences.
- **Method:** (a) a scenario library of 30 realistic requests, 3 to 5 per persona, written before any measuring and frozen (`test/scenarios/product-review.json`); (b) owner-run dogfooding on the two work repositories already named in `docs/evidence/dogfood.md` (microfrontend and Spring Boot), each false or missing edge becomes a fixture; (c) 5 short user conversations (owner): show 3 pictures from our tool and 3 from the best rival on the same content, ask which they would paste into a doc and why.
- **Measures:** per scenario: did a picture come out, was it correct, was it usable as is, how long. Per persona: verdict "solves it / partly / no / Mermaid is enough".
- **Deliverable:** `docs/reviews/jobs-and-users.md` with a persona-by-job matrix and the frozen scenario file used by W5, W6 and W10.
- **Budget:** about 50k in session; user conversations by the owner.

### W3. Coverage and notation fidelity (finish the independent review)

- **Question:** for every kind in the catalog, does the picture use the notation a reader expects?
- **Method:** finish Stages 2 and 3 of `docs/reviews/independent-workflow-review.md` (thinking, business, people, data, infra, education, other, data-structure, algorithm-trace, then the cross-category pass). Add a fidelity column per kind: the notation elements a reader expects (UML class compartments and hollow triangles, flowchart diamonds, state start and end dots, C4 person and system shapes, BPMN gateways and events, ER crow's feet, Kubernetes and cloud icons) and whether each is drawn.
- **Deliverable:** the review file extended, plus `docs/reviews/notation-fidelity.md` (kind, expected elements, drawn yes or no, gap, effort).
- **Budget:** Stage 2 about 150k, Stage 3 about 120k (Stage 1 cost about 197k by the trace). In session.

### W4. Analyzer truth against ground truth and against established open-source analyzers

- **Question:** are the code-derived graphs right, and are they as good as the tools developers already trust?
- **Corpus** (pinned commits, cloned once into `~/trial-repos`, read-only): JS and TS (axios, express, a NestJS app, a Next.js app), Python (flask, fastapi, a Django app), Java (spring-petclinic, one larger Spring service), SQL schemas (a Rails or Django dump, a Postgres sample), infra (a compose stack, a Helm chart, a Terraform module, GitHub Actions). Sizes from 50 to about 10,000 files.
- **Reference tools** (run locally on the same commits, results stored as JSON; research use only, never added to the product):

  | our tool          | compared with                                                                                       |
  | ----------------- | --------------------------------------------------------------------------------------------------- |
  | `analyze_imports` | madge, dependency-cruiser (JS and TS); pydeps, import-linter, grimp (Python); jdeps (Java)          |
  | `analyze_calls`   | pyan3, code2flow (Python, JS); TypeScript language service find-references as an oracle on a sample |
  | `analyze_types`   | pyreverse (Python), TypeScript compiler API, javap or jdeps for Java                                |
  | `analyze_schema`  | SchemaSpy or schemacrawler style output, tbls                                                       |
  | `analyze_infra`   | `terraform graph`, inframap, kompose for compose, `helm template` plus kubectl dry-run object list  |
  | `analyze_git`     | `git log --graph`                                                                                   |

- **Measures:** edge precision and recall against a hand-checked sample (50 edges per repo), unresolved rate by reason, nodes and edges per second, peak memory, time to first picture, agreement rate with each reference tool and a look at every disagreement (who is right).
- **Deliverable:** `docs/reviews/analyzer-truth.md` with one table per analyzer and the list of real bugs (each becomes a fixture and a regression test in a later milestone, not in this review). Includes the open parse error on our own `src/parse/types.ts`.
- **Budget:** about 2 helpers at 120 to 150k each, plus 40k to write up. Needs the reference tools installed in a scratch environment (owner OK, not product dependencies).

### W5. Market comparison and same-task bake-off

- **Question:** where does diagram-mcp stand against the projects people actually use?
- **Comparison set** (star counts and activity verified with the GitHub API at run time; numbers below are rough and only for orientation):
  - Diagram-as-code engines: Mermaid, D2, PlantUML, Graphviz, Structurizr (C4), Kroki (gateway), nomnoml, mingrammer `diagrams` (cloud icons in Python).
  - Whiteboard and editors: Excalidraw, tldraw, draw.io (diagrams.net).
  - Code-to-diagram, open source: GitDiagram (about 14k stars, LLM plus Mermaid, sends code to a hosted model), Swark (about 1.7k, VS Code plus Copilot, AGPL), madge, dependency-cruiser, pyreverse, code2flow, githubocto repo-visualizer, Emerge, Sourcetrail (archived, still the reference for code navigation).
  - MCP servers and Claude plugins in the same directory we would ship to: the Anthropic directory lists an **excalidraw-plugin** (architecture diagrams as Excalidraw files from natural language) and a **Diagrams** plugin that renders 20+ types through Kroki.io (network); MCP listings also show mcp-mermaid style servers, a Kroki-based mermaid-mcp-server that reads source code, repo-cartographer (repo to Mermaid or Graphviz plus CI rules) and UML-MCP.
  - SaaS: Eraser (DiagramGPT), Lucid AI, Whimsical, Miro AI, Napkin AI, IcePanel, Ilograph, CodeSee-style code maps (check status).
- **Feature matrix dimensions:** offline (no code leaves the machine), code-derived truth versus model-drawn, determinism, number of kinds and notation fidelity, picture quality (from W10's panel), editability (can a person tweak it after: Excalidraw, draw.io, D2 source, Mermaid source), export formats (SVG, PNG, PDF, source), embedding (GitHub Markdown, Notion, Confluence), CI use (drift checks, layer rules), agent cost, setup effort, license, maintenance activity.
- **Authored-diagram rivals:** Eraser DiagramGPT, Napkin AI, Whimsical AI, Lucid AI, IcePanel, Structurizr (model-to-views), plus model-written Mermaid and D2.
- **Bake-off:** 16 scenarios from W2's frozen set:
  - 6 code-derived;
  - 6 authored architecture and business logic, 2 of them each drawn for two audiences;
  - 4 charts and business frameworks.

  Each scenario runs through diagram-mcp and 4 rivals: model-written Mermaid, model-written D2, the excalidraw-plugin, and one rival that fits the scenario (a code-to-diagram tool such as GitDiagram or repo-cartographer, or an authored-diagram tool such as Eraser or Napkin). Same prompt, same model, fresh sessions. Measures: correct (checked against the code or the brief), complete, calls, tokens, wall time, and the blind picture score from W10.

- **Network note:** the review itself may use the network (GitHub API, cloning, rival tools that need it, run outside the product). The product's zero-egress rule is unchanged; record which rivals send code off the machine, because that is our main differentiator.
- **Deliverable:** `docs/reviews/market-comparison.md` (matrix, bake-off table, one paragraph per rival "where they beat us, where we beat them"), plus the bake-off pictures in `work/review/bakeoff/`.
- **Budget:** about 150k in session for the matrix; the bake-off runs are owner-run trials (`--budget 1` per batch, about 12 x 5 runs).

### W6. Agent workflow, reliability and cost

- **Question:** how often does an agent get a good picture on the first try, at what cost, and what makes it fail?
- **Method:**
  - Run `npm run evals` three times (owner, normal terminal): tool selection and first-try validity, exit criterion 6, never run so far.
  - Run the W2 scenarios through trials on the plugin alone, then the same scenarios with "Mermaid only, no plugin" as the baseline.
  - Use `npm run usage:report` over all daily records and `npm run trace` on every run.
  - Replay the Stage 1 failure classes on purpose: wrong chart keys, oversized graphs, wrong rankdir, missing entry for calls.
- **Measures:**
  - Per scenario: calls to the first good picture, failed calls by code, catalog lookups, tokens (input, output, images), wall time, unreadable-but-rendered outputs (the new "silent failure" class).
  - For the surface: tool-definition tokens and how often deferred loading triggers.
- **Experiments** (each A/B on the frozen scenarios):
  - (a) readability guard and auto-collapse at about 60 nodes;
  - (b) error messages that list allowed keys;
  - (c) skill and `/diagram` text aligned;
  - (d) tool-surface consolidation per `docs/plans/tool-surface.md`, judged by its own go/no-go criteria.
- **Deliverable:** `docs/reviews/agent-cost.md` with before and after numbers per experiment.
- **Budget:** about 60k in session for analysis; runs are owner-run.

### W7. Scale and performance

- **Question:** where does it stop being useful (time, memory, readability), on a normal laptop and a loaded one?
- **Method:** repositories of 10, 1k, 10k and about 50k files (generated plus real); cold and warm runs; parallel calls; a deliberately loaded machine (Stage 1 saw load average 158 and a render skipped at the 30 s budget). Record whether repeated calls re-parse (they do today).
- **Measures:** p50 and p95 time per tool, peak memory, skipped renders, truncation reports, picture readability by size (the threshold that W10 and W6 use).
- **Deliverable:** `docs/reviews/scale.md` plus an updated `docs/evidence/perf-baseline.json` proposal (not edited by hand).
- **Budget:** about 50k. In session; the 50k-file run may need the owner's machine awake.

### W8. Trust, security and privacy (spot audit, not a redo)

- **Question:** do the security claims hold on a fresh clone and on Linux, and how do they compare with the rivals?
- **Method:** re-run the network-denial proofs (`npm run net:linux` on Linux, owner), a hostile-repository fixture run through every analyzer (labels, names, symlinks, huge files), a check that the paused development restrictions (`docs/plans/paused-restrictions.md`) are not paused in the shipped plugin, and an SBOM and license re-check. Comparison column for W5: which rivals send source code to a hosted model or to kroki.io.
- **Deliverable:** a short `docs/reviews/trust.md`; findings go to the normal reviewer flow.
- **Budget:** about 40k plus one independent `reviewer` pass.

### W9. Output usability: editability, embedding, accessibility, CI

- **Question:** once a picture exists, can people use it where they work?
- **Checks:**
  - Embedding: GitHub Markdown, Notion, Confluence, Google Slides, Keynote. Check SVG font fallback, PNG at 2x, and dark-mode README variants with `<picture>`.
  - Editability: export to `.excalidraw`, `.drawio` and D2, beside today's Mermaid.
  - Accessibility: alt text and a one-paragraph summary from the IR, `<title>` and `<desc>` in the SVG, contrast and colour-vision checks on all styles, text that stays text (selectable, searchable).
  - CI: a drift check that fails when the import graph breaks layer rules or gains a cycle, and a diff of two IRs drawn as added and removed edges.
- **Deliverable:** `docs/reviews/usability.md` with a ranked gap list. Each gap has an effort estimate and a note on whether it needs a new dependency.
- **Budget:** about 50k. In session.

### W10. Design and visual quality (the largest workstream)

Goal: pictures that people choose to paste into a doc or slide over the rivals', in a blind test, without giving up determinism, offline rendering or the no-file-content rule.

**10a. Research and moodboard.** Collect about 60 references, tagged by kind (architecture, flow, sequence, class and ER, charts, data structures, business frameworks) and by pattern (palette strategy, type, stroke weight, corner radius, shadow, density, icons, edge style, legend, caption, emphasis).

- **Sources, community:** Dribbble, Behance and Pinterest searches (system architecture diagram, infographic flowchart, dashboard chart, technical illustration, isometric architecture).
- **Sources, products:** Eraser, Excalidraw, tldraw, Whimsical, IcePanel, Ilograph, Linear and Vercel docs, the Stripe and Cloudflare blogs, AWS and GCP architecture diagram guidelines.
- **Sources, charts:** Datawrapper, Observable Plot, Apple Human Interface Guidelines for charts, Tremor, IBM Carbon charts.
- **Method:** the built-in browser, reading pages and saving links. Pinterest and some Behance pages need a sign-in: the owner signs in in the browser pane or that source is skipped. We store links plus our own written notes and small thumbnails for internal reference only. We never copy assets into the product, which keeps us clear of copyright and licensing problems.
- **Deliverable:** `docs/design/moodboard.md`, a published artifact page for browsing, and a one-page "patterns that read as modern in 2026" summary.

**10b. Directions.** Three candidate looks, judged against `classic` and the existing `line` style:

- **Studio:** warm neutrals, one strong accent per diagram, 8 to 12 px radius, soft 1-layer shadow, a semibold title and group labels, thick rounded orthogonal edges, real arrowheads.
- **Sketch:** hand-drawn strokes, as in Excalidraw. Needs a rough-path generator and a handwriting font; both are new dependencies to vet, or we write a small seeded jitter ourselves to keep it deterministic.
- **Blueprint:** dark technical, a neon accent on deep navy, mono labels for code-derived kinds.

For each direction, mock 6 representative pictures with real content from this repo: an import graph, a class diagram with members, an architecture view, a sequence, a bar chart and a SWOT. Two tools can produce the mocks quickly:

- Claude Design (launched April 2026, design systems with palette, type scale and components, exports to HTML and PDF);
- or a Design artifact in this session.

The mocks are targets to copy into the renderer, not product output.

**10c. Critique panel.** Use the Anthropic directory **Design** plugin's `design-critique` and `accessibility-review` skills, the `dataviz` skill (for charts) and the repo's `svg-style-guide` skill as structured reviewers on every mock and later on real renders. Add 5 to 10 human raters (owner's colleagues) for a blind pairwise test.

**10d. Style system first (prerequisite).** Do `docs/plans/render-styles.md` section 3 (styles as data, one `StyleSpec` registry), extended with:

- **Tokens:** colour roles (surface, ink, muted, accent, plus semantic colours per node kind), a type scale and weights, stroke scale, radius, shadow, spacing, arrowhead set.
- **Node shape vocabulary:** rect, pill, diamond, cylinder, queue, person, cloud, document, start and end dots, UML compartments.
- **Icon slot.**

Without this, every new look costs edits across five files. Goldens for `classic` must stay byte-identical through the refactor.

**10e. Visible wins, in order** (from the Stage 1 list, cheapest high-impact first):

1. Class members and UML arrowheads.
2. Shapes by `kind` in `render_graph` (diamond, cylinder, person, start and end dots).
3. Bigger arrowheads and 1.5 px edges.
4. Label halos and ELK label placement.
5. Modern chart defaults (no bar outlines, hairline grids, direct labels, stack totals).
6. Horizontal bars.
7. Aspect-aware `rankdir`.
8. Title and group-label hierarchy with one bundled font.
9. Sunburst fill.
10. Dark-theme fills.

**10f. Fonts and icons.** Bundle one open-licensed sans (Inter, OFL) and one mono (JetBrains Mono, OFL) into the resvg path so PNGs match SVGs on every machine. A vendored icon subset for infra and architecture kinds: Lucide (ISC); Simple Icons (CC0, with a trademark caveat for brand logos); cloud vendor icon sets only if their terms allow redistribution. Each one goes through the `dep-vetting` skill and needs the owner's OK. Check that resvg supports every effect we use (filters for shadows, gradients); fall back to flat where it does not.

**10g. Measure.** A blind pairwise test on the 12 bake-off scenarios: ours (classic), ours (new direction), Mermaid default, D2 default, Excalidraw, Eraser where available.

- **Raters:** humans plus a model judge with a fixed rubric (the 7 criteria from the Stage 1 review).
- **Target:** our new direction wins or ties against every rival on at least 9 of 12, and never scores below 4 on clarity.
- **Also check:** byte-identical output and every invariant test still green.

**Deliverables:** moodboard, direction mocks, `docs/plans/visual-system.md` (the build plan for 10d to 10f, one milestone at a time), and the panel results in `docs/reviews/visual-quality.md`.

**Budget:**

| part              | tokens              | notes                                           |
| ----------------- | ------------------- | ----------------------------------------------- |
| 10a research      | about 100k          | images are costly: use thumbnails and page text |
| 10b mocks         | about 100k          |                                                 |
| 10c and 10g panel | about 80k           |                                                 |
| 10d to 10f build  | separate milestones | estimates live in their own plans               |

### W11. Positioning and product story

- **Question:** what is this, in one sentence, and what is it not?
- **Working hypothesis to test against W2 and W5:**
  - **What it is:** "the diagram engine for agents: diagrams computed from your code, and diagrams your agent designs (architecture, business logic, processes) that show what they must, fit the audience, are checked against the code, and stay private, the same bytes every time".
  - **What it is not:** a whiteboard or a hand editor. People edit through exports (Excalidraw, draw.io, D2, Mermaid).
- **Method:** the claims ledger (W1) plus the bake-off (W5) decide which of the 95 kinds are core, which are convenience, and which should go back to "planned" or be removed.
- **Deliverable:** `docs/reviews/positioning.md` with:
  - a one-line pitch, three proof points with numbers, a "not for" list;
  - a kept, improved, cut table per kind;
  - a README rewrite proposal.
- **Budget:** about 30k.

### W12. Engineering health (what a buyer or contributor would check)

- **Method:** run coverage and mutation (exit criteria 2 and 3, owner installs the dev tools), size and complexity per module, dead code and duplication (finish `docs/plans/cleanup-audit.md`), naming cleanup (`docs/plans/naming-cleanup.md`, milestone codes show in user-facing pictures: treemap groups, class groups), build and install from a clean clone on macOS and Linux, Node version requirement (Node 24 only).
- **Deliverable:** `docs/reviews/engineering-health.md`.
- **Budget:** about 50k plus owner runs.

### W13. Authored diagrams: what to show, for whom, checked and grounded (pillar 2)

**Goal:** when an agent designs a diagram (an architecture block diagram, a business process, pricing or approval logic, an order lifecycle), diagram-mcp is as useful as it is for code. It tells the agent what the kind must show and checks that it does. It adapts detail and wording to the audience, ties elements to the code when they come from code, and draws the result with the right notation and a designed look.

**Today (Stage 1 evidence):**

- The agent writes all the content. The server draws labelled boxes (`render_graph`) or a fixed kit kind.
- There is no guidance on content, no notion of audience, no check of completeness or sense, no notation by element type, and no link to the code.
- The catalog's syntax notes explain the JSON, not the diagram.

#### 13a. Research: what good authored diagrams contain

Sources, studied and summarised in our own words with citations; no copied text or assets:

- **Architecture:** the C4 model and its notation checklist, arc42 views, ISO/IEC 42010 viewpoints, the AWS, Azure and Google Cloud architecture diagram guidelines.
- **Process and behaviour:** BPMN 2.0 process essentials, DMN decision tables (hit policies, completeness), UML state machines, event storming.
- **Business:** service blueprints, customer journey maps, value stream mapping, capability maps, Business Model Canvas, Wardley maps, KPI and OKR trees, RACI.
- **Communication and comprehension:**
  - Tufte (data-ink), Cleveland and McGill (perception ranking for charts), Gestalt grouping;
  - working-memory limits (about 4 chunks; 7 plus or minus 2 as the outer bound);
  - action titles and the Minto pyramid from consulting slide practice;
  - Simon Brown's guidance on diagrams per audience.
- **Deliverable:** `docs/knowledge/anatomy/README.md` (method and sources).

#### 13b. Anatomy cards: what each kind must show (shipped inside the MCP as data)

One card per authored kind, versioned in the repo and served by `diagram_catalog`. Each card holds:

- the question the kind answers, and when to pick another kind;
- required, recommended and forbidden elements;
- notation: a shape per element type and a line style per relation type;
- reading direction;
- the title pattern: an action title that states the takeaway, not "Architecture";
- density limits per audience;
- one good example and one bad example.

First wave and the essentials each card must require:

| kind                                   | must show                                                                                                                                                                                                                            | typical audiences          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------- |
| system context                         | the system as one box; users and roles; external systems; one labelled line per relationship saying what flows (not the protocol); a boundary; a title with scope                                                                    | exec, business, newcomer   |
| architecture block (containers)        | each component with type, technology and one-line responsibility; data stores; queues and topics; external services; trust or network boundaries; sync versus async lines; labels with what and how; the key flow numbered; a legend | engineer, newcomer         |
| deployment                             | environments, regions and zones, clusters or hosts, what runs where, ingress, replication, scaling notes                                                                                                                             | ops, engineer              |
| data flow and pipeline                 | sources, transformations, sinks, batch or stream, volume and frequency, sensitive data marked (personal data), owners                                                                                                                | engineer, data, compliance |
| event-driven map                       | producers, topics, consumers, event names, retry and dead-letter paths, ordering notes                                                                                                                                               | engineer, ops              |
| authored sequence                      | participants in order of first use, the trigger, the happy path, then alternative and error paths, async marks, timeouts and retries, the outcome                                                                                    | engineer                   |
| business process (with lanes)          | the start trigger, a lane per role or system, steps written as verb plus object, decisions with every outcome labelled, handoffs, waits and SLAs, exceptions and rework loops, end states                                            | business, ops, newcomer    |
| decision logic                         | inputs, conditions, outcomes, the default case, rule priority; a table above 3 conditions, a tree below                                                                                                                              | business, engineer         |
| lifecycle (state)                      | states as nouns or adjectives; transitions as event, guard and action; start and end; timeouts; who triggers each transition                                                                                                         | business, engineer         |
| customer journey and service blueprint | stages, customer actions, touchpoints, front-stage and back-stage, pain points, opportunities, owners                                                                                                                                | business, exec             |
| capability map                         | level 1 and 2 capabilities, a heat measure (maturity or investment), no process steps                                                                                                                                                | exec, business             |
| KPI or metric tree                     | the north-star metric, its drivers and inputs, owners, current against target                                                                                                                                                        | exec, business             |
| org chart and RACI                     | roles, reporting lines, a responsibility matrix                                                                                                                                                                                      | business                   |

Later waves: value stream, Wardley map, Business Model Canvas, threat model (data flow with trust boundaries), ML system, integration map.

#### 13c. Audience profiles (data inside the MCP, deterministic)

Profiles: `exec`, `business`, `engineer`, `newcomer`, `ops`, `external` (customer or partner), `learner`. Each profile fixes:

- the maximum number of elements and the abstraction level (context, container, component);
- vocabulary: no file paths, class names or protocols for exec, business and external audiences; technology labels for engineers;
- whether a legend and a takeaway title are required;
- emphasis: one highlighted path, the rest muted;
- numbered step annotations with a short caption;
- a minimum font size;
- the frame: 16:9 slide, doc width, README light and dark.

How it reaches the server:

- **Inputs:** an `audience` and an optional `takeaway` on the render tools.
- **Views:** one model drawn as several views (Structurizr's idea), for example an exec context view and an engineer container view. Names and colours stay the same across views.
- **Determinism:** the same spec and audience always give the same bytes.

#### 13d. Semantic specs instead of bare boxes

New `render_diagram` kinds take typed content. The renderer picks shapes, icons, line styles and the legend from the types, so the agent writes meaning, not styling.

- `architecture`:
  - elements with `type` (person, system, service, app, datastore, cache, queue, topic, function, storage, external, device), `tech`, `description`, `owner`, optional `ref`;
  - nested `boundaries` (trust zone, network, team, cloud region);
  - relations with `label`, `tech`, `mode` (sync, async, data, depends) and an optional `step` number;
  - optional `highlight`.
- `process`: lanes, steps, decisions with outcomes, events (start, end, timer, error), handoffs, SLAs.
- `decision`: inputs, rules and outcomes, with a hit policy.
- `lifecycle`: states and transitions (event, guard, action).
- Also `journey`, `capability-map`, `kpi-tree`, `raci`.

The same spec exports to Mermaid, D2 and Excalidraw (W9), so people can edit it afterwards.

#### 13e. Content checks: the MCP's heavy lifting for authored diagrams

Deterministic rules, returned as `warnings` (each with a code, the element path and a fix hint) in every render result and in `validate_diagram`:

- unlabelled relationships;
- a decision with an unlabelled or missing outcome;
- an element without a type;
- mixed abstraction levels (a class next to a cloud region);
- too many elements for the audience;
- orphan elements and duplicate labels;
- a missing title or takeaway;
- jargon or paths in a non-technical view;
- a process without a start or end;
- unreachable or dead-end states;
- decision tables with gaps or overlapping rules (a real completeness check, as DMN tools do);
- colour used without a legend;
- after layout: edge crossings and labels over the limit.

The skill tells the agent to fix the warnings and render again, at most once.

#### 13f. Grounding in code (the bridge between the two pillars)

- **Refs:** elements and relations may carry a `ref`: a path, a glob, a symbol, or a node id from an analyzer's IR file. The server checks, inside the sandbox, that each one exists, and reports any that do not.
- **Conformance:**
  - Compare the drawn relations with the import and call graphs, aggregated to each element's refs.
  - Report relations drawn but not found in the code, and relations in the code but not drawn (as Structurizr and ArchUnit do).
  - Optionally stamp the picture with "checked against code at commit X".
- **Skeleton from code:** propose an `architecture` spec from the analyzers that the agent then names, trims and explains:
  - folders and packages collapsed into components;
  - data stores and queues from `analyze_infra` and the schema analyzer;
  - external services from imported client packages, such as a payment SDK or a Kafka client.

#### 13g. Look and layout for authored kinds (with W10)

- Shapes and icons by element type.
- Boundaries drawn as tinted zones with a label tab.
- Numbered step badges on the key flow, and a highlighted path with everything else muted.
- An automatic legend built from the types used.
- An action-title bar.
- Slide and document frames.
- Layout: the `layer-stack` grid generalised into a lane and grid layout for block architecture and process lanes (grid layouts look the most designed); ELK for free-form graphs.

#### 13h. Evaluation: do people understand it?

- **Comprehension tests per audience,** reusing the docs pilot roles (question writer, answerer, lay reader; `docs/plans/docs-pilot.md`):
  - for each picture, 5 questions the target audience must be able to answer, such as "what happens when payment fails?" or "which system holds customer data?";
  - a fresh judge sees only the picture;
  - score: share answered correctly.
- **Human 5-second test:** "what is this about?"
- **Bake-off** against Eraser DiagramGPT, Napkin AI, Whimsical, model-written Mermaid and D2 (W5).
- **Targets:**
  - at least 85% comprehension for the intended audience;
  - at least 15 points above model-written Mermaid on the same content;
  - zero must-show elements missing in the final pictures.

#### 13i. Tool surface and cost

- No new tools by default:
  - new kinds go under `render_diagram`;
  - `diagram_catalog {type, audience}` returns the anatomy card cut to that audience;
  - content checks ride on `validate_diagram` and the render results;
  - conformance becomes a `query_graph` operation, or a `checkRefs` option on render.
- Tool-definition growth target: under 600 tokens. Cards and profiles are served on demand, not put in descriptions.
- The skill gains a short "authoring" section: pick the kind by the question, pick the audience, fill the must-show list, render, fix the warnings.

**Deliverables:**

- `docs/knowledge/anatomy/` (the cards);
- `docs/reviews/authored-diagrams.md`: how the current product does on the 15 authored scenarios, card by card, and against rivals;
- `docs/plans/authored-diagrams.md`: the build plan for 13b to 13g as separate milestones;
- the comprehension test harness plan.

**Budget (review part):**

| part                                                               | tokens         |
| ------------------------------------------------------------------ | -------------- |
| 13a and 13b research and first-wave cards                          | about 150k     |
| 13c and 13d profile and spec design (plan only)                    | about 80k      |
| 13e rule catalog                                                   | about 50k      |
| 13h comprehension harness design and a first run on today's output | about 60k      |
| **total**                                                          | **about 340k** |

Builds are budgeted in their own plans.

## 3. Scorecard (how the final verdict is computed)

One table, each dimension scored 1 to 5 from the evidence above, with the source file for each score:

| dimension                                                                       | weight | from |
| ------------------------------------------------------------------------------- | ------ | ---- |
| Solves a real job for at least two personas in each pillar                      | 10%    | W2   |
| Truth of code-derived diagrams (pillar 1)                                       | 10%    | W4   |
| Authored diagrams: must-show completeness and audience comprehension (pillar 2) | 15%    | W13  |
| Picture quality (blind panel, both pillars)                                     | 15%    | W10  |
| Agent reliability and cost                                                      | 10%    | W6   |
| Coverage and notation fidelity                                                  | 10%    | W3   |
| Usability after the picture (embed, edit, CI)                                   | 10%    | W9   |
| Privacy, security, determinism                                                  | 5%     | W8   |
| Scale and performance                                                           | 5%     | W7   |
| Claims match reality                                                            | 5%     | W1   |
| Engineering health                                                              | 5%     | W12  |

The same table is filled for the top 4 rivals from W5, so "how does it fare" is one comparable number per tool plus the reasons. The final report also lists the 10 highest-value changes with effort, and what to stop claiming.

## 4. Order and phases

| phase                     | workstreams                                                                                                                                                                                              | why this order                                                                     | session or owner                       |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------- |
| P1 Facts                  | W1 claims, W3 review Stages 2 and 3, W2 scenario library frozen (half authored), W13a research                                                                                                           | cheap, everything else needs the scenarios, the claim list and the anatomy sources | session                                |
| P2 Truth and cost         | W4 analyzer truth, W6 evals and trials, W7 scale, W13b anatomy cards and 13h first comprehension run on today's output                                                                                   | needs the corpus and the scenarios                                                 | both                                   |
| P3 Market                 | W5 matrix and bake-off (code and authored rivals), W8 trust spot audit                                                                                                                                   | needs W2 scenarios, W4, W6 and W13h numbers                                        | both                                   |
| P4 Design                 | W10a research, 10b mocks (both pillars: code views and authored architecture and process views), 10c critique; W13c to 13e profile, spec and rule design; W9 usability                                   | can start in parallel with P2 (no shared files)                                    | session, owner for sign-ins and raters |
| P5 Verdict                | W11 positioning, W12 health, scorecard, final report                                                                                                                                                     | needs all evidence                                                                 | session                                |
| P6 Build (separate plans) | style system (10d to 10f); authored kinds with anatomy cards, audience profiles, content checks and code grounding (13b to 13g); readability guard; class members; notation shapes; skill fixes; exports | only after the verdict ranks them                                                  | milestones                             |

P1 and P4a can run in parallel sessions (different files). P6 milestones follow the usual rules: plan in `docs/plans/`, tests first, independent review, goldens only through `snapshots:update` with a reason.

## 5. Tools and helpers to use

- **Built-in browser:** moodboard research, rival websites and docs, GitHub pages. The owner signs in where a site needs it; we take no actions on accounts.
- **Claude plugins (Anthropic directory):**
  - **Design** plugin: `design-critique`, `accessibility-review` and `design-system` skills for the critique panel.
  - **excalidraw-plugin** and **Diagrams** (Kroki): as rivals in the bake-off, installed in a separate profile so they do not affect our own trials.
- **Claude Design** (or a Design artifact): direction mocks and a design-system page the renderer tokens are copied from.
- **Repo skills:** `svg-style-guide` (tokens and text rules), `dataviz` (chart style), `dep-vetting` (fonts, icons, rough strokes), `test-protocol`, `pre-review-checklist`.
- **Subagents:**
  - `explorer` for "where is X";
  - `reviewer` for an independent pass per build milestone;
  - fresh-context reviewers for the panel, so judges did not build the thing.
- **Measurement:** `npm run showcase` (free), `npm run usage:report`, `npm run trace`, `npm run tools:cost`, `npm run evals` and trials (owner), `work/review/` for every picture.
- **Artifacts:** the final scorecard and the moodboard as published pages (private until the owner shares them).

## 6. Deliverables (all under `docs/reviews/` unless noted)

`claims-ledger.md`, `jobs-and-users.md`, `independent-workflow-review.md` (Stages 2 and 3), `notation-fidelity.md`, `authored-diagrams.md`, `analyzer-truth.md`, `market-comparison.md`, `agent-cost.md`, `scale.md`, `trust.md`, `usability.md`, `visual-quality.md`, `positioning.md`, `engineering-health.md`, `product-verdict.md` (scorecard plus top 10 changes). Plans: `docs/plans/visual-system.md`, `docs/plans/authored-diagrams.md` and one plan per P6 milestone. Knowledge: `docs/knowledge/anatomy/` (the anatomy cards and audience profiles that ship inside the MCP). Design: `docs/design/moodboard.md` and the mocks.

## 7. Budget summary

| phase            | in-session tokens (output plus helper reports) | owner-run                                        |
| ---------------- | ---------------------------------------------- | ------------------------------------------------ |
| P1               | about 410k (W3 is 270k, W13a 50k)              | none                                             |
| P2               | about 560k (W13b and 13h 160k)                 | evals x3, trial batches, reference tools install |
| P3               | about 220k                                     | bake-off trials (about 80 runs at `--budget 1`)  |
| P4               | about 460k (W13c to 13e 130k)                  | browser sign-ins, 5 to 10 raters                 |
| P5               | about 120k                                     | coverage and mutation runs                       |
| **Total review** | **about 1.75M**                                |                                                  |

Estimates come from Stage 1's measured cost (about 197k for 4 categories). Stop and report at 1.4x per workstream. P6 builds are budgeted in their own plans.

## 8. Rules that do not change during the review

- The product stays offline; the network is used only by the review (research, cloning, rival tools), never by the server or its tests.
- No new product dependency without `dep-vetting` and the owner's OK; reference tools for W4 live outside the repo.
- No edits to `src/`, tests, goldens or the lockfile during the review phases (P1 to P5); findings become plans.
- Moodboard material stays as links and notes; no third-party assets in the product.
- Every score cites its evidence file; every picture judged was opened and looked at.

## 9. Owner decisions needed before starting

1. Approve the order (P1 first) and the total budget, or pick a subset (minimum useful set: W1, W3, W5 matrix, W10a to 10c, W13a and 13b with a first comprehension run, final verdict, about 900k).
2. Approve installing reference tools (madge, dependency-cruiser, pydeps, pyan3, code2flow, pyreverse, D2) in a scratch environment for W4 and W5.
3. Approve installing the excalidraw-plugin and the Kroki Diagrams plugin in a separate profile for the bake-off (the Kroki one sends diagram text to kroki.io; use only public sample content).
4. Sign in to Pinterest and Behance in the browser pane for the moodboard, or skip them (Dribbble and product sites work without a sign-in).
5. Name 5 to 10 human raters for the blind panel, and whether a Claude Design workspace is available for the mocks.
6. Whether P4 (design research and mocks) may run in parallel with P2 in its own session.
7. Pillar 2 scope: confirm the audience list (exec, business, engineer, newcomer, ops, external, learner) and the first wave of authored kinds in W13b; say which of your real use cases (for example the Spring, Camunda and Solace systems at work) should be among the authored scenarios.

**Owner answers (2026-11-08, before Phase 1):** 1: full Phase 1 approved (about 410k); later phases are approved one at a time. 7: all seven audiences kept; the 13 first-wave kinds as listed; the owner's work systems appear only as generic stand-ins (Spring-style services, a Camunda-style BPMN approval, a Solace-style event mesh) with no company names or details. Decisions 2 to 6 do not block Phase 1 and stay open (defaults: no reference tools or rival plugins installed in Phase 1, no sign-ins, P4 proposed at Phase 2).

**Owner answers (2026-11-09, Phase 2):** go ahead without waiting. 2: install every reference and testing tool W4 to W7 need, outside the repo (`~/review-tools/`), and clone the extra corpus repositories at pinned commits into `~/trial-repos/review/`; document what was installed and how (`docs/reviews/review-tools.md`). Budget: the plan's Phase 2 estimate (about 560k) applies. Questions come as short notes while the work continues, not as stops.

**Owner answers (2026-11-09, Phase 3):** go. 3: rivals in the bake-off must run **completely locally**, each at its best output (no Kroki.io, no hosted generator; tools that send code or diagram text off the machine are described in the matrix from their docs only, not run). Installs go to `~/review-tools/`, documented in `docs/reviews/review-tools.md`. 4: the owner signs in to Pinterest and Behance when asked; research without sign-in first. 5: raters explained again, answer pending (needed in Phase 4, not Phase 3). Change to the plan: the bake-off pictures are made in session by helper agents (as in the Phase 2 comprehension run) instead of owner-run trials, judged on the same 95 questions; Phase 3 estimate 280k instead of 220k for that reason.

**Owner direction after Phase 3 (2026-11-09):** the rival pictures are much better; make ours do everything they can do. Favourite look: Excalidraw's, but without the casual hand-drawn style. Documented and parked in `docs/plans/match-the-rivals.md` (gap list, a proposed `board` style, order of work, the bake-off re-run as the acceptance test); it feeds the Phase 4 mocks and the Phase 6 plans.
