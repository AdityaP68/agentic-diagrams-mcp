# Anatomy card: architecture block (containers)

Kind id: `architecture-containers` (scenario kind `architecture-block`). Audiences: engineer, newcomer. Scenarios: `auth-order-service`, `auth-self-containers`. Sources: README ids in brackets; "proposal" means ours.

## Question

What are the deployable parts of the system, what does each do, and how do they talk (sync or async, over what)?

Pick another kind when:

- the reader only needs users and outside systems: `system-context`;
- the reader needs hosts, regions and replicas: `deployment`;
- the reader needs where data goes and which data is sensitive: `data-flow`;
- the reader needs every topic and consumer: `event-driven-map`;
- the reader needs the time order of one request: `authored-sequence`.

## Elements

Required:

- Each container with its type, technology and one-line responsibility [3][2].
- Data stores drawn as stores, separate from services [proposal].
- Queues, topics or brokers drawn as their own shape [proposal].
- External services, marked external by shape or tag [3][30].
- Trust or network boundaries as nested enclosures [3][6].
- Each relation labelled with what (intent) and how (protocol or technology) [3].
- Sync and async relations told apart by line style [2][proposal].
- A legend for every shape and line style used [2].
- A title naming the type and scope [3].

Recommended:

- The key flow numbered, with step badges on the relations [4].
- Event names on async relations [proposal].
- A `ref` per element pointing at the code folder or package, when grounded [proposal].
- One highlighted path, the rest muted [proposal].

Forbidden:

- Classes, functions or files as elements next to containers (mixed levels) [1][2].
- Bidirectional arrows with one label [3].
- Vendor icons (logical view; icons belong to deployment) [4] (practitioner opinion).
- Relations implied by layout but not stated by the author [proposal].

## Notation

| element or relation       | drawn as                                                       | source          |
| ------------------------- | -------------------------------------------------------------- | --------------- |
| service, app, function    | box with name, `[type: technology]` row and responsibility row | [3]             |
| datastore, cache, storage | cylinder                                                       | proposal        |
| queue, topic, broker      | horizontal pipe (queue) or stacked tabs (topic)                | proposal        |
| person                    | person shape                                                   | [3] (proposal)  |
| external service          | grey box with an "external" tag                                | [30] (proposal) |
| boundary (zone, network)  | tinted enclosure with a label tab; nesting allowed             | [3][27b]        |
| sync relation             | solid line, filled arrowhead, label "what [protocol]"          | [3] (proposal)  |
| async relation            | dashed line, open arrowhead, label "event name [broker]"       | proposal        |
| data copy (batch)         | dotted line, label with frequency                              | proposal        |
| key-flow step             | numbered circle badge on the relation                          | [4]             |

Reading direction: left to right from the entry point (user, gateway) to stores and outside systems; zones as columns or bands in the same order [proposal].

## Title

Pattern: `<system> containers: <how the key flow works or the main risk>`. Example: "Order platform: an order is accepted synchronously, then paid and reserved through events".

## Density

| audience | max nodes | max edges | source                                                                  |
| -------- | --------- | --------- | ----------------------------------------------------------------------- |
| engineer | 20        | 30        | proposal (profile default)                                              |
| newcomer | 12        | 16        | proposal (profile default 9 [22], raised to fit `auth-self-containers`) |

Nodes are non-boundary elements.

## Content checks

- `containers-async-has-event`: every relation with mode `async` has a label naming the event or message.
- `containers-element-has-description`: every element of type service, app, function or datastore has a non-empty description.
- `containers-element-has-tech`: every element of type service, app, function, datastore, cache or queue has a non-empty `tech` (audience engineer).
- `containers-legend-covers-styles`: the legend lists every element type and relation mode used.
- `containers-no-code-level`: no element has type class, function-symbol or file.
- `containers-refs-exist`: every `ref` resolves inside the sandbox; unresolved refs are reported.
- `containers-relation-has-mode`: every relation has a mode (sync, async, data, depends).
- `containers-relation-has-tech`: for audience engineer, every relation between two internal elements has `tech`.
- `containers-steps-contiguous`: relation `step` numbers run 1..n with no gap or duplicate.
- `containers-store-shape`: elements whose name or tech names a database (from a fixed list: PostgreSQL, MySQL, Oracle, MongoDB, Redis, S3, warehouse) have type datastore, cache or storage (warning).

