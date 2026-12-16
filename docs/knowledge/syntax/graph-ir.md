# Graph IR diagrams (`render_graph`)

Flowcharts, architecture maps, org charts, networks, trees and other node-and-edge diagrams are drawn from one document, the Graph IR, by `render_graph` (SVG and PNG next to saved source). Render directly; on `INVALID_INPUT` fix the named `path` and retry once. `validate_diagram` (`kind: "graph"`) is only for checking a document without drawing it. Mermaid text for the types that have it comes from `export_mermaid`.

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

Side panels: `draw.panels` (optional, 0..6) draws the same boxed panels as the sequence, process and comparison-matrix kinds (`notes`, `keyvalue`, `table`, `checklist`, `legend`, `flow`; fields, caps and the `side` rule are in those guides) beside the framed picture, for rules, key facts or an approval chain that do not belong on a node. Put rules in a `notes` panel, not in `draw.notes` (which are short remarks tied to a node or edge). Unlike other draw text, panel text is rejected, not cleaned, when it holds control or invisible characters. Each list in a panel holds at most 64 entries. Panels count no draw item or byte; cut panel text counts in `truncatedLabels`. A graph whose only `draw` key is `panels` is in draw mode (`engine: "auto"` then picks ELK, as for any `draw`).

```json
{
  "draw": {
    "title": "Ledger and bank reconciliation",
    "panels": [
      {
        "kind": "notes",
        "title": "Rules",
        "numbered": true,
        "items": ["The lines of an entry sum to zero.", "A posted entry is never edited."]
      },
      {
        "kind": "keyvalue",
        "title": "Databases",
        "items": [{ "key": "ledger", "value": "accounts and journal entries", "color": "blue" }]
      }
    ]
  }
}
```

Node shapes: `draw.shape` is `box`, `rounded`, `pill`, `circle`, `circle-thick`, `bullseye`, `diamond`, `hexagon`, `cylinder`, `queue`, `document`, `note` or `person`. Crow's-foot and UML line ends: `head` and `tail` in an edge `draw` (`crow-one`, `crow-zero-one`, `crow-one-many`, `crow-zero-many`, `triangle-hollow`, `diamond`, `diamond-filled`, `open`, `circle`, `arrow`, `none`).

## Member rows (tables, classes, services)

`draw.compartments` lists members as rows inside a node (up to 4 compartments of up to 200 rows; a row has `name` and optional `type`, `vis`, `key`). A node with rows can only take the `draw.shape` values `box` or `rounded`.

```json
{
  "version": 1,
  "nodes": [
    {
      "id": "customer",
      "label": "customer",
      "draw": { "compartments": [{ "rows": [{ "name": "id", "type": "int", "key": "pk" }] }] }
    },
    {
      "id": "order",
      "label": "order",
      "draw": {
        "compartments": [
          {
            "rows": [
              { "name": "id", "type": "int", "key": "pk" },
              { "name": "customer_id", "type": "int", "key": "fk" }
            ]
          }
        ]
      }
    }
  ],
  "edges": [
    {
      "source": "order",
      "target": "customer",
      "draw": { "head": "crow-one", "tail": "crow-zero-many" }
    }
  ]
}
```

Limits: title 120, takeaway 200, note 200 (30 notes, one of `on` node or group id, `edge` edge id), subtitle 80, description 160, badge 8; `style` solid, dashed, dotted, thick; `step` 1 to 99; `emphasis` highlight or muted. `emphasis: "highlight"` is the alert colour (red in the classic style, as for import cycles): a main path should use `style: "thick"` instead. Graph `draw.legendLabels` (1..24, `{ key, label }`, label up to 60, each key once) replaces the generated words of the legend entry with that key: `style:solid|dashed|dotted|thick`, `emphasis:highlight|muted`, `step`, `tone:<tone>`, `role:<role>` (the first role of an entry), `end:<end>`, `vis`; a key with no entry has no effect. Edge `draw.tone` (`warn` or `bad`) draws the edge and its arrowhead in that tone's line colour; use it only towards nodes of the same tone, so colour is not the only cue (highlight, unresolved and muted edges keep their own look; the `line` style keeps the plain colour).

