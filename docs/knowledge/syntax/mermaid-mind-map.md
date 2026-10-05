# Mermaid export: Mind map (Graph IR)

Input: Graph IR forming a tree: edges run parent to child; exactly one node has no incoming edge (the root, drawn as a circle); at most one parent per node; depth at most 64.

```
mindmap
  n0(("Project"))
    n1["Plan"]
      n2["Scope"]
```

Tool: `export_mermaid { type: "mind-map", spec, ... }` (contract: `docs/knowledge/spec/export_mermaid.md`). Output is Mermaid SOURCE (pinned subset of Mermaid 11.4), checked by a structural validator, not by Mermaid. Quirks and risks: `docs/knowledge/engine-notes/m8.md`. Golden: `test/golden/m8.mind-map.mmd`.
