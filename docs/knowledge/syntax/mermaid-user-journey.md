# Mermaid export: User journey (native spec)

Input: `{ title?, sections: [{ name, tasks: [{ name, score: 1..5, actors: [string] }] }] }`.

```
journey
    section Go to work
        Commute: 2: Me, Cat
```

Tool: `export_mermaid { type: "user-journey", spec, ... }` (contract: `docs/knowledge/spec/export_mermaid.md`). Output is Mermaid SOURCE (pinned subset of Mermaid 11.4), checked by a structural validator, not by Mermaid. Quirks and risks: `docs/knowledge/engine-notes/m8.md`. Golden: `test/golden/m8.user-journey.mmd`.
