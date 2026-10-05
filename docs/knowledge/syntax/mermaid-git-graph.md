# Mermaid export: Git graph (native spec)

Input: `{ steps: [commit {id?, tag?, type?} | branch {name} | checkout {name} | merge {branch, id?, tag?} | cherry-pick {id}] }`. Branch names must match `^[A-Za-z][A-Za-z0-9_-]{0,47}` (identifiers; not escaped) and not be a gitGraph keyword; the main branch is `main`; the first step must be a commit.

```
gitGraph
    commit id: "init"
    branch develop
    commit id: "feat-1" tag: "v0.1"
    checkout main
    merge develop id: "sync"
```

Tool: `export_mermaid { type: "git-graph", spec, ... }` (contract: `docs/knowledge/spec/export_mermaid.md`). Output is Mermaid SOURCE (pinned subset of Mermaid 11.4), checked by a structural validator, not by Mermaid. Quirks and risks: `docs/knowledge/engine-notes/m8.md`. Golden: `test/golden/m8.git-graph.mmd`.
