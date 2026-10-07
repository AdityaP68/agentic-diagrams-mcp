# Syntax note: `radar`

Tool: `render_diagram` with `kind: "radar"`. Several series compared over 3 to 12 axes.

```json
{
  "title": "Team skills",
  "axes": ["Speed", "Quality", "Reliability", "Docs", "Testing", "Design"],
  "series": [
    {
      "name": "Team A",
      "values": [8, 6, 7, 4, 7, 5]
    },
    {
      "name": "Team B",
      "values": [5, 9, 8, 7, 6, 8]
    }
  ]
}
```

- `axes` (3..12 labels) and `series` (1..6, unique names), each with `values` (one number >= 0 per axis). Optional `unit`.
- All axes share one scale from 0 to a rounded maximum (rings are labelled). Series differ by marker and dash as well as color; every vertex has a tooltip `series / axis: value`.
- `title` (1..120 chars) and `width` (240..1200) / `height` (160..800) of the plot area (defaults 560 x 320; treemap 720 x 440; sunburst 480 x 480; pie, donut and chord use the smaller side as the circle's diameter). All text is clean text (no control, bidi or zero-width characters); numbers are finite, and nonzero values are between 1e-9 and 1e15 in size; unknown keys are rejected. Charts have no Mermaid form.
