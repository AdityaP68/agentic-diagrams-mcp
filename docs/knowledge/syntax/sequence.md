# Syntax note: `sequence`

Tool: `render_diagram` with `kind: "sequence"`. Who talks to whom, in order. Use it for request flows, protocols and call traces.

```json
{
  "title": "Checkout",
  "participants": [
    { "id": "web", "label": "Web app" },
    { "id": "api" },
    { "id": "db", "label": "Database" }
  ],
  "messages": [
    { "from": "web", "to": "api", "text": "POST /orders" },
    { "from": "api", "to": "api", "text": "validate cart" },
    { "from": "api", "to": "db", "text": "insert", "kind": "async" },
    { "from": "db", "to": "api", "text": "row id", "kind": "reply" }
  ],
  "notes": [{ "over": ["web", "api"], "text": "retried once on failure", "after": 2 }]
}
```

- Participants appear left to right in the order listed (1..24). `id` is what messages refer to; `label` (optional) is what is drawn.
- Messages are drawn top to bottom in the order listed (0..200). `kind`: `sync` (solid line, filled head, the default), `async` (solid, open head), `reply` (dashed, open head). `from === to` draws a self-call loop.
- Notes (0..50): `over` is one participant id or a pair; `after` is the number of messages before the note (0 = at the top; omit = after the last message).
- Keep message text short (one line is best); long text is wrapped to 3 lines and then shortened with an ellipsis (reported in `stats.truncatedLabels`).
- Errors name the exact path, e.g. `spec.messages[2].to` for an id that is not a participant.
- Not supported: activation bars, loops/alt/opt frames, autonumbering, participant boxes of other shapes. For Mermaid source use the export tool.
