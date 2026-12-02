# Anatomy card: lifecycle (state)

Kind id: `lifecycle-state` (scenario kind `lifecycle`). Audiences: business, engineer, external. Scenario: `auth-order-lifecycle` (external). Sources: README ids in brackets; "proposal" means ours.

## Question

Which statuses can this object have, which are final, and what moves it from one to the next?

Pick another kind when:

- the reader needs who does the work between statuses: `business-process-lanes`;
- the reader needs the messages exchanged in one run: `authored-sequence`;
- the reader needs which rule picks an outcome: `decision-logic`.

## Elements

Required:

- One start point (initial pseudostate) per region, at most one [11].
- States named as nouns or adjectives ("Paid", "Out for delivery") [proposal].
- Final states marked [proposal] (UML final-state notation could not be confirmed on the page read).
- Every transition labelled with its event [proposal] (UML label pattern "event [guard] / action" could not be confirmed).
- Guards on transitions that leave the same state on the same event [proposal].
- Timeouts as time events on the transition ("after 30 min") [proposal].
- Who triggers each transition, where known (customer, system, store, driver) [proposal].

Recommended:

- Choice points as diamonds, with an else branch [11] (recommended by the spec copy, not required).
- Actions after a slash, only for the engineer view [proposal].
- Composite states only for the engineer view; flat states for business and external [proposal].
- A note on which states each audience can see [proposal].

Forbidden:

- States named as verbs or activities ("Pay", "Picking items now") [proposal].
- Internal service names in an external view [proposal].
- Two transitions from one state on the same event with no guard [proposal].
- Non-final states with no outgoing transition (dead ends) [proposal].

## Notation

| element or relation | drawn as                                                                 | source   |
| ------------------- | ------------------------------------------------------------------------ | -------- |
| initial pseudostate | small filled circle                                                      | [11]     |
| final state         | bullseye (circle with a filled inner circle)                             | proposal |
| state               | rounded rectangle, name in title case                                    | proposal |
| choice              | small diamond, outgoing guards in brackets                               | [11]     |
| transition          | solid arrow, label "event [guard] / action", trigger role in a small tag | proposal |
| timeout transition  | same arrow, label starts "after <duration>"                              | proposal |

Reading direction: left to right along the main path, error and cancel states below it [proposal].

## Title

Pattern: `<object> statuses: <which are final and the one rule partners must know>`. Example: "Order statuses: Delivered, Cancelled and Refunded are final; unpaid orders cancel after 30 minutes".

## Density

| audience | max nodes | max edges | source                                                               |
| -------- | --------- | --------- | -------------------------------------------------------------------- |
| business | 12        | 16        | proposal (profile default)                                           |
| engineer | 20        | 30        | proposal (profile default)                                           |
| external | 10        | 14        | proposal (profile default 8 [22], raised: the scenario has 9 states) |

Nodes are states; pseudostates are not counted.

## Content checks

- `lifecycle-deterministic`: no state has two outgoing transitions with the same event and no guard, or with the same guard.
- `lifecycle-final-marked`: at least one state is final, or the spec gives `noFinalReason`.
- `lifecycle-initial-per-region`: each region has at most one initial pseudostate, and the top region has exactly one.
- `lifecycle-no-dead-end`: every non-final state has at least one outgoing transition.
- `lifecycle-reachable`: every state is reachable from the initial pseudostate.
- `lifecycle-state-names`: no state name starts with a word from the imperative-verb list (warning).
- `lifecycle-transition-event`: every transition has a non-empty event.
- `lifecycle-trigger-stated`: every transition has a `by` attribute (warning).

## Good example

```text
title: "Order statuses: Delivered, Cancelled and Refunded are final; unpaid orders cancel after 30 minutes"
audience: external
initial -> Pending
Pending -> Paid "payment captured" (system)
Pending -> Payment failed "payment declined or timed out" (system)
Payment failed -> Pending "shopper retries with another card" (shopper)
Payment failed -> Cancelled "after 30 min without retry" (system)
Paid -> Picking "store starts picking" (store); Picking -> Ready "all items picked" (store)
Ready -> Out for delivery "driver collects" (driver); Out for delivery -> Delivered "driver confirms" (driver)
Paid, Picking -> Cancelled "shopper cancels" (shopper)
Cancelled -> Refunded "refund completed [payment was captured]" (system)
final: Delivered, Cancelled, Refunded
```

## Bad example

```text
title: "Order state machine"
states: CREATE, PAY, PaymentService.retry(), DONE
transitions: unlabelled arrows; no start point; Cancelled and Refunded missing
```

Wrong: states are verbs and a method name (internal and not for partners); no start point or final marks; unlabelled transitions; the timeout and who triggers each change are missing.

## Implementation

Drawn by `render_diagram` kind `lifecycle` (spec `docs/knowledge/spec/lifecycle.md`, syntax note `docs/knowledge/syntax/lifecycle.md`). The live checks are the codes above, except `lifecycle-initial-per-region` and `lifecycle-transition-event`, which the schema enforces; `lifecycle-guard-overlap` and `lifecycle-density` are added.

## What today's renderer cannot draw

- Initial dot and final bullseye (drawn as plain boxes).
- Guard and action formatting in transition labels.
- Trigger-role tags on transitions.
- Composite states.
- An action-title bar.

Mermaid `stateDiagram` text has start and end marks, but nothing draws it offline.

## Machine-readable

```json
{
  "kind": "lifecycle-state",
  "question": "Which statuses can this object have, which are final, and what moves it from one to the next?",
  "required": [
    "single-initial",
    "states-as-nouns-or-adjectives",
    "final-states-marked",
    "transitions-with-events",
    "guards-on-branching",
    "timeouts",
    "trigger-roles"
  ],
  "recommended": [
    "choice-with-else",
    "actions-for-engineers",
    "flat-states-for-non-engineers",
    "visibility-note"
  ],
  "forbidden": [
    "verb-state-names",
    "internal-names-for-external",
    "ambiguous-transitions",
    "dead-end-states"
  ],
  "density": {
    "business": { "maxNodes": 12, "maxEdges": 16, "source": "proposal" },
    "engineer": { "maxNodes": 20, "maxEdges": 30, "source": "proposal" },
    "external": { "maxNodes": 10, "maxEdges": 14, "source": "proposal" }
  },
  "checks": [
    {
      "id": "lifecycle-deterministic",
      "rule": "no state has two outgoing transitions with the same event and the same or no guard"
    },
    {
      "id": "lifecycle-final-marked",
      "rule": "at least one state is final, or the spec gives noFinalReason"
    },
    {
      "id": "lifecycle-initial-per-region",
      "rule": "each region has at most one initial pseudostate and the top region exactly one"
    },
    {
      "id": "lifecycle-no-dead-end",
      "rule": "every non-final state has at least one outgoing transition"
    },
    {
      "id": "lifecycle-reachable",
      "rule": "every state is reachable from the initial pseudostate"
    },
    {
      "id": "lifecycle-state-names",
      "rule": "no state name starts with an imperative-verb-list word (warning)"
    },
    { "id": "lifecycle-transition-event", "rule": "every transition has a non-empty event" },
    { "id": "lifecycle-trigger-stated", "rule": "every transition has a by attribute (warning)" }
  ]
}
```
