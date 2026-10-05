# Syntax note: `cycle`

Tool: `render_diagram` with `kind: "cycle"`. A repeating process (PDCA, a release loop, the water cycle).

```json
{
  "title": "Plan, do, check, act",
  "steps": [
    { "label": "Plan", "text": "Define the goal" },
    { "label": "Do" },
    { "label": "Check" },
    { "label": "Act" }
  ]
}
```

- `steps` (3..12) are placed clockwise starting at the top and are numbered ("1. Plan"); arrows follow the order and the last one returns to step 1. `label` 1..60 chars, optional `text` 1..120.
- The circle grows until no two boxes are closer than 40 px, so long labels make a larger diagram rather than overlapping boxes.
- Fewer than 3 steps is a different shape: use a flow or two boxes instead.
