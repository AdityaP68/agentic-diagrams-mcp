# Mermaid export: Flowchart (Graph IR)

Input: Graph IR. Optional `direction` TB|LR|BT|RL.

- Node `kind` picks the shape: decision (diamond), start/end (stadium), database (cylinder), circle/event, subroutine/call, io (parallelogram), hexagon, round; default rectangle.
- Edge `kind`: dotted/dashed/async/optional dotted, thick/critical thick; `unresolved` edges are dotted; `label` is the edge text; `directed: false` draws plain lines.
- `groups` become nested subgraphs (empty groups are omitted). Unresolved nodes get a dashed class.

```
flowchart LR
    n0(["Start"])
    subgraph s0["Backend"]
        n1[("Users DB")]
    end
    n0 -->|"yes"| n1
```

Tool: `export_mermaid { type: "flowchart", spec, ... }` (contract: `docs/knowledge/spec/export_mermaid.md`). Output is Mermaid SOURCE (pinned subset of Mermaid 11.4), checked by a structural validator, not by Mermaid. Quirks and risks: `docs/knowledge/engine-notes/m8.md`. Golden: `test/golden/m8.flowchart.mmd`.
