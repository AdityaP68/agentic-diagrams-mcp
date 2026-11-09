# Authored diagrams: profiles, semantic specs, content checks (build plan)

Status: **plan only** (product review W13c to 13e, 2026-11-09). No code until Phase 6. Inputs: `docs/plans/product-review.md` W13, `docs/plans/match-the-rivals.md`, `docs/reviews/market-comparison.md`, `docs/reviews/authored-diagrams.md`, `docs/knowledge/anatomy/cards/` (13 cards, 114 checks), `src/ir/schema.ts`, `docs/knowledge/spec/render_diagram.md`.

The bake-off (diagram-mcp 64-66%, Mermaid 86%, D2 82%, Excalidraw 91%) lost on **content the picture cannot hold**, not on layout: 22 of 34 lost answers were "missing in the picture". This plan gives the content a typed home, adapts it to the reader, and checks it before drawing.

## 0. Design decisions (summary)

1. **Two layers, one contract.** Authored meaning lives in new `render_diagram` kinds (typed semantic specs). Drawing vocabulary (shapes, line styles, ends, compartments, badges, notes, title, legend) lives in the Graph IR as one additive optional `draw` block per graph, node, edge and group. Specs are _lowered_ to the IR (graph kinds) or to the SVG kit (grid and table kinds). Code-derived graphs get the same vocabulary, so the class compartments and ports fix also comes from this work.
2. **Analyzers never set `draw`.** A pure `dress` step in the renderer maps IR facts to `draw` defaults (class `field:`/`method:` attrs to compartments, infra ports to a port row, `kind` to a shape). Authored lowering sets `draw` directly. The rule "analyzers never draw" stays literal.
3. **IR stays `version: 1`; `draw` is additive and optional.** Every existing IR file still validates. Unknown keys inside `draw` are rejected (strict). Owner decision E1.
4. **The audience is a projection, not a second spec.** One spec, `audience: "exec" | [..]`, gives one view per audience: filter, collapse to context level, hide vocabulary, apply the profile's caps and fonts. Names, ids and role colours stay stable across views.
5. **Checks never block a render.** Schema and reference errors reject the spec (`INVALID_INPUT`, as today). Content rules return structured `checks` with a fixed code, severity, path and a fixed fix hint. Hints never echo user text.
6. **No new tools.** New kind ids on `render_diagram`, one `audience` param on `render_diagram`, `validate_diagram` and `diagram_catalog`. About 150 tokens of definition growth (target under 600).

## A. Audience profiles (data in `src/authoring/profiles.ts`, served by `diagram_catalog`)

Values are proposals checked against the bake-off. Fonts in px at the frame's native width. "Nodes" excludes boundaries, lanes, legend, notes and title. A card's density overrides the profile default for its kind.

| field                        | exec                                       | business                      | engineer                       | newcomer                   | ops                       | external                                                 | learner                |
| ---------------------------- | ------------------------------------------ | ----------------------------- | ------------------------------ | -------------------------- | ------------------------- | -------------------------------------------------------- | ---------------------- |
| `maxNodes` / `maxEdges`      | 9 / 12                                     | 12 work items (18 nodes) / 24 | 20 / 30                        | 12 / 16                    | 25 / 32                   | 10 / 14                                                  | 8 / 12                 |
| `maxChunks` (top groups)     | 5                                          | 7                             | 7                              | 5                          | 7                         | 5                                                        | 4                      |
| `abstraction`                | context, capability                        | context, process              | container, component           | one level above the target | runtime, deployment       | context                                                  | step                   |
| `vocabulary`                 | plain: hide `tech`, `ref`, ports, events   | plain                         | technical                      | technical with glossary    | technical                 | plain, no internal names                                 | plain with glossary    |
| `hides` (fields not drawn)   | tech, ref, ports, event, members           | tech, ref, ports, members     | none                           | ref                        | none                      | tech, ref, ports, event, members, `internal: true` items | ref, members           |
| `legend`                     | when more than 1 style                     | required                      | required                       | required                   | required                  | required                                                 | required               |
| `title` / `takeaway`         | required / required (sentence with a verb) | required / required           | required / recommended         | required / recommended     | required / recommended    | required / required                                      | required / recommended |
| `steps`                      | at most 5                                  | optional                      | allowed                        | required on the main path  | allowed                   | optional                                                 | required, 1..n         |
| `emphasis`                   | one highlighted path or risk, rest muted   | one highlighted path          | highlight optional             | main path highlighted      | failure paths highlighted | one path                                                 | one path, rest muted   |
| `descriptions`               | externals only                             | yes                           | yes                            | yes                        | yes                       | yes                                                      | yes                    |
| body / edge label / title px | 20 / 16 / 30                               | 16 / 14 / 28                  | 15 / 13 / 26                   | 16 / 14 / 28               | 14 / 12 / 26              | 18 / 15 / 30                                             | 18 / 15 / 28           |
| `frame`                      | slide 1600x900                             | doc 1200 wide                 | README 1400 wide, light + dark | doc 1200                   | README 1400               | slide 1600x900                                           | doc 1200               |

