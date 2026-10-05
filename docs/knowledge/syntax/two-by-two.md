# Syntax note: `two-by-two`

Tool: `render_diagram` with `kind: "two-by-two"`. A 2x2 matrix with labelled axes and a titled list in each quadrant (impact/effort, urgent/important, risk/likelihood).

```json
{
  "title": "Prioritisation",
  "xAxis": { "name": "Effort", "low": "Low effort", "high": "High effort" },
  "yAxis": { "name": "Impact", "low": "Low impact", "high": "High impact" },
  "topLeft": { "title": "Quick wins", "items": ["Fix onboarding typos"] },
  "topRight": { "title": "Big bets", "items": ["Rewrite billing"] },
  "bottomLeft": { "title": "Fill-ins", "items": [] },
  "bottomRight": { "title": "Money pits", "items": ["Custom CMS"] }
}
```

- The x axis runs from `low` (left) to `high` (right); the y axis from `low` (bottom) to `high` (top). So `topLeft` is high y, low x.
- All four quadrants and both axes are required; axis `name` is optional; `low`/`high` are up to 40 characters; quadrant `items` (0..20, up to 200 characters) are assigned to quadrants, not positioned inside them.
- For items placed at coordinates (a scatter-like quadrant chart) this kind is not suitable.
