# Anatomy card: authored sequence

Kind id: `authored-sequence`. Audiences: engineer, learner. Scenarios: `auth-checkout-sequence` (engineer), `auth-https-learner` (learner). Sources: README ids in brackets; "proposal" means ours.

## Question

In what order do the participants talk for one scenario, and what happens on the alternative and error paths?

Pick another kind when:

- the reader needs the static parts and their links, not the order: `architecture-containers`;
- the reader needs who does what across many cases, with human roles and waits: `business-process-lanes`;
- the reader needs the statuses an object passes through: `lifecycle-state`;
- the reader needs every event and consumer, not one scenario: `event-driven-map`.

## Elements

Required:

- Participants as lifelines, ordered left to right by first use [13][proposal].
- The trigger as the first message, from the initiating participant [proposal].
- Ordered messages for the happy path [13].
- Alternative and error paths in `alt` or `opt` frames, each operand with a guard [13][13b].
- Retries in a `loop` frame stating the count and backoff [13b][proposal].
- Async messages told apart from sync calls [proposal].
- The outcome for the initiating participant on every path [proposal].

Recommended:

- Replies as dashed arrows, only where they carry information [proposal].
- Timeouts as a note or guard on the waiting message [proposal].
- Numbered messages; required for learners [4][proposal].
- Each technical term explained on first use for learners [2].
- An `else` operand guard that negates the others [13b].

Forbidden:

- Participants that never send or receive a message [proposal].
- A frame operand without a guard where several operands exist (implicit true guards are ambiguous to readers) [13b] (proposal).
- Payload bodies or code in message labels [proposal].
- More than one scenario in one diagram without frames [proposal].

## Notation

| element or relation | drawn as                                                                         | source          |
| ------------------- | -------------------------------------------------------------------------------- | --------------- |
| participant         | box on top of a dashed lifeline; person shape for humans                         | [13] (proposal) |
| sync call           | solid line, filled arrowhead                                                     | proposal        |
| async message       | solid line, open arrowhead                                                       | proposal        |
| reply               | dashed line, open arrowhead                                                      | proposal        |
| frame               | rectangle with operator tab (`alt`, `opt`, `loop`, `par`) and guards in brackets | [13b]           |
| timeout             | note on the lifeline, or guard `[after 10 s]`                                    | proposal        |
| step number         | circle badge before the label                                                    | [4]             |

Reading direction: top to bottom in time; left to right by first use [13][proposal].

## Title

Pattern: `<scenario>: <what happens on the path the reader cares about>`. Example: "Checkout: a declined or timed-out payment ends as Payment failed after two retries".

## Density

| audience | max nodes | max edges | source                                                             |
| -------- | --------- | --------- | ------------------------------------------------------------------ |
| engineer | 7         | 25        | proposal (README open question: 6-7 participants)                  |
| learner  | 4         | 8         | proposal (profile: at most 8 steps; scenario `auth-https-learner`) |

Nodes are participants; edges are messages.

## Content checks

- `sequence-frame-guards`: every operand of an `alt` frame with more than one operand has a non-empty guard.
- `sequence-learner-numbered`: for audience learner, every message has a step number and the numbers run 1..n.
- `sequence-loop-bound`: every `loop` frame states a maximum count.
- `sequence-no-idle-participant`: every participant sends or receives at least one message.
- `sequence-outcome-per-path`: every `alt` operand ends with a message to the initiating participant, or the diagram ends with one when there is no frame.
- `sequence-participant-order`: participant order equals order of first appearance in the message list.
- `sequence-terms-explained`: for audience learner, every word from the acronym list used in a label (DNS, TLS, HTTP, API, ...) has a glossary entry.

## Good example

```text
title: "Checkout: a declined or timed-out payment ends as Payment failed after two retries"
audience: engineer
participants: Shopper, Web shop, API gateway, Order service, Event broker, Payment service, Payment provider
1 Shopper -> Web shop "click pay" (trigger)
2 Web shop -> API gateway -> Order service "POST order" sync
3 Order service -> Event broker "order.created" async; reply 202 with order id
4 Payment service -> Payment provider "capture" sync [timeout 10 s]
alt [approved]  ... "payment.captured" -> Order service marks PAID -> Shopper sees confirmation
    [declined]  ... "payment.failed" -> PAYMENT_FAILED -> Shopper sees "payment declined, try another card"
    [timeout]   loop max 2 (backoff 1 s, 4 s) capture; then "payment.failed reason timeout"
```

## Bad example

```text
title: "Sequence diagram"
participants: Payment provider, Shopper, Database, Logger, ... (10, in random order)
messages: happy path only; the retry drawn as three repeated arrows
```

Wrong: no takeaway; participants not in order of first use and two never used; the decline and timeout paths missing; the retry drawn by repetition instead of a loop frame with a count; no outcome for the shopper.

## What today's renderer cannot draw

- `alt`, `opt`, `loop`, `par` frames with guards (the sequence kit has lifelines, arrow kinds and notes).
- Activation bars.
- Numbered step badges and a glossary for learners.
- An action-title bar.

## Machine-readable

```json
{
  "kind": "authored-sequence",
  "question": "In what order do the participants talk for one scenario, and what happens on the alternative and error paths?",
  "required": [
    "participants-by-first-use",
    "trigger",
    "happy-path-messages",
    "alt-error-frames-with-guards",
    "loop-with-count",
    "async-marked",
    "outcome-per-path"
  ],
  "recommended": [
    "informative-replies",
    "timeouts",
    "numbered-messages",
    "terms-explained-for-learners",
    "else-guard"
  ],
  "forbidden": [
    "idle-participant",
    "unguarded-operand",
    "payload-in-labels",
    "several-scenarios-without-frames"
  ],
  "density": {
    "engineer": { "maxNodes": 7, "maxEdges": 25, "source": "proposal" },
    "learner": { "maxNodes": 4, "maxEdges": 8, "source": "proposal" }
  },
  "checks": [
    {
      "id": "sequence-frame-guards",
      "rule": "every operand of an alt frame with more than one operand has a non-empty guard"
    },
    {
      "id": "sequence-learner-numbered",
      "rule": "for audience learner, every message has a step number and the numbers run 1..n"
    },
    { "id": "sequence-loop-bound", "rule": "every loop frame states a maximum count" },
    {
      "id": "sequence-no-idle-participant",
      "rule": "every participant sends or receives at least one message"
    },
    {
      "id": "sequence-outcome-per-path",
      "rule": "every alt operand ends with a message to the initiating participant"
    },
    {
      "id": "sequence-participant-order",
      "rule": "participant order equals order of first appearance in the message list"
    },
    {
      "id": "sequence-terms-explained",
      "rule": "for audience learner, every acronym-list word used in a label has a glossary entry"
    }
  ]
}
```
