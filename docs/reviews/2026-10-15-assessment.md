# diagram-mcp: multidisciplinary assessment

Review date: 15 October 2026. Audience: the project owner and prospective engineering/pilot stakeholders.

## Decision

**This is a substantial, useful local developer tool whose engineering foundation is ahead of its product validation and release operations. Continue developing it, focus it on code-derived diagrams, and prepare a small supported pilot. Do not yet describe it as a broadly production-ready, cross-platform, universally cheaper diagramming platform.**

The code contains much more than a demo: real parsing, graph algorithms, multiple renderers, filesystem controls, worker isolation, reproducible artifacts, hostile-input tests and a trial harness. The weak point is the complete user outcome: getting a correct, readable diagram without guidance, retries or misleading completeness. A graph can be technically correct yet useless at screen size. A perfect structural score can even accompany no image.

The assessment used three separate agents covering engineering/security/architecture, AI tool design/evaluation, and business/product/delivery. The coordinating reviewer checked source, representative images, current official sources and local verification. These are independent review perspectives, not certifications by external professional auditors. All three agents saved their reports before their sessions reached a usage limit; the coordinator completed the synthesis.

### Readiness scorecard

These are qualitative judgments against a supported developer-product standard, not statistical scores.

| Dimension                      | Assessment                            | What drives it                                                                                                                              |
| ------------------------------ | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Core capability                | Strong                                | Eighteen working tool interfaces, useful extraction/render/query/transform pipeline, substantial catalog                                    |
| Architecture                   | Good foundation                       | Validated Graph IR, separation of extraction and rendering, explicit uncertainty; duplicated worker lifecycle implementations have diverged |
| Small-diagram usefulness       | Good, within scope                    | Real artifacts and sensible previews; latest stored small-task runs generally succeed                                                       |
| Large/dense diagram usefulness | Weak to mixed                         | Readability deteriorates well before the engines' hard node limits; active improvements remain uncommitted                                  |
| Correctness confidence         | Mixed                                 | Extensive tests and deterministic contracts; static analysis limits, incomplete truth data, and unfinished integration checks               |
| Security posture               | Thoughtful for a local tool           | Allowlisted reads, constrained writes, offline guard and hostile-input tests; availability gaps and platform evidence remain                |
| Agent ergonomics               | Good design, fixable friction         | Clear verbs, file handles, structured errors; silent catalog-argument mismatch, large discovery responses                                   |
| Performance                    | Workload-dependent; evidence limited  | Useful historical workstation numbers; no sustained mixed-load or platform capacity evidence                                                |
| Maintainability                | Mixed                                 | Strict types and many fixtures; milestone names, large modules, duplication, stale docs and private SDK hooks                               |
| Distribution/support           | Early                                 | Local install only; inconsistent versions, no project license choice or CI/release channel                                                  |
| Business validation            | Unproven                              | Small single-model trials, no retained human ratings, no adoption or measured time-saving evidence                                          |
| Overall shipping decision      | Maintainer use now; pilot after gates | Broad release and company deployment need additional evidence and operational work                                                          |

## What the product actually offers

The most useful mental model is a local diagram pipeline attached to an agent. The model interprets intent and chooses scope; the server performs bounded parsing, graph manipulation and rendering; the user receives a picture and inspectable source. The server itself does not contain a language model or make paid model calls.

```mermaid
flowchart LR
    U[User asks for a diagram] --> A[Agent chooses tool and scope]
    A --> S[Validated inputs and filesystem policy]
    S --> X[Code or config extraction]
    S --> D[User-authored diagram specification]
    X --> G[Saved Graph IR]
    G --> Q[Query, filter, focus or collapse]
    Q --> R[Layout and rendering]
    D --> R
    R --> O[SVG / PNG / source / summary]
    O --> V[Agent and user verify usefulness]
```