Dressing a saved analyzer IR: add `"dress": {}` to the graph `draw` of an IR from `analyze_schema`, `analyze_infra` or `analyze_types` (read from `provenance.analyzer`) and `render_graph` builds the member rows, key marks and line ends from the analyzer facts, as the analyzer's own picture does, while keeping your title, notes, subtitles and emphasis (your node and edge `draw` keys win). `"numbers": true` also writes `1`, `0..1`, `0..*` next to the crow's feet of foreign keys. `"domains"` (default true) gives each top-level group its own fill with the group label in the legend, when 2 or more groups hold tables (up to 6 groups). The result gains `rows`; any other IR reports `rows.reason: "no-facts"` and draws as without `dress`. Example: `"draw": { "title": "Ledger", "dress": { "numbers": true } }`.

- Ids are unique across nodes and groups; edge endpoints must be nodes; a node's `group` and a group's `parent` must exist. Labels are plain text (wrapped, never executed). `attrs` holds flat scalars. Anything you cannot resolve: `"unresolved": true` plus a `reason` (drawn dashed).
- `render_graph` options: `engine` (`auto`, `graphviz`, `elk`; auto picks ELK for grouped graphs up to 200 nodes), `format`, `theme`, `rankdir` (`TB`, `LR`, `BT`, `RL`), `name`. Caps: 1,000 nodes and 2,000 edges (Graphviz), 200 and 500 (ELK). Many graphs in one call: `render_graph` with `items`.
- `kind` is free text that analyzers and exporters read; in the `render_graph` picture it only picks the fill, and groups draw as clusters. Shapes such as decision diamonds, start and end states or persons come from `draw.shape` (without it a node is a labelled box). The Mermaid export (`export_mermaid`) ignores `draw` and takes its shapes from `kind`, so use these conventions to have the same document export well:

| catalog id                                   | how to model it                                                                                                                                                              |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `layered-architecture`                       | one group per layer (`parent` for sub-layers), components as nodes, edges point to the layer below; `rankdir: "TB"`                                                          |
| `component-diagram`                          | components as nodes (`kind: "component"`), interfaces as `kind: "interface"` nodes, edges are uses                                                                           |
| `deployment-diagram`                         | groups for hosts or clusters, nodes for artifacts, edges for traffic                                                                                                         |
| `network-topology`                           | undirected (`directed: false`), nodes for devices, edge labels for links or VLANs                                                                                            |
| `queue-topology`                             | nodes for producers, queues (`kind: "queue"`) and consumers, edges are publish or consume                                                                                    |
| `microservice-map`                           | one node per service, a group per team or domain, edge labels for protocol                                                                                                   |
| `flowchart`                                  | `kind` picks the Mermaid shape: `decision`, `start`, `end`, `database`, `subroutine`, `io`; edge labels for branches                                                         |
| `state-machine`                              | states as nodes, transitions as labelled edges, `kind: "start"` / `"end"` for the pseudo states; for checked statuses and final states use `render_diagram` kind `lifecycle` |
| `decision-tree`                              | `kind: "decision"` for questions, leaves as `kind: "end"`, edge labels are the answers                                                                                       |
| `org-chart`                                  | people or roles as nodes, edges from manager to report, `rankdir: "TB"`                                                                                                      |
| `process-flow`                               | like a flowchart, optionally with groups as swim areas; for real lanes or time columns use `render_diagram` kind `canvas`                                                    |
| `mind-map`                                   | one root, children as edges away from it; `rankdir: "LR"`                                                                                                                    |
| `concept-map`                                | free nodes with verb-labelled edges                                                                                                                                          |
| `family-tree`                                | edges from parent to child, `directed: true`, one node per person                                                                                                            |
| `relationship-network`                       | undirected or labelled edges between people or entities                                                                                                                      |
| `taxonomy-tree`                              | single-parent tree from general to specific, `rankdir: "TB"` or `"LR"`                                                                                                       |
| `learning-path`                              | prerequisites as edges (`source` is a prerequisite of `target`), groups for levels                                                                                           |
| `c4-context`, `c4-container`, `c4-component` | nodes with `kind: "person"`, `"system"`, `"container"`, `"component"`, groups as boundaries; use `export_mermaid` for the C4 text                                            |

Contract and caps: `docs/knowledge/ir-schema.md`, `docs/knowledge/spec.md` (`render_graph`).
