---
name: test-protocol
description: Which test layer to use for which change, and how to update snapshots safely.
---

- Pure logic (IR, graph algos, sandbox paths, config): unit tests.
- Renderer output: golden normalized SVG + PNG visual check; invariants via fast-check property tests.
- Analyzer: ground-truth fixtures (precision/recall), "unresolved" reporting, security cases.
- Tools: MCP e2e over stdio (valid, invalid, structured errors).
- Every change: determinism x3 and no-network (the preload is on for the whole run).
- Snapshot updates: only `npm run snapshots:update -- --reason "<why>"`; review the diff; never edit expected files by hand.
- Fast gate after each task: `npm run check`; full suite before milestone commit.
