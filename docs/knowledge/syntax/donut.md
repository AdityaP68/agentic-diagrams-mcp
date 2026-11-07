# Syntax note: `donut`

Tool: `render_diagram` with `kind: "donut"`. A pie with a hole that shows the total.

```json
{
  "title": "Budget",
  "slices": [
    {
      "label": "Salaries",
      "value": 520000
    },
    {
      "label": "Cloud",
      "value": 140000
    },
    {
      "label": "Marketing",
      "value": 90000
    },
    {
      "label": "Misc",
      "value": 0
    }
  ],
  "centerLabel": "Total spend"
}
```

- Same data as `pie`, plus an optional `centerLabel` (up to 30 chars, default "Total") shown above the total in the hole.
- Optional `otherBelow` (percent, 0.1..50): same merge into `Other (n)` as for `pie`.
- `title` (1..120 chars) and `width` (240..1200) / `height` (160..800) of the plot area (defaults 560 x 320; treemap 720 x 440; sunburst 480 x 480; pie, donut and chord use the smaller side as the circle's diameter). All text is clean text (no control, bidi or zero-width characters); numbers are finite, and nonzero values are between 1e-9 and 1e15 in size; unknown keys are rejected. Charts have no Mermaid form.
