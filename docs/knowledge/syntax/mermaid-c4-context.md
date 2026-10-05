# Mermaid export: C4 context (Graph IR)

Input: Graph IR; kinds person, person_ext, system, system_ext, system_db, system_queue (default system). `attrs.description`; groups are boundaries (`attrs.boundary`: enterprise|system|container); edge `label` and `attrs.technology`; `meta.title`.

```
C4Context
    Person(e0, "Customer", "Buys things")
    Rel(e0, e1, "Uses")
```

Tool: `export_mermaid { type: "c4-context", spec, ... }` (contract: `docs/knowledge/spec/export_mermaid.md`). Output is Mermaid SOURCE (pinned subset of Mermaid 11.4), checked by a structural validator, not by Mermaid. Quirks and risks: `docs/knowledge/engine-notes/m8.md`. Golden: `test/golden/m8.c4-context.mmd`.
