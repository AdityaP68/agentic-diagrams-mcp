# Anatomy card: data flow and pipeline

Kind id: `data-flow`. Audiences: engineer, data, compliance (profiles: engineer, business for compliance readers). Scenario: `auth-clickstream-pipeline`. Sources: README ids in brackets; "proposal" means ours.

## Question

Where does the data come from, what transforms it, where does it end up, and where is sensitive data present?

Pick another kind when:

- the reader needs the services and how they call each other: `architecture-containers`;
- the reader needs events, topics and consumers with retries: `event-driven-map`;
- the reader needs the security threats per trust boundary: threat model (later wave, DFD with trust boundaries [32b]);
- the reader needs the order of steps over time for one record: `authored-sequence`.

## Elements

Required:

- Sources (external entities or upstream systems) [32b][35].
- Each transformation step as a process [32b][35].
- Stores (topics, lake zones, tables) as stores [32b][35].
- Sinks (dashboards, exports, downstream teams) [proposal].
- Each flow labelled with the data it carries [proposal].
- Stream versus batch told apart on each step or flow [proposal].
- Volume and frequency on the flows that carry them [proposal].
- Personal or sensitive data marked on every flow and store that holds it, up to the step that removes, hashes or aggregates it [proposal].
- An owner per step [proposal].

Recommended:

- Retention on stores [proposal].
- Trust or organisational boundaries as dotted enclosures [32b].
- The step that removes personal data highlighted [proposal].
- One DFD notation for the whole diagram, stated in the legend [35].

Forbidden:

- Data values, sample records or column contents in labels [proposal].
- A process with no input or no output (miracle or black hole) [proposal].
- A flow between two stores or two external entities without a process [proposal].
- Sensitive data shown by colour alone [30].

## Notation

One notation (the Microsoft threat-modelling DFD variant [32b]):

| element or relation | drawn as                                                 | source          |
| ------------------- | -------------------------------------------------------- | --------------- |
| external entity     | square                                                   | [32b]           |
| process             | circle or rounded box with an owner row                  | [32b][35]       |
| data store          | two parallel lines (open rectangle) with a retention row | [32b]           |
| boundary            | dotted enclosure with a label                            | [32b]           |
| stream flow         | solid arrow, label "data, volume"                        | proposal        |
| batch flow          | dashed arrow, label "data, schedule"                     | proposal        |
| personal data       | "PD" badge plus hatched stroke on flows and stores       | [30] (proposal) |

Reading direction: left to right, sources at the left, sinks at the right [proposal].

## Title

Pattern: `<pipeline>: <where sensitive data enters and where it is removed>`. Example: "Clickstream: the IP address is dropped and user ids hashed before anything reaches the lake".

## Density

| audience | max nodes | max edges | source                     |
| -------- | --------- | --------- | -------------------------- |
| engineer | 20        | 25        | proposal (profile default) |
| business | 12        | 15        | proposal (profile default) |

## Content checks

- `dataflow-flow-has-data`: every flow has a non-empty label.
- `dataflow-flow-mode`: every flow has mode `stream` or `batch`.
- `dataflow-no-store-to-store`: no flow joins two stores or two external entities directly.
- `dataflow-pd-continuity`: every flow leaving an element marked `personal` is marked `personal` unless the source process has `removesPersonal: true`.
- `dataflow-process-has-io`: every process has at least one incoming and one outgoing flow.
- `dataflow-process-has-owner`: every process has a non-empty owner.
- `dataflow-sinks-reachable`: every sink is reachable from at least one source.
- `dataflow-store-retention`: every store has a retention attribute (warning).

## Good example

```text
title: "Clickstream: the IP address is dropped and user ids hashed before anything reaches the lake"
audience: engineer
external: Web and app tracking [PD]; Marketing campaign tables
store: Event topic [PD] "about 50M events a day"
process: Stream job (owner data platform) removesPersonal "drop IP, hash user id, sessionize"
store: Raw zone (retention 30 days)
process: Batch job (owner analytics) "join sessions with campaigns, nightly"
store: Curated zone (retention 2 years)
sinks: BI dashboards "aggregates"; Data science sandbox "hashed ids"
flows: tracking -> topic stream [PD]; topic -> stream job stream [PD]; stream job -> raw zone stream "every 5 min"; ...
```

## Bad example

```text
title: "Data pipeline"
nodes: Tracking, Kafka, Spark, S3, Airflow, Tableau (all boxes)
flows: unlabelled arrows; personal data shown by red boxes only
```

Wrong: no takeaway; tools instead of steps; stores and processes look alike; no labels, volume or frequency; stream and batch not told apart; personal data only by colour and not traced to the step that removes it; no owners.

## What today's renderer cannot draw

- DFD shapes (square entity, circle process, open-rectangle store).
- Stream versus batch line styles.
- A personal-data badge or hatched stroke (only hand-picked colours).
- Dotted boundary styling.
- A legend built from the types used.
- An action-title bar.

## Machine-readable

```json
{
  "kind": "data-flow",
  "question": "Where does the data come from, what transforms it, where does it end up, and where is sensitive data present?",
  "required": [
    "sources",
    "processes",
    "stores",
    "sinks",
    "flow-labels-name-data",
    "stream-or-batch",
    "volume-and-frequency",
    "personal-data-marked",
    "owners"
  ],
  "recommended": ["retention", "trust-boundaries", "pd-removal-highlighted", "one-dfd-notation"],
  "forbidden": [
    "data-values-in-labels",
    "process-without-io",
    "store-to-store-flow",
    "colour-only-sensitivity"
  ],
  "density": {
    "business": { "maxNodes": 12, "maxEdges": 15, "source": "proposal" },
    "engineer": { "maxNodes": 20, "maxEdges": 25, "source": "proposal" }
  },
  "checks": [
    { "id": "dataflow-flow-has-data", "rule": "every flow has a non-empty label" },
    { "id": "dataflow-flow-mode", "rule": "every flow has mode stream or batch" },
    {
      "id": "dataflow-no-store-to-store",
      "rule": "no flow joins two stores or two external entities directly"
    },
    {
      "id": "dataflow-pd-continuity",
      "rule": "every flow leaving a personal-marked element is personal-marked unless its source process has removesPersonal true"
    },
    {
      "id": "dataflow-process-has-io",
      "rule": "every process has at least one incoming and one outgoing flow"
    },
    { "id": "dataflow-process-has-owner", "rule": "every process has a non-empty owner" },
    {
      "id": "dataflow-sinks-reachable",
      "rule": "every sink is reachable from at least one source"
    },
    { "id": "dataflow-store-retention", "rule": "every store has a retention attribute (warning)" }
  ]
}
```
