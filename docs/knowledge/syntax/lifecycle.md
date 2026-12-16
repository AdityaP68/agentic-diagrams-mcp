# Syntax note: `lifecycle`

Tool: `render_diagram` with `kind: "lifecycle"` (and `validate_diagram` with the same `kind` and the spec as `source`). A state machine or object lifecycle: which statuses an object has, which are final, and what moves it from one to the next. Drawn by the graph pipeline (top to bottom, start dot, rounded states, diamond choices, bullseye finals), with live checks in the result. For the messages of one run use `sequence`; for who does the work use `bpmn`.

```json
{
  "title": "Order statuses",
  "subject": "order",
  "initial": "pending",
  "states": [
    { "id": "pending", "label": "Pending" },
    { "id": "paid", "label": "Paid" },
    { "id": "failed", "label": "Payment failed" },
    { "id": "delivered", "label": "Delivered", "type": "final" },
    { "id": "cancelled", "label": "Cancelled", "type": "final" }
  ],
  "transitions": [
    { "from": "pending", "to": "paid", "event": "payment captured", "by": "system" },
    { "from": "pending", "to": "failed", "event": "payment declined", "by": "system" },
    { "from": "failed", "to": "pending", "event": "retry with another card", "by": "shopper" },
    { "from": "failed", "to": "cancelled", "event": "no retry", "after": "30 min", "by": "system" },
    { "from": "paid", "to": "delivered", "event": "driver confirms", "by": "driver" }
  ]
}
```

- Top level: `title` (1..120), `subject` (1..60), `initial` (a state id), `states` (1..60), `transitions` (0..240); optional `takeaway` (1..160), `audience` (`engineer` default, `business`, `external`), `noFinalReason` (1..120, for a lifecycle that never ends).
- State: `id` (`A-Z a-z 0-9 _ -`, up to 64, unique), `label` (1..60), optional `type` (`normal`, `final`, `choice`), `description` (1..160), `internalName` (1..60, shown only for `engineer`).
- Transition: `from`, `to` (state ids), `event` (1..60; required unless `from` is a `choice` state), `guard` (1..80; required when `from` is a `choice` state), optional `action` (1..80), `by` (1..40, who triggers it), `after` (1..40, a timeout; the arrow is dashed).
- Colour and meaning (optional): state `tone` (`good`, `warn`, `bad`, `neutral`, `level-0`..`level-4`) colours the state; transition `happy: true` draws it as a thick ink line of kind `happy path` (the start arrow too); top-level `notes` (1..30, `{ on?: state id, text }` up to 200) and `legend` (1..12, `{ of, label }` up to 60, `of` a tone, `happy`, `timeout` or `transition`, each once) give the words the legend shows for them.
- Panels (optional): top-level `panels` (0..6) draws the same side panels as the sequence guide (`notes`, `keyvalue`, `table`, `checklist`, `legend`, `flow`) beside the picture: `side` is `right` for the tall sheet, `bottom` for a wide one. Put rules and where-things-are lists there, not in `notes` (which stay short remarks under the picture). `stats.panels` counts them; checks, spine and jumps do not change. The saved Graph IR carries them as `draw.panels`. `validate_diagram` checks them but reports no `text-cut` for a lifecycle.
  Example: `"panels": [{ "kind": "notes", "title": "Rules", "numbered": true, "items": ["A refund needs the original payment.", "Only Paid orders can ship."] }]`
- Readability (optional, off by default): top-level `layout: { spine?: true, repeatFinals?: true }` and transition `jump: true`. `spine` lines up, in one straight column, the longest chain of `happy` transitions from `initial` found walking depth-first in spec order. `repeatFinals` gives a final state reached from two or more states a small copy beside each source but one (the spine or first happy arrival keeps the real node). `jump: true` draws the arrow to a small `to <label>` pill beside its source instead of across the sheet (not on a happy transition, not to its own state). Copies have ids `@jump:<from>:<to>`; if every arrival of a state is a jump, the first stays a normal arrow (info `lifecycle-jump-fallback`); `spine` with no happy transition leaving `initial` warns `lifecycle-spine-empty`. The result `stats` then add `jumps` (copies) and `spine` (states in the column).
- Weight and colour (optional, off by default): `layout.finalShape: "box"` draws final states as plain boxes with the `final` badge instead of rings (page-coloured, or in the state's own `tone`; a copy of a final is a box too). `layout.toneArrows: true` draws every non-happy arrow into a `warn` or `bad` state in that tone's line colour (also arrows to a `to <state>` copy; the legend is unchanged, the reached state carries the tone's letter). State `jumpsInto: "allButOne"` repeats that state as a small copy beside all its sources but one (the same choice as `repeatFinals`, for any state type; nothing happens with fewer than 2 sources). Top-level `densityReason` (1..120, never drawn) silences `lifecycle-density` when the size is deliberate. Example: `"layout": { "finalShape": "box", "toneArrows": true }`, a state `{ "id": "stuck", "label": "Stuck", "tone": "bad", "jumpsInto": "allButOne" }`, `"densityReason": "one engineer reference sheet"`.
- Labels: `engineer` shows `event [guard] / action`; `business` and `external` show `event (by)`. A timeout adds `(after 30 min)`.
- Checks run on every call and come back as `checks` (`counts`, `items`, `total`): errors are `lifecycle-reachable`, `lifecycle-no-dead-end`, `lifecycle-deterministic`; warnings are `lifecycle-guard-overlap`, `lifecycle-final-marked`, `lifecycle-trigger-stated` (business and external), `lifecycle-density`; info is `lifecycle-state-names`. Items carry a code, a fixed hint and a path such as `states[3]`, never your text. The picture is drawn even when there are errors; `validate_diagram` returns `valid: false` for them.
- Density per audience (states / transitions, choice states not counted): business 12 / 16, engineer 20 / 30, external 10 / 14. Past that, split the diagram.
- Name states as nouns or adjectives ("Paid"), not commands ("Pay").
- The source `.json` saved beside the picture is the lowered Graph IR; `render_graph` on it draws the same picture.
