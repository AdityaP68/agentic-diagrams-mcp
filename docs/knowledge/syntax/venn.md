# Syntax note: `venn`

Tool: `render_diagram` with `kind: "venn"`. Two or three overlapping sets, or nested sets (Euler-style containment).

```json
{
  "title": "Skills",
  "sets": [
    { "id": "a", "label": "Design", "items": ["Layout"] },
    { "id": "b", "label": "Code", "items": ["Types"] },
    { "id": "c", "label": "Product" }
  ],
  "overlaps": [
    { "sets": ["a", "b"], "label": "Prototyping" },
    { "sets": ["a", "b", "c"], "label": "Unicorn" }
  ]
}
```

- `sets`: 2 or 3, each with a unique `id`, a `label` (1..60) and up to 8 `items` (1..80 chars). The label (bold) and items are written in the part of the circle that belongs to that set alone.
- `overlaps` (0..4): text for the region shared by exactly the listed sets (`sets` has 2 or 3 ids, each combination at most once). Regions you do not list stay empty.
- `"mode": "nested"` draws `sets[0]` as the outermost circle containing `sets[1]`, which contains `sets[2]` (a subset chain: Animals > Mammals > Dogs); `overlaps` is not allowed there.
- The circles are scaled until every region's text fits inside it. If a region still cannot hold its text at the largest size, trailing items become "+N more" and `stats.truncatedLabels` says how many were dropped. Keep items short and few.
