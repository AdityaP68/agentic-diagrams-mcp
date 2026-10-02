---
name: add-analyzer
description: Checklist for adding a read-only code/infra analyzer that emits the Graph IR.
---

1. Ground truth first: build a tiny fixture (fixture-builder) with a hand-derived expected IR and a README explaining every edge, cycle and unresolved item.
2. Analyzer is read-only and sandboxed: allowlisted roots, `.gitignore` respected, secret files skipped, size/depth/time/node caps.
3. Emit IR only (no drawing). Labels never contain file contents.
4. Anything not resolvable (dynamic import, reflection, unknown module) becomes an IR node/edge with `unresolved: true` and a reason; never silently drop. Report counts in the summary.
5. Tests: ground-truth match (precision/recall on edges), hostile filenames, traversal/symlink, malformed input, resource caps, determinism.
6. Document known limits in `docs/knowledge/engine-notes.md` and the shipped skill.
