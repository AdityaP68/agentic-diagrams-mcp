---
description: Draw any diagram from a description or a path
argument-hint: <what to draw, or a directory>
---

Use the diagrams skill to draw: $ARGUMENTS

If this names a directory or repository, pick the analyzer that fits the request (imports, calls, types, folder tree, schema, infra, git). Otherwise call list_diagram_types, then get_syntax_guide and validate_diagram for the chosen type before rendering. Report the file paths, the summary numbers and anything unresolved or truncated.
