# Project review — 7 November 2026

## Verdict

**A functioning local diagram engine with substantial defensive engineering, but with unresolved security defects and incomplete release evidence.** It is suitable for continued controlled development and dogfooding. I would not approve broad sensitive-repository or company rollout on the evidence available today.

The largest immediate problems are filesystem boundary enforcement, URL-secret redaction, cancellation handling, and trustworthy verification. Cosmetic renaming and adding more diagram types come after those. A wholesale rewrite is not justified by this audit.

The project was evaluated as untrusted software regardless of claimed authorship. AI authorship cannot be established from code style. The signs of incremental agent-led construction are visible—milestone-based filenames, duplicated adapters, stale generated outputs, overlapping process documents—but these are maintainability observations, not proof that the implementation is fake or unused.

## Scope and evidence

Baseline commit: `e60b48078c661888deaa09f390a774d3a70fba45`. Working directory: this checkout. Initial preexisting changes: `docs/site/_reports/facts-round2.json` and untracked `docs/site/_work/`. Another session edited documentation and a docs isolation configuration during this review; those changes were preserved. Results describe the observed working tree, not an immutable clean-clone certification.

We enumerated all **927 tracked files**, traced static/type-only/dynamic runtime paths, inspected selected high-risk implementations, exercised the real stdio MCP server, ran isolated adversarial probes, and examined existing test/build checks. This is a risk-based review with exhaustive file classification, not a claim that every branch or every line was manually audited.

Artifacts:

- [Per-file CSV](inventory/inventory.csv), [per-file JSON](inventory/inventory.json), [reachability evidence](inventory/evidence.json), [dependency graph edges](inventory/edges.json).
- [Inventory and cleanup review](inventory/REPORT.md).
- [Verification results and limitations](verification/REPORT.md), with raw command logs in that directory.
- [Security review](security/REPORT.md), with executable reproductions.
- [Independent MCP inputs/results](smoke-results.json), [live tool schemas](tools.json), [smoke script](smoke.mjs).
- [Prioritized implementation workflow](WORKFLOW.md).
- [Diagram-generation process, ratings and cost review](diagram-workflow/REVIEW.md), added as a separate read-only evaluation with historical usage evidence.

No application fixes, source deletions, dependency installs, or commits were made by the audit. Tests rebuilt ignored build/package output; initial package hashes were captured first. Audit scripts created disposable fixtures and outputs under this audit directory or the OS temporary directory.

## Evaluation framework

These are evidence-based dispositions, not invented numerical quality scores.

| Area                       | What matters                                                                    | Assessment                                                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Functional correctness     | Real public tool calls, semantic results, invalid input handling                | Basic independently exercised paths work; breadth is greater than independently proven semantic depth                                |
| Analyzer accuracy          | Ground truth, precision/recall, unresolved and truncation reporting             | Bounded static analysis; honest unresolved reporting, but no basis for treating diagrams as complete architectural truth             |
| Rendering quality          | Correct data, readable labels/layouts, export fidelity                          | Two fresh representative PNGs inspected and readable; broad visual quality still needs an independent diverse corpus                 |
| Security/privacy           | Confinement, credential handling, hostile formats, subprocess policy            | **Fix before wider rollout:** confirmed output-boundary and URL-redaction failures                                                   |
| Determinism                | Byte stability for same inputs and environment                                  | One independent repeated graph render had identical SVG/PNG/DOT hashes; existing goldens broaden coverage, not universal proof       |
| Resource limits            | Deadlines, cancellation, queue fairness, memory/concurrency                     | Strong intent and worker isolation; cancellation queue defect reproduced; current timings are not a clean performance benchmark      |
| API/agent usability        | Discoverability, schema size, actionable errors, consistent results             | 18 real tools and useful guides/errors; broad surface, mixed capability meanings, misleading engine metadata                         |
| Test credibility           | Independent assertions, mutation/coverage, real integrations, false-green gates | Extensive fixtures/properties/black-box tests; important measurement and gate gaps remain                                            |
| Dependencies/build/release | Pins, lock consistency, clean builds, reproducible packages, CI                 | Exact dependencies and consistent installed tree; stale emitted files ship, no current clean-clone/advisory certification            |
| File/code usage            | Runtime, compile-time, assets, tests, manuals, obsolete output                  | No orphan source file or unused production dependency established; symbol/API cleanup and generated-output cleanup remain            |
| Maintainability            | Cohesion, clear names, duplication, types, change isolation                     | Strict TypeScript baseline is good; large parser modules, milestone names, duplicated lifecycle logic and type escapes increase risk |
| Product readiness          | Installation, support limits, real user success, honest claims                  | Useful developer tool; agent reliability and organizational rollout criteria are not yet demonstrated                                |