## Good example

```text
title: "Order platform: an order is accepted synchronously, then paid and reserved through events"
audience: engineer
boundaries: public [Web shop]; dmz [API gateway]; internal [services, broker, engine, databases]; external [providers]
elements:
  Web shop        app       React SPA      "lets shoppers order"
  API gateway     service   gateway        "routes and authenticates"
  Order service   service   Spring Boot    "owns orders"
  Event broker    topic     topic broker   "carries order and payment events"
  Order database  datastore PostgreSQL     "orders"
  Payment provider external                "card payments"
  ... (12 elements)
relations:
  Web shop -> API gateway "place order [HTTPS]" sync step 1
  Order service -> Event broker "order.created" async step 3
  Payment service -> Payment provider "capture payment [HTTPS]" sync step 5
  Order database -> Reporting warehouse "copy orders, nightly" data
legend: auto
```

## Bad example

```text
title: "Architecture"
nodes: OrderController, OrderRepository, Kafka, PostgreSQL, Payment, AWS EKS icon
relations: all solid arrows labelled "calls"
```

Wrong: classes sit next to containers (mixed levels); no technology or responsibility; the database and broker look like services; sync and async look the same; "calls" says nothing; a vendor icon in a logical view; no legend, no numbered flow.

## What today's renderer cannot draw

- Cylinder for data stores.
- Queue or topic shape.
- Dashed async and dotted data-copy line styles.
- Compartments (name, type and technology, responsibility).
- Numbered step badges on relations.
- A legend built from the types and modes used.
- External styling by shape or tag.
- An action-title bar and a highlighted path with the rest muted.

## Machine-readable

```json
{
  "kind": "architecture-containers",
  "question": "What are the deployable parts of the system, what does each do, and how do they talk?",
  "required": [
    "container-type-tech-responsibility",
    "datastores-as-stores",
    "queues-and-topics-shaped",
    "external-services-marked",
    "boundaries",
    "relation-what-and-how",
    "sync-async-distinct",
    "legend",
    "title-type-and-scope"
  ],
  "recommended": ["key-flow-numbered", "event-names-on-async", "code-refs", "highlighted-path"],
  "forbidden": [
    "mixed-abstraction-levels",
    "two-headed-arrow-one-label",
    "vendor-icons",
    "unstated-relations"
  ],
  "density": {
    "engineer": { "maxNodes": 20, "maxEdges": 30, "source": "proposal" },
    "newcomer": { "maxNodes": 12, "maxEdges": 16, "source": "proposal" }
  },
  "checks": [
    {
      "id": "containers-async-has-event",
      "rule": "every relation with mode async has a label naming the event or message"
    },
    {
      "id": "containers-element-has-description",
      "rule": "every service, app, function or datastore element has a non-empty description"
    },
    {
      "id": "containers-element-has-tech",
      "rule": "for audience engineer, every service, app, function, datastore, cache or queue element has non-empty tech"
    },
    {
      "id": "containers-legend-covers-styles",
      "rule": "the legend lists every element type and relation mode used"
    },
    {
      "id": "containers-no-code-level",
      "rule": "no element has type class, function-symbol or file"
    },
    {
      "id": "containers-refs-exist",
      "rule": "every ref resolves inside the sandbox; each unresolved ref is reported"
    },
    {
      "id": "containers-relation-has-mode",
      "rule": "every relation has mode sync, async, data or depends"
    },
    {
      "id": "containers-relation-has-tech",
      "rule": "for audience engineer, every relation between two internal elements has tech"
    },
    {
      "id": "containers-steps-contiguous",
      "rule": "relation step numbers run 1..n with no gap or duplicate"
    },
    {
      "id": "containers-store-shape",
      "rule": "an element whose name or tech is in the database word list has type datastore, cache or storage (warning)"
    }
  ]
}
```
