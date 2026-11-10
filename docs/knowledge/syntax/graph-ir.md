# Graph IR diagrams (`render_graph`)

Flowcharts, architecture maps, org charts, networks, trees and other node-and-edge diagrams are drawn from one document, the Graph IR, by `render_graph` (SVG and PNG next to saved source). Check it first with `validate_diagram` (`kind: "graph"`); Mermaid text for the types that have it comes from `export_mermaid`.

```json
{
  "version": 1,
  "directed": true,
  "nodes": [
    { "id": "web", "label": "Web app", "kind": "component", "group": "front" },
    { "id": "api", "label": "API", "kind": "component", "group": "back" },
    { "id": "db", "label": "Orders DB", "kind": "database", "group": "back" }
  ],
  "edges": [
    { "source": "web", "target": "api", "label": "HTTPS" },
    { "source": "api", "target": "db", "label": "SQL" }
  ],
  "groups": [
    { "id": "front", "label": "Frontend" },
    { "id": "back", "label": "Backend" }
  ]
}
```

## Draw block (optional)

Presentation fields, all optional and strict; an IR without them renders as before. Text is cleaned and cut to fit (cuts count in `truncatedLabels`).

```json
{
  "draw": {
    "title": "Order flow",
    "takeaway": "Checkout waits on payment",
    "legend": "auto",
    "notes": [{ "text": "Retries 3 times", "edge": "pay" }]
  },
  "nodes": [
    { "id": "api", "draw": { "subtitle": "REST", "badge": "v2", "emphasis": "highlight" } }
  ],
  "edges": [
    { "id": "pay", "source": "api", "target": "db", "draw": { "style": "dashed", "step": 2 } }
  ]
}
```

Limits: title 120, takeaway 200, note 200 (30 notes, one of `on` node or group id, `edge` edge id), subtitle 80, description 160, badge 8; `style` solid, dashed, dotted, thick; `step` 1 to 99; `emphasis` highlight or muted.

- Ids are unique across nodes and groups; edge endpoints must be nodes; a node's `group` and a group's `parent` must exist. Labels are plain text (wrapped, never executed). `attrs` holds flat scalars. Anything you cannot resolve: `"unresolved": true` plus a `reason` (drawn dashed).
- `render_graph` options: `engine` (`auto`, `graphviz`, `elk`; auto picks ELK for grouped graphs up to 200 nodes), `format`, `theme`, `rankdir` (`TB`, `LR`, `BT`, `RL`), `name`. Caps: 1,000 nodes and 2,000 edges (Graphviz), 200 and 500 (ELK). Many graphs in one call: `render_graph` with `items`.
- `kind` is free text that analyzers and exporters read; `render_graph` draws every node as a labelled box (the kind only changes the fill) and groups as clusters, so notations such as decision diamonds, start/end pseudo states or person shapes exist only in the Mermaid export (`export_mermaid`). Use these conventions so the same document also exports to Mermaid:

| catalog id                                   | how to model it                                                                                                                   |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `layered-architecture`                       | one group per layer (`parent` for sub-layers), components as nodes, edges point to the layer below; `rankdir: "TB"`               |
| `component-diagram`                          | components as nodes (`kind: "component"`), interfaces as `kind: "interface"` nodes, edges are uses                                |
| `deployment-diagram`                         | groups for hosts or clusters, nodes for artifacts, edges for traffic                                                              |
| `network-topology`                           | undirected (`directed: false`), nodes for devices, edge labels for links or VLANs                                                 |
| `queue-topology`                             | nodes for producers, queues (`kind: "queue"`) and consumers, edges are publish or consume                                         |
| `microservice-map`                           | one node per service, a group per team or domain, edge labels for protocol                                                        |
| `flowchart`                                  | `kind` picks the Mermaid shape: `decision`, `start`, `end`, `database`, `subroutine`, `io`; edge labels for branches              |
| `state-machine`                              | states as nodes, transitions as labelled edges, `kind: "start"` / `"end"` for the pseudo states                                   |
| `decision-tree`                              | `kind: "decision"` for questions, leaves as `kind: "end"`, edge labels are the answers                                            |
| `org-chart`                                  | people or roles as nodes, edges from manager to report, `rankdir: "TB"`                                                           |
| `process-flow`                               | like a flowchart, optionally with groups as swim areas                                                                            |
| `mind-map`                                   | one root, children as edges away from it; `rankdir: "LR"`                                                                         |
| `concept-map`                                | free nodes with verb-labelled edges                                                                                               |
| `family-tree`                                | edges from parent to child, `directed: true`, one node per person                                                                 |
| `relationship-network`                       | undirected or labelled edges between people or entities                                                                           |
| `taxonomy-tree`                              | single-parent tree from general to specific, `rankdir: "TB"` or `"LR"`                                                            |
| `learning-path`                              | prerequisites as edges (`source` is a prerequisite of `target`), groups for levels                                                |
| `c4-context`, `c4-container`, `c4-component` | nodes with `kind: "person"`, `"system"`, `"container"`, `"component"`, groups as boundaries; use `export_mermaid` for the C4 text |

Contract and caps: `docs/knowledge/ir-schema.md`, `docs/knowledge/spec.md` (`render_graph`).
