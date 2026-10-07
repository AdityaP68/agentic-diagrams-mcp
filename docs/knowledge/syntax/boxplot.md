# Syntax note: `boxplot`

Tool: `render_diagram` with `kind: "boxplot"`. Quartile boxes with whiskers and outliers, one box per group.

```json
{
  "title": "Build time by team",
  "groups": [
    {
      "name": "Alpha",
      "values": [4, 5, 5, 6, 7, 7, 8, 9, 9, 10, 11, 25]
    },
    {
      "name": "Beta",
      "values": [8, 9, 10, 10, 11, 12, 12, 13, 14, 15]
    },
    {
      "name": "Gamma",
      "values": [2, 6, 7, 8, 8, 9, 9, 10, 18, 19, 20]
    }
  ],
  "yLabel": "Minutes",
  "unit": "min"
}
```

- `groups` (1..12, unique `name`), each with `values` (1..2,000 numbers; a spec holds at most 20,000 JSON values in all, structure included, so about 19,000 numbers fit). Optional `xLabel`, `yLabel`, `unit`.
- Quartiles use linear interpolation between order statistics (position (n - 1) * q, as numpy). Whiskers reach the most extreme values within 1.5 x IQR of the box (never inside it); values beyond are drawn as outlier circles, each with a tooltip.
- Tooltip per box: n, min, Q1, median, Q3, max, whisker ends and the number of outliers.
- `title` (1..120 chars) and `width` (240..1200) / `height` (160..800) of the plot area (defaults 560 x 320; treemap 720 x 440; sunburst 480 x 480; pie, donut and chord use the smaller side as the circle's diameter). All text is clean text (no control, bidi or zero-width characters); numbers are finite, and nonzero values are between 1e-9 and 1e15 in size; unknown keys are rejected. Charts have no Mermaid form.
