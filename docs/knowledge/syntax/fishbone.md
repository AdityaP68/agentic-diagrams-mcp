# Syntax note: `fishbone`

Tool: `render_diagram` with `kind: "fishbone"`. Cause-and-effect (Ishikawa) analysis: one effect, causes grouped by category.

```json
{
  "title": "Why did the deploy fail?",
  "effect": "Failed production deploy",
  "categories": [
    {
      "name": "People",
      "causes": [
        { "text": "On-call unfamiliar with the service", "subcauses": ["No handover notes"] }
      ]
    },
    {
      "name": "Process",
      "causes": [{ "text": "No staging soak" }, { "text": "Manual config edit" }]
    }
  ]
}
```

- `categories` (1..8) alternate above and below the spine, starting above; typical sets are People / Process / Tools / Environment (6M or 4P also work). Each has `causes` (1..8), each cause may list `subcauses` (0..4).
- Cause rows are one line each; text longer than about 240 px is shortened with an ellipsis (the full text is in the tooltip; counted in `stats.truncatedLabels`). Keep causes to a short phrase.
- Rows read outward from the spine (the first cause is the one closest to it).
