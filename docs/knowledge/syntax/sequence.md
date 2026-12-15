# Syntax note: `sequence`

Tool: `render_diagram` with `kind: "sequence"`; `validate_diagram` with the same `kind` and the spec as `source` runs the same checks without drawing. Who talks to whom, in order. Use it for request flows, protocols and call traces.

```json
{
  "title": "Checkout",
  "takeaway": "A payment is held before the order is stored",
  "numbered": true,
  "participants": [
    { "id": "web", "label": "Web app" },
    { "id": "api" },
    { "id": "pay", "label": "Payments" }
  ],
  "messages": [
    { "from": "web", "to": "api", "text": "POST /orders", "activate": true },
    { "from": "api", "to": "pay", "text": "hold(amount)", "time": "80 ms" },
    {
      "frame": "alt",
      "guard": "funds available",
      "messages": [
        { "from": "pay", "to": "api", "text": "held", "kind": "reply" },
        {
          "from": "api",
          "to": "web",
          "text": "201",
          "kind": "reply",
          "color": "green",
          "deactivate": true
        }
      ],
      "else": [
        {
          "guard": "refused",
          "messages": [
            { "note": "nothing is stored", "over": "api" },
            {
              "from": "api",
              "to": "web",
              "text": "402",
              "kind": "reply",
              "color": "red",
              "deactivate": true
            }
          ]
        }
      ]
    }
  ],
  "legend": [
    { "label": "Success", "color": "green" },
    { "label": "Refusal", "color": "red" }
  ]
}
```

## Fields

- `participants` (1..24), left to right: `{ id, label? }`.
- `messages` (0..200), top to bottom. Each item is a message, a frame (has `frame`) or an inline note (has `note`).
- Message: `from`, `to`, `text` (may be empty), `kind?` `sync` (default) | `async` | `reply`. `from === to` is a self call. `time?` (e.g. `"10 ms"`), `color?`, `strong?`.
- Frame: `{ frame: "alt"|"opt"|"loop"|"par"|"critical"|"break", guard?, over?: [id, id], messages: [...], else?: [{ guard?, messages: [...] }] }`. `else` (1..8) only on `alt`, `par`, `critical`. Frames nest at most 4 deep, 50 in all. `over` sets the lifelines covered (default: those used inside).
- Inline note: `{ note, over: id | [id, id], color? }`. Top-level `notes?`: `[{ over, text, after? }]`, `after` = number of messages (counted through frames) before the note; omit = at the very end. 50 notes in all.
- Activation bars: `activate: true` opens a bar on the target, `deactivate: true` closes the sender's latest bar. Each `else` branch of `alt`/`critical` starts again from the state at the frame's start, so end every branch the same way.
- `numbered` numbers the messages; `takeaway` is one line under the title.
- Colours: `blue`, `yellow`, `green`, `red`, `orange`, `purple`, `teal`, `grey` (no hex).
- `legend?` (0..12): `{ label, color?, kind?, strong?: true }`, at least one of the three. Say what each colour or emphasis means. An entry draws only the fields it has: give `kind` and `color` too when the arrows have them.
- Keep text short; long text is wrapped and then shortened (`stats.truncatedLabels`).

## Checks

Results carry `checks` (code, severity, path, hint). The picture is drawn even with errors. Codes: `sequence-activation-unbalanced` (error), `-activation-branch`, `-activation-open`, `-frame-empty`, `-alt-single`, `-guard-missing` (alt, opt, loop, break, alt `else`), `-frame-span`, `-legend-missing`, `-colour-unexplained`, `-legend-unused`.

Errors name the exact path, e.g. `spec.messages[2].else[0].messages[1].to`. Not supported: creating or destroying lifelines, other participant shapes, `ref` frames, patching. Mermaid export takes only flat messages and its own note field (`afterMessage`).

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
  { "kind": "table", "title": "Latency budget", "columns": ["Step", "ms"], "align": ["left", "right"],
    "rows": [["fraud score", "90"], ["total", "290"]] },
  { "kind": "keyvalue", "title": "Response codes", "items": [{ "key": "00", "value": "approved", "color": "green" }] }
]
```
