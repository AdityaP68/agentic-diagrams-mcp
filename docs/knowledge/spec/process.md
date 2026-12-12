# Process diagrams: BPMN essentials in lanes, lowered to the canvas, live checks

A new `render_diagram` kind `process`: the agent gives lanes (roles or systems), BPMN-style nodes (start, end, tasks, gateways, timer, message and error events, boundary events, queues) and flows; the server places every node on a canvas grid (lane = row, column = step along the longest path), lowers it to a canvas spec, draws it with the canvas layout, router and painter, and runs the process checks (`authored-diagrams.md` C4). No new layout code. Plan: `docs/plans/process-kind.md`. Canvas contract: `docs/knowledge/spec/authoring-canvas.md`. Engine and result format: `docs/knowledge/spec/lifecycle.md` section 3.

Paths are relative to the spec (`nodes[2].label`); `render_diagram` INVALID_INPUT issues prefix them with `spec.`; check items do not.

## 1. Spec (strict objects; unknown keys rejected)

```text
{ title: Text<=120, takeaway?: Text<=160, audience?: "business"|"engineer"|"ops" ("business"),
  lanes: [{ id: Id, label: Text<=40, kind?: "role"|"system" ("role") }]                     (1..12)
  nodes: [{ id: Id, lane: Id, type: Type, label?: Text<=60,
            attachedTo?: Id, interrupting?: boolean (true), after?: Text<=24,
            sla?: Text<=40, outcome?: "success"|"failure"|"neutral" ("neutral"), question?: Text<=80 }]  (1..60)
  flows: [{ from: Id, to: Id, label?: Text<=60, kind?: "sequence"|"message"|"rework" ("sequence") }]   (0..120) }
Type = "start"|"end"|"task"|"user-task"|"system-task"|"subprocess"|"xor"|"and"|"timer"|"message"|"error"|"queue"
Id   = ^[A-Za-z0-9_-]{1,56}$, unique across lanes and nodes together
Text = the existing label() rule: 1..N code points, not blank, no control, bidi, zero-width, U+2028/9 or non-characters
TaskType = task | user-task | system-task | subprocess;   Event = timer | message | error
```

Schema rules, all `INVALID_INPUT` at the exact path:

- Duplicate id across lanes and nodes: at the later `lanes[i].id` / `nodes[i].id` (lanes first). `nodes[i].lane` not a lane id: at that path. `flows[i].from` / `.to` not a node id: at that path.
- `label` is required for every type except `and`, and forbidden on `and` (drawn `+`): at `nodes[i].label`. A boundary event's label is at most 36 code points: at `nodes[i].label`.
- Field only for some types, else at that field's path: `attachedTo` and `interrupting` (Event only); `after` (timer only); `sla` (TaskType only); `outcome` (end only); `question` (xor only).
- A **boundary event** is an Event with `attachedTo`. `attachedTo` must name a TaskType node (else at `nodes[i].attachedTo`); its `lane` must equal the host's lane (else at `nodes[i].lane`); it has no incoming flow (at `flows[j].to`) and exactly one outgoing flow, of kind `sequence` and without `label` (the event names that path): none at `nodes[i]`, a second at the later `flows[j].from`, a wrong kind at `flows[j].kind`, a label at `flows[j].label`.
- An `end`, and an unattached `error` (an error end), has no outgoing flow: at `flows[j].from`. A `start` has no incoming flow: at `flows[j].to`.
- `views`, `notes`, `audiences`, `pools` and any other key not listed above are unknown keys (see C5).
- **Over-cap before zod:** the raw guard (20,000 values, depth 24: one issue at `(root)`), then `lanes` over 12, `nodes` over 60, `flows` over 120 in that order: exactly one issue at that key (`<= 60 nodes` and so on) and nothing else.
- **Too wide after placement** (section 2): more than 24 columns gives exactly one issue at `nodes`, expected `<= 24 columns`, hint `split the process: put a part in a subprocess`.

## 2. Lowering to a canvas spec (pure, `lowerProcess(spec)`, result shape in section 7 and C1)

Ids: lane `L` becomes row `lane-L`; node `N` becomes box `n-N`; columns `c0..ck`; flow `i` becomes edge `f<i>`; legend entries `k-<name>`. Prefixes keep every lowered id unique and inside the canvas `Id` rule (56 + 7 < 64). No id is built from a label.

