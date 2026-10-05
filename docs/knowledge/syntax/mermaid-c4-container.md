# Mermaid export: C4 container (Graph IR)

Input: Graph IR; kinds container, container_db, container_queue, container_ext (default container) and the context kinds. `attrs.technology` and `attrs.description` fill the extra arguments; edges become Rel/BiRel.

```
C4Container
    Container(e0, "Web app", "React", "UI")
    Rel(e0, e1, "Calls", "JSON/HTTPS")
```

Tool: `export_mermaid { type: "c4-container", spec, ... }` (contract: `docs/knowledge/spec/export_mermaid.md`). Output is Mermaid SOURCE (pinned subset of Mermaid 11.4), checked by a structural validator, not by Mermaid. Quirks and risks: `docs/knowledge/engine-notes/m8.md`. Golden: `test/golden/m8.c4-container.mmd`.
