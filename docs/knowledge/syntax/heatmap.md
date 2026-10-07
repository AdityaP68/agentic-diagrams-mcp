# Syntax note: `heatmap`

Tool: `render_diagram` with `kind: "heatmap"`. A matrix of values as colored cells.

```json
{
  "title": "Commits by weekday and hour",
  "rows": ["Mon", "Tue", "Wed", "Thu", "Fri"],
  "columns": ["9", "11", "13", "15", "17"],
  "values": [
    [3, 8, 2, 9, 4],
    [5, 12, 4, 11, 6],
    [4, 10, 3, 14, 5],
    [6, 9, 1, 12, 8],
    [2, 5, 0, 6, 9]
  ]
}
```

- `rows` (1..60 labels), `columns` (1..60 labels) and `values`: one array per row with one number per column (`values[r][c]` belongs to `rows[r]` and `columns[c]`). Optional `unit`.
- Color is linear between the smallest and the largest value (one hue ramp, with a key). Values are written in the cells when the cells are big enough; every cell has a tooltip `row / column: value`.
- Row labels are thinned when the rows are too small to carry labels; column labels wrap or are thinned.
- `title` (1..120 chars) and `width` (240..1200) / `height` (160..800) of the plot area (defaults 560 x 320; treemap 720 x 440; sunburst 480 x 480; pie, donut and chord use the smaller side as the circle's diameter). All text is clean text (no control, bidi or zero-width characters); numbers are finite, and nonzero values are between 1e-9 and 1e15 in size; unknown keys are rejected. Charts have no Mermaid form.