## Priority findings

Priority describes repair order. These P2 findings are concrete defects to resolve in the next hardening/release cycle; their conditional impact does not establish a critical or remotely exploitable vulnerability. Repair the boundary/privacy findings first. This is not a CVSS score.

### F1 — P2: output confinement can be defeated by replacing an ancestor directory

`src/sandbox.ts:147-164` checks the output directory itself for being a symlink, but does not bind its ancestors to the originally authorized directory. `src/sandbox.ts:491` compares two freshly resolved paths, which can both point outside after an ancestor changes.

Reproduction: load a valid implicit config with `outDir: "build/out"`; rename `build`; replace it with a symlink to a sibling outside directory. `writeOutFile` then writes outside the configured location. An outside JSON value can also be exposed through `loadGraph` validation errors. The coordinator independently reran the probe successfully.

**Precondition:** a local actor/process can modify that ancestor after configuration is loaded. This is not an ordinary MCP-only remote escape and does not grant new OS permissions. It violates the advertised in-process confinement boundary within the permissions the server already has. Separate check/open races need explicit threat-model treatment too. See security report for the distinction between normal API reproduction and an injected interleaving demonstration.

Repair: bind authorization to trusted canonical locations/directory identity; audit read, write, append, publication and rollback paths together. Ancestor changes must fail closed. If complete race resistance requires an OS sandbox or platform-specific directory-descriptor operations, document that limitation and enforce the supported deployment boundary.

### F2 — P2: URL query credentials enter generated graph artifacts

`src/m7a/text.ts:59-61` removes URL userinfo but leaves query strings intact. OpenAPI unresolved references use that result in IDs and labels (`src/openapi/index.ts:169-174`); Terraform module source URLs use it in attributes (`src/infra/terraform.ts:197-201`).

Real discovery → analysis-worker → IR-publication probes preserved synthetic `?token=...` secrets for both analyzers. Userinfo credentials were removed. Both probes were independently rerun successfully.

This can occur in normal supported input without a filesystem race. The artifact is local, but sharing it, rendering its labels, or exposing it to the host assistant can reveal the value. “Offline runtime” does not mean “no sensitive output.” Repair with an explicit URL-output policy covering IDs, labels, attributes, query values, fragments and signed URLs; preserve safe structural information separately from secrets.

### F3 — P2: canceled parse waiters can starve live work and grant slots past deadlines

`src/parse/pool.ts:31-35` clears a canceled waiter's timer but leaves its callback in `slotWaiters`; release consumes stale callbacks (`:50-52`). The free-slot path also lacks a final cancellation/deadline check (`:46-48`).

With four slots held, enqueue and cancel four waits, then enqueue a live wait and release all slots. The live request waits until its roughly 400 ms deadline despite free capacity and is then granted a slot. An already-aborted request can also acquire a free slot. These are deterministic API-level reproductions, not timing speculation about the full suite. Repair all waiter settlement paths with idempotent dequeue and validate cancellation/deadline immediately before granting capacity.

### F4 — P2: failed model evaluations can produce a successful process exit

`scripts/run-evals.mjs:142-159` computes failures but exits nonzero only for invalid runs. A fake local Claude executable emitted a valid but wrong decisive tool call: **0/1 passed, 0 invalid, exit 0**. No paid model was used. A future gate relying on the command's exit status would accept it.

Define explicit success thresholds for positive and negative cases, reject empty runs, and test scored failures independently of API/spawn failures. This matters more than merely increasing the number of evaluation prompts.

### F5 — P2: obsolete compiled modules survive builds and enter the plugin package

All 188 current source modules matched fresh compiler emission, but both `dist/` and the initial `plugin/runtime/dist/` also contained:

