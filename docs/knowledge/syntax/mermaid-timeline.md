# Mermaid export: Timeline (native spec (shared contract with the custom SVG renderer))

Input: `{ title?, events: [{ label, text }] }`; label is a date or period text.

```
timeline
    title Company history
    2019 : Founded
```

Tool: `export_mermaid { type: "timeline", spec, ... }` (contract: `docs/knowledge/spec/export_mermaid.md`). Output is Mermaid SOURCE (pinned subset of Mermaid 11.4), checked by a structural validator, not by Mermaid. Quirks and risks: `docs/knowledge/engine-notes/m8.md`. Golden: `test/golden/m8.timeline.mmd`.
