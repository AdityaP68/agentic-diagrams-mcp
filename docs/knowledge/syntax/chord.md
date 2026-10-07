# Syntax note: `chord`

Tool: `render_diagram` with `kind: "chord"`. Flows between 2 to 16 entities on a circle, one ribbon per flow.

```json
{
  "title": "Trade between regions",
  "entities": ["Europe", "Asia", "Americas", "Africa"],
  "matrix": [
    [0, 30, 20, 8],
    [25, 5, 18, 12],
    [15, 22, 0, 4],
    [10, 9, 3, 0]
  ],
  "unit": "bn"
}
```

- `entities` (2..16 unique names) and `matrix`: a square matrix of numbers >= 0 where `matrix[i][j]` is the flow from entity i to entity j (the diagonal is a flow inside one entity). At least one flow above 0. Optional `unit`.
- An entity's arc is as long as its outgoing plus its incoming total; a ribbon has the same width at both ends and the color of its source. A table beside the circle lists every entity with its out and in totals (names around the circle are dropped when they would touch). Tooltips: `from to to: value` and `entity: out X, in Y`.
- `title` (1..120 chars) and `width` (240..1200) / `height` (160..800) of the plot area (defaults 560 x 320; treemap 720 x 440; sunburst 480 x 480; pie, donut and chord use the smaller side as the circle's diameter). All text is clean text (no control, bidi or zero-width characters); numbers are finite, and nonzero values are between 1e-9 and 1e15 in size; unknown keys are rejected. Charts have no Mermaid form.