- `catalog-matrix.js`
- `render/slots.js`
- `tools/list-diagram-types.js`
- `tools/m9.js`

`package.json` builds with `tsc` without cleaning the output directory; `scripts/plugin-pack.mjs:39-47` copies that entire directory. These are confirmed stale generated files, not currently registered tools or proof of active execution. Use a clean isolated staging directory, verify an exact output manifest, then package atomically. Deleting them once does not fix the build process.

### F6 — P2: current release confidence exceeds measured verification

The baseline format check failed on seven tracked files; typecheck, lint, lock/install-tree consistency and direct schema export verification passed. Coverage and mutation providers are missing, their advertised targets are unmeasured, and configured mutation scope omits analyzers despite a historical criterion requiring them. No tracked CI workflow was found. Historical clean-clone evidence refers to another revision. Current advisory lookup was unavailable because registry DNS failed.

The full-suite attempt was stopped because a second full suite was running in the same changing checkout. Its partial log contains 491 pass lines and seven failures: two fuzz minimum-exercise assertions after time-budget interruption and five render-test timeouts. There is no complete full-suite verdict, and these timeouts do not demonstrate output-byte mismatches. Details are in the verification report. A passing suite cannot replace missing coverage, model-selection/authoring evaluations, cross-platform checks, or a clean package install. Property tests can stop at their time budget without treating interruption as failure, so passing totals alone do not prove that every requested generated case ran.

A subsequent focused guarded check with one worker passed **151 tests in six files** (IR, graph queries/transforms, sandbox and network guard). Independent stdio smoke checks and the security reproductions also completed. These establish the stated behaviors and defects while leaving the full release verdict open.

### F7 — P2: the live capability catalog advertises engines that are not used

`src/catalog.ts:1-4` defines `V` as Vega-Lite and `src/catalog.ts:122` assigns it to all 16 chart rows. The installed production dependencies contain no Vega engine; charts actually use the custom SVG renderer through `render_diagram`. `diagram_catalog` returns these stale engine fields (`src/tools/diagram-catalog.ts:41-47`).

This is live API metadata, not just an old design document. Separate actual renderer/output capability from historical implementation plans; derive statuses and engine metadata from one maintained support registry. Also replace the loose “~2,000 nodes drawn in full” statement with actual per-engine caps: Graphviz 1,000 nodes/2,000 edges; ELK 200/500 (`src/render/index.ts:64-67`).

### F8 — P2: narrowing an implicit read root can disable secret-directory exclusions

Secret checks are relative to the final configured root (`src/sandbox.ts:193-197,220-222,304-323`). An implicit repository config can validly narrow `readRoots` into an existing `.ssh` subtree, removing that directory segment from the paths subsequently checked. A previously denied `.ssh/config` becomes readable as `config`; the real filesystem analyzer returns its name and size with `skipped.secret: 0`.

This requires the secret subtree to exist inside the repository; it does not escape to the user's external `~/.ssh` through a static symlink. The probe establishes forbidden-file reads and metadata exposure, not arbitrary secret contents in the filesystem tool response. Preserve the original secret-policy anchor when narrowing access, and test context-dependent exclusions such as `.ssh`, `.git/config`, and `.config/gh`. The coordinator independently reran the analyzer probe.

## What is actually implemented

Architecture: guarded Node launcher → stdio MCP server → validated tool handlers → filesystem/symbol/format analysis or structured-spec rendering → shared Graph IR where applicable → worker-based layout/rasterization → sandboxed artifacts and optional daily records. The assistant lives outside this process. There is no embedded LLM reasoning/planning loop in the runtime dependency set.

The live catalog has **109 entries: 95 supported and 14 planned**, backed by **18 tools**. Those 95 entries are not 95 independent, full-fidelity renderers.

