# Jobs and users (W2 of the product review): draft

Status: **draft** (2026-11-08). The scenario library is frozen in `test/scenarios/product-review.json`. The predictions below are pre-registered from the Stage 1 evidence and the catalog, **not measured**: W5 (bake-off) and W6 (trials) measure them. The user conversations and the dogfooding on work repositories are the owner's (section 6).

## 1. The question

Who has a diagram problem that an agent cannot already solve by writing Mermaid, and does diagram-mcp solve it for them? Two equal pillars (owner, 2026-11-08): **code-derived** pictures computed by the analyzers, and **authored** pictures the agent designs (architecture, processes, business logic), optionally grounded in code.

## 2. Personas and their jobs

| persona                                       | job ("help me ...")                                                                                        | pillar               | what "Mermaid is enough" would mean                                                     |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------- | --------------------------------------------------------------------------------------- |
| newcomer: new engineer on a repository        | see how the code is put together: modules, request path, domain model                                      | code, authored       | the model reads files and writes a flowchart; wrong edges are invisible to the newcomer |
| reviewer: reviewer or tech lead               | check a change: new cycle, broken layer rule, who is affected, what changed                                | code                 | the model greps; no guarantee it found every caller                                     |
| architect: design-doc writer                  | explain a system: context, containers, a key sequence, at slide quality                                    | authored             | Mermaid C4 and sequence, which have the notation but look like defaults                 |
| platform: infra engineer                      | see what talks to what from compose, Helm, CI; describe deployments and event flows                        | code, authored       | the model reads YAML and writes a graph; misses templated names                         |
| private: security-sensitive company           | any of the above on private code, with nothing leaving the machine                                         | both                 | only if the model and renderer are both local (Mermaid CLI needs a browser)             |
| educator: docs writer or teacher              | data structures, algorithm runs, plain explanations for learners                                           | given data, authored | Mermaid has no trees with invariants, DP tables or step frames                          |
| business: PM, analyst, operations lead        | processes with roles and SLAs, decision rules, journeys, RACI                                              | authored             | Mermaid flowchart with subgraphs as lanes; no gateways, timers or completeness check    |
| exec: executive, customer or partner audience | the same system in 9 boxes or fewer with a takeaway; capability maps, KPI trees, partner-facing lifecycles | authored, given data | Mermaid draws it but does not know what to leave out for the audience                   |

Personas to **confirm or cut** after the owner's conversations: reviewer (is "structure diff" a real job or a nice-to-have?), private (is it a persona or a property every persona needs?), educator (small market, but the strongest current fit).

## 3. Scenario library (frozen)

30 scenarios, 3 to 5 per persona. Pillars: 15 authored, 11 code, 4 given data. 5 of the 15 authored scenarios ask for two audiences. All seven audience profiles appear (engineer 15, ops 7, exec 5, newcomer 4, business 4, learner 3, external 2). Every first-wave authored kind from W13b has at least one scenario. Each scenario has the user's words, the input (repository and path, or a brief with every fact), the audiences, the one question the picture must answer, and a must-show list that a judge can tick.

| id                          | persona   | pillar     | kind                         | audiences           | bake-off        |
| --------------------------- | --------- | ---------- | ---------------------------- | ------------------- | --------------- |
| `code-repo-modules`         | newcomer  | code       | import graph                 | newcomer            | code            |
| `code-request-path`         | newcomer  | code       | call graph                   | newcomer            | code            |
| `code-class-model`          | newcomer  | code       | class diagram                | newcomer, engineer  | code            |
| `auth-self-containers`      | newcomer  | authored   | architecture block, grounded | newcomer + engineer |                 |
| `code-layer-rule`           | reviewer  | code       | import graph (rule check)    | engineer            |                 |
| `code-callers-impact`       | reviewer  | code       | call graph (reverse)         | engineer            |                 |
| `code-structure-diff`       | reviewer  | code       | import graph diff            | engineer            |                 |
| `auth-grocery-context`      | architect | authored   | system context               | exec + engineer     | authored        |
| `auth-order-service`        | architect | authored   | architecture block           | engineer            | authored        |
| `auth-checkout-sequence`    | architect | authored   | authored sequence            | engineer            | authored        |
| `code-compose-stack`        | platform  | code       | docker-compose               | engineer, ops       | code            |
| `code-helm-objects`         | platform  | code       | Helm topology                | ops                 | code            |
| `code-ci-pipeline`          | platform  | code       | CI/CD DAG                    | engineer, ops       |                 |
| `auth-order-deployment`     | platform  | authored   | deployment                   | ops                 |                 |
| `auth-event-mesh`           | platform  | authored   | event-driven map             | engineer + ops      |                 |
| `code-er-private`           | private   | code       | ER diagram                   | engineer            | code            |
| `code-api-surface`          | private   | code       | OpenAPI endpoint tree        | engineer, external  |                 |
| `auth-clickstream-pipeline` | private   | authored   | data flow                    | engineer            | authored        |
| `data-red-black-steps`      | educator  | given data | red-black tree               | learner             |                 |
| `data-edit-distance`        | educator  | given data | DP table                     | learner             |                 |
| `auth-https-learner`        | educator  | authored   | authored sequence            | learner             |                 |
| `data-revenue-regions`      | business  | given data | bar chart (14 categories)    | exec, business      | chart-framework |
| `auth-purchase-approval`    | business  | authored   | business process with lanes  | business + ops      | authored        |
| `auth-discount-rules`       | business  | authored   | decision logic               | business + engineer |                 |
| `auth-return-blueprint`     | business  | authored   | service blueprint            | business            |                 |
| `auth-incident-raci`        | business  | authored   | RACI                         | ops                 |                 |
| `data-swot-selfhosted`      | exec      | given data | SWOT                         | exec                | chart-framework |
| `auth-order-lifecycle`      | exec      | authored   | lifecycle (state)            | external            | authored        |
| `auth-bank-capabilities`    | exec      | authored   | capability map               | exec                | chart-framework |
| `auth-subscription-kpis`    | exec      | authored   | KPI tree                     | exec                | chart-framework |