Reconciliation with the cards and the bake-off (the cards' density table stays the source per kind; profile values are the fallback):

- **exec 9, not 7.** The README default of 7 is below the scenario that exists (`auth-grocery-context`: 1 system, 3 people, 5 externals). Excalidraw's 5 of 5 exec picture drew exactly 9 boxes at 20 px. Profile default raised to 9; capability-map keeps 30 boxes with the 5-chunk limit.
- **business process: 12 is too low if events and gateways count.** The Excalidraw purchase-approval picture scored 5 of 5 for business _and_ 5 of 5 for ops with about 11 tasks, 3 gateways and 4 events (about 18 nodes) on one picture. The cap counts **work items** (tasks and subprocesses): 12; events and gateways are capped at 18 nodes in all.
- **ops content is not what hurts business readers.** The same rival picture served both audiences. Profiles therefore hide **vocabulary** (tech, ports, paths), not **facts** a reader may ask about. `audiences` on an element is the author's choice, never automatic.
- **Counts were never the binding limit** in the bake-off; missing fields were. Event mesh ops failed for every condition at 25 nodes (Excalidraw 4 of 5), so 25 stays and the fix is the `impactIfDown` field, not a lower cap.
- **Fonts.** The README proposal of 18 pt for exec slides is not met by any 5 of 5 rival picture (Excalidraw exec body 20 px at about 1100 px wide). Our minimums above match the rivals' readable pictures (13-16 px body, 26-30 px title) and are raised by the board style; they are measured by a post-layout check, not assumed.
- **maxChunks** follows the working-memory finding (about 4 chunks) for top-level groups, not boxes; it is what the capability map and kpi tree rely on.

`diagram_catalog {type, audience}` returns the card cut to the audience: its question, required list, density, the profile row and the checks that apply.

## B. Semantic specs

### B1. New `render_diagram` kinds, not new IR kinds (decision)

| option                                                             | for                                                                                                                                                                    | against                                                                                                                                           |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| **New `render_diagram` kinds lowered to the IR + `draw` (chosen)** | typed meaning (person, datastore, async, hit policy) validated strictly, checkable per kind; the IR stays a drawing-neutral contract; lifts content to code graphs too | two layers to keep in step (lowering is a pure function, golden-tested)                                                                           |
| Only extend the IR (`kind` conventions + attrs)                    | one input for everything                                                                                                                                               | attrs are flat scalars (no compartments, no rule tables); meaning hidden in strings; checks would guess; every analyzer change risks the contract |
| Only new kinds, no IR change                                       | contract untouched                                                                                                                                                     | code graphs stay without compartments, line styles, legends: the class sets stay at 0                                                             |

Lowering output is saved beside the render as `<name>-<kind>-<hash>.ir.json` (graph kinds), so `render_graph`, `export_mermaid` and the later `.excalidraw` export reuse it.

### B2. Shared primitives: the IR `draw` block (additive, optional, strict)

```text
Graph.draw?  { title?: str<=120, takeaway?: str<=200, legend?: "auto"|"none" (auto),
               notes?: [{ on?: nodeId|edgeId|groupId, text: str<=200 }] (<=30),
               flow?: "LR"|"TB", frame?: "slide"|"doc"|"readme", audience?: Audience }
Node.draw?   { shape?: Shape, role?: Role, subtitle?: str<=80, description?: str<=160,
               compartments?: [{ title?: str<=40, rows: [{ text: str<=120, type?: str<=80,
                 vis?: "+"|"-"|"#"|"~", key?: "pk"|"fk"|"pk,fk", kind?: "field"|"method"|"column"|"port" }] (<=40) }] (<=4),
               badge?: str<=8, emphasis?: "highlight"|"muted", tag?: str<=24 }
Edge.draw?   { style?: "solid"|"dashed"|"dotted"|"thick", head?: End, tail?: End,
               step?: int 1..99, emphasis?: "highlight"|"muted",
               endLabels?: { source?: str<=16, target?: str<=16 } }
Group.draw?  { style?: "zone"|"lane"|"plain", order?: int 0..999, role?: Role }
Shape = box | rounded | person | cylinder | queue | topic | bar | document | cloud | hexagon | diamond
        | circle | circle-thick | bullseye | note | pill
End   = none | arrow | open | triangle-hollow | diamond | diamond-filled | crow-one | crow-many | crow-zero-many | circle
Role  = person | frontend | edge | service | workflow | messaging | store | external | system | accent | neutral   (max 6 hues + grey)
```

Rules: all text passes the existing text validator (rejected characters, code-point cuts, escaping); `on` must resolve; `step` unique per graph is a check, not a schema rule; edge notes need an edge `id`. Renderers that do not support a field ignore it and count it in `stats.ignoredDraw` (never silently). The legend is generated from the shapes, styles, roles and badges actually drawn, in a fixed order.

### B3. Common spec fields (every authored kind)

`title` (required for every profile; missing is a check, not an error), `takeaway?`, `subject?` (system or object name), `notes?: [{ on, text }]`, `legend?: "auto"|"none"`, `views?: [{ audience, title?, takeaway?, highlight?, hide?: [id], level?: "context"|"container", labels?: [{ id, label }] }]` (one entry per audience, unique), and per item `audiences?: [Audience]` (shown only to these) and `ref?: str<=300` (path, glob, symbol or IR node id; checked in 13f, reported as `unchecked` until then). Ids: 1..64 chars, `[A-Za-z0-9._-]`. Cross-references (unknown id, duplicate id, a lane that does not exist) are `INVALID_INPUT` at the exact path. Maps keyed by user ids are arrays of objects, never records (`__proto__` rule).

Caps (enforced before any work): 200 elements, 400 relations, 50 boundaries or lanes, 30 notes, 200 decision rules x 8 inputs, 32 values per enum input, 40 journey cards per stage, spec at most 20,000 values and 24 levels.

### B4. `architecture` (covers system context and containers; deployment, events and data flow reuse it in a later wave)

```text
{ title, takeaway?, subject, level?: "context"|"container" (container),
  elements: [{ id, label, type: ElementType, tech?: str<=60, description?: str<=160, owner?: str<=60,
               boundary?: boundaryId, ports?: [{ port: int 1..65535, protocol?: str<=16, exposed?: bool }] (<=12),
               internal?: bool, impactIfDown?: str<=160, ref?, audiences? }],
  boundaries?: [{ id, label, type: "system"|"trust-zone"|"network"|"team"|"region"|"cloud", parent?, order?: int }],
  relations: [{ id?, from, to, label: str<=80, mode: "sync"|"async"|"data"|"depends", tech?: str<=40,
                event?: str<=80, frequency?: str<=40, step?: int 1..99, audiences? }],
  highlight?: { steps: true, caption?: str<=80 } | { relations: [id] } | { elements: [id], caption?: str<=80 },
  notes?, legend?, views? }
ElementType = person | system | app | gateway | service | function | workflow | datastore | cache | storage
              | queue | topic | broker | external | device
```

| spec                                                   | drawn as (IR `draw`)                                                                                       |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `person`                                               | `person` shape, role person                                                                                |
| `app` / `gateway` / `service`, `function` / `workflow` | rounded box, role frontend / hexagon, role edge / rounded box, role service / rounded box, role workflow   |
| `datastore`, `cache`, `storage`                        | `cylinder`, role store                                                                                     |
| `queue` / `topic`, `broker`                            | `queue` / `topic`, role messaging; a broker with 6 or more relations becomes `bar` (hub, M7)               |
| `external` (or `system` outside the subject)           | box, role external, tag "external"                                                                         |
| `system` (the subject at context level)                | large box, role system                                                                                     |
| `label`, `tech`, `description`                         | name, `[tech]` subtitle line, description row                                                              |
| `ports`                                                | compartment of `port` rows (`8080/tcp exposed`)                                                            |
| `impactIfDown`                                         | note beside the element (ops views)                                                                        |
| `mode`                                                 | sync: solid, filled arrow; async: dashed, open arrow; data: dotted, arrow; depends: thin solid, open arrow |
| relation `label` + `tech` + `event`                    | `place order [HTTPS]`; async: event name as the label, `label` second                                      |
| `step`, `highlight`                                    | numbered badge in the accent colour; highlighted relations accent, the rest muted                          |
| `boundaries`                                           | dashed tinted zones, label top left; `order` (or flow order) left to right                                 |
| `title`, `takeaway`, `legend`                          | title bar (title, takeaway as the action line); one-sentence generated legend under the picture            |

Views: for an audience with `abstraction: context` (exec, business, external) or `views[].level: "context"`, every `system` boundary collapses to one box named after the boundary; relations crossing it merge per (from, to, mode) with labels joined (at most 3, then "+N more"), internal relations drop, steps renumber only if still contiguous (else they are hidden and a check says so). Fields in the profile's `hides` are not drawn. Author text is never rewritten; jargon in a plain view is a warning.

### B5. `process` (lanes; BPMN essentials, not full BPMN)

```text
{ title, takeaway?, lanes: [{ id, label, kind: "role"|"system" }] (1..12),
  nodes: [{ id, label, lane, type: "start"|"end"|"task"|"user-task"|"system-task"|"subprocess"|"xor"|"and"
            |"timer"|"message"|"error"|"queue",
            attachedTo?: nodeId (boundary event), interrupting?: bool (true), after?: str<=40 (timers),
            sla?: str<=40, outcome?: "success"|"failure"|"neutral" (ends), question?: str<=80 (xor), audiences? }],
  flows: [{ from, to, label?: str<=60, kind?: "sequence"|"message"|"rework" }],
  notes?, views? }
```

Lowering: lanes are groups with `draw.style: lane` in input order; start `circle`, end `circle-thick` (outcome colour + word), task `rounded`, xor `diamond` with the question, and `diamond` with "+", timer `circle` with clock glyph, boundary events drawn on the task border, `queue` (manual queue) `queue` shape, rework flows dashed and routed below. SLA as a small second line under the task. Layout: lane layout (M5).

### B6. `decision` (DMN-style table, tree when small)

```text
{ title, takeaway?, hitPolicy: "unique"|"first"|"priority"|"any"|"collect", aggregation?: "sum"|"min"|"max"|"count",
  inputs: [{ id, label, type: "enum"|"number"|"boolean", values?: [str] (enum, finite domain), unit?: str<=12,
             min?: num, max?: num }] (1..8),
  outputs: [{ id, label, values?: [str] (priority order for "priority") }] (1..4),
  rules: [{ id?, when: [{ input, is: Cond }], then: [{ output, value: str|num|bool }], note?: str<=120 }] (1..200),
  otherwise?: [{ output, value }], form?: "auto"|"table"|"tree", example?: [{ input, value }] }
Cond = { any: true } | { eq: v } | { in: [v] } | { lt|le|gt|ge: n } | { between: [lo, hi], closed?: [bool, bool] }
```

Conditions are structured; nothing parses FEEL text. Drawing: table with input columns, output columns, rule numbers, hit-policy badge in the corner, `otherwise` as the last grey row; a worked `example` highlights the matching row. `form: auto` draws a tree (diamonds, labelled branches) when there are at most 3 inputs and 8 rules.

### B7. `lifecycle`

```text
{ title, takeaway?, subject, initial: stateId,
  states: [{ id, label, type?: "normal"|"final"|"choice", description?, internalName?: str<=60, audiences? }],
  transitions: [{ from, to, event: str<=60, guard?: str<=80, action?: str<=80, by?: str<=40,
                  after?: str<=40 (timeout), audiences? }],
  noFinalReason?: str<=120, notes?, views? }
```

Drawing: initial filled circle, states rounded, final `bullseye` plus the word "final", choice `diamond`; transition label `event [guard] / action` (engineer), `event` + `by` for business and external (action hidden), `after` as a dashed timer line. `internalName` shown only to engineers.

### B8. Second wave (same mechanics; kit layouts)

- `journey`: `{ title, takeaway?, actor, scenario, goal, businessGoal?, form: "journey"|"blueprint", stages: [{ id, label, owner?, duration? }] (2..7), cards: [{ stage, row: "action"|"touchpoint"|"frontstage"|"backstage"|"support"|"evidence", text, kind?: "pain"|"opportunity" }], emotion?: [{ stage, score: -2..2 }] }`. Grid: stages as columns, rows in blueprint order, the three blueprint lines drawn between rows, pain and opportunity cards with icon + word (not colour only).
- `capability-map`: `{ title, takeaway, measure: { name, levels: [{ id, label }] (2..5) }, areas: [{ id, label, tier?: "strategic"|"core"|"supporting", capabilities: [{ id, label, heat?: levelId, note? }] }] (2..7) }`. Grid reusing the `layer-stack` kit; heat as fill plus pattern plus level letter.
- `kpi-tree`: `{ title, takeaway, thresholds?: { amber: 0..1 } (0.95), nodes: [{ id, label, parent?, combine?: "sum"|"product"|"rate"|"other", current: num, target: num, unit?, better?: "higher"|"lower", owner? }] }`. Status (on track, at risk, off) is **computed** from current, target, direction and thresholds, never taken from the caller; the biggest relative gap at depth 2 is highlighted for exec. Tree layout TB, each box with value rows.
- `raci`: `{ title, takeaway?, letters?: [str] (R, A, C, I), roles: [{ id, label }] (<=12), activities: [{ id, label, assign: [{ role, letters: str<=4 }] }], reports?: [{ role, to }] }`. Matrix (extends `comparison-matrix`), optional org tree above.

### B9. How the fields close the bake-off losses

| loss (sets)                                                                         | closed by                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| class fields, types, multiplicity (class model x2: 0 of 10)                         | `Node.draw.compartments` filled by `dress` from the types analyzer's existing `field:`/`method:` attrs; `Edge.draw.endLabels` for multiplicity; `triangle-hollow`/`diamond` ends (M2, M3) |
| ports, exposure, entry point (compose x2)                                           | `compartments` port rows from infra attrs; `ports` + `exposed` in `architecture`                                                                                                          |
| sync vs async, legend (order service, grocery engineer, event mesh)                 | `mode` to line style; generated legend                                                                                                                                                    |
| numbered key flow, wrong count (order service)                                      | `step` badges + `containers-steps-contiguous`; the count itself is the author's fact (see risks)                                                                                          |
| titles and takeaways (grocery exec, revenue exec, discount engineer, edit distance) | `title`/`takeaway` on every spec and `Graph.draw`; `common-takeaway-title`                                                                                                                |
| escalation owner, SLA, manual queue (purchase approval)                             | `timer` boundary events with `after`, `sla`, `queue` node, `audiences: ["ops"]`                                                                                                           |
| what stops when down, watch list (event mesh ops)                                   | `impactIfDown` notes; `events-ops-row-per-consumer` (later-wave `architecture` view)                                                                                                      |
| notes and callouts (several)                                                        | `notes` on any element or relation, drawn with a leader                                                                                                                                   |
| shapes for person, store, queue, start/end (maker logs)                             | `type` to `shape` mapping                                                                                                                                                                 |

### B10. Complete example: order platform, engineer and newcomer views

```json
{
  "kind": "architecture",
  "audience": ["engineer", "newcomer"],
  "spec": {
    "title": "Order platform: container view",
    "takeaway": "An order is accepted synchronously, then reserved and paid through events",
    "subject": "Order platform",
    "boundaries": [
      { "id": "public", "label": "Public zone", "type": "network", "order": 0 },
      { "id": "dmz", "label": "DMZ", "type": "network", "order": 1 },
      { "id": "internal", "label": "Internal network", "type": "network", "order": 2 },
      { "id": "ext", "label": "External", "type": "trust-zone", "order": 3 }
    ],
    "elements": [
      {
        "id": "shop",
        "label": "Web shop",
        "type": "app",
        "tech": "React SPA",
        "description": "Lets shoppers place and track orders",
        "boundary": "public"
      },
      {
        "id": "gw",
        "label": "API gateway",
        "type": "gateway",
        "description": "Routes and authenticates requests",
        "boundary": "dmz"
      },
      {
        "id": "order",
        "label": "Order service",
        "type": "service",
        "tech": "Spring Boot",
        "description": "Owns orders and their status",
        "boundary": "internal"
      },
      {
        "id": "pay",
        "label": "Payment service",
        "type": "service",
        "tech": "Spring Boot",
        "description": "Captures payments",
        "boundary": "internal"
      },
      {
        "id": "inv",
        "label": "Inventory service",
        "type": "service",
        "tech": "Spring Boot",
        "description": "Reserves stock",
        "boundary": "internal"
      },
      {
        "id": "wf",
        "label": "Workflow engine",
        "type": "workflow",
        "tech": "BPMN engine",
        "description": "Runs the order approval process",
        "boundary": "internal"
      },
      {
        "id": "broker",
        "label": "Event broker",
        "type": "broker",
        "tech": "topics, guaranteed delivery",
        "description": "Carries order, stock and payment events",
        "boundary": "internal"
      },
      {
        "id": "orderdb",
        "label": "Order database",
        "type": "datastore",
        "tech": "PostgreSQL",
        "description": "Orders",
        "boundary": "internal"
      },
      {
        "id": "invdb",
        "label": "Inventory database",
        "type": "datastore",
        "tech": "PostgreSQL",
        "description": "Stock levels",
        "boundary": "internal"
      },
      {
        "id": "wh",
        "label": "Reporting warehouse",
        "type": "storage",
        "description": "Order history for reports",
        "boundary": "internal",
        "audiences": ["engineer"]
      },
      {
        "id": "psp",
        "label": "Payment provider",
        "type": "external",
        "description": "Card payments",
        "boundary": "ext"
      },
      {
        "id": "idp",
        "label": "Identity provider",
        "type": "external",
        "tech": "OpenID Connect",
        "description": "Signs users in",
        "boundary": "ext"
      }
    ],
    "relations": [
      {
        "id": "r1",
        "from": "shop",
        "to": "gw",
        "label": "place order",
        "mode": "sync",
        "tech": "HTTPS",
        "step": 1
      },
      {
        "id": "r2",
        "from": "gw",
        "to": "order",
        "label": "create order",
        "mode": "sync",
        "tech": "REST",
        "step": 2
      },
      {
        "id": "r3",
        "from": "order",
        "to": "wf",
        "label": "start approval",
        "mode": "sync",
        "tech": "REST",
        "step": 3
      },
      {
        "id": "r4",
        "from": "order",
        "to": "broker",
        "label": "publish",
        "mode": "async",
        "event": "order.created",
        "step": 4
      },
      {
        "id": "r5",
        "from": "broker",
        "to": "inv",
        "label": "consume",
        "mode": "async",
        "event": "order.created"
      },
      {
        "id": "r6",
        "from": "inv",
        "to": "broker",
        "label": "publish",
        "mode": "async",
        "event": "stock.reserved or stock.failed",
        "step": 5
      },
      {
        "id": "r7",
        "from": "broker",
        "to": "pay",
        "label": "consume",
        "mode": "async",
        "event": "stock.reserved"
      },
      {
        "id": "r8",
        "from": "pay",
        "to": "psp",
        "label": "capture payment",
        "mode": "sync",
        "tech": "HTTPS",
        "step": 6
      },
      {
        "id": "r9",
        "from": "pay",
        "to": "broker",
        "label": "publish",
        "mode": "async",
        "event": "payment.captured or payment.failed",
        "step": 7
      },
      {
        "id": "r10",
        "from": "broker",
        "to": "order",
        "label": "consume outcomes",
        "mode": "async",
        "event": "stock.failed, payment.*"
      },
      {
        "id": "r11",
        "from": "order",
        "to": "orderdb",
        "label": "read and write orders",
        "mode": "sync",
        "tech": "JDBC"
      },
      {
        "id": "r12",
        "from": "inv",
        "to": "invdb",
        "label": "read and write stock",
        "mode": "sync",
        "tech": "JDBC"
      },
      {
        "id": "r13",
        "from": "orderdb",
        "to": "wh",
        "label": "copy orders",
        "mode": "data",
        "frequency": "nightly",
        "audiences": ["engineer"]
      },
      {
        "id": "r14",
        "from": "gw",
        "to": "idp",
        "label": "check tokens",
        "mode": "sync",
        "tech": "OIDC"
      }
    ],
    "highlight": { "steps": true, "caption": "place order to payment captured, 7 steps" },
    "notes": [{ "on": "order", "text": "Each service owns its database" }]
  }
}
```

Picture implied (engineer view): title bar "Order platform: container view" with the takeaway as the action line; four dashed tinted zones as columns left to right (Public, DMZ, Internal, External); web shop yellow, gateway an orange hexagon, three blue services with `[Spring Boot]` second lines and a responsibility row, the workflow engine violet, the broker a tall green bar in the middle of the internal zone with one short dashed line per publisher and consumer labelled with the event name, two grey cylinders, the warehouse grey with a dotted "copy orders, nightly" line, two grey external boxes tagged "external"; red badges 1 to 7 on the key flow, other lines muted; a note on the order service; legend: "Solid = synchronous call. Dashed = event. Dotted = batch copy. Red numbers = place order to payment captured, 7 steps." Newcomer view: same picture without the warehouse and its copy line (11 nodes, cap 12), protocols kept, the gateway's hexagon explained in the legend.

## C. Content-check catalog

**Format.** Each result item: `{ code, severity: "error"|"warn"|"info", path: "spec.relations[3].tech", hint }`. `error` = the picture would state something false, contradictory or unreadable; `warn` = a must-show element is missing; `info` = advice. Codes are the card check ids (unique across cards) plus the `spec-` and `layout-` rules below. The hint is a fixed sentence per code (no user text). Results sorted by path order, then code; at most 50 items, plus `counts` per severity and `truncated` with the number cut. Returned in every `render_diagram` result for authored kinds and by `validate_diagram {kind, source, audience?}` (spec-only rules). Phase: **S** = spec only (cheap, runs in validate), **L** = needs layout (render only).

Word lists (verbs, imperative verbs, past participles, protocol words, database words, org-unit words, acronyms) are fixed English lists in `src/authoring/words.ts`, matched on lowercased ASCII tokens by code-unit comparison; they produce `warn` or `info`, never `error`.

### C1. Common (every kind)

| code                            | sev   | path                    | audiences                      | ph   | fix hint                                                                             |
| ------------------------------- | ----- | ----------------------- | ------------------------------ | ---- | ------------------------------------------------------------------------------------ |
| common-takeaway-title           | warn  | spec.takeaway           | exec, business, external       | S    | Add a takeaway: one sentence with a verb that states the point.                      |
| common-count-within-density     | warn  | spec.elements           | all                            | S    | Too many elements for this audience: hide some for this view or split the diagram.   |
| common-element-label            | error | spec.<items>[i].label   | all                            | S    | Give every element a label.                                                          |
| common-legend-when-styles       | warn  | spec.legend             | all                            | S    | Keep legend auto: more than one shape or line style is drawn.                        |
| common-no-colour-only           | error | spec.legend             | all                            | S    | Do not turn off the legend or tags while meaning is carried by colour.               |
| common-no-jargon-for-audience   | warn  | spec.<items>[i].label   | exec, business, external       | S    | Replace the path, class name or protocol word with plain words, or set a view label. |
| common-no-orphans               | warn  | spec.elements[i]        | all (not capability-map, raci) | S    | Connect the element or remove it.                                                    |
| common-relation-label-not-vague | warn  | spec.relations[i].label | all                            | S    | Say what flows ("place order"), not "uses", "calls" or "data".                       |
| common-unique-labels            | warn  | spec.elements[i].label  | all                            | S    | Two elements of the same type share a label; make them distinct.                     |
| common-contrast                 | error | (theme)                 | all                            | test | Enforced by theme tests, not at runtime.                                             |

### C2. Spec mechanics and views (new)

| code                        | sev   | path                   | audiences           | ph  | fix hint                                                             |
| --------------------------- | ----- | ---------------------- | ------------------- | --- | -------------------------------------------------------------------- |
| spec-title-missing          | warn  | spec.title             | all                 | S   | Add a title naming the scope.                                        |
| spec-view-hidden-step       | info  | spec.relations[i].step | context-level views | S   | Steps were hidden in this view because collapsing broke their order. |
| spec-view-empty             | error | spec.views[i]          | the view's          | S   | This view hides every element; check audiences and hide.             |
| spec-audience-unused        | info  | spec.views[i].audience | the view's          | S   | A view is defined for an audience that was not requested.            |
| spec-ref-unchecked          | info  | spec.<items>[i].ref    | all                 | S   | Refs are recorded but not yet checked against the code.              |
| spec-note-long              | info  | spec.notes[i].text     | exec, external      | S   | Keep notes under 12 words for this audience.                         |
| spec-highlight-unknown-step | warn  | spec.highlight         | all                 | S   | Highlight by steps is set but no relation has a step.                |
| spec-glossary-missing       | warn  | spec.notes             | newcomer, learner   | S   | Explain each acronym in a note or the description.                   |

### C3. architecture (context and container cards)

| code                               | sev   | path                         | audiences                | ph      | fix hint                                                                  |
| ---------------------------------- | ----- | ---------------------------- | ------------------------ | ------- | ------------------------------------------------------------------------- |
| context-single-system              | error | spec.elements                | context level            | S       | Exactly one element of type system, not external.                         |
| context-has-person                 | warn  | spec.elements                | context level            | S       | Add the people who use the system (type person).                          |
| context-external-marked            | warn  | spec.elements[i].type        | context level            | S       | Mark outside systems with type external.                                  |
| context-no-internals               | warn  | spec.elements[i].type        | context level            | S       | Context views show no services, stores or queues; use level container.    |
| context-has-boundary               | info  | spec.boundaries              | context level            | S       | A boundary is drawn around the system automatically; add one to name it.  |
| context-relation-has-flow          | warn  | spec.relations[i].label      | context level            | S       | Use at least two words: what flows.                                       |
| context-relation-touches-system    | warn  | spec.relations[i]            | context level            | S       | Context relations start or end at the system.                             |
| context-exec-no-tech               | warn  | spec.relations[i].label      | exec, business, external | S       | Remove protocol words from the label; put them in tech.                   |
| containers-element-has-tech        | warn  | spec.elements[i].tech        | engineer, ops            | S       | Add tech (e.g. "Spring Boot") to services, apps, stores and queues.       |
| containers-element-has-description | warn  | spec.elements[i].description | engineer, newcomer, ops  | S       | Add a one-line responsibility.                                            |
| containers-relation-has-mode       | error | spec.relations[i].mode       | all                      | S       | Schema default is none; say sync, async, data or depends.                 |
| containers-relation-has-tech       | warn  | spec.relations[i].tech       | engineer                 | S       | Add the protocol between internal elements.                               |
| containers-async-has-event         | warn  | spec.relations[i].event      | engineer, ops            | S       | Name the event on every async relation.                                   |
| containers-steps-contiguous        | error | spec.relations[i].step       | all                      | S       | Step numbers must run 1..n with no gap or duplicate.                      |
| containers-store-shape             | warn  | spec.elements[i].type        | all                      | S       | A database by name or tech: use type datastore, cache or storage.         |
| containers-no-code-level           | error | spec.elements[i]             | all                      | S       | No classes or files next to containers; use a class or call diagram.      |
| containers-legend-covers-styles    | error | spec.legend                  | all                      | S       | Covered by legend auto; error only when legend is none and styles differ. |
| containers-refs-exist              | warn  | spec.elements[i].ref         | engineer                 | S (13f) | The ref does not resolve inside the allowed roots.                        |

(`containers-relation-has-mode` is a schema requirement in this design; the code stays so the card and catalog match.)

### C4. process

| code                     | sev   | path                | audiences | ph  | fix hint                                                             |
| ------------------------ | ----- | ------------------- | --------- | --- | -------------------------------------------------------------------- |
| process-has-start-end    | error | spec.nodes          | all       | S   | Add a start event and at least one end event.                        |
| process-end-reachable    | error | spec.nodes[i]       | all       | S   | This node is not on a path from a start to an end.                   |
| process-gateway-labelled | warn  | spec.flows[i].label | all       | S   | Give the gateway a question and each outgoing flow a distinct label. |
| process-parallel-joined  | warn  | spec.nodes[i]       | all       | S   | Join each parallel split with a parallel join.                       |
| process-step-in-one-lane | error | spec.nodes[i].lane  | all       | S   | Every node belongs to one lane (schema; kept for the card).          |
| process-step-verb-object | warn  | spec.nodes[i].label | all       | S   | Write tasks as verb plus object ("Approve request").                 |
| process-timer-catching   | error | spec.nodes[i]       | all       | S   | Timers wait (boundary or intermediate catch); they do not throw.     |
| process-wait-has-sla     | warn  | spec.nodes[i].sla   | ops       | S   | Give each user task an SLA or a timer boundary event.                |

### C5. decision

| code                            | sev   | path           | audiences | ph  | fix hint                                                                       |
| ------------------------------- | ----- | -------------- | --------- | --- | ------------------------------------------------------------------------------ |
| decision-hit-policy-stated      | error | spec.hitPolicy | all       | S   | Schema-required; kept for the card.                                            |
| decision-default-present        | warn  | spec.otherwise | all       | S   | Add an otherwise row or a catch-all last rule.                                 |
| decision-unique-disjoint        | error | spec.rules[i]  | all       | S   | Under Unique these two rules overlap; the first counterexample is in `detail`. |
| decision-any-consistent         | error | spec.rules[i]  | all       | S   | Under Any, overlapping rules must give equal outputs.                          |
| decision-unreachable-rule       | warn  | spec.rules[i]  | all       | S   | Under First this rule never applies: earlier rules cover it.                   |
| decision-domain-complete        | warn  | spec.inputs    | all       | S   | Some input combinations match no rule; see `detail` (up to 10).                |
| decision-collect-single-output  | error | spec.outputs   | all       | S   | Collect with aggregation needs exactly one output.                             |
| decision-form-by-size           | info  | spec.form      | all       | S   | More than 3 inputs read better as a table.                                     |
| decision-inputs-limit           | warn  | spec.inputs    | all       | S   | More than 6 inputs: split into chained tables.                                 |
| decision-tree-branches-labelled | warn  | spec.rules     | all       | S   | Each tree branch needs a distinct condition (follows from rules).              |

`detail` (decision rules only) holds structured counterexamples: `{ cells: [{ input, value | range }] }`, values taken from the spec's own domains (no free text).

**Cost bounds.** Each number input is cut into elementary intervals at every threshold any rule uses (k thresholds give 2k+1 cells); enum and boolean inputs use their declared values. Overlap and Any checks are pairwise box intersection: O(rules^2 x inputs), at most 200^2 x 8 = 320k comparisons. Completeness and First-reachability enumerate the cell product only while cells x rules is at most 2,000,000 and inside a 200 ms slice of the call budget; beyond that the check returns `info` `decision-domain-complete` with `detail: { skipped: "too-large" }` and is reported in `truncated`. Enumeration order is fixed (inputs in spec order, cells ascending), so the counterexamples are deterministic. Inputs without a finite domain (enum without `values`) skip completeness with an `info`.

### C6. lifecycle

| code                         | sev   | path                      | audiences          | ph  | fix hint                                                                         |
| ---------------------------- | ----- | ------------------------- | ------------------ | --- | -------------------------------------------------------------------------------- |
| lifecycle-initial-per-region | error | spec.initial              | all                | S   | Exactly one initial state (schema; kept for the card).                           |
| lifecycle-reachable          | error | spec.states[i]            | all                | S   | No transition leads to this state from the initial one.                          |
| lifecycle-no-dead-end        | error | spec.states[i]            | all                | S   | A non-final state needs an outgoing transition, or mark it final.                |
| lifecycle-final-marked       | warn  | spec.states               | all                | S   | Mark at least one final state, or give noFinalReason.                            |
| lifecycle-deterministic      | error | spec.transitions[i]       | all                | S   | Two transitions from this state have the same event and no distinguishing guard. |
| lifecycle-transition-event   | error | spec.transitions[i].event | all                | S   | Schema-required; kept for the card.                                              |
| lifecycle-state-names        | warn  | spec.states[i].label      | all                | S   | Name states as nouns or adjectives ("Paid"), not commands.                       |
| lifecycle-trigger-stated     | warn  | spec.transitions[i].by    | business, external | S   | Say who or what triggers the transition.                                         |

### C7. journey, capability-map, kpi-tree, raci (second wave)

| code                        | sev   | path                               | audiences      | ph  | fix hint                                                        |
| --------------------------- | ----- | ---------------------------------- | -------------- | --- | --------------------------------------------------------------- |
| journey-single-actor        | error | spec.actor                         | all            | S   | One actor per journey (schema).                                 |
| journey-stage-count         | warn  | spec.stages                        | all            | S   | Use 2 to 7 stages.                                              |
| journey-card-placed         | error | spec.cards[i]                      | all            | S   | Each card has one existing stage and row (schema).              |
| journey-goal-stated         | warn  | spec.goal                          | all            | S   | State the actor's goal (and the business goal for a blueprint). |
| journey-owner-per-stage     | warn  | spec.stages[i].owner               | business       | S   | Name an owner per stage.                                        |
| journey-pain-has-stage      | error | spec.cards[i]                      | all            | S   | Pain points and opportunities sit in a stage.                   |
| journey-blueprint-rows      | error | spec.cards                         | blueprint      | S   | Fixed by the layout; kept for the card.                         |
| journey-blueprint-lines     | error | (layout)                           | blueprint      | S   | Fixed by the layout; kept for the card.                         |
| capability-l1-count         | warn  | spec.areas                         | all            | S   | Use 2 to 7 level 1 areas.                                       |
| capability-l2-in-l1         | error | spec.areas                         | all            | S   | Fixed by the nesting (schema).                                  |
| capability-heat-on-every-l2 | warn  | spec.areas[i].capabilities[j].heat | all            | S   | Give every capability a heat level, or none at all.             |
| capability-heat-legend      | error | spec.measure                       | all            | S   | Name the measure and its levels (schema when heat is used).     |
| capability-no-edges         | error | spec                               | all            | S   | Capability maps have no arrows (schema has none).               |
| capability-noun-phrase      | warn  | ...capabilities[j].label           | all            | S   | Name capabilities as nouns ("Order management").                |
| capability-no-org-units     | warn  | ...capabilities[j].label           | all            | S   | Capabilities are not departments.                               |
| kpi-single-root             | error | spec.nodes                         | all            | S   | Exactly one root; every other node has one parent.              |
| kpi-current-and-target      | error | spec.nodes[i]                      | all            | S   | Schema-required.                                                |
| kpi-direction-stated        | info  | spec.nodes[i].better               | all            | S   | Mark lower-is-better metrics (default higher).                  |
| kpi-owner-on-drivers        | warn  | spec.nodes[i].owner                | exec, business | S   | Name an owner for each driver.                                  |
| kpi-relation-stated         | warn  | spec.nodes[i].combine              | all            | S   | Say how the children combine (sum, product, rate).              |
| kpi-depth                   | warn  | spec.nodes                         | exec           | S   | Keep the exec tree to 3 levels.                                 |
| kpi-status-consistent       | info  | spec.nodes[i]                      | all            | S   | Status is computed; a caller status is ignored.                 |
| kpi-status-legend           | error | (legend)                           | all            | S   | Covered by the generated legend.                                |
| raci-letter-valid           | error | spec.activities[i].assign[j]       | all            | S   | Use only the declared letters.                                  |
| raci-one-accountable        | warn  | spec.activities[i]                 | all            | S   | Exactly one A per activity.                                     |
| raci-responsible-present    | warn  | spec.activities[i]                 | all            | S   | At least one R per activity.                                    |
| raci-role-used              | warn  | spec.roles[i]                      | all            | S   | This role has no letter; remove the column.                     |
| raci-role-count             | warn  | spec.roles                         | all            | S   | More than 8 roles: split the matrix.                            |
| raci-legend                 | error | (legend)                           | all            | S   | Covered by the generated legend.                                |
| org-single-manager          | error | spec.reports[i]                    | all            | S   | A role reports to one manager.                                  |
| org-tree-acyclic            | error | spec.reports                       | all            | S   | Reporting lines form a cycle.                                   |

Checks of the other cards (deployment, data-flow, event-driven-map, authored-sequence) run on the same engine when those views ship; their codes and rules are the cards' JSON blocks.

### C8. Post-layout (render only, all kinds)

| code                    | sev   | path              | audiences | fix hint                                                                             |
| ----------------------- | ----- | ----------------- | --------- | ------------------------------------------------------------------------------------ |
| layout-min-font         | warn  | (picture)         | all       | Text below the profile minimum after fitting; reduce elements or use a larger frame. |
| layout-labels-shortened | warn  | spec.<item>       | all       | N labels were shortened; full text is in the tooltip and source.                     |
| layout-crossings        | warn  | (picture)         | all       | More than max(3, edges/5) crossings; reorder boundaries or hide relations.           |
| layout-aspect           | warn  | (picture)         | all       | Wider than 3:1 or taller than 1:3 for the frame; switch flow or split.               |
| layout-label-overlap    | error | spec.relations[i] | all       | An edge label overlaps a box or another label.                                       |
| layout-hub-bundled      | info  | spec.elements[i]  | all       | Many lines meet here; it is drawn as a hub bar.                                      |
| layout-legend-fits      | error | (picture)         | all       | The legend does not fit the frame (renderer bug; reported, never hidden).            |

Bounds for all checks: every rule is a single pass over indexed maps (O(n + e) or O(n log n)); reachability is one BFS from starts and one reverse BFS from ends; crossings use a sweep over straight segment pairs capped at 200,000 pairs, else `truncated`. The whole check stage gets a 10% slice of the call's time budget; a check that runs out reports `truncated` instead of passing.

## D. Milestones

Ordered by bake-off answers recovered per effort, following `match-the-rivals.md` section 4 (its items 1, 2, 3, 4, 5 map to D1, D2, D3, D7, D7; its item 6 is split: per-audience views go to D4 because the spec format must carry audience from the first semantic kind; sequence frames stay with match-the-rivals; item 7, `.excalidraw` export, is out of this plan). Each milestone: plan file, tests first from `docs/knowledge/spec/`, analyzer-invariants style harness for the lowering, one black-box writer, independent Opus review of the riskiest part, goldens only through `snapshots:update`.

| #   | milestone                                                                | scope                                                                                                                                                                                 | files owned                                                                                                                   | tests first                                                                                                                                                                             | size | depends | answers in reach                                                           |
| --- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------- | -------------------------------------------------------------------------- |
| D1  | **Draw block, content fields**                                           | IR `draw` (graph title/takeaway/legend/notes; node subtitle, badge, emphasis; edge style, step, emphasis); generated legend; title bar; schema export; both renderers (Graphviz, ELK) | `src/ir/schema.ts` (additive), `src/render/draw/*`, `schema/graph-ir.schema.json` (via export), `docs/knowledge/ir-schema.md` | old IR files byte-identical renders; strict rejection inside `draw`; hostile text in title/notes renders to PNG; legend lists exactly what is drawn                                     | M    | none    | about 8 (titles, legend, sync/async, steps)                                |
| D2  | **Compartments and ports**                                               | `compartments` + `endLabels`; `dress` step: class attrs to field and method rows, ER columns with keys, infra ports                                                                   | `src/render/dress.ts`, `src/render/draw/compartments.ts`                                                                      | class fixture shows every field with type and visibility; members cap reported; ports from compose fixture; analyzer IR unchanged                                                       | M    | D1      | about 13 (class x2, compose)                                               |
| D3  | **Shape and line vocabulary**                                            | `shape`, `role` palette, `head`/`tail` ends in Graphviz, ELK and the kit; one shared mapping table                                                                                    | `src/render/draw/shapes.ts`, `src/render/theme.ts` (palette tokens)                                                           | each shape and end in light and dark goldens; contrast 4.5:1 per role; no colour-only meaning                                                                                           | M    | D1      | about 4                                                                    |
| D4  | **`architecture` kind, profiles, views, check engine**                   | spec B4, profiles A, projection, lowering to IR, checks C1 to C3, `audience` on `render_diagram`, `validate_diagram`, `diagram_catalog`; cards served as data                         | `src/authoring/{profiles,words,checks,project}.ts`, `src/diagrams/architecture.ts`, `src/authoring/cards/*.json`              | per-check positive and negative fixtures; one spec, two audiences, stable colours and ids; context collapse; determinism; tool-definition growth under 600 tokens (context-budget test) | L    | D1, D3  | about 6 (order service, grocery x2, event mesh engineer)                   |
| D5  | **`process` kind with lane layout**                                      | spec B5, lane layout (x from layered ranks, y by lane band, rework loops below), boundary events on borders, checks C4                                                                | `src/diagrams/process.ts`, `src/render/lanes.ts`                                                                              | spike first: lanes on the purchase-approval fixture with 18 nodes within 16:9; reachability on cyclic rework; no node outside its band                                                  | L    | D3, D4  | about 3 (purchase approval x2)                                             |
| D6  | **`decision` and `lifecycle` kinds**                                     | specs B6, B7; DMN table and small tree; state notation (initial, final bullseye, choice, timer); checks C5, C6 with bounded completeness                                              | `src/diagrams/decision.ts`, `src/diagrams/lifecycle.ts`, `src/authoring/dmn.ts`                                               | overlap and gap counterexamples on hand-made tables; adversarial 200 rules x 8 inputs stays inside the slice; deterministic counterexamples                                             | M    | D3, D4  | about 2 (discount engineer); protects 10 already won                       |
| D7  | **Board style and layout polish** (after the Phase 4 mocks are approved) | `board` style; zones in flow order; hub bar; aspect target; post-layout checks C8                                                                                                     | `src/render/styles/board.ts`, `src/render/layout-polish.ts`, `src/authoring/layout-checks.ts`                                 | owner eye check on mocks; goldens per style; crossings and aspect checks on adversarial wide graphs                                                                                     | L    | D1-D4   | about 8 (unreadable answers)                                               |
| D8  | **Second-wave kinds**                                                    | `journey`, `capability-map`, `kpi-tree`, `raci` on the kit; checks C7; questions for the three unquestioned scenarios first                                                           | `src/diagrams/{journey,capability-map,kpi-tree,raci}.ts`                                                                      | computed KPI status; RACI letter rules; grid fit at the caps                                                                                                                            | M    | D4      | new sets (auth-bank-capabilities, auth-subscription-kpis, a RACI scenario) |

**Acceptance test (end of D7, again after D8).** Re-run the bake-off unchanged (`work/review/bakeoff/`: same 95 questions, blind judge prompt, question-wise grading with neutral labels across all four conditions). Our maker gets the plugin, the catalog cards and the request, never the questions. Targets: at least 85% and at least the best rival (91% today); class sets 4 of 5 or better; zero must-show items missing in the final pictures; "first try good" at least equal to the rivals. Cheap interim checks after D2 (class and compose sets only), D4 (order service, grocery) and D5 (purchase approval), judged with the same prompts. Run one extra condition "plugin without catalog cards" once, to separate what the checks add from what the drawing adds.

**Risks.**

- _Lane layout_ (D5) is new layout code and the most likely to slip; spike before committing to the milestone size; fallback is ELK layered with lanes as ordered bands and no cross-lane compaction.
- _Spec weight_: more fields can lower first-try success. Every field except ids, labels, `type` and `mode` is optional with a drawn default; measure first-try success in the re-run.
- _Checks test form, not facts_: the bake-off's 8-instead-of-7 steps would pass `containers-steps-contiguous`. Grounding (13f) and the takeaway are the author's job; do not claim otherwise.
- _Word-list heuristics_ are English-only and fuzzy; they never exceed `warn`.
- _Contract change_: an older server rejects IR files with `draw` (strict). Acceptable inside one product; documented in `ir-schema.md`.
- _Tool-definition growth_ is guarded by the context-budget test; kinds and profiles are explained in the catalog, not in descriptions.
- _Overfitting to 12 scenarios_: D8 adds question sets first; the second bake-off round adds repository-scale questions.

## E. Open decisions for the owner

| #   | decision                                                                                       | recommendation                                                                                                                                                      |
| --- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1  | IR change: additive `draw` in version 1, or a version 2                                        | **Additive in version 1.** Old files stay valid; the server is the only reader.                                                                                     |
| E2  | Do content `error`s block a render?                                                            | **No.** Draw and report; the skill asks for one fix round. A blocking `strict` flag can come later if agents ignore errors.                                         |
| E3  | Multiple audiences in one call (`audience: [..]`, one file set per view, preview of the first) | **Yes**, at most 3 views per call: it is the feature no rival had.                                                                                                  |
| E4  | Profile numbers: exec 9, business 12 work items, fonts as in A                                 | **Accept as starting values**; the re-run measures them.                                                                                                            |
| E5  | System context as an `architecture` level instead of its own kind                              | **Yes** (one spec, exec context and engineer container views from it). Catalog keeps `system-context` as an id that points to `architecture` with `level: context`. |
| E6  | First-wave order: architecture, process, decision plus lifecycle, then the second wave         | **Yes**, ordered by measured losses; second-wave kinds only after their question sets exist.                                                                        |
| E7  | Board style font (keep DejaVu Sans or vet a new sans)                                          | Owner's taste; decide at the Phase 4 mocks. Recommend keeping DejaVu Sans unless the mocks show a clear gain (a new font needs dep vetting).                        |

## F. Design checked against three bake-off scenarios

### F1. Grocery context, exec view (`auth-grocery-context`)

Spec: `architecture`, `level: "context"`, `subject: "FreshCart"`, `audience: ["exec", "engineer"]`; elements: FreshCart (system), Shopper, Store picker, Support agent (person), Payment provider, Delivery partner, Loyalty program, Store inventory system (`description: "run by the stores' own IT"`), Notification service (external); 9 relations with `mode` and `tech` (engineer); `views: [{ audience: "exec", takeaway: "FreshCart depends on four outside partners for every order; delivery is the riskiest", highlight: { elements: ["delivery"], caption: "riskiest dependency" } }]`; `notes: [{ on: "inventory", text: "read every 5 minutes" }]`.

Lazy first draft and its checks: no takeaway (`common-takeaway-title`, exec); Notification service typed `service` (`context-external-marked`, `context-no-internals`); labels "uses" (`common-relation-label-not-vague`); a label "via REST API" in the exec view (`context-exec-no-tech`); no mode on relations (schema error under this design).

Picture (exec): title bar with the takeaway; three person shapes left, FreshCart as one large blue box inside a named boundary, five grey boxes tagged "external" right; the delivery partner in the accent colour with the note "riskiest dependency"; 9 lines labelled with what flows, no protocols (tech hidden); legend "Person shape = user role. Grey with tag = outside FreshCart. Red = riskiest dependency." 9 nodes (cap 9), 20 px body on a 16:9 frame. All five exec questions answerable; the engineer view adds `[HTTPS]`, `[poll, every 5 min]` and sync/async line styles from the same spec.

### F2. Order service, engineer view (`auth-order-service`)

Spec: section B10.

Lazy first draft and its checks: payment and inventory services without `tech` (`containers-element-has-tech`); the order database typed `service` with tech PostgreSQL (`containers-store-shape`); an async relation without `event` (`containers-async-has-event`); steps 1, 2, 4 (`containers-steps-contiguous`, error); a relation labelled "calls" (`common-relation-label-not-vague`); no boundaries (no rule in this view; zones question unanswerable, so `context-has-boundary`-style info is extended as `spec-` info only if the card requires boundaries: add `containers-has-boundary` (warn) to the D4 catalog; this gap was found by this walk-through). After layout: broker hub drawn as a bar (`layout-hub-bundled`, info).

Picture: as described under B10. All five engineer questions answerable (sync payment call, event names on dashed lines, zones as columns, nightly dotted copy, 7 red badges). What the checks cannot catch: a wrong step count that is still contiguous.

### F3. Purchase approval, business view (`auth-purchase-approval`)

Spec: `process`, `audience: ["business", "ops"]`; lanes requester, line manager, finance (role), procurement system (system); nodes: start "Request submitted", system-task "Check budget", xor "Within budget?" (outcomes "yes", "over budget"), task "Revise request", end "Request cancelled" (neutral), xor "Amount 5,000 EUR or more?", user-task "Approve request" (line manager, `sla: "2 working days"`), timer boundaries on it (`after: "2 days"`, non-interrupting, to message "Send reminder"; `after: "5 days"`, to user-task "Decide on escalation" in the line manager lane labelled "manager's manager"), user-task "Approve request" (finance, same timers), system-task "Create purchase order", error boundary on it to `queue` "Manual queue" (`audiences: ["ops"]`), task "Send order to supplier", ends "Purchase order sent" (success) and "Request rejected" (failure) after task "Notify requester"; rework flow from "Revise request" back to "Check budget" (`kind: "rework"`).

Lazy first draft and its checks: task labels "Budget", "Finance" (`process-step-verb-object`); the amount gateway with unlabelled flows (`process-gateway-labelled`); no end for the cancel path (`process-end-reachable` on "Revise request"); escalation drawn as a throwing timer (`process-timer-catching`, error); user tasks without SLA in the ops view (`process-wait-has-sla`); 14 work items in the business view (`common-count-within-density`, cap 12 work items) with a hint to hide the reminder task for business.

Picture (business): title bar "Purchase approval: line manager approves under 5,000 EUR, finance also above"; four horizontal lanes; start circle, budget diamond with the dashed rework loop under it, the amount diamond with "under 5,000 EUR" and "5,000 EUR or more" outcomes; approval tasks with "SLA 2 working days" second lines and clock markers on their borders labelled "2 days: reminder", "5 days: escalate to manager's manager"; three thick end circles with words (sent, rejected, cancelled); legend for start, end, gateway, timer, rework. The ops view adds the error marker on "Create purchase order" and the manual queue shape in the procurement lane. All five business and five ops questions are answerable from these elements.

Finding from the walk-through, folded into D4: add `containers-has-boundary` (warn, engineer, newcomer, ops: at least one boundary when the subject has more than one network or trust zone) to C3.
