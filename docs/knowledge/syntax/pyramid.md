# Syntax note: `pyramid`

Tool: `render_diagram` with `kind: "pyramid"`. A hierarchy that widens toward the base (needs, test pyramid, org layers).

```json
{
  "title": "Test pyramid",
  "levels": [
    { "label": "End-to-end", "text": "few, slow" },
    { "label": "Integration" },
    { "label": "Unit", "text": "many, fast" }
  ]
}
```

- `levels` (1..10) run from the **top (apex) to the base**. `label` 1..60 chars, optional `text` 1..120 chars. Text is wrapped to the width available at the top of the level's band, so a long label makes the level taller instead of overflowing.
