# Mermaid export: Gantt (native spec (shared contract with the custom SVG renderer))

Input: `{ title?, sections: [{ name, tasks: [{ id, label, start: "YYYY-MM-DD", end?, days? }] }] }`. Task ids must be unique but are not emitted (ids are generated). `end` wins over `days`; default 1 day.

```
gantt
    dateFormat YYYY-MM-DD
    section Design
        Write spec :t0, 2025-01-06, 2025-01-17
        Review :t1, 2025-01-20, 5d
```

Tool: `export_mermaid { type: "gantt", spec, ... }` (contract: `docs/knowledge/spec/export_mermaid.md`). Output is Mermaid SOURCE (pinned subset of Mermaid 11.4), checked by a structural validator, not by Mermaid. Quirks and risks: `docs/knowledge/engine-notes/m8.md`. Golden: `test/golden/m8.gantt.mmd`.
