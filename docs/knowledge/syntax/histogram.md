# Syntax note: `histogram`

Tool: `render_diagram` with `kind: "histogram"`. Distribution of raw values in equal-width bins.

```json
{
  "title": "Response times",
  "values": [
    12, 15, 15, 18, 22, 23, 25, 25, 26, 28, 31, 33, 35, 36, 40, 44, 47, 52, 61, 75, 90, 120
  ],
  "bins": 8,
  "xLabel": "Milliseconds",
  "yLabel": "Requests",
  "unit": "ms"
}
```

- `values` (1..5,000 numbers) and optional `bins` (1..100). Default `bins` is Sturges: ceil(log2 n) + 1 (at most 100).
- Bins are equal width between the smallest and the largest value (all values equal: one bin of width 1 around the value, whatever `bins` says). A value on an inner edge belongs to the bin on its right; the last bin includes its upper edge. Tooltip per bin: `[low, high): count` (`]` on the last).
- Counts are written above the bars when the bins are wide enough. Optional `xLabel`, `yLabel`, `unit` (appended to the x axis labels).
- `title` (1..120 chars) and `width` (240..1200) / `height` (160..800) of the plot area (defaults 560 x 320; treemap 720 x 440; sunburst 480 x 480; pie, donut and chord use the smaller side as the circle's diameter). All text is clean text (no control, bidi or zero-width characters); numbers are finite, and nonzero values are between 1e-9 and 1e15 in size; unknown keys are rejected. Charts have no Mermaid form.
