# Mermaid export: Class diagram (Graph IR)

Input: Graph IR. Optional `direction`.

- Node = class; kind interface/abstract/enum/service adds a `<<stereotype>>`.
- Members from node attrs: `"field:<vis?name>": "<type>"`, `"method:<vis?name(params)>": "<return type>"` (visibility is one of + - # ~). At most 50 per class.
- Edge kind: inherits/extends, implements/realizes, composition, aggregation, dependency/uses/imports/calls, otherwise association. Source is the child/owner/dependent.
- Groups become (non-nested) namespaces.

```
classDiagram
    class n0["Animal"]
    <<abstract>> n0
    n0 : +speak() void
    n0 <|-- n1
```

Tool: `export_mermaid { type: "class-diagram", spec, ... }` (contract: `docs/knowledge/spec/export_mermaid.md`). Output is Mermaid SOURCE (pinned subset of Mermaid 11.4), checked by a structural validator, not by Mermaid. Quirks and risks: `docs/knowledge/engine-notes/m8.md`. Golden: `test/golden/m8.class-diagram.mmd`.