| Capability                          | Useful outcome                                                  | Important expectation                                                                                                  |
| ----------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Filesystem/import analysis          | Onboarding, dependency exploration, cycles, module maps         | Scope to a subsystem; unresolved dependencies and excluded files matter                                                |
| Calls/types                         | Focused call relationships and class/interface inheritance      | JS/TS, Python and Java; static/name-based, without complete type inference or runtime dispatch                         |
| SQL/OpenAPI/BPMN/infrastructure/Git | Diagrams grounded in local specifications and history           | Reads supported local formats; does not discover a live cloud estate or database                                       |
| Graph query/transform               | Reachability, paths, cycles, fan-in/out, filtering and collapse | Often more valuable than drawing the entire repository                                                                 |
| Custom charts/business diagrams     | Repeatable PNG/SVG artifacts from supplied values/specs         | Specialized supported schemas; not a full BI/dashboard application                                                     |
| Data structures/algorithm traces    | Teaching and explanation artifacts                              | Dedicated supported structures/algorithms, not arbitrary program execution tracing                                     |
| Mermaid export                      | Text for another documentation/rendering ecosystem              | Structural checker validates a pinned subset; not every exported representation is rendered by Mermaid in this product |
| Daily output and usage records      | Reuse, inspection and troubleshooting                           | Local records; not enterprise telemetry, retention management or an audit service                                      |

The catalog currently reports **94 supported rows out of 108**, while the showcase exercises **68 examples/kinds**. These counts represent different things. Some rows are analysis/exploration/export capabilities, not 94 independent visual rendering engines. The public promise should lead with demonstrated jobs, not the largest count.

### Why someone should use it

Use it when you repeatedly need an agent to derive a picture from an actual repository, inspect that graph, narrow it, and save reproducible artifacts. It removes repeated glue work: writing extraction scripts, selecting layout libraries, rasterizing output, handling paths and retaining source. The strongest users are engineers explaining dependencies, onboarding to a subsystem, reviewing inheritance/schema relationships, and producing repeatable technical illustrations.

For a tiny conceptual diagram already rendered by the host, plain Mermaid may be faster and sufficient. For rich UML notation, maintained C4 models, manual visual editing, authoritative runtime call graphs or CI dependency-policy enforcement, a specialist alternative may fit better. The table of alternatives below distinguishes those jobs.

## Strengths worth preserving

1. **A validated intermediate representation.** Extraction, graph algorithms and rendering can improve independently. Saved IR enables follow-up operations without asking the model to reconstruct large graphs.
2. **Honest uncertainty.** Unresolved relationships and truncation are surfaced instead of silently inventing certainty. The final user explanation must preserve these flags.
3. **Practical safeguards.** The sandbox checks traversal, symlinks, descriptors, allowed roots, file sizes and output destinations. Parsing does not execute repository source. The launcher installs its network guard before runtime dependencies.
4. **Reproducible artifacts.** SVG/PNG and source files are useful deliverables, with deterministic behavior under fixed input/runtime/fonts and explicit truncation exceptions.
5. **Serious testing effort.** Real stdio tests, golden images, algorithm properties, hostile fixtures, canary checks and network tests are stronger than a happy-path demo. The historically recorded 3,169 passing tests are meaningful investment, though not current release certification.
6. **Agent-conscious defaults.** Compact summaries, bounded previews, file references, useful error hints, explicit invocation and a one-call analyze-and-render option reduce orchestration work.

Evidence and implementation references are detailed in the [engineering appendix](2026-10-15-engineering.md) and [agent-experience appendix](2026-10-15-agent-experience.md).

## What needs improvement

### Highest-value findings

Priorities below are release/action priorities. They do not imply an exploitable vulnerability or a formal severity score.

