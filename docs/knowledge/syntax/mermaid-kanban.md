# Mermaid export: Kanban (native spec)

Input: `{ columns: [{ title, cards: [{ text, assigned?, ticket?, priority?: "Very High"|"High"|"Low"|"Very Low" }] }] }`. Beta in Mermaid 11.4.

```
kanban
    c1[Doing]
        k1[Build exporter]@{ ticket: 'M8-1', assigned: 'ana', priority: 'Very High' }
```

Tool: `export_mermaid { type: "kanban", spec, ... }` (contract: `docs/knowledge/spec/export_mermaid.md`). Output is Mermaid SOURCE (pinned subset of Mermaid 11.4), checked by a structural validator, not by Mermaid. Quirks and risks: `docs/knowledge/engine-notes/m8.md`. Golden: `test/golden/m8.kanban.mmd`.
