# Syntax note: `swot`

Tool: `render_diagram` with `kind: "swot"`. Strengths and weaknesses (internal) above opportunities and threats (external).

```json
{
  "title": "Coffee shop expansion",
  "strengths": ["Loyal regulars", "Prime corner location"],
  "weaknesses": ["Small kitchen"],
  "opportunities": ["Office park opening next door"],
  "threats": ["Chain opening nearby", "Rising bean prices"]
}
```

- All four lists are required (use `[]` for none; an empty list shows "(none)"); at most 20 items of 1..200 characters each. Items are bullets, wrapped to 4 lines.
- Layout is fixed: top left strengths, top right weaknesses, bottom left opportunities, bottom right threats. For a custom 2x2 with your own axes use `two-by-two`.