| Priority                                | Finding and evidence                                                                                                                 | Practical impact                                                                                              | Recommended action                                                                                              |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Before supported beta                   | Parser cancellation leaves stale queue waiters; a live waiter was granted only after its 350 ms deadline                             | A cancellation burst can delay later analyses despite free workers                                            | Reuse one admission policy; remove waiters on every exit; check deadline/abort before granting; regression test |
| Before load/capacity claims             | Two render/analysis workers and four parser workers are separate limits; parser waiters and Git children do not share the same bound | The advertised global two-worker guarantee is inaccurate; concurrent requests can multiply resources          | Bound all heavy paths, propagate cancellation and await worker termination                                      |
| Before release of current layout change | Renderer bytes change while `RENDER_VERSION` remains 1                                                                               | Identical supplied IR/options can reuse an old artifact basename with changed content                         | Bump the render fingerprint and validate naming/output contracts                                                |
| Before supported beta                   | Catalog accepts the plausible wrong `kind` field, discards it and returns the full list                                              | An agent gets a large successful response that fails to answer its question; failed-call statistics miss this | Accept a documented alias or reject unknown arguments with a correction                                         |
| Before user-quality claims              | Correct graph/source scores can pass without an image; Petclinic's 1.0 run used manually authored graph input                        | Accuracy figures can be attributed to the wrong component; image delivery is not guaranteed by score          | Require requested artifacts, separate analyzer/authored workflows, version truth and cohorts                    |
| Current product priority                | Wide/grouped/dense diagrams are hard to read                                                                                         | A successful render may not help the user understand anything                                                 | Complete layout work, compare pictures, test focus/collapse and measure human comprehension                     |
| Before broad platform claims            | Native Windows Git discovery assumes a file named `git`; Unix paths/test utilities remain                                            | A Node/WASM architecture does not establish Windows usability                                                 | Native Windows packaged-runtime tests and fixes; separately qualify WSL                                         |
| Before broad release                    | Missing CI/release channel, inconsistent versions, no project license selected                                                       | New users cannot reliably install/update/rollback a supported release                                         | Versioned bundle, CI, support owner, installation/rollback guide and licensing decision                         |

