# Syntax note: `waterfall`

Tool: `render_diagram` with `kind: "waterfall"`. A running total built from increases and decreases, with subtotal bars.

```json
{
  "title": "Profit bridge",
  "steps": [
    {
      "label": "Revenue",
      "value": 500
    },
    {
      "label": "Cost of sales",
      "value": -210
    },
    {
      "label": "Gross profit",
      "total": true
    },
    {
      "label": "Salaries",
      "value": -150
    },
    {
      "label": "Marketing",
      "value": -60
    },
    {
      "label": "Other income",
      "value": 25
    },
    {
      "label": "Net profit",
      "total": true
    }
  ],
  "unit": "k"
}
```

- `steps` (1..40). A step is `{ "label", "value" }` (the change, positive or negative) or `{ "label", "total": true }` (a bar from zero to the running total so far; give no `value`).
- Increases, decreases and totals have different colors and their labels carry a sign (`+25`, `-60`) or none for totals. Dashed connectors show the running level. Tooltips give the change and the running total.
- Optional `xLabel`, `yLabel`, `unit`.
- `title` (1..120 chars) and `width` (240..1200) / `height` (160..800) of the plot area (defaults 560 x 320; treemap 720 x 440; sunburst 480 x 480; pie, donut and chord use the smaller side as the circle's diameter). All text is clean text (no control, bidi or zero-width characters); numbers are finite, and nonzero values are between 1e-9 and 1e15 in size; unknown keys are rejected. Charts have no Mermaid form.
