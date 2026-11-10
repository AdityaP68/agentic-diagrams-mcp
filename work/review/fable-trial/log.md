# Fable picture trial: call log (2026-11-10)

All product calls went through the diagram-mcp MCP tools; outputs landed in `diagram-out/2026-11-10/` and were copied to `work/review/fable-trial/tools/`.

| # | call | result |
|---|------|--------|
| 1 | `validate_diagram` kind graph, probe with the fields I wanted (`title`, `draw{title,legend,notes}`, node `shape`, `subtitle`, edge `style`, `step`) | INVALID_INPUT, 4 issues: every wanted key is "Unrecognized" (strict IR). Intended probe. |
| 2 | `diagram_catalog` category architecture | 10 types; all say "drawn as labelled boxes; kind is a convention, not a shape". |
| 3 | `diagram_catalog` type c4-container | guide: kind only changes the fill; shapes exist only in Mermaid export. |
| 4 | `render_graph` v1, ELK, rankdir LR, 3-line labels with `\n`, legend as 3 note nodes in a fake group | OK but 2400x436 strip (5.5:1), unreadable; `\n` collapsed and re-wrapped; group label cut to "...how to…". |
| 5 | `render_graph` items: v2 ELK TB, v3 Graphviz TB (one-line labels, title and legend as two note nodes) | both OK. v2 readable; v3 has edge labels printed over each other. Workflow engine (`kind: workflow`) got the same green as databases. |
| 6 | `render_graph` v4, ELK TB, async edges marked `unresolved: true` to get dashes | OK; dashed orange lines, but stats say `unresolved: 6`, which is false. Best picture the tools can make today. |

Unintended failures: 0. Wanted but impossible: see the gap table in `docs/reviews/fable-picture-trial.md`.
Redesign: `redesign/gen.mjs` (2 renders: first draft, then label and legend fixes).
