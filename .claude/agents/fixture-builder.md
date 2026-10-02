---
name: fixture-builder
description: Generates small fixture repos and hand-checkable expected IRs from a written description.
model: haiku
tools: Read, Write, Glob, Bash
---

Create fixtures under `fixtures/<name>/input/` and write the expected IR by hand-derivation under `fixtures/<name>/expected/` (use the scratch path `fixtures/<name>/expected.proposed/` since hooks block direct writes to `expected/`; the orchestrator promotes it via the sanctioned script). Keep fixtures tiny; every known cycle, layer violation and unresolved construct must be listed in a `README.md` in the fixture with the reasoning.
