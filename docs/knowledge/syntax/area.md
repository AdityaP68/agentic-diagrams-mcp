# Syntax note: `area`

Tool: `render_diagram` with `kind: "area"`. Filled lines over ordered categories, overlapping or stacked.

```json
{
  "title": "Requests by status",
  "categories": ["W1", "W2", "W3", "W4", "W5"],
  "series": [
    {
      "name": "2xx",
      "values": [900, 940, 980, 1010, 1100]
    },
    {
      "name": "4xx",
      "values": [60, 55, 70, 64, 80]
    },
    {
      "name": "5xx",
      "values": [5, 9, 3, 12, 4]
    }
  ],
  "stacked": true
}
```

- Same data shape as `line`. `stacked: true` adds the series up (values must then be >= 0); without it the areas overlap with a translucent fill.
- The value axis includes zero. Points carry tooltips with the exact (not cumulative) value.
- `title` (1..120 chars) and `width` (240..1200) / `height` (160..800) of the plot area (defaults 560 x 320; treemap 720 x 440; sunburst 480 x 480; pie, donut and chord use the smaller side as the circle's diameter). All text is clean text (no control, bidi or zero-width characters); numbers are finite, and nonzero values are between 1e-9 and 1e15 in size; unknown keys are rejected. Charts have no Mermaid form.
