# Syntax note: `canvas`

Tool: `render_diagram` with `kind: "canvas"` (and `validate_diagram` with the same `kind` and the spec as `source`, full specs only). You place boxes into the cells of a grid of named rows and named columns; the server measures the text, sizes the grid, routes the arrows through the gutters between cells and reports problems. Labelled rows read as lanes, labelled columns as time steps. For who-does-what flows from code use `bpmn`/`swimlane`; for node-and-edge graphs without a grid use `render_graph`.

```json
{
  "title": "Refund request",
  "rows": [
    { "id": "cust", "label": "Customer" },
    { "id": "agent", "label": "Support agent" }
  ],
  "columns": [
    { "id": "d0", "label": "Day 0" },
    { "id": "d1", "label": "Days 1-10" },
    { "id": "end", "label": "Result" }
  ],
  "boxes": [
    { "id": "ask", "row": "cust", "col": "d0", "label": "Asks for a refund" },
    {
      "id": "check",
      "row": "agent",
      "col": "d0",
      "label": "Order eligible?",
      "shape": "diamond",
      "color": "yellow"
    },
    { "id": "pay", "row": "agent", "col": "d1", "label": "Pay back", "color": "green" },
    { "id": "told", "row": "cust", "col": "end", "label": "Told the result" }
  ],
  "edges": [
    { "id": "e1", "from": "ask", "to": "check", "label": "request" },
    { "id": "e2", "from": "check", "to": "pay", "label": "yes" },
    { "id": "e3", "from": "pay", "to": "told" }
  ],
  "legend": [
    { "id": "l1", "color": "yellow", "label": "Decision" },
    { "id": "l2", "color": "green", "label": "Money moves" }
  ]
}
```

- Top level: `title` (1..120), optional `takeaway` (1..200), `rows` (1..24), `columns` (1..24), `boxes` (1..120), optional `edges` (200), `zones` (16), `legend` (16). Unknown keys are refused.
- Ids: `A-Z a-z 0-9 _ -`, up to 64, one namespace for rows, columns, boxes, edges, zones and legend. Boxes name their cell with `row` and `col`; `rowSpan`/`colSpan` cover more cells. Text is a name or phrase (label 80, body 300), never code.
- Box: `shape` (`rounded` default, `box`, `diamond`, `circle`, `pill`, `note`, `cylinder`, `person`, `bullseye`), `color`, `strong`, `dashed`. Colours are `blue yellow green red orange purple teal grey` or `#rrggbb`.
- Edge: `style` (`solid`, `dashed`, `dotted`, `thick`), `color`, `head` (default `arrow`), `tail`, `route` (`auto` goes around boxes through the gutters, `straight` goes between centres), `exit`/`enter` (`n e s w`, auto only). `from` equal to `to` draws a loop on the east side. Auto arrows that share a gutter run side by side 8 px apart (the gutter widens to hold them), several arrows on one box side leave or enter at separate points in the order of their other ends, a crossing costs far more than a detour, and each label is put beside its arrow clear of boxes, other labels, arrowheads and lane lines.
- Zone: `rows` and `cols` are `[firstId, lastId]` ranges, drawn as a dashed region with an optional label.
- Legend: each entry states what a colour, line style, shape or `strong` means. Use one whenever colour or line style carries meaning.
- Checks come back as `checks` (`counts`, `items`, `total`; 10 items in render, 100 in validate). Errors: `canvas-overlap` (two boxes in one cell), `canvas-contrast` (a coloured edge label that is faint), `canvas-arrow-through-box` (straight routes only). Warnings: `canvas-zone-overlap`, `canvas-legend-missing`, `canvas-colour-unexplained`, `canvas-line-contrast`, `canvas-text-clipped`, `canvas-crossings`, `canvas-label-overlap` (a label that is not attached: more than 12 px from its arrow, or meeting a box, another label, an arrowhead or a lane line), `canvas-route-overlap` (two arrows on one line, or end to end on one line less than 24 px apart so they read as one). Info: `canvas-legend-unused`, `canvas-route-fallback` (an arrow could not be routed and is drawn straight), `canvas-port-crowded` (a box side holds more arrow ends than fit 6 px apart). Items hold a code, a fixed hint and a path such as `boxes[2]`, never your text. Layout checks (clipped, through, crossings) run in `render_diagram` only. The picture is drawn even with errors; `validate_diagram` returns `valid: false` for them.
- The saved `.json` beside the picture is `{ "diagram": "canvas", "spec": ... }`.

Change a saved picture with a patch instead of sending everything again: `spec` is `{ "base": "<name of the saved .json>", "ops": [...] }`. Ops run in order: `set` (shallow merge of `fields` into an element, `null` removes an optional field), `add` (`in`, `item`, optional `after`), `delete` (a box also removes its edges), `move` (`id`, `after` an id or `null`).

```json
{
  "base": "canvas-1a2b3c4d5e6f.json",
  "ops": [
    { "op": "set", "id": "pay", "fields": { "label": "Refund paid" } },
    {
      "op": "add",
      "in": "boxes",
      "item": { "id": "note1", "row": "cust", "col": "d1", "label": "Sees the email" },
      "after": "pay"
    }
  ]
}
```

The result has `patch: { applied, removedEdges }` and equals a full send of the merged spec. Patch errors name `spec.ops[i]...`; a base that is missing is NOT_FOUND.
