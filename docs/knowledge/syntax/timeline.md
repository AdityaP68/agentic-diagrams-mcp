# Syntax note: `timeline`

Tool: `render_diagram` with `kind: "timeline"`. Dated or phased events in order: release history, project phases, a history lesson.

```json
{
  "title": "Release history",
  "events": [
    { "label": "2021", "text": "Project kickoff" },
    { "label": "Q3 2022", "text": "Public beta" },
    { "label": "March to June 2023", "text": "Hardening" }
  ]
}
```

- `events` (1..100) are drawn top to bottom in the order given; sort them yourself. `label` (1..60 chars) is free text for the date or period (it is not parsed); `text` (0..300 chars) is the card text.
- For events positioned on a real calendar axis with durations use `gantt` instead.
- Long text wraps to 5 lines, then ends in an ellipsis (full text stays in the SVG tooltip and the saved JSON).
