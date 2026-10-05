# Mermaid export: State machine (Graph IR)

Input: Graph IR. Optional `direction`.

- Node kind `start`/`initial` is the `[*]` source (no incoming edges allowed), `end`/`final` the `[*]` target (no outgoing edges); `choice`, `fork`, `join` are pseudo-states; anything else is a state.
- Edge `label` is the transition text. `groups` are composite states; a transition is emitted inside the lowest composite containing both ends.

```
stateDiagram-v2
    direction TB
    state "Idle" as n1
    [*] --> n1
    n1 --> [*] : shutdown
```

Tool: `export_mermaid { type: "state-machine", spec, ... }` (contract: `docs/knowledge/spec/export_mermaid.md`). Output is Mermaid SOURCE (pinned subset of Mermaid 11.4), checked by a structural validator, not by Mermaid. Quirks and risks: `docs/knowledge/engine-notes/m8.md`. Golden: `test/golden/m8.state-machine.mmd`.
