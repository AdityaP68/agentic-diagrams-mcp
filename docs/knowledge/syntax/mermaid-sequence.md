# Mermaid export: Sequence (native spec (shared contract with the custom SVG renderer))

Input: `{ title?, participants: [{ id, label? }], messages: [{ from, to, text, kind?: "sync"|"async"|"reply" }], notes?: [{ over: id | [id, id], text, afterMessage?: int }] }`. `from === to` is a self message; a note follows message `afterMessage` (default: the end).

```
sequenceDiagram
    participant p0 as User
    p0->>p1: Open login page
    p1-)p2: POST /login
    p2-->>p1: 200 OK
    Note over p1,p2: TLS enforced
```

Tool: `export_mermaid { type: "sequence", spec, ... }` (contract: `docs/knowledge/spec/export_mermaid.md`). Output is Mermaid SOURCE (pinned subset of Mermaid 11.4), checked by a structural validator, not by Mermaid. Quirks and risks: `docs/knowledge/engine-notes/m8.md`. Golden: `test/golden/m8.sequence.mmd`.
