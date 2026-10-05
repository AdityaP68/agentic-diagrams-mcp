# Mermaid export: Roadmap (native spec)

Input: either the gantt spec (`sections`, emitted as a gantt chart) or the timeline spec (`events`, emitted as a timeline). See the gantt and timeline notes.

Tool: `export_mermaid { type: "roadmap", spec, ... }` (contract: `docs/knowledge/spec/export_mermaid.md`). Output is Mermaid SOURCE (pinned subset of Mermaid 11.4), checked by a structural validator, not by Mermaid. Quirks and risks: `docs/knowledge/engine-notes/m8.md`. Golden: `test/golden/m8.roadmap.mmd`.
