# Syntax note: `pie`

Tool: `render_diagram` with `kind: "pie"`. Parts of a whole as slices, clockwise from 12 o'clock in the order given.

```json
{
  "title": "Browser share",
  "slices": [
    {
      "label": "Chrome",
      "value": 64.7
    },
    {
      "label": "Safari",
      "value": 18.6
    },
    {
      "label": "Edge",
      "value": 5.3
    },
    {
      "label": "Firefox",
      "value": 3
    },
    {
      "label": "Other",
      "value": 8.4
    }
  ],
  "unit": "%"
}
```

- `slices` (1..24 of `{ "label", "value" }`, value >= 0, at least one above 0). Optional `unit`.
- Optional `otherBelow` (percent, 0.1..50): slices with a smaller share are merged into one last slice labelled `Other (n)` with their sum, when at least two qualify; the table then lists the merged slice, not the originals. Off by default.
- A table beside the pie lists every slice with its value and share (one decimal), so nothing depends on colors or on labels fitting; the share is also written inside slices that are big enough. Slices with value 0 appear in the table only.
- Tooltip per slice: `label: value (share)`. Shares are computed as value / sum of all values.
- `title` (1..120 chars) and `width` (240..1200) / `height` (160..800) of the plot area (defaults 560 x 320; treemap 720 x 440; sunburst 480 x 480; pie, donut and chord use the smaller side as the circle's diameter). All text is clean text (no control, bidi or zero-width characters); numbers are finite, and nonzero values are between 1e-9 and 1e15 in size; unknown keys are rejected. Charts have no Mermaid form.