"a + b" marks a two-audience scenario (the same content drawn twice); "a, b" means either audience reads the same picture.

**Bake-off set (16, for W5):** 6 code, 6 authored (2 of them two-audience: `auth-grocery-context`, `auth-purchase-approval`), 4 chart and framework.

**Stand-ins for the owner's work systems** (decision 7c): `auth-order-service` (Spring-style services), `auth-purchase-approval` (a BPMN approval run by a workflow engine), `auth-event-mesh` (a topic-based broker with guaranteed messaging), `auth-order-deployment`. No company names or details.

**Code inputs:** this repository (`src/`) plus public repositories from the W4 corpus (flask, spring-petclinic, a compose sample, a Helm chart, a CI workflow set, a Postgres sample schema, an OpenAPI sample). Commits are pinned once W4 clones them; the requests and must-show lists do not change.

## 4. Persona by job: predicted verdict today (to be measured)

Verdicts: **solves** (one or two calls, correct, usable as is), **partly** (correct but needs edits or extra calls, or a must-show item is missing), **no** (the kind or the notation does not exist), **Mermaid is enough** (a model-written Mermaid block would be as good). Basis: Stage 1 pictures and the catalog notes.

| scenario                    | today's path                                      | predicted                     | why                                                                                                                                        |
| --------------------------- | ------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `code-repo-modules`         | `analyze_imports` then `transform_graph` collapse | partly                        | resolution is real (767 imports, 0 unresolved); the first picture is an unreadable strip, the collapsed one a hairball (Stage 1 request 1) |
| `code-request-path`         | `analyze_calls` forward with entry                | solves                        | best Stage 1 result; dynamic receivers reported                                                                                            |
| `code-class-model`          | `analyze_types`                                   | partly                        | names only, no fields, no UML arrowheads; members only in the Mermaid file                                                                 |
| `auth-self-containers`      | `render_diagram layer-stack` or `render_graph`    | partly                        | layer-stack looks good but adds arrows the author did not state; no check against the code; no audience view                               |
| `code-layer-rule`           | `query_graph` layer rules                         | solves                        | exists and is exact                                                                                                                        |
| `code-callers-impact`       | `analyze_calls` reverse                           | solves (probably)             | name-based resolution may miss method calls through interfaces                                                                             |
| `code-structure-diff`       | none                                              | no                            | no graph diff operation                                                                                                                    |
| `auth-grocery-context`      | `render_graph` or `export_mermaid c4-context`     | partly                        | boxes without person or external shapes; no exec view; Mermaid C4 text has the notation but no picture offline                             |
| `auth-order-service`        | `render_graph` with groups                        | partly                        | no store or queue shapes, no sync/async line styles, no legend, no numbered steps                                                          |
| `auth-checkout-sequence`    | `render_diagram sequence`                         | Mermaid is enough             | no `alt` or `loop` frames; Mermaid has them                                                                                                |
| `code-compose-stack`        | `analyze_infra`                                   | solves (probably)             | analyzer exists; databases drawn as boxes                                                                                                  |
| `code-helm-objects`         | `analyze_infra`                                   | partly                        | templates are neutralized; untested on a real chart                                                                                        |
| `code-ci-pipeline`          | `analyze_infra`                                   | solves (probably)             |                                                                                                                                            |
| `auth-order-deployment`     | `render_graph` nested groups                      | partly                        | nesting works with ELK; no replica, failover or replication notation                                                                       |
| `auth-event-mesh`           | `render_graph`                                    | partly                        | no topic, queue or dead-letter shapes; no ops view                                                                                         |
| `code-er-private`           | `analyze_schema`                                  | partly (to verify in Stage 2) | ER exists; crow's feet and key columns to check                                                                                            |
| `code-api-surface`          | `analyze_openapi`                                 | solves (probably)             | to verify in Stage 2                                                                                                                       |
| `auth-clickstream-pipeline` | `render_graph`                                    | partly                        | no way to mark personal data or stream versus batch except by hand-picked colours                                                          |
| `data-red-black-steps`      | `render_data_structure`                           | solves                        | the tool builds the tree, invariants hold                                                                                                  |
| `data-edit-distance`        | `render_algorithm_trace dp-table`                 | solves (to verify in Stage 3) | traceback path to check                                                                                                                    |
| `auth-https-learner`        | `render_diagram sequence`                         | Mermaid is enough             | simple sequence; no numbered-step or glossary support                                                                                      |
| `data-revenue-regions`      | `render_diagram bar`                              | partly                        | 14 long names on a vertical bar chart will be thinned; no horizontal bars (Stage 1 chart, 24 categories)                                   |
| `auth-purchase-approval`    | `render_graph` with groups as lanes               | no                            | no lanes, gateways, timers or start/end events for authored processes (only `analyze_bpmn` from a file)                                    |
| `auth-discount-rules`       | `render_diagram comparison-matrix`                | partly                        | a table renders; no hit policy, no completeness check                                                                                      |
| `auth-return-blueprint`     | `comparison-matrix` as a workaround               | no                            | no blueprint layout (rows by layer, line of visibility)                                                                                    |
| `auth-incident-raci`        | `comparison-matrix`                               | partly                        | letters render as text; no "one A per row" check (catalog: RACI planned)                                                                   |
| `data-swot-selfhosted`      | `render_diagram swot`                             | solves (to verify in Stage 2) |                                                                                                                                            |
| `auth-order-lifecycle`      | `render_graph` or `export_mermaid state-machine`  | Mermaid is enough             | our picture has no start or end dots; Mermaid `stateDiagram` has them                                                                      |
| `auth-bank-capabilities`    | none (treemap or layer-stack as a workaround)     | no                            | no capability-map layout or heat legend                                                                                                    |
| `auth-subscription-kpis`    | `render_graph` tree                               | partly                        | a tree renders; no current-versus-target or status colour                                                                                  |

