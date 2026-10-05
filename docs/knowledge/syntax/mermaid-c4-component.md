# Mermaid export: C4 component (Graph IR)

Input: Graph IR; kinds component, component_db, component_queue, component_ext (default component). Same attrs and edges as C4 container; edge kind `bidirectional` gives BiRel.

```
C4Component
    Component(e0, "Controller", "Express")
    BiRel(e1, e2, "Notifies")
```

Tool: `export_mermaid { type: "c4-component", spec, ... }` (contract: `docs/knowledge/spec/export_mermaid.md`). Output is Mermaid SOURCE (pinned subset of Mermaid 11.4), checked by a structural validator, not by Mermaid. Quirks and risks: `docs/knowledge/engine-notes/m8.md`. Golden: `test/golden/m8.c4-component.mmd`.
