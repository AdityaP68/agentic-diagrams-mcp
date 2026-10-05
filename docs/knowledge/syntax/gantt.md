# Syntax note: `gantt`

Tool: `render_diagram` with `kind: "gantt"`. Tasks on a day-resolution calendar axis, grouped in sections.

```json
{
  "title": "Website relaunch",
  "sections": [
    {
      "name": "Design",
      "tasks": [
        { "id": "research", "label": "User research", "start": "2025-01-06", "days": 10 },
        { "id": "wire", "label": "Wireframes", "start": "2025-01-13", "end": "2025-01-31" }
      ]
    },
    {
      "name": "Build",
      "tasks": [{ "id": "front", "label": "Front end", "start": "2025-01-27", "end": "2025-03-14" }]
    }
  ]
}
```

- `start` and `end` are real dates `YYYY-MM-DD` (1900..2200). **`end` is exclusive**: the bar covers `start` up to, not including, `end`. `days` is the duration. With both they must satisfy `end - start == days`; with neither the task lasts one day.
- At most 20 sections, 60 tasks per section, 120 tasks in total; task `id`s are unique across the whole chart; the whole chart may span at most 7,300 days.
- Dependencies ("after X") are not modelled: resolve them to dates before calling.
- The axis labels itself with date ticks chosen from the span; hover text (`<title>`) on each bar gives its dates.
