# Syntax note: `bar`

Tool: `render_diagram` with `kind: "bar"`. Vertical bars per category, one or more series, grouped or stacked.

```json
{
  "title": "Revenue by quarter",
  "categories": ["Q1", "Q2", "Q3", "Q4"],
  "series": [
    {
      "name": "Revenue",
      "values": [120, 150.5, 98, 175]
    }
  ],
  "xLabel": "Quarter",
  "yLabel": "Revenue",
  "unit": "k"
}
```

- `categories` (1..60 labels up to 40 chars) and `series` (1..8; `name` unique, `values` with exactly one number per category).
- `stacked: true` stacks the series (positive values above zero, negative below). Optional `xLabel`, `yLabel`, `unit` (up to 8 chars, appended to tick labels and tooltips).
- The value axis always includes zero and uses 1-2-5 steps. With one series the values are also written above the bars when they fit; every bar has a tooltip `category / series: value` with the exact number.
- Category labels wrap to two lines or are thinned (every k-th) when they do not fit; the thinned ones stay in the tooltips. Not supported: horizontal bars, missing values, a second axis.
- `title` (1..120 chars) and `width` (240..1200) / `height` (160..800) of the plot area (defaults 560 x 320; treemap 720 x 440; sunburst 480 x 480; pie, donut and chord use the smaller side as the circle's diameter). All text is clean text (no control, bidi or zero-width characters); numbers are finite, and nonzero values are between 1e-9 and 1e15 in size; unknown keys are rejected. Charts have no Mermaid form.