Rows: one per lane in input order, `label` = lane label, `color: "grey"` for `kind: "system"` (row tints are not colour values for the canvas legend checks). Columns: unlabelled.

Columns (P1 placement):

1. Rank graph: the non-boundary nodes; an edge for every `sequence` flow between two of them, and for each boundary event `b` an edge `host(b) -> target` of its one flow. `rework` and `message` flows are not in it.
2. Back edges: depth-first search from each node in spec order, children in flow order; an edge to a node on the current path is a back edge and is left out (it is still drawn).
3. Order: repeatedly take the lowest-index node whose remaining predecessors are all placed.
4. `col(n)` = 0 without predecessors, else 1 + the largest predecessor column; while the cell (lane, col) holds a box, `col + 1`. Columns `c0` to the largest `col`.

Boxes, in spec order of the non-boundary nodes (boundary events are not boxes):

| type                        | shape      | label                | body                    | other                                          |
| --------------------------- | ---------- | -------------------- | ----------------------- | ---------------------------------------------- |
| start                       | `circle`   | label                |                         |                                                |
| end                         | `bullseye` | label                |                         | `success` green, `failure` red, `neutral` none |
| error (end)                 | `bullseye` | label                |                         | red                                            |
| task                        | `rounded`  | label                | `SLA: <sla>`            |                                                |
| user-task                   | `rounded`  | label                | `SLA: <sla>`            | blue                                           |
| system-task                 | `rounded`  | label                | `SLA: <sla>`            | teal                                           |
| subprocess                  | `box`      | label                | `SLA: <sla>`            | `strong: true`                                 |
| xor                         | `diamond`  | question, else label |                         |                                                |
| and                         | `diamond`  | `+`                  |                         |                                                |
| timer, message (unattached) | `circle`   | label                | `after <after>` (timer) |                                                |
| queue                       | `pill`     | label                |                         | `dashed: true`                                 |

Edges, one per flow, same index (`edges[k]` is `flows[k]`):

