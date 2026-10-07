# Syntax note: `scatter`

Tool: `render_diagram` with `kind: "scatter"`. Points on two numeric axes, up to 8 series.

```json
{
  "title": "Height and weight",
  "series": [
    {
      "name": "Group A",
      "points": [
        {
          "x": 150,
          "y": 52
        },
        {
          "x": 160,
          "y": 58
        },
        {
          "x": 165,
          "y": 63
        },
        {
          "x": 172,
          "y": 70
        },
        {
          "x": 180,
          "y": 78
        }
      ]
    },
    {
      "name": "Group B",
      "points": [
        {
          "x": 155,
          "y": 60
        },
        {
          "x": 168,
          "y": 55
        },
        {
          "x": 175,
          "y": 80
        },
        {
          "x": 183,
          "y": 72
        }
      ]
    }
  ],
  "xLabel": "Height (cm)",
  "yLabel": "Weight (kg)"
}
```

- `series` (1..8, unique names), each with `points` (1..500 of `{ "x": number, "y": number }`). Optional `xLabel`, `yLabel`.
- Both axes are fitted to the data with a small margin. Series differ by marker shape as well as color; every point has a tooltip `series (x, y)`.
- A spec holds at most 20,000 JSON values in all (structure included): 8 series of 500 points need about 12,000. Not supported: bubble sizes, trend lines.
- `title` (1..120 chars) and `width` (240..1200) / `height` (160..800) of the plot area (defaults 560 x 320; treemap 720 x 440; sunburst 480 x 480; pie, donut and chord use the smaller side as the circle's diameter). All text is clean text (no control, bidi or zero-width characters); numbers are finite, and nonzero values are between 1e-9 and 1e15 in size; unknown keys are rejected. Charts have no Mermaid form.
