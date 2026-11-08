# Anatomy card: event-driven map

Kind id: `event-driven-map`. Audiences: engineer, ops. Scenario: `auth-event-mesh`. Sources: README ids in brackets; "proposal" means ours.

## Question

Who publishes which events, who consumes them, and where do messages pile up or go when a consumer fails?

Pick another kind when:

- the reader needs the services and their sync calls too: `architecture-containers`;
- the reader needs the time order of one business transaction: `authored-sequence`;
- the reader needs where personal data flows: `data-flow`;
- the reader needs the brokers' hosts and regions: `deployment`.

## Elements

Required:

- Producers, topics, queues and consumers as four different shapes [5][proposal].
- Event names on topics, named in the past tense [12][12b].
- No direct producer-to-consumer arrows; every event goes through a topic [5].
- Each subscription from a topic to a queue, wildcards shown as such [proposal].
- The retry policy and dead-letter path per queue [proposal].
- Ordering guarantees as a note on the topics they apply to [proposal].
- A legend [2].

Recommended:

- Topics grouped by hierarchy (`order/*`) to cut node count [proposal].
- Ops view: one row per consumer saying which business flow stops when it is down, broker details muted [proposal].
- Event storming colours only with a legend, and only orange for events and blue for commands, which are stable across kits [12b].

Forbidden:

- Producer-to-consumer arrows that skip the topic [5].
- Event names in the imperative ("CreateOrder") [12] (proposal).
- Message payload contents or sample values [proposal].
- Event storming sticky colours without a legend [12b].

## Notation

| element or relation | drawn as                                                       | source          |
| ------------------- | -------------------------------------------------------------- | --------------- |
| producer / consumer | service box (a service can be both)                            | proposal        |
| topic               | stacked tabs with the event name, past tense                   | [12] (proposal) |
| queue               | horizontal pipe with retry count                               | proposal        |
| dead-letter queue   | pipe with a warning marker, attached under its queue           | proposal        |
| publish             | dashed arrow producer to topic                                 | proposal        |
| subscribe           | dashed arrow topic to queue, wildcard written in label         | proposal        |
| consume             | solid arrow queue to consumer                                  | proposal        |
| dead-letter route   | dotted arrow queue to its dead-letter queue, "after 3 retries" | proposal        |

Reading direction: left to right, producers, topics, queues, consumers [proposal].

## Title

Pattern: `<mesh>: <what breaks or piles up when a consumer stops>`. Example: "Order events: if the payment service stops, paid orders stall and stock/reserved piles up in its queue".

## Density

| audience | max nodes | max edges | source                                                             |
| -------- | --------- | --------- | ------------------------------------------------------------------ |
| engineer | 26        | 40        | proposal (profile default 20, raised: the scenario needs about 23) |
| ops      | 25        | 30        | proposal (profile default)                                         |

Dead-letter queues count as nodes.

## Content checks

- `events-consumer-has-queue`: every consumer reads from at least one queue.
- `events-dlq-per-queue`: every queue has a dead-letter target or `deadLetter: none` stated.
- `events-name-past-tense`: every event name's last word ends in "ed" or is in an allowed list of past participles (warning).
- `events-no-direct`: no relation joins a producer directly to a consumer.
- `events-ops-row-per-consumer`: for audience ops, every consumer has a non-empty `impactIfDown` attribute.
- `events-queue-retry-stated`: every queue has a retry count.
- `events-topic-has-producer`: every topic has at least one producer and at least one subscription (orphan topics flagged).

## Good example

```text
title: "Order events: if the payment service stops, paid orders stall and stock/reserved piles up in its queue"
audience: engineer
producers: Order, Payment, Inventory, Shipping services
topics: order/created, order/cancelled (ordered per order id), payment/captured, payment/failed, stock/reserved, stock/failed, shipment/dispatched
queues: inventory-q <- order/*; payment-q <- stock/reserved; order-q <- payment/*, stock/failed, shipment/dispatched;
        notification-q <- order/*, shipment/dispatched; analytics-q <- * (wildcard, all topics)
each queue: retries 3 with backoff, then -> its DLQ
note on order/*: "ordered per order id"
```

## Bad example

```text
title: "Kafka"
nodes: services only
relations: Order service -> Payment service "event"; Payment service -> Order service "event"
```

Wrong: no topics or queues, so arrows skip the broker; event names missing; no retry or dead-letter path; no ordering note; the title names a product, not a takeaway.

## What today's renderer cannot draw

- Topic, queue and dead-letter queue shapes.
- Dashed publish and subscribe lines, dotted dead-letter route.
- The ops view as a per-consumer table next to the map (a separate comparison-matrix only).
- A legend built from the types used.
- An action-title bar and muted broker details.

## Machine-readable

```json
{
  "kind": "event-driven-map",
  "question": "Who publishes which events, who consumes them, and where do messages pile up or go when a consumer fails?",
  "required": [
    "distinct-producer-topic-queue-consumer-shapes",
    "event-names-past-tense",
    "no-direct-producer-consumer",
    "subscriptions-with-wildcards",
    "retry-and-dead-letter-per-queue",
    "ordering-notes",
    "legend"
  ],
  "recommended": [
    "topic-hierarchy-grouping",
    "ops-impact-row-per-consumer",
    "event-storming-colours-with-legend"
  ],
  "forbidden": [
    "direct-producer-consumer-arrow",
    "imperative-event-names",
    "payload-contents",
    "sticky-colours-without-legend"
  ],
  "density": {
    "engineer": { "maxNodes": 26, "maxEdges": 40, "source": "proposal" },
    "ops": { "maxNodes": 25, "maxEdges": 30, "source": "proposal" }
  },
  "checks": [
    { "id": "events-consumer-has-queue", "rule": "every consumer reads from at least one queue" },
    {
      "id": "events-dlq-per-queue",
      "rule": "every queue has a dead-letter target or states deadLetter none"
    },
    {
      "id": "events-name-past-tense",
      "rule": "every event name's last word ends in ed or is in the allowed past-participle list (warning)"
    },
    { "id": "events-no-direct", "rule": "no relation joins a producer directly to a consumer" },
    {
      "id": "events-ops-row-per-consumer",
      "rule": "for audience ops, every consumer has a non-empty impactIfDown attribute"
    },
    { "id": "events-queue-retry-stated", "rule": "every queue has a retry count" },
    {
      "id": "events-topic-has-producer",
      "rule": "every topic has at least one producer and at least one subscription"
    }
  ]
}
```