**Predicted totals:** solves 9 (4 of them "probably" and 2 "to verify"), partly 14, no 4, Mermaid is enough 3. Code and given-data scenarios mostly solve; **authored scenarios are 0 solves out of 15**. That is the gap pillar 2 has to close.

**Predicted per persona:** educator solves; reviewer solves except the diff; platform solves for code and partly for authored; private solves for code (the offline property is the reason to choose it); newcomer partly; architect partly; business no; exec no to partly.

## 5. How the scenarios are measured

Per scenario (from the file's `measures`): picture produced; correct against the code or the brief; must-show items present (count); usable as is; calls, failed calls by code, tokens, wall time; for authored ones, the comprehension score of the named audience (W13h, docs-pilot roles: a question writer writes 5 questions from the brief, a fresh answerer sees only the picture).

Per persona: the verdict above, measured. A persona counts as "served" when at least two of its scenarios are "solves" and none is "no".

Runs: W6 runs all 30 through owner trials (plugin, then "Mermaid only" as the baseline); W5 runs the 16 bake-off scenarios through 4 rivals. Both read this file; neither may change it.

## 6. Owner steps for W2

1. **Dogfooding on the two work repositories** named in `docs/evidence/dogfood.md` (microfrontend and Spring Boot service), read-only: run `/diagram-imports`, `/diagram-calls` with a controller entry, `/diagram-types` on the domain package. Note every false or missing edge (each becomes a fixture in a later milestone). Also try one authored request on each: "architecture of this service for a newcomer".
2. **Five short user conversations** (15 minutes each), at least one non-engineer and one manager. Script:
   - "When did you last need a diagram at work? What was it for, who was it for, how did you make it, how long did it take?"
   - Show 3 pictures from diagram-mcp and 3 from the best rival on the same content (from the W5 bake-off when it exists; until then Stage 1 pictures against model-written Mermaid). Order shuffled, tools not named.
   - "Which would you paste into a doc or a slide as is? Which would you fix, and what?"
   - "Would it matter to you that the tool never sends code or content off your machine?"
   - "Which of these would you never need?" (to cut personas and kinds)
   - Record: role, pick per pair, reasons in their words, the jobs they named that are not in section 2.
3. Tell me which personas to cut or add after the conversations; I update this file (the scenario file stays frozen; a v2 file is added if scenarios change).

## 7. Open questions

- Does "private" stand alone, or is it a property every persona gets? (It decides whether the pitch leads with privacy.)
- Is the structure diff (`code-structure-diff`) worth a new operation, or is a text answer from `query_graph` enough?
- For exec and external audiences, is a picture the deliverable, or a slide with a picture and two sentences? (Affects W13g frames.)
