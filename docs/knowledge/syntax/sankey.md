# Syntax note: `sankey`

Tool: `render_diagram` with `kind: "sankey"`. Flows between nodes in layers, band thickness proportional to the value.

```json
{
  "title": "Energy flow",
  "nodes": ["Coal", "Gas", "Wind", "Power plants", "Industry", "Homes", "Losses"],
  "links": [
    {
      "source": "Coal",
      "target": "Power plants",
      "value": 40
    },
    {
      "source": "Gas",
      "target": "Power plants",
      "value": 30
    },
    {
      "source": "Wind",
      "target": "Power plants",
      "value": 25
    },
    {
      "source": "Gas",
      "target": "Homes",
      "value": 10
    },
    {
      "source": "Power plants",
      "target": "Industry",
      "value": 50
    },
    {
      "source": "Power plants",
      "target": "Homes",
      "value": 35
    },
    {
      "source": "Power plants",
      "target": "Losses",
      "value": 10
    }
  ],
  "unit": "TWh"
}
```

- `nodes` (2..40 unique names) and `links` (1..120 of `{ "source", "target", "value" }`, value > 0). Both ends must be nodes, source and target differ, one link per pair (add the values), every node has a link, and there is no cycle (a flow may not return to a node).
- Layers are the longest path from a source; a node is as tall as the larger of its incoming and outgoing sums; order inside a layer is chosen to reduce crossings (deterministic). Node tooltip: incoming and outgoing totals; band tooltip: `source to target: value`. Flow is not forced to balance at a node.
- The height grows with the busiest layer and the width with the number of layers. Optional `unit`.
- `title` (1..120 chars) and `width` (240..1200) / `height` (160..800) of the plot area (defaults 560 x 320; treemap 720 x 440; sunburst 480 x 480; pie, donut and chord use the smaller side as the circle's diameter). All text is clean text (no control, bidi or zero-width characters); numbers are finite, and nonzero values are between 1e-9 and 1e15 in size; unknown keys are rejected. Charts have no Mermaid form.
