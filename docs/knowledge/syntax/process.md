# Syntax note: `process`

Tool: `render_diagram` with `kind: "process"` (and `validate_diagram` with the same `kind` and the spec as `source`). A business process in lanes (roles or systems): events, tasks, gateways, boundary events and queues, joined by flows. You give no positions: each lane is a row and a node's column is its step along the longest path. Not BPMN XML (that is `analyze_bpmn`). For a free grid use `canvas`; for the statuses of one object use `lifecycle`.

```json
{
  "title": "Expense claim",
  "lanes": [
    { "id": "emp", "label": "Employee" },
    { "id": "mgr", "label": "Manager" },
    { "id": "pay", "label": "Payroll system", "kind": "system" }
  ],
  "nodes": [
    { "id": "start", "lane": "emp", "type": "start", "label": "Money spent" },
    { "id": "file", "lane": "emp", "type": "user-task", "label": "File claim", "sla": "7 days" },
    { "id": "check", "lane": "mgr", "type": "user-task", "label": "Check claim" },
    {
      "id": "late",
      "lane": "mgr",
      "type": "timer",
      "attachedTo": "check",
      "label": "No answer",
      "after": "3 days",
      "interrupting": false
    },
    { "id": "nudge", "lane": "pay", "type": "system-task", "label": "Send reminder" },
    { "id": "ok", "lane": "mgr", "type": "xor", "label": "Decision", "question": "Claim valid?" },
    { "id": "refund", "lane": "pay", "type": "system-task", "label": "Pay claim" },
    { "id": "paid", "lane": "pay", "type": "end", "label": "Claim paid", "outcome": "success" },
    { "id": "no", "lane": "emp", "type": "end", "label": "Claim refused", "outcome": "failure" }
  ],
  "flows": [
    { "from": "start", "to": "file" },
    { "from": "file", "to": "check" },
    { "from": "check", "to": "ok" },
    { "from": "ok", "to": "refund", "label": "yes" },
    { "from": "ok", "to": "no", "label": "no" },
    { "from": "late", "to": "nudge" },
    { "from": "nudge", "to": "check", "kind": "rework" },
    { "from": "refund", "to": "paid" }
  ]
}
```

- Top level: `title` (1..120), `lanes` (1..12), `nodes` (1..60), `flows` (0..120); optional `takeaway` (1..160), `audience` (`business` default, `engineer`, `ops`), `panels` (see Panels) and `layout` (see Layout). Unknown keys are refused.
- Ids: `A-Z a-z 0-9 _ -`, up to 56, unique across lanes and nodes.
- Lane: `id`, `label` (1..40), optional `kind` (`role`, `system`).
- Node: `id`, `lane`, `type` (`start`, `end`, `task`, `user-task`, `system-task`, `subprocess`, `xor`, `and`, `timer`, `message`, `error`, `queue`), `label` (1..60; none on `and`).
- By type only: `sla` (1..40, the four task types), `question` (1..80, `xor`), `outcome` (`success`, `failure`, `neutral`; `end`), `after` (1..24, `timer`). An `error` that is not attached is an error end.
- Boundary event: a `timer`, `message` or `error` with `attachedTo` (a task or subprocess in the same lane); `interrupting: false` means the task goes on. Its label is at most 36 characters. It has no incoming flow and exactly one outgoing flow, without `label`; its `kind`, if given, must be `sequence`.
- Flow: `from`, `to` (node ids), optional `label` (1..60), `kind` (`sequence` default, `rework` for going back, `message`; a message counts only for whether a node lies on a path from a start to an end). Nothing flows into a `start` or out of an `end`.
- Column order comes from `sequence` flows only: a node sits one column right of the furthest node with a sequence flow into it. `message` and `rework` flows never move a node, so a node reached only by a message goes to the first free column of its lane. To put a step after another, connect them with a `sequence` flow; there is no other ordering key.
- At most 24 columns: for a longer process, put a part in a `subprocess`.
- Write tasks as verb plus object ("Approve request"). Give an `xor` a `question` and each way out its own label. Join each `and` split with an `and`.
- Checks come back as `checks` (`counts`, `items`, `total`; 10 items in render, 100 in validate). Errors: `process-has-start-end`, `process-end-reachable`, `process-timer-catching` (a timer nothing leads to). Warnings: `process-gateway-labelled`, `process-parallel-joined`, `process-step-verb-object`, `process-wait-has-sla` (`ops`: a user task with no `sla` and no timer). `render_diagram` adds the layout findings of the drawn picture (`canvas-text-clipped`, `canvas-crossings` and others). Items hold a code, a fixed hint and a path such as `nodes[3]`, never your text. The picture is drawn even with errors.
- The legend is made for you. The saved `.json` is `{ "diagram": "process", "spec": ... }`; to change a picture, send the full spec again.

## Layout

`layout: { "maxAspect": 2.5 }` (1..6, optional) wraps a long, wide process into bands of lanes, stacked top to bottom, until the estimated width is at most `maxAspect` times the height (at most 8 bands). The lanes repeat in each band. A flow from one band to another is drawn as a pair of numbered circles: it leaves at circle `1` on the right of its band and goes on at circle `1` on the left of the other band. `stats` gains `bands` and `links`; when even the most bands that fit stay too wide, a warning says so. Without `layout` the picture is one band. `validate_diagram` reports `bands`, `links` and `linkFlows` (the flow index of each pair of link circles, link 1 first) without drawing; the crossing count comes only from `render_diagram`, because it needs the drawn routes.

## Panels

`panels` (optional, 0..6) draws boxed side panels beside the picture: notes, key-value lists, small tables, checklists, legend boxes and flow chains. They never change the picture itself.

- Every panel: `kind` (`notes`, `keyvalue`, `table`, `checklist`, `legend`, `flow`), optional `title` (1..60), optional `side` (`right` or `bottom`; omitted = one side for all: `bottom` when the picture is more than twice as wide as tall, else `right`).
- `notes`: `items` 1..12 texts (1..200), `numbered?` (default false: bullets).
- `keyvalue`: `items` 1..16 of `{ key (1..40), value (1..120), color? }`; a coloured key sits on a chip.
- `table`: `columns` 1..6 (1..40), `rows` 1..24 with **exactly one cell per column** (0..80; `""` is blank), `align?` one `left` or `right` per column.
- `checklist`: `items` 1..16 of `{ text (1..120), state? }`, state `done`, `open` (default) or `na`.
- `legend`: `items` 1..12 of `{ label (1..60), color?, line? }` with `color` or `line` (`solid`, `dashed`, `dotted`, `thick`) or both.
- `flow`: `steps` 2..8 of `{ text (1..60), note? (1..120), color? }`, `numbered?` (default false). A short top-down chain of boxes with a down arrow between them (an approval chain, a few stages); always vertical, no branches, no arrow labels. Each step counts 1 item.
- Colours: `blue yellow green red orange purple teal grey`. In all: at most 80 items (a table counts its header plus its rows) and 16,384 bytes of text. Long text is cut with an ellipsis (`stats.truncatedLabels`); `stats.panels` counts the panels drawn.
- A key-value `key` gets one line of at most 160 px (13 px text; 12 px less on a colour chip) and a panel `title` one line of the panel width (at most 420 px with padding); `validate_diagram` reports every panel text that will be cut as a `text-cut` warning at its path, such as `panels[1].items[0].key`.

```json
"panels": [
  { "kind": "checklist", "title": "Evidence", "items": [{ "text": "Receipt", "state": "done" }, { "text": "Courier proof" }] },
  { "kind": "notes", "title": "Rules", "numbered": true, "items": ["Never two holds for one dispute."] }
]
```