- `sequence`: solid, no colour. `rework`: `style: "dashed"`. `message`: `style: "dotted"`, `head: "open"`. Label = flow label.
- Flow out of a boundary event `b`: `from` = the host box, `exit: "s"`, `tail: "circle"` (the event sits on the host's lower border), `style: "thick"`, label = `b.label`, then one bracket group when it has a part: ` (` + parts joined by `, ` + `)`, parts `after <after>` (timer), then `continues` (`interrupting: false`). At most 80 code points by the caps above. Example: `No answer (after 2 days, continues)`.

Legend, generated (never authored), only the entries whose feature is used, in this order: `k-success` green `Ends in success`; `k-failure` red `Ends in failure or error`; `k-person` blue `Done by a person`; `k-system` teal `Done by a system`; `k-sub` shape `box` strong `Subprocess`; `k-queue` shape `pill` `Waits in a queue`; `k-rework` dashed `Goes back for rework`; `k-message` dotted `Message`; `k-exception` thick `Exception path (boundary event)`. No entry used: no `legend` key.

Graph: `title`, `takeaway` copied. **Invariant (tested):** every valid process spec lowers to a spec that `parseCanvas` accepts, and the canvas spec-phase codes give zero findings on it.

## 3. Result fields

`render_diagram` with `kind: "process"`: `{ kind, files, stats, checks, warnings?, preview? }`.

- `files`: svg, png, source; stem `process` (or `<name>-process`), then the content hash of (`process`, theme, parsed spec). Source `{ "diagram": "process", "spec": <parsed process spec> }`. A canvas patch with this source as `base` is refused (`diagram` is not `canvas`, existing rule).
- `stats: { lanes, nodes, flows, boundaryEvents, columns, width, height, crossings, truncatedLabels, pngWidth?, pngHeight?, durationMs }`; `nodes` counts boundary events too.
- `checks`: the process codes (section 4) plus the canvas layout-phase findings of the drawn canvas, with codes unchanged and paths mapped back (section 5); engine `counts`, `items` (first 10), `total`, sort and `checks-incomplete` as lifecycle section 3. Emit cap per rule: `2 x nodes + flows + lanes + 2`.
- `warnings`: `"<n> check error(s): see checks"`; the shortened-labels line when `truncatedLabels > 0`. Picture drawn despite errors.

`validate_diagram` with `kind: "process"`: `{ valid: counts.error === 0, kind: "process", stats: { lanes, nodes, flows, boundaryEvents, columns }, checks }`, process codes (plus `text-cut` for a side-panel text the renderer would cut), `items` first 100.

No id, label, question, SLA, `after` or other spec value appears in `checks`, `warnings` or `stats`.

## 4. Live check codes (spec phase, both tools)

`process-step-in-one-lane` is schema-enforced (section 1) and never fires. "Flow graph" = sequence and rework flows plus, for each boundary event, the link host -> event; message flows are not in it.

| code                       | sev   | path                                    | aud | rule                                                                                                                                                                                | hint (exact)                                                           |
| -------------------------- | ----- | --------------------------------------- | --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `process-has-start-end`    | error | `nodes`                                 | all | no `start`, or no `end` and no unattached `error`; one item                                                                                                                         | `Add a start event and at least one end event.`                        |
| `process-end-reachable`    | error | `nodes[i]`                              | all | node not reached from any start, or no end reached from it, in the flow graph; one item per node (not run when has-start-end fires)                                                 | `This node is not on a path from a start to an end.`                   |
| `process-gateway-labelled` | warn  | `nodes[i].question` or `flows[j].label` | all | an `xor` with 2 or more outgoing flows: no `question` (one item at the node); each outgoing flow without a label, or with a label equal to an earlier sibling's (one item per flow) | `Give the gateway a question and each outgoing flow a distinct label.` |
| `process-parallel-joined`  | warn  | `nodes[i]`                              | all | an `and` with 2 or more outgoing flows from which no `and` with 2 or more incoming flows is reachable in the flow graph                                                             | `Join each parallel split with a parallel join.`                       |
| `process-step-verb-object` | warn  | `nodes[i].label`                        | all | a TaskType label of one word, or whose first word (leading ASCII letters, lowercased) has 6 or more letters and ends in `tion`, `sion`, `ment`, `ance`, `ence` or `ing`             | `Write tasks as verb plus object ("Approve request").`                 |
| `process-timer-catching`   | error | `nodes[i]`                              | all | an unattached `timer` with no incoming flow (it waits for nothing)                                                                                                                  | `Timers wait (boundary or intermediate catch); they do not throw.`     |
| `process-wait-has-sla`     | warn  | `nodes[i].sla`                          | ops | a `user-task` with no `sla` and no attached timer                                                                                                                                   | `Give each user task an SLA or a timer boundary event.`                |

All rule work is linear or `O(nodes x (nodes + flows))` at most (parallel-joined: one breadth-first pass per split); adjacency built once with `Map`.

## 5. Canvas layout findings in process results (`render_diagram` only)

The worker's canvas findings of phase L (`canvas-text-clipped`, `canvas-label-overlap`, `canvas-crossings`, `canvas-route-fallback`, `canvas-port-crowded`, `canvas-arrow-through-box`) keep their code, severity and hint; paths and `related` are mapped: `boxes[i]` -> `nodes[j]` (the node of box `i`); `boxes[i].label` -> `nodes[j].label`, or `nodes[j].question` for an xor with a question; `boxes[i].body` -> `nodes[j].sla` or `nodes[j].after`; `edges[k]` and `edges[k].label` -> `flows[k]` / `flows[k].label`, but `nodes[b].label` for the label of a boundary flow; `edges` -> `flows`; `rows[i].label` -> `lanes[i].label`; `title`, `takeaway` unchanged; anything else (a lowering bug) -> `(root)`. Nothing is dropped. Canvas spec-phase findings cannot occur (section 2 invariant).

## 6. Fixtures

**PURCHASE** (zero findings in both tools, every audience, both themes; `stats.columns 7`, `stats.boundaryEvents 2`, `stats.lanes 3`, `stats.nodes 12`, `stats.flows 11`):

```json
{
  "title": "Purchase approval",
  "lanes": [
    { "id": "req", "label": "Requester" },
    { "id": "mgr", "label": "Manager" },
    { "id": "fin", "label": "Finance system", "kind": "system" }
  ],
  "nodes": [
    { "id": "start", "lane": "req", "type": "start", "label": "Need to buy something" },
    {
      "id": "submit",
      "lane": "req",
      "type": "user-task",
      "label": "Submit purchase request",
      "sla": "1 day"
    },
    {
      "id": "review",
      "lane": "mgr",
      "type": "user-task",
      "label": "Review request",
      "sla": "2 days"
    },
    {
      "id": "esc",
      "lane": "mgr",
      "type": "timer",
      "attachedTo": "review",
      "label": "No answer",
      "after": "2 days",
      "interrupting": false
    },
    { "id": "remind", "lane": "fin", "type": "system-task", "label": "Send reminder to manager" },
    {
      "id": "ok",
      "lane": "mgr",
      "type": "xor",
      "label": "Approved",
      "question": "Approve the purchase?"
    },
    { "id": "fix", "lane": "req", "type": "user-task", "label": "Revise request", "sla": "3 days" },
    { "id": "order", "lane": "fin", "type": "system-task", "label": "Place order" },
    {
      "id": "refused",
      "lane": "fin",
      "type": "error",
      "attachedTo": "order",
      "label": "Supplier refuses"
    },
    { "id": "done", "lane": "fin", "type": "end", "label": "Order placed", "outcome": "success" },
    {
      "id": "rejected",
      "lane": "req",
      "type": "end",
      "label": "Request rejected",
      "outcome": "failure"
    },
    { "id": "failed", "lane": "req", "type": "end", "label": "Order failed", "outcome": "failure" }
  ],
  "flows": [
    { "from": "start", "to": "submit" },
    { "from": "submit", "to": "review" },
    { "from": "review", "to": "ok" },
    { "from": "ok", "to": "order", "label": "yes" },
    { "from": "ok", "to": "fix", "label": "needs changes" },
    { "from": "ok", "to": "rejected", "label": "no" },
    { "from": "fix", "to": "review", "kind": "rework" },
    { "from": "esc", "to": "remind" },
    { "from": "remind", "to": "review", "kind": "rework" },
    { "from": "order", "to": "done" },
    { "from": "refused", "to": "failed" }
  ]
}
```

Lowered facts: columns `start c0, submit c1, review c2, remind c3, ok c3, fix c4, order c4, done c5, rejected c5, failed c6`; edge `f7` from `n-review` with `exit "s"`, `tail "circle"`, `style "thick"`, label `No answer (after 2 days, continues)`; `f10` label `Supplier refuses`; legend keys in order `k-success k-failure k-person k-system k-rework k-exception`.

**LINE(n)**: one lane `a`; `start` (start), tasks `t1..t(n-2)` labelled `Do step i`, `end` (end); flows chained (n columns).

| case                       | positive (no item of the code)                                                                                                                                                                                                          | negative (expected)                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| schema                     | PURCHASE valid; LINE(3) valid                                                                                                                                                                                                           | node id `req` (a lane id) at `nodes[i].id`; `lane: "x"` at `nodes[i].lane`; `sla` on `ok` at `nodes[5].sla`; `after` on `refused` at `nodes[8].after`; `label` on an `and` at its path; `attachedTo: "ok"` at `nodes[3].attachedTo`; `esc.lane: "req"` at `nodes[3].lane`; a label on flow 7 at `flows[7].label`; a flow `done -> start` at `flows[11].from` (and `flows[11].to`); esc with a label of 37 characters at `nodes[3].label`; U+202E in any text at its path |
| over-cap                   | 12 lanes, 60 nodes, 120 flows (12 lanes each holding LINE(5), plus 72 message flows between lanes); LINE(24)                                                                                                                            | 13 lanes at `lanes`; 61 nodes (first label 500 characters) exactly one issue at `nodes`; 121 flows at `flows`; LINE(25): one issue at `nodes`, expected `<= 24 columns`; 20,001 values at `(root)`                                                                                                                                                                                                                                                                       |
| `process-has-start-end`    | PURCHASE; LINE(3) with `end` replaced by an unattached `error` labelled `Crash`                                                                                                                                                         | LINE(3) with `end` changed to a `task` labelled `Close case`: one error at `nodes`, no `process-end-reachable` items; same without the start (start changed to a task): one error at `nodes`                                                                                                                                                                                                                                                                             |
| `process-end-reachable`    | PURCHASE (cycles through rework; boundary targets reached through their host)                                                                                                                                                           | PURCHASE + task `lost` "Archive file" in `fin`, no flows: one error at `nodes[12]`; PURCHASE + task `trap` "Hold request" with flow `review -> trap` and no outgoing: one error at `nodes[12]`; two nodes `x`, `y` with `x -> y`, `y -> x` only: two errors                                                                                                                                                                                                              |
| `process-gateway-labelled` | PURCHASE; an xor with one outgoing flow and no question                                                                                                                                                                                 | PURCHASE without `ok.question`: one warn at `nodes[5].question`; PURCHASE with flow 4 label `yes`: one warn at `flows[4].label`; flow 5 label removed: one warn at `flows[5].label`                                                                                                                                                                                                                                                                                      |
| `process-parallel-joined`  | LINE(4) with `t1` replaced by an `and` split to tasks `p` "Pack goods", `q` "Print label", both into an `and` join, then `t2`: no item                                                                                                  | same without the join (`p` and `q` both to `t2`): one warn at the split's `nodes[i]`                                                                                                                                                                                                                                                                                                                                                                                     |
| `process-step-verb-object` | labels `Place order`, `Bring goods`, `Send reminder to manager`                                                                                                                                                                         | `order.label` `Ordering` (one word): warn at `nodes[7].label`; `Validation of request`, `Payment check`: warn at that label                                                                                                                                                                                                                                                                                                                                              |
| `process-timer-catching`   | PURCHASE (boundary timer); an unattached timer `wait` "Cooling off" `after "14 days"` between `submit` and `review`                                                                                                                     | an unattached timer with no incoming flow and one outgoing to `review`: one error at its `nodes[i]`                                                                                                                                                                                                                                                                                                                                                                      |
| `process-wait-has-sla`     | PURCHASE with audience `ops`; `review` without `sla` and audience `ops` (it has the timer); `submit` without `sla` and audience `business`                                                                                              | `submit` without `sla`, audience `ops`: one warn at `nodes[1].sla`                                                                                                                                                                                                                                                                                                                                                                                                       |
| layout findings mapped     | PURCHASE: no canvas codes in `checks`                                                                                                                                                                                                   | `submit.label` WWW(12) (59 characters: more than 2 lines at the widest column): one `canvas-text-clipped` warn at `nodes[1].label`, `stats.truncatedLabels 1`; validate on the same spec: no such item                                                                                                                                                                                                                                                                   |
| lowering invariant         | PURCHASE and every fixture above that is schema-valid: `parseCanvas(lowerProcess(spec))` ok and `canvasChecks(.., theme)` with no layout gives `[]`; a property test over generated valid specs (fast-check, fixed seed) holds the same | n/a                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| same bytes twice           | PURCHASE twice, in two processes, keys reordered: identical file names, SVG bytes, `checks` JSON                                                                                                                                        | n/a                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| render cut                 | `validate_diagram`: 12 user tasks without `sla` chained in one lane, audience `ops`: 12 warn items                                                                                                                                      | same through `render_diagram`: `items` length 10, `total` 12                                                                                                                                                                                                                                                                                                                                                                                                             |
| hostile text               | every text field with `<`, `>`, `&`, quotes, `]]>`, `-->`, `<script>`, astral characters, each at its maximum: well-formed SVG and a PNG                                                                                                | control, bidi, zero-width, U+2028/9: INVALID_INPUT at that path                                                                                                                                                                                                                                                                                                                                                                                                          |
| canary                     | n/a                                                                                                                                                                                                                                     | CANARY through both tools, both themes, every audience: `JSON.stringify` of `checks`, `stats` and each `warnings` string contain no `zqx` (case-insensitive)                                                                                                                                                                                                                                                                                                             |

WWW(n): the word `WWWW` repeated `n` times joined by single spaces. **CANARY**: every id starts `zqx`, every text field is `Zqx` plus its field name; it fires has-start-end (no end), gateway-labelled (xor `zqxg` without question, two unlabelled outflows), parallel-joined, step-verb-object (`Zqxprocessing`), timer-catching, wait-has-sla (audience ops), and text-clipped (a WWW(11) label prefixed `Zqx `); one boundary timer with `after` `Zqx after`.

## 7. Seams, bounds, determinism

- `parseProcess(raw)` (`src/diagrams/process.ts`): section 1. `lowerProcess(spec): { canvas: CanvasSpec, boxNode: number[], columns: number }` (`src/diagrams/process-lower.ts`): section 2, pure. `processChecks(spec, opts?)` (`src/diagrams/process-checks.ts`): section 4, engine `Finding[]`. `mapCanvasFindings(findings, lowered, spec)`: section 5.
- Caps act before any work (section 1). Placement is `O(nodes x columns)`; the cell bump loop stops at column 24 (then the too-wide issue).
- Bytes depend only on (spec, theme, format, name): spec-order and code-unit tie-breaks, no time or randomness; the canvas layout keeps its own guarantees.
- Zero network, no new dependency. Tool definitions: `process` in the `render_diagram` kind enum and description, about +4 tokens (8,998 to about 9,002, cap 9,400).

## 8. Clarifications (2026-12-04, after the first test pass; they settle or override the sections above)

- C1 **`lowerProcess` shape.** Section 7 holds: `lowerProcess(spec): { canvas: CanvasSpec, boxNode: number[], columns: number }` (`boxNode[i]` = the node index of box `i`). It takes a parsed spec, so it never meets the too-wide case.
- C2 **`mapCanvasFindings(findings, lowered, spec)` lives in `src/diagrams/process-lower.ts`**, pure, returns new `Finding[]` (code, severity, hint unchanged; `path` and every `related` entry mapped). A box or edge index outside `lowered` maps to `(root)`.
- C3 **`parseProcess(raw): { ok: true, spec } | { ok: false, issues }`** (the common `Parsed` type). After the schema passes it runs the placement (exported from `process-lower.ts`, shared with `lowerProcess`) and returns the single too-wide issue at `nodes` when there are more than 24 columns. `validate_diagram` and `render_diagram` therefore both give `INVALID_INPUT` for it.
- C4 **Defaults.** Only `audience` is materialised in the parsed spec (zod default, as lifecycle). `lanes[i].kind`, `flows[i].kind`, `interrupting` and `outcome` are not added; readers treat absence as the default, so no parsed spec gains a field its type forbids. The saved source re-parses to the same spec, so it re-renders to the same file names. A spec with `audience: "business"` and one without it hash the same; any other explicit default (`kind: "sequence"`, `outcome: "neutral"`, `interrupting: true`) changes the parsed spec and may change the hash. That is allowed: tests must not assert equal names for those pairs.
- C5 **Unknown keys.** Section 1's last bullet is replaced by: `views`, `notes`, `audiences`, `pools` and every other unlisted key are unknown keys. "Data objects" has no key; the tests on `pools` suffice.
- C6 **`interrupting` on an unattached event** is `INVALID_INPUT` at `nodes[i].interrupting` (boundary events only). `interrupting: false` on a boundary `error` is accepted and drawn with `continues` (no BPMN rule enforced).
- C7 **An unattached `error` is an end** for `process-has-start-end` and `process-end-reachable`.
- C8 **Flow kinds per rule.** Gateway outgoing (gateway-labelled), parallel outgoing and incoming (parallel-joined) and timer incoming (timer-catching) count `sequence` and `rework` flows only; `message` flows never count. A boundary link (host to event) is outgoing for the host only in the flow graph used by end-reachable and parallel-joined; it does not count as an outgoing flow of a gateway (a gateway cannot be a host).
- C9 **Split that is also a join.** The search for a join starts at the split's successors; the split itself counts only if it is reached again through a cycle.
- C10 **Boundary link order.** In the placement search, the host's link to the boundary flow's target sits at that boundary flow's index among the host's outgoing flows.
- C11 **Start and end rules count every flow kind.** A `message` flow out of an `end` (or an unattached `error`) is `INVALID_INPUT` at `flows[j].from`; a flow of any kind into a `start` is at `flows[j].to`; any flow into a boundary event is at `flows[j].to`.
- C12 **Self flows and duplicate flows are valid** (a self flow is drawn as the canvas east loop), subject to the start, end and boundary rules.
- C13 **Render cut fixture.** Read: LINE(14) whose 12 middle nodes are `user-task`s without `sla`, audience `ops`: `validate_diagram` gives 12 items, `render_diagram` `items` length 10, `total` 12.
- C14 **`processChecks(spec, opts?: { deadline?: number; now?: () => number })`**: engine `Finding[]` in emission order; without `opts` there is no deadline. The tools pass `deadline = start + min(250 ms, remaining)`. The emit cap is computed inside (section 3).
- C15 **CANARY clips more than one label.** The xor diamond label clips as well (`canvas-text-clipped` at `nodes[1].label`); expected. CANARY tests assert the absence of canary text, not finding counts.
