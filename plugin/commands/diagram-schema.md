---
description: ER diagram or table creation order from SQL files
argument-hint: [path] [er|dependency]
---

Call analyze_schema with render: "both" on: $ARGUMENTS (default: current directory, view er). Report the tables, foreign-key cycles, the creation order, unresolved references and the file paths.
