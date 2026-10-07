# Syntax note: `chart-sunburst`

Tool: `render_diagram` with `kind: "chart-sunburst"`. Part-to-whole as concentric rings; the angle of a sector is proportional to its value.

```json
{
  "title": "Disk usage",
  "nodes": [
    {
      "id": "src"
    },
    {
      "id": "app",
      "parent": "src"
    },
    {
      "id": "main.ts",
      "parent": "app",
      "value": 120
    },
    {
      "id": "util.ts",
      "parent": "app",
      "value": 45
    },
    {
      "id": "lib",
      "parent": "src"
    },
    {
      "id": "parser.ts",
      "parent": "lib",
      "value": 210
    },
    {
      "id": "lexer.ts",
      "parent": "lib",
      "value": 95
    },
    {
      "id": "docs",
      "value": 160
    },
    {
      "id": "assets"
    },
    {
      "id": "logo.png",
      "parent": "assets",
      "value": 80
    },
    {
      "id": "font.woff",
      "parent": "assets",
      "value": 35
    },
    {
      "id": "README.md",
      "value": 12
    }
  ],
  "unit": "KB"
}
```

- Same `nodes` format and rules as `chart-treemap` (flat id / parent / leaf value, depth at most 6, at most 500 nodes).
- Top-level nodes share the full circle; children subdivide their parent's angle. A table beside the chart lists the top-level nodes with value and share; the total is in the center. Names are written in sectors that are big enough; every sector has a tooltip `path: value (share)`. Very narrow sectors (under about 0.5 degrees) are drawn but cannot carry a label.
- `title` (1..120 chars) and `width` (240..1200) / `height` (160..800) of the plot area (defaults 560 x 320; treemap 720 x 440; sunburst 480 x 480; pie, donut and chord use the smaller side as the circle's diameter). All text is clean text (no control, bidi or zero-width characters); numbers are finite, and nonzero values are between 1e-9 and 1e15 in size; unknown keys are rejected. Charts have no Mermaid form.
