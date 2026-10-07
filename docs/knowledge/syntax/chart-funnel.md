# Syntax note: `chart-funnel`

Tool: `render_diagram` with `kind: "chart-funnel"`. Stages with decreasing counts and the conversion between them. (The business `funnel` type is not drawn; use this one.)

```json
{
  "title": "Signup funnel",
  "stages": [
    {
      "label": "Visitors",
      "value": 12000
    },
    {
      "label": "Signed up",
      "value": 3400
    },
    {
      "label": "Activated",
      "value": 1800
    },
    {
      "label": "Paid",
      "value": 420
    }
  ]
}
```

- `stages` (1..12 of `{ "label", "value" }`, value >= 0). Bar widths are proportional to the values (the widest stage fills the width). Optional `unit`.
- Beside each bar: the value, the share of the first stage and the share of the previous stage (`n/a` when the denominator is 0). Values may also increase; nothing is assumed to be monotone.
- `title` (1..120 chars) and `width` (240..1200) / `height` (160..800) of the plot area (defaults 560 x 320; treemap 720 x 440; sunburst 480 x 480; pie, donut and chord use the smaller side as the circle's diameter). All text is clean text (no control, bidi or zero-width characters); numbers are finite, and nonzero values are between 1e-9 and 1e15 in size; unknown keys are rejected. Charts have no Mermaid form.
