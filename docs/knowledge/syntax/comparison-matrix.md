# Syntax note: `comparison-matrix`

Tool: `render_diagram` with `kind: "comparison-matrix"` (and `validate_diagram` with the same `kind` and the spec as `source`). Options or systems as columns, criteria or roles as rows, a short text in every cell. Optional value codes colour the cells (access maps, RACI, scorecards).

```json
{
  "title": "Access map",
  "takeaway": "Makers never approve their own work",
  "corner": "Role",
  "columns": ["Ledger", "Payments", "Deploy"],
  "columnGroups": [{ "label": "Money", "columns": ["Ledger", "Payments"] }],
  "values": [
    { "key": "M", "label": "make or change", "color": "yellow" },
    { "key": "C", "label": "check or approve", "color": "green", "symbol": "check" },
    { "key": "X", "label": "forbidden", "color": "red", "symbol": "cross" }
  ],
  "rows": [
    { "label": "Finance analyst", "group": "Finance", "cells": ["M D1", "M", ""] },
    { "label": "Finance controller", "group": "Finance", "cells": ["C D1", "C", ""] },
    { "label": "Developer", "group": "Engineering", "cells": ["X", "X", "M"] }
  ],
  "pairs": {
    "title": "One person may hold both?",
    "list": [{ "rows": ["Finance analyst", "Finance controller"], "value": "X" }]
  }
}
```

- `columns`: 1..12 names (1..60 chars). `rows`: 1..60, each with a `label` (1..80) and **exactly one cell per column** (0..160 chars; an empty string leaves the cell blank). A wrong cell count is reported at `spec.rows[i].cells`.
- `corner` (optional) is the heading of the criteria column. Column widths follow the content (90..220 px), cells wrap to 4 lines.
- A row written with `values` instead of `cells`, and numbers as cells, are read as `cells` and as text; everything else stays strict.

Optional fields (plain tables need none of them):

- `values` (1..16): `{ key, label, color, symbol? }`. `key`: 1..6 characters, no whitespace, unique. `color`: `blue yellow green red orange purple teal grey`. `symbol`: `check cross dash dot ring half warn star`. A legend is drawn from this list; do not add legend rows.
- **A cell takes a value when the text up to the first space is exactly the key**: `"M"` and `"M D1"` are M; `"m"`, `"M: x"` and `"Make"` are plain. So `"X-ray"` is not X, but a grade written `"C"` is coded when C is a key. The code is drawn as the symbol (or the key in bold), then the rest of the text.
- `takeaway` (1..200): up to 3 lines under the title.
- `rows[].group` (1..60): consecutive rows with the same group get a band; keep a group's rows together.
- `columnGroups` (1..12): `{ label, columns }`, naming adjacent columns in their `columns` order, each column in at most one group.
- `pairs`: `{ title?, list }`, `list` 1..200 of `{ rows: [label, label], value: key }`. A row-by-row panel beside the grid shows which two rows may not (or only with safeguards) be combined. Use it instead of extra rows. The panel runs from the first row to the last row any pair names; put rows that pair with nothing after it.

The result has `checks` (counts and items with a code, path and hint): unused or look-alike values, a split group, a repeated pair, cells that nearly match a code or match none.
