# Mermaid export: ER diagram (native spec)

Input: `{ entities: [{ id, label?, attributes?: [{ type, name, keys?: ["PK"|"FK"|"UK"], comment? }] }], relationships?: [{ from, to, fromCardinality, toCardinality, identifying?, label? }] }`. Cardinalities: one, zero-or-one, zero-or-more, one-or-more.

Attribute `type`/`name` are sanitized to `[A-Za-z0-9_]` (they are identifiers).

```
erDiagram
    e0["Customer"] {
        int id PK
    }
    e0 ||--o{ e1 : "places"
```

Tool: `export_mermaid { type: "er-diagram", spec, ... }` (contract: `docs/knowledge/spec/export_mermaid.md`). Output is Mermaid SOURCE (pinned subset of Mermaid 11.4), checked by a structural validator, not by Mermaid. Quirks and risks: `docs/knowledge/engine-notes/m8.md`. Golden: `test/golden/m8.er-diagram.mmd`.
