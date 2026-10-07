# Syntax note: `line`

Tool: `render_diagram` with `kind: "line"`. Lines over ordered categories (time, steps), one or more series.

```json
{
  "title": "Latency (ms)",
  "categories": ["Jan", "Feb", "Mar", "Apr", "May", "Jun"],
  "series": [
    {
      "name": "p50",
      "values": [41, 39, 44, 40, 38, 37]
    },
    {
      "name": "p99",
      "values": [210, 190, 260, 240, 205, 180]
    }
  ],
  "xLabel": "Month",
  "yLabel": "ms"
}
```

- Same data shape as `bar`: `categories` (1..60), `series` (1..8, one value per category, unique names), optional `xLabel`, `yLabel`, `unit`.
- The value axis is fitted to the data (it does not have to include zero). Series differ by marker shape and dash as well as color; every point has a tooltip with the exact value.
- Not supported: missing points, a numeric or date x axis (use `scatter` for numeric x), smoothing.
- `title` (1..120 chars) and `width` (240..1200) / `height` (160..800) of the plot area (defaults 560 x 320; treemap 720 x 440; sunburst 480 x 480; pie, donut and chord use the smaller side as the circle's diameter). All text is clean text (no control, bidi or zero-width characters); numbers are finite, and nonzero values are between 1e-9 and 1e15 in size; unknown keys are rejected. Charts have no Mermaid form.
