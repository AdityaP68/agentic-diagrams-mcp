# Anatomy card: system context

Kind id: `system-context`. Audiences: exec, business, newcomer, engineer. Scenario: `auth-grocery-context`. Sources: README ids in brackets; "proposal" means ours.

## Question

Who uses the system, which outside systems does it depend on, and what flows between them?

Pick another kind when:

- the reader needs the parts inside the system: `architecture-containers`;
- the reader needs where it runs: `deployment`;
- the reader needs the order of one interaction: `authored-sequence`;
- the reader needs who does which business step: `business-process-lanes`.

## Elements

Required:

- The system drawn as one box, its internals hidden [6][3].
- Each user role as a person element [1][3].
- Each outside system the system talks to, marked external by shape or tag, not by colour alone [6][30].
- One labelled line per relationship saying what flows (data or service), not a bare "uses" [3][6].
- A boundary around what the organisation owns [proposal].
- A title naming the diagram type and scope [3].
- A legend when more than one shape or line style is used [2][3].

Recommended:

- A one-line responsibility under each element name [3].
- Acronyms explained on first use [2].
- The riskiest dependency highlighted, the rest muted (exec) [proposal].
- Engineer view: protocol or sync/async on each line [proposal].

Forbidden:

- Containers, components or databases inside the system [1][6].
- Protocols, file paths or class names in exec, business and external views [proposal].
- Vague relation labels from the set "uses", "calls", "data" [3].
- A two-headed arrow carrying one label [3].

## Notation

| element or relation  | drawn as                                                             | source          |
| -------------------- | -------------------------------------------------------------------- | --------------- |
| the system           | box with accent fill, name and one-line responsibility               | [3] (proposal)  |
| person               | person shape (head and shoulders) or box with a person icon          | [3] (proposal)  |
| external system      | box with grey fill and an "external" tag                             | [30] (proposal) |
| boundary             | dashed enclosure with a label tab                                    | proposal        |
| relationship         | solid line, one arrowhead in the direction of the flow, label = what | [3]             |
| engineer-view detail | technology in brackets after the label                               | [3] (proposal)  |

Reading direction: people on top, the system in the centre, outside systems below or to the right; arrows follow the direction of the request or data [proposal].

## Title

Pattern: `<system>: <takeaway about its users or dependencies>`. Example: "FreshCart: every order depends on four outside partners; delivery is the riskiest".

## Density

| audience | max nodes | max edges | source                                                        |
| -------- | --------- | --------- | ------------------------------------------------------------- |
| exec     | 9         | 12        | proposal (profile default 7 [22], raised to fit the scenario) |
| business | 12        | 16        | proposal                                                      |
| engineer | 15        | 20        | proposal                                                      |
| newcomer | 9         | 12        | proposal                                                      |

Nodes are non-boundary elements; boundaries are not counted.

## Content checks

- `context-exec-no-tech`: for audience exec, business or external, no relation has a `tech` value and no label contains a word from the protocol list (HTTP, HTTPS, REST, gRPC, SQL, JDBC, AMQP, MQTT, SOAP, TCP, Kafka).
- `context-external-marked`: every element other than the system and persons has type `external`.
- `context-has-boundary`: at least one boundary contains the system and no external element.
- `context-has-person`: at least one element has type `person`.
- `context-no-internals`: no element has type service, app, datastore, cache, queue, topic or function.
- `context-relation-has-flow`: every relation has a label of at least two words.
- `context-relation-touches-system`: every relation has the system as source or target (warning, not error).
- `context-single-system`: exactly one element has type `system` and is not external.

## Good example

```text
title: "FreshCart: every order depends on four outside partners; delivery is the riskiest"
audience: exec
system: FreshCart "online grocery ordering"
persons: Shopper, Store picker, Support agent
external: Payment provider, Delivery partner (highlight), Loyalty program, Store inventory, Notification service
relations:
  Shopper -> FreshCart "places and tracks orders"
  Store picker -> FreshCart "reports picks and substitutions"
  FreshCart -> Payment provider "charges and refunds"
  FreshCart -> Delivery partner "books slots, hands over orders"
  Delivery partner -> FreshCart "sends delivery status"
  ... one line per remaining relationship
boundary: "FreshCart (our company)" around FreshCart
```

## Bad example

```text
title: "System Context"
nodes: FreshCart, Order DB, Payment service, Kafka, Shopper, Payment provider, ... (14 boxes)
relations: Shopper -> FreshCart "uses"; FreshCart -> Payment provider "REST/HTTPS"
```

Wrong: the title has no takeaway; internals (database, broker) appear; 14 boxes exceed the exec limit; "uses" says nothing; a protocol replaces what flows; outside systems are not marked.

## What today's renderer cannot draw

- Person shape: every node is a tinted box.
- External elements told apart by shape or tag.
- Element compartments (name, type, responsibility).
- A legend built from the types used.
- An action-title bar.
- Boundary styling (clusters exist, but not dashed with a label tab).

## Machine-readable

```json
{
  "kind": "system-context",
  "question": "Who uses the system, which outside systems does it depend on, and what flows between them?",
  "required": [
    "system-as-one-box",
    "persons",
    "external-systems-marked",
    "labelled-relation-per-flow",
    "boundary",
    "title-type-and-scope",
    "legend-if-several-styles"
  ],
  "recommended": [
    "one-line-responsibility",
    "acronyms-explained",
    "riskiest-dependency-highlighted",
    "engineer-protocol-or-mode"
  ],
  "forbidden": [
    "internal-containers",
    "tech-terms-for-non-technical-audience",
    "vague-relation-label",
    "two-headed-arrow-one-label"
  ],
  "density": {
    "exec": { "maxNodes": 9, "maxEdges": 12, "source": "proposal" },
    "business": { "maxNodes": 12, "maxEdges": 16, "source": "proposal" },
    "engineer": { "maxNodes": 15, "maxEdges": 20, "source": "proposal" },
    "newcomer": { "maxNodes": 9, "maxEdges": 12, "source": "proposal" }
  },
  "checks": [
    {
      "id": "context-exec-no-tech",
      "rule": "for audience exec, business or external, no relation has tech and no label contains a protocol-list word"
    },
    {
      "id": "context-external-marked",
      "rule": "every element other than the system and persons has type external"
    },
    {
      "id": "context-has-boundary",
      "rule": "at least one boundary contains the system and no external element"
    },
    { "id": "context-has-person", "rule": "at least one element has type person" },
    {
      "id": "context-no-internals",
      "rule": "no element has type service, app, datastore, cache, queue, topic or function"
    },
    {
      "id": "context-relation-has-flow",
      "rule": "every relation has a label of at least two words"
    },
    {
      "id": "context-relation-touches-system",
      "rule": "every relation has the system as source or target (warning)"
    },
    {
      "id": "context-single-system",
      "rule": "exactly one element has type system and is not external"
    }
  ]
}
```