The parser bug was reproduced by the engineering reviewer without parsing any files: hold four slots, abort four queued requests, enqueue a live request, release the holder. The live request remained asleep and was granted at about 353 ms for a 350 ms deadline. An already-aborted, already-expired request also acquired a free slot. This is a concrete lifecycle defect rather than a speculative load concern. See [reproduction](2026-10-15-engineering.md#reproduction-appendix).

Directory enumeration and Git object-store inspection also run synchronously before some deadlines/caps can take effect. A huge directory or slow filesystem can block the protocol thread. This is source-verified risk; this review did not reproduce a worst-case filesystem stall. Do not promise that a configured 30-second budget bounds every filesystem syscall.

### Visual quality: observed, not inferred from test counts

The coordinator opened four retained showcase images:

- The sequence diagram was readable, with clear lanes, wrapped labels and notes.
- Petclinic's 25-class image was **2400 × 390**, spreading small labels across a very wide canvas. It is difficult to read when fitted to a screen.
- The project's own render-import graph was **1896 × 1531**, with long overlapping edge runs and visually congested hubs.
- The Axios core import image was **2400 × 425**: fewer relationships than the own-imports example, but still highly elongated.

These are dated 14 October outputs, not a blind usability study or final output from the unfinished layout patch. They substantiate the need for the current readability work. The practical question is how quickly a person can answer a question from the diagram, not how many nodes the renderer accepts.

Open the retained [showcase](../../work/showcase/out/index.html) for examples. Human-visible labels, provenance/legend, meaningful omission reporting and focused views should be first-class acceptance criteria.

## Agent tool design and context overhead

The interface is coherent: verb/noun tool names, Graph IR file handles, transformations, validation and structured errors. Keep those strengths. Eighteen tools is not automatically too many; tool selection, parameter fit and total time to the right artifact matter more than a universal count target.

The measured full tool-definition surface is approximately **37,523 characters / 9,382 tokens using characters ÷ 4**, with 18 tools and 173 top-level parameters. This is an estimate, not tokenizer output. It excludes the host wrapper, skill text, results, images and subsequent turns. The plugin skill itself is about 5.7 KB when loaded.

Do not treat 9.4k as an unavoidable per-turn tax. Eager and deferred discovery, host version, caching and representation differ. Current Claude Code documentation describes deferred tool loading by default; historical controls in this repository recorded only 417 additional first-turn tokens on seven runs. Neither number substitutes for measuring a user's actual host. [Claude Code tool search](https://code.claude.com/docs/en/mcp#configure-tool-search).

Response design can cost more than idle installation. An unfiltered catalog returned **19,562 text characters, roughly 4,891 tokens**. `type: bst` returned about 1,281; `type: sequence` about 576. The wrong `kind: bst` argument silently returned the full catalog. Compact listings, exact examples and corrective validation are higher-confidence improvements than a disruptive tool merger.

Inline graphs are capped by node/edge count, which does not cap serialized text: long labels, attributes and member lists can still expand the response. Prefer file handles for pipelines, add response-byte/token budgets, and measure preview costs separately. The preview limit of 150 KB is a transport bound, not an image-token count. Keep optional one-step analyze-and-render until a fair experiment shows the extra round trip from separating it is worth the schema savings.

For cross-host integration, add concise MCP server instructions covering scope, artifact checks and the analyze → reduce → render workflow. Official OpenAI documentation explicitly supports local stdio servers, command/environment configuration, tool allowlists and per-tool output limits; this makes Codex integration plausible, not already tested. The current Claude skill and slash commands are separate product integration work. [Official MCP configuration guidance](https://learn.chatgpt.com/docs/extend/mcp?surface=cli).

### What the trials prove—and what they do not

| Cohort                                    | Observation                                                                             | Defensible conclusion                                                                             |
| ----------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| All current-format historical comparisons | 140 valid runs; 200 failed runs excluded, mostly quota/limit failures                   | Useful retained experiment history; not an aggregate server reliability percentage                |
| Eight paired diagram tasks                | One structurally better, seven equal, none worse under the report's rule                | Limited evidence of structural benefit; too small and confounded for broad superiority            |
| All plugin runs since 13 October          | 15 valid runs, 13 tasks, 22 calls, two INVALID_INPUT calls, no recorded INTERNAL errors | Small recent cohort with both initial failures and improved reruns                                |
| Latest run per task in that period        | 13 tasks, 17 calls, no failed calls, 12 tasks with image artifacts                      | Promising latest-state usability; selecting the latest run is not an unbiased repeated experiment |
| Latest-run end-to-end duration            | Median 12.717 seconds; range 9.415–26.896 seconds                                       | Small scoped tasks can complete in tens of seconds on the recorded model/host; not a p95 SLA      |

Baseline and plugin often delivered different things: Mermaid/source versus rendered image files. Compare equivalent deliverables before claiming time or cost savings. The retained data has costs in both directions. No retained blinded readability ratings were found. Tool-selection results found under `work/evals/results` were invalid harness/environment rows, not a valid measured selection pass rate. The current prompt set contains 48 prompts despite documentation referring to 40.

Flask truth currently omits conditionally nested classes; fix the reference before labelling those extra relations false positives. Petclinic's perfect JPA task used Grep plus a hand-authored render, so it does not independently prove the type analyzer's precision/recall. Preserve these distinctions in any product pitch.

## Performance, load and user timing

### Historical evidence

The existing baseline file records these medians on an Apple M1, eight cores:

| Operation                               | Recorded baseline | What it does not establish                                                   |
| --------------------------------------- | ----------------: | ---------------------------------------------------------------------------- |
| Cold start through first catalog call   |            175 ms | Other machines, host initialization or model reasoning                       |
| Graphviz 500-node synthetic render      |            510 ms | Dense cyclic/grouped graphs or human readability                             |
| Imports across 5,000 generated files    |            592 ms | Large real-world files, pathological resolution or mixed concurrency         |
| Generated 50,000-file tree with ignores |            473 ms | Full drawing of 50,000 nodes; only about 39k files are visited after ignores |
| Sampled peak server RSS                 |            248 MB | Worst-case memory, separate Git children or a process-level hard cap         |

Source: [recorded baseline](../evidence/perf-baseline.json) and [benchmark implementation](../../scripts/perf.mjs). The benchmark uses a 120-second timeout override, unlike the default 30-second request limit. These are historical observations, not fresh certification of this working tree. The existing RSS sampler returns zero when `ps` fails, so unavailable memory telemetry must not be interpreted as low memory.

### Current verification

The isolated snapshot was copied from commit `983773851abde54c1afa095ceb0cc393ce095ade` plus the observed uncommitted wide-graph changes. It uses the installed Node 24.19.0 dependencies via a symlink, so it is a source snapshot, **not** an independent clean install. Main-workspace production files were not changed by this review.

Fresh test and benchmark outcomes are recorded in the [verification report](2026-10-15-verification.md). The [measurement script](2026-10-15-measure.mjs) uses actual stdio calls, fixed synthetic fixtures and 50 ms whole-server RSS sampling. The renderer cases include PNG and preview costs; import analysis is measured separately from rendering. Burst tests check rejection and recovery, not sustained multi-user capacity.

Fresh results: **56 focused tests passed**; the type-analyzer stdio integration still fails against its old IR golden after grouping changed. Typechecking, linting, compilation, schema and source-format checks passed. The full suite was interrupted after about 14 minutes while another test run was active; nested OS sandboxing was also unavailable, so this is not a green full release gate.

On the busy M1/8 GiB workstation, three-sample medians were **2.03 s cold start**, **3.48 s for a sparse 500-node SVG+PNG+preview**, **3.96 s for a grouped 100-node ELK render**, and **3.89 s to analyze 5,000 small TypeScript files without rendering**. The largest sampled server RSS among these cases was 263 MiB. These are contention-exposed observations with different fixtures/options from the old baseline, not proof of a regression or an idle-machine promise. The 500-node tree's PNG was only **2400 × 57**, illustrating that rendering speed and a useful picture are separate outcomes.

In the eight-render burst, six completed and two were rejected with the expected queue-limit error; a subsequent recovery render succeeded. This validates that bounded render path on this fixture. It does not establish the parser/Git admission behavior or multi-user service capacity. [Raw results and methodology](2026-10-15-verification.md#fresh-local-benchmark).

### Capacity and expected behavior

- **Interactive local use:** one developer, usually one analysis/render at a time, is the supported architectural fit. Fast engine calls can still produce a 10–30-second agent workflow because model inference, discovery, retries and artifact checking dominate.
- **Render bursts:** the shared render/analysis admission mechanism has two active slots and four waiting slots. Excess requests should fail quickly with a structured limit error. This is backpressure, not a crash, and the caller needs bounded retry behavior.
- **Mixed workloads:** parsing separately allows four workers, and Git launches subprocesses outside those two pools. The number of available slots does not establish a global memory ceiling. Do not multiply a single-request speed into a capacity promise.
- **Graph size:** current render caps are Graphviz 1,000 nodes/2,000 edges and ELK 200/500, with configured limits and timeouts also applying. Dense/grouped topology can be expensive below those limits. Readability can fail at 25–50 nodes.
- **Memory:** worker heap limits affect V8, not every buffer/WASM/native allocation; a global out-of-memory failure remains possible. Server RSS includes its worker threads, but separate Git children need process-tree accounting. [Node worker limits](https://nodejs.org/docs/latest-v24.x/api/worker_threads.html), [RSS semantics](https://nodejs.org/docs/latest-v24.x/api/process.html#processmemoryusage).
- **Multiple agents/hosts:** each server instance brings its own pools and memory use. Use separate output directories. The current artifact publication contract does not qualify shared multi-instance writes.
- **Service deployment:** a shared service needs authentication, tenancy, quotas, fair scheduling, process/container memory limits, artifact authorization, retention and observability. That is a separate architecture decision; local stdio support does not supply these features.

Before publishing capacity figures, run sustained representative workloads with enough samples for tail latency, cancellation/retry storms, mixed parse/render/Git traffic, long-lived memory growth, slow/wide directories and multiple server instances. Measure p50/p95/p99, CPU, process-tree peak RSS, queue wait, rejection rate, artifact correctness and recovery. A three-run median is useful for a smoke benchmark, not an SLO.

## Platforms and distribution

| Target                              | Current judgment                                      | What remains                                                                                      |
| ----------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| macOS arm64 + Node 24 + Claude Code | Best-supported local target                           | Finish candidate and package/install regression checks                                            |
| macOS Intel                         | Plausible, unverified                                 | Actual packaged-runtime and visual/performance run                                                |
| Linux x64/arm64                     | Plausible, not qualified                              | CI, OS network-denial evidence, file/path/font/Git tests                                          |
| Native Windows                      | Not ready to claim                                    | Git executable discovery, Unix path/utilities, permission/symlink behavior and packaging tests    |
| WSL                                 | Promising Linux-style target, untested here           | Mounted-drive paths and runtime verification; does not prove native Windows                       |
| Codex and other local MCP hosts     | Protocol-compatible direction, integration unverified | Discovery, instructions, roots, previews/paths, cancellation, approval behavior and restart tests |
| Browser/cloud-only host             | Local launcher alone is insufficient                  | A supported local executor/bridge or separate remote service design                               |

Node/WASM is a good portability choice, but the actual product includes launch scripts, Git, filesystem behavior, font paths and host presentation. Those all need qualification. Official host documentation was checked for transport feasibility, not used as a substitute for running this plugin on that host.

The packed runtime measured approximately **71 MB** in this checkout. Package version is `0.0.0`/private while the plugin/server advertise `0.1.0`. The plugin declares `UNLICENSED`; no root project license or checked-in CI was found. The dependency SBOM and license inventory are good groundwork, but public open-source distribution needs an explicit project-license decision and appropriate notices. This review did not perform a vulnerability-advisory scan or a legal-compliance determination.

“Offline” should mean the diagram server makes no external network calls at runtime. Names, paths, statistics and images still enter the host agent's context; a remote model remains remote. Installation/update networking is a separate concern. This distinction belongs in onboarding.

## Open-source alternatives and positioning

These are capability comparisons checked against official sources on 15 October 2026, not fresh head-to-head speed benchmarks. Full runtime/license notes appear in the [product appendix](2026-10-15-product-market.md).

| User need                                         | Alternative                                                          | When it is the better starting point                    | Where this project adds value                                                                       |
| ------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Ordinary documentation flow/sequence diagrams     | [Mermaid / Mermaid CLI](https://github.com/mermaid-js/mermaid-cli)   | Familiar text notation, Markdown ecosystem, SVG/PNG/PDF | Integrated extraction and graph manipulation from local code                                        |
| Rich UML notation                                 | [PlantUML](https://plantuml.com/starting)                            | Established class/activity/state notation and tooling   | Agent-managed code/config extraction and uniform artifact workflow                                  |
| Authored architecture diagrams and layout control | [D2](https://github.com/d2lang/d2)                                   | Dedicated diagram language, themes/layouts and exports  | Repository analysis plus query/filter/collapse pipeline                                             |
| Maintained C4 models and multiple views           | [Structurizr local](https://docs.structurizr.com/local)              | Architecture model/view workflow and layout editing     | Exploratory code-derived facts; potentially complementary                                           |
| Programmable graph layout                         | [Graphviz](https://graphviz.org/download/)                           | Direct DOT control, established engines                 | Graphviz is already a component here; extraction, safeguards and agent workflow are the added layer |
| JS/TS dependency rules and CI enforcement         | [dependency-cruiser](https://github.com/sverweij/dependency-cruiser) | Dependency-policy validation and violation reporting    | Broader interactive diagram/catalog coverage                                                        |
| Lightweight JS/TS dependency/cycle exploration    | [Madge](https://github.com/pahen/madge)                              | A narrow, established dependency tool                   | Multiple languages/formats and integrated agent artifacts                                           |
| Cloud architecture with service icons             | [Diagrams](https://github.com/mingrammer/diagrams)                   | Python-authored architecture illustrations              | Static parsing rather than requiring execution of authored Python                                   |

Two current facts matter: **D2's TALA is now open source and bundled**, and **Structurizr has an official MCP server**. MCP connectivity and browser-free rendering alone are weak differentiators. Structurizr Lite is archived; evaluate its current local successor instead. [TALA announcement](https://d2lang.com/blog/tala-is-open-source/), [Structurizr MCP](https://docs.structurizr.com/ai/mcp), [Lite archive](https://github.com/structurizr/lite).

The strongest positioning is: **“An agent-friendly local workbench for extracting, inspecting and rendering scoped software diagrams, with reproducible artifacts and explicit uncertainty.”** Do not position it as a replacement for every diagram editor or a complete source-of-truth architecture system.

## Prioritized delivery plan and estimates

Estimates below are planning ranges for an engineer familiar with the code, with independent review and the necessary machines/accounts available. They are person-days, not guarantees of calendar completion. Workstreams overlap; do not sum every appendix's estimates. The estimates do not depend on how fast an AI agent can type code.

| Phase                             | Deliverables                                                                                                            |                        Effort range | Exit condition                                                                                         |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------: | ------------------------------------------------------------------------------------------------------ |
| 1. Stabilize local candidate      | Finish layout A–C, parser lifecycle fix, catalog correction, artifact versioning, full gate and visual checks           |                           5–10 days | Correct scoped outputs, cancellation recovery, no unexplained failures, readable before/after examples |
| 2. Make a supported pilot package | Consistent versions, license/distribution decision, macOS/Linux CI, fresh-path install, troubleshooting/update/rollback |          5–10 days, partly parallel | A new user installs a versioned artifact and completes three primary workflows                         |
| 3. Establish product evidence     | Repair/version truth, artifact completion checks, paired baselines, human ratings, pilot support                        | 3–6 days plus 3–4 weeks observation | Measured first-use success, repeat use, correctness/readability and latency                            |
| 4. Expand platforms/hosts         | Native Windows qualification and an additional local MCP host                                                           |                           5–15 days | Recorded packaged-runtime/host matrix with supported scope                                             |
| 5. Broader company rollout        | Review, provenance, ownership, support process, managed configuration and acceptance                                    |     5–15 days plus review lead time | Pilot success and operations/security owners approve the actual release                                |

Plan roughly **2–4 weeks to prepare a narrow internal pilot**, then **3–4 weeks to observe use**. Broad multi-platform distribution is more reasonably **6–12+ weeks elapsed**, with uncertainty and parallelism. A public preview limited to the tested platform can be smaller; a production shared service needs a separate estimate after architecture requirements are chosen.

Do not put a large naming-only refactor ahead of user-visible correctness and measurable reliability. Consolidating duplicate worker lifecycle logic is higher priority than renaming every milestone file. Defer more diagram kinds and tool-surface mergers until the core workflows have evidence.

### Pilot acceptance and fair comparison

These are proposed targets, not achieved results:

- Five to ten developers, three primary jobs, representative repositories in the pilot's actual languages.
- At least 95% requested-image delivery and 95% valid first diagram calls; zero INTERNAL/boundary incidents in the observed sample. Report denominators and uncertainty.
- Human readability median at least 4/5, plus correctness and time-to-answer checks. Report long-label, dense, grouped and disconnected cases separately.
- At least 80% of users install and produce a first useful diagram without author help; at least 60% choose to use it again in the last pilot week.
- Record end-to-end p50/p95 and establish a scoped-task latency target with the actual model/host; a tentative p95 under 60 seconds needs validation.
- Freeze code/skill/task/truth/client/model identities. An initial paired comparison of eight tasks × two conditions × five repetitions gives 80 runs; both conditions must deliver the same requested artifact.
- Report all failures by cause, including quota/environment failures. Distinguish extracted graphs from hand-authored graphs and source correctness from visual correctness.

Business value is `accepted useful artifacts × verified minutes saved − setup/support/maintenance minutes`. Measure verification and editing time as well as generation. Current evidence cannot establish a financial ROI or universal token saving.

## Review artifacts and limitations

- [Workflow and evidence rules](2026-10-15-review-workflow.md)
- [Engineering, architecture and security findings with reproductions](2026-10-15-engineering.md)
- [Agent design, context measurements and trial audit](2026-10-15-agent-experience.md)
- [Product, platform, alternatives and delivery analysis](2026-10-15-product-market.md)
- [Fresh verification and benchmark results](2026-10-15-verification.md)
- [Reproducible local measurement harness](2026-10-15-measure.mjs)

No implementation fixes, package installation, paid model trials, external publication or release changes were performed. Cross-platform execution, sustained capacity, coverage/mutation scores, human pilot results, vulnerability scanning and independent security certification remain outside the evidence gathered here. Source-verified risks and planning estimates are labelled separately from measured observations.
