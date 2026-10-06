---
description: Import graph of a directory with cycles highlighted
argument-hint: [path] [extra options]
---

Call analyze_imports with render: true on the path in: $ARGUMENTS (default: the current directory). Report the cycle count and the files in the largest cycle, the external packages with the most importers, the unresolved imports by reason, and the rendered file paths. If the graph was collapsed or skipped for size, offer a subdirectory or externals: false.
