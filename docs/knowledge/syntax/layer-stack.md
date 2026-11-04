# Syntax note: `layer-stack`

Tool: `render_diagram` with `kind: "layer-stack"`. Stacked layers of a system: full-width rows, even gaps, arrows between rows, an optional side panel and a loop-back arrow. A fixed grid (no layout engine), so spacing and alignment are always the same. For free-form node-and-edge graphs use `render_graph`.

```json
{
  "title": "Retrieval stack",
  "rows": [
    {
      "id": "client",
      "title": "Claude Code, the first client",
      "text": "other agents use the CLI"
    },
    { "title": "Harness interface", "text": "one CLI and one MCP server" },
    [
      { "title": "Code intelligence", "text": "LSP, SCIP, Tree-sitter" },
      { "title": "Knowledge lifecycle", "text": "typed records", "span": 2 },
      { "title": "Experience", "text": "experiment only", "tone": "optional" }
    ],
    { "id": "retrieval", "title": "Context retrieval", "tone": "accent" }
  ],
  "side": {
    "title": "Measurement",
    "text": "across every layer",
    "items": ["A: tests", "B: benchmark"]
  },
  "loopBack": { "from": "retrieval", "to": "client", "label": "labelled results" }
}
```

- `rows` (1..40), top to bottom. A row is one box or an array of 1..6 boxes side by side. A box has `title` (1..120), optional `text` (1..240), `id` (unique, only needed for `loopBack`), `span` (1..12, width weight, default 1) and `tone`: `normal`, `accent` (highlighted border), `optional` (dashed, nothing links down from it), `muted`.
- Arrows between consecutive rows are automatic: one to many fans out, many to one merges, equal counts that line up go straight. `"arrows": false` turns them off.
- `side` (optional): a panel as tall as the stack (taller when its text needs it), `position` `right` (default) or `left`; `title` 1..60, `text` 1..120, `items` 0..16 lines of 1..120 chars.
- `loopBack` (optional): an arrow between two rows, from the row holding box `from` to the row holding box `to` (different rows, either direction). The ids pick rows, not boxes: the arrow leaves and enters at the right edge of the row. Drawn in a gutter on the right of the rows; `label` 1..40 chars.
- `width` 480..1600 (stack width, default 720). Long text wraps and makes its row taller; it is cut with an ellipsis only past 3 lines (title) or 4 lines (text), with the full text in a tooltip. A row of several boxes is rejected when a span weight leaves a box under 68 px (lower the spans or raise `width`; six equal boxes need `width` of at least 500).
