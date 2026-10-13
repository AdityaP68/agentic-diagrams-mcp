---
name: add-renderer
description: Checklist for adding a new diagram type/renderer to diagram-mcp.
---

1. Add a row to `docs/knowledge/diagram-catalog.md` (type, engine G/C/V/M, status).
2. Add the input schema (zod) and export it to JSON Schema; describe it in `docs/knowledge/spec.md`.
3. Write tests first (test-writer subagent): schema validation, golden SVG (normalized), property/invariant test, text-overflow check, determinism x3.
4. Implement the renderer; renderers never parse code and never read the filesystem outside the output dir.
5. Output: file path + stats + small PNG; save source beside render; deterministic filename (content hash).
6. Add a syntax note to the shipped skill (`plugin/skills/diagrams/`) and update `diagram_catalog`.
7. Goldens only via `npm run snapshots:update -- --reason "..."`. Run `npm run check`, then add a ledger note.
