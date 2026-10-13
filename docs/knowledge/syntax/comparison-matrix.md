# Syntax note: `comparison-matrix`

Tool: `render_diagram` with `kind: "comparison-matrix"`. Options as columns, criteria as rows, a short text in every cell.

```json
{
  "title": "Database options",
  "corner": "Criterion",
  "columns": ["PostgreSQL", "MySQL", "SQLite"],
  "rows": [
    { "label": "Concurrency", "cells": ["Excellent (MVCC)", "Good", "Single writer"] },
    { "label": "Setup effort", "cells": ["Moderate", "Moderate", "None"] }
  ]
}
```

- `columns`: 1..12 names (1..60 chars). `rows`: 1..60, each with a `label` (1..80) and **exactly one cell per column** (0..160 chars; an empty string leaves the cell blank). A wrong cell count is reported at `spec.rows[i].cells`.
- `corner` (optional) is the heading of the criteria column. Column widths follow the content (90..220 px), cells wrap to 4 lines.
- Put symbols such as a check mark or a dash in cells if you want a quick-scan grid; colors are not used to encode values.
- A row written with `values` instead of `cells`, and numbers as cells, are read as `cells` and as text (agents do this often); everything else stays strict.
