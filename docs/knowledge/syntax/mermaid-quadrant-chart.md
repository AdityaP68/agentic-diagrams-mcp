# Mermaid export: Quadrant chart (native spec)

Input: `{ title?, xAxis?: { low, high? }, yAxis?: { low, high? }, quadrants?: { topRight?, topLeft?, bottomLeft?, bottomRight? }, points: [{ label, x, y }] }` with x and y in 0..1. Beta.

```
quadrantChart
    x-axis Low reach --> High reach
    quadrant-1 Expand
    Campaign A: [0.3, 0.6]
```

Tool: `export_mermaid { type: "quadrant-chart", spec, ... }` (contract: `docs/knowledge/spec/export_mermaid.md`). Output is Mermaid SOURCE (pinned subset of Mermaid 11.4), checked by a structural validator, not by Mermaid. Quirks and risks: `docs/knowledge/engine-notes/m8.md`. Golden: `test/golden/m8.quadrant-chart.mmd`.
