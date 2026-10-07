# Syntax note: `chart-treemap`

Tool: `render_diagram` with `kind: "chart-treemap"`. Part-to-whole as nested rectangles with area proportional to value (squarified).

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

- `nodes` (1..500) is a flat list of `{ "id", "parent"?, "value"? }`. `id` is unique (1..40 chars); `parent` names another node (omit it for a top-level node; several top-level nodes are allowed). Only leaves have a `value` (a positive number); an inner node is the sum of its children and must not have one. Depth at most 6; cycles are rejected.
- Siblings are sorted by size, tiles are labelled when they fit and every node has a tooltip `path: value (share of total)`. A tile too small for its children says in its tooltip how many items were not drawn. Optional `unit`.
- `title` (1..120 chars) and `width` (240..1200) / `height` (160..800) of the plot area (defaults 560 x 320; treemap 720 x 440; sunburst 480 x 480; pie, donut and chord use the smaller side as the circle's diameter). All text is clean text (no control, bidi or zero-width characters); numbers are finite, and nonzero values are between 1e-9 and 1e15 in size; unknown keys are rejected. Charts have no Mermaid form.