| Capability               | Current reality                                                                            | Important boundary                                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Filesystem views         | Trees, treemaps, sunbursts with skip/truncation statistics                                 | Read roots, file/depth/time caps; not every file is necessarily inspected                                                            |
| Code analysis            | Imports, name-based call graphs, class/interface/type relations for TS/JS, Python and Java | No complete type inference or runtime execution; callbacks, registries, dynamic receivers and other constructs can remain unresolved |
| Structured file analysis | SQL DDL, Compose/Kubernetes/Helm/Terraform/CI, OpenAPI, BPMN, Git history                  | Supported subsets; no live database/cloud introspection; remote OpenAPI references are not fetched                                   |
| Graph exploration        | Cycles/SCCs, fan-in/out, paths, reachability, layer rules, filter/focus/collapse/reduce    | Answers describe the supplied IR; incomplete extraction means incomplete conclusions                                                 |
| General diagrams         | Graphviz/ELK boxes and edges, groups, themes; 28 custom diagram/chart kinds                | Generic graph nodes are boxes; C4/state/flowchart notation is richer only in Mermaid export                                          |
| Data structures          | 21 supported structure kinds, controlled operations                                        | Educational models, not arbitrary program execution                                                                                  |
| Algorithm traces         | Five trace families with predefined algorithms/programs                                    | Not a debugger or tracer for user-supplied source code                                                                               |
| Mermaid                  | Structured inputs exported to `.mmd`                                                       | Own structural checker, no actual Mermaid parser/rendering proof in this project                                                     |
| Packaging                | Claude Code skill, slash commands, local MCP launcher, packed runtime                      | Local installation workflow; no demonstrated multi-host/company distribution lifecycle                                               |

Independent smoke evidence used a fresh two-file TS fixture: the import resolved; two direct calls resolved; a loop-variable call was correctly reported as `computed-callee`; one inheritance edge was found. Queries/transforms returned the expected small graph. Invalid edge references and a planned React component tree were rejected with structured errors. Two rendered PNGs were visually inspected; repeated graph rendering preserved all three artifact hashes. This is a sanity check, not an analyzer benchmark.

## What it cannot honestly claim yet

- Complete architecture discovery, precise whole-program call analysis, or safe dead-code deletion based solely on an analyzer graph.
- Go/Rust/C#/C++ semantic code analysis through the current parser family.
- Automatic React component trees, package-dependency trees, module federation maps, churn heatmaps, data lineage, request-path tracing, packet layouts, requirements traceability, Petri nets, RACI, stakeholder maps, business value chains/funnels, or storyboards as implemented catalog features. These are the 14 planned rows; adjacent generic tools may approximate some drawings.
- Editing existing diagrams interactively, round-tripping draw.io/Visio/Lucidchart, live profiling, animation/video, GIS/CAD/3D, or a visual collaborative editor.
- Mermaid render compatibility merely because its self-checker accepts the exported text.
- Zero disclosure to a remote model: tool outputs and previews can enter whichever model the MCP host uses.
- Measured model success rates, proven production security, verified current advisory cleanliness, or cross-platform release readiness based on this audit.

## Dead files, naming and coding practices

**No orphan `src/` file was found:** 186 source files are runtime-reachable and two are compile-time support. All nine production dependencies have runtime uses. Workers, WASM loaders, fonts, runtime syntax notes, plugin launchers and hooks are not dead merely because normal TypeScript imports do not point to them.

The inventory assigns every tracked file a category and reason. Totals: 183 ordinary runtime files, 55 dynamically loaded worker/assets, two compile-time support files, 347 tests/fixtures, 91 developer tools, 43 plugin/config/instruction files, 154 documentation/history/evidence files, and 52 generated files. Categories cover the entire repository, so source-only and repository-wide counts differ. Ignored `dist`, installed dependencies, `plugin/runtime` and `work` are analyzed separately rather than mixed into the 927 tracked files.

Cleanup decisions:

- **Remove by regeneration:** the four stale compiled outputs above. Do not hand-maintain generated runtime trees.
- **Remove after typecheck:** one unreferenced type interface, `Limits` at `src/sandbox.ts:590`. It is distinct from the used query `Limits` type.
- **Reduce public surface selectively:** 293 exports (137 values, 156 types) are used only within their defining module. Their declarations remain useful internally. Three values are used only by tests: `guideIndex`, `withTimeout`, and `rectInside`; assess each separately.
- **Review before removal:** `graph-preview.ts`, `chart-preview.ts` and `svg-to-png.mjs` are manually invoked developer aids retained by the previous cleanup; `guard-bash.mjs` is disabled in hook configuration but retained by an explicit decision and tests. Duplicate documentation copies are listed in the inventory. None of these observations alone justifies deletion.
- **Retain as runtime:** `docs/knowledge/syntax/`, bundled fonts/licenses and the network guard. They are product assets despite being outside `src`.
- **Archive selectively:** milestone plans, old reviews, trial logs and process telemetry. Preserve reproducibility and provenance; documentation/historical evidence is not automatically trash.
- **Do not rely on old cleanup lists:** several items in `docs/plans/cleanup-audit.md` are already fixed, including earlier unused declarations and the missing README. The fresh inventory supersedes deletion guesses from that document.

Concrete maintainability problems remain:

1. **Names encode build history rather than responsibilities.** `src/tools/m4.ts`, `m5.ts`, `m7b.ts` are registry wrappers; `src/m7a/` is shared format-analysis infrastructure; `src/render/m5/` is data-structure rendering. Use domain names and retain historical milestone identifiers in history only. Test filenames should describe the behavior while preserving independent-test provenance in comments.
2. **Responsibilities are fragmented.** Data structures span `src/ds`, `src/render/m5`, custom adapters and milestone registries. Support is spread between catalog entries, status fragments and tool mappings. Consolidate only when the new boundary is clear.
3. **Critical lifecycle logic is duplicated.** Rendering, format analysis and parsing maintain different worker paths (`src/render/pool.ts`, `src/m7a/pool.ts`, `src/parse/pool.ts`). The parse cancellation defect demonstrates why common invariants matter. Do not blindly merge pools with different lifecycle semantics.
4. **Validation/error shaping is repeated.** `src/errors.ts:39-73`, `src/diagrams/common.ts:88-122`, and `src/ds/schema.ts:230-264` repeat traversal/path/error logic with meaningful behavioral differences. Centralize the common primitive with explicit policies and preserve diagnostics tests.
5. **Large modules make review expensive.** `src/parse/symbols.ts` is 1,881 lines; SQL parsing 839; chart helpers 716; symbol indexing 634; Mermaid validation 572. Split the syntax visitors by language and larger functions by pure phases, using existing independent fixtures as behavior constraints. Line count alone is not a defect.
6. **Types are strict overall but weakest at dispatch seams.** `buildStructure` and `buildTrace` accept `any`; the custom-kind registry erases types with casts; recording monkey-patches SDK registration and its private handler map (`src/tools/recording.ts:25-81`). Use discriminated unions and a project-owned registration wrapper; retain tests for SDK schema-rejection recording.
7. **Coding gates have gaps.** TypeScript enables strict, unchecked-index and unused-variable checks. ESLint uses recommended rules, not a measured complexity/change-risk ratchet. JavaScript helper scripts are allowed by TS but not comprehensively type-checked. Fix concrete faults first; add rules that prevent their recurrence rather than blanket style churn.
8. **Version and documentation drift obscure support status.** Package version `0.0.0` differs from server/plugin `0.1.0`; live catalog engines and historical test/evidence counts disagree with current implementation. Use one version source and generated capability/check summaries.

## What it can become

The strongest direction is a **trustworthy local code-architecture inspection and diagramming tool**. Existing Graph IR, deterministic outputs, analyzers, graph transformations and MCP delivery provide a useful base.

Near term: close the security/cancellation gaps; make a clean packaged release reproducible; measure correctness on hand-verified real repositories; improve first-call success and small-diagram readability. Then add provenance to graph entities and edges so a user can trace every relation to a file/line and distinguish resolved, inferred and unresolved facts.

Next: change-impact/diff diagrams, configurable architecture rules, better focus/collapse navigation, incremental analysis, and additional language adapters selected from real demand. These build on existing graph operations instead of adding dozens of unrelated diagram categories.

Larger expansion: an editable viewer, export compatibility and multi-client integration are possible, but require additional product architecture and validation. Multi-user/hosted use would introduce authentication, isolation, permissions, retention and operational concerns absent from a local stdio tool. Treat that as a new product phase, not a packaging tweak.

A coherent narrower tool with measured accuracy is a better next milestone than calling every possible diagram “supported.” The concrete ordered tasks and acceptance checks are in [WORKFLOW.md](WORKFLOW.md).
