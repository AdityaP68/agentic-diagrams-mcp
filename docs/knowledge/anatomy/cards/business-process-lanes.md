# Anatomy card: business process with lanes

Kind id: `business-process-lanes` (scenario kind `business-process`). Audiences: business, ops, newcomer. Scenario: `auth-purchase-approval`. Sources: README ids in brackets; "proposal" means ours.

## Question

Who does which step, in what order, where are the decisions and waits, and how does the process end?

Pick another kind when:

- the reader needs the rules behind one decision: `decision-logic`;
- the reader needs the statuses a request passes through: `lifecycle-state`;
- the reader needs the messages between systems in one run: `authored-sequence`;
- the reader needs the customer's experience across channels: `journey-and-blueprint`;
- the reader only needs who is accountable per step: `org-chart-and-raci`.

## Elements

Required:

- A start event naming the trigger [8].
- A lane per role or system; every step in exactly one lane [8].
- Steps written as verb plus object [8].
- Each decision as a gateway with a question, every outgoing path labelled with its outcome [8].
- Every parallel split with a matching join [8].
- Handoffs between lanes visible as flows crossing lanes [8].
- Waits and SLAs as timer events on the waiting step [8][8c].
- Exceptions and rework loops [proposal].
- Every end state as an end event, named by its result [8].

Recommended:

- Escalation as a timer boundary event leading to the escalation step [8][8c].
- Error paths: an error boundary event on the step that can fail, always interrupting [8b][8c].
- Collapsed subprocesses to keep the business view under the limit [8].
- Ops view: queues where requests wait, system steps that can fail, manual fallback queues [proposal].

Forbidden:

- A gateway that does work (a gateway only routes) [8].
- Sequence flow crossing a pool boundary (use message flow) [8].
- Lanes inside a subprocess [8b].
- Timer events that throw (timers only catch) [8c].
- System internals (service names, queues) in the business view [proposal].

## Notation

| element or relation  | drawn as                                                                       | source   |
| -------------------- | ------------------------------------------------------------------------------ | -------- |
| start event          | thin circle, icon for the trigger type (message, timer)                        | [8]      |
| end event            | thick circle, named by the result                                              | [8]      |
| task                 | rounded rectangle, verb plus object                                            | [8]      |
| exclusive gateway    | diamond with "X" marker, question as label                                     | [8]      |
| parallel gateway     | diamond with "+" marker                                                        | [8]      |
| timer event          | double circle with clock icon, on the boundary when it interrupts or escalates | [8][8c]  |
| error boundary event | double circle with lightning icon on the task edge                             | [8b][8c] |
| lane                 | horizontal band with the role name in a header column                          | [8]      |
| sequence flow        | solid line, filled arrowhead                                                   | [8]      |
| message flow         | dashed line, open circle at the start, open arrowhead                          | [8]      |

Reading direction: left to right in time, lanes stacked top to bottom with the initiating role on top [proposal].

## Title

Pattern: `<process>: <who decides, how long it can wait, how it ends>`. Example: "Purchase approval: managers have 2 days, then it escalates; 5,000 EUR or more also needs finance".

## Density

| audience | max nodes | max edges | source                                                |
| -------- | --------- | --------- | ----------------------------------------------------- |
| business | 12        | 16        | proposal (profile default; scenario "about 12 steps") |
| ops      | 25        | 32        | proposal (profile default)                            |
| newcomer | 9         | 12        | proposal (profile default)                            |

Nodes are tasks, gateways and events; lanes are not counted.

## Content checks

- `process-end-reachable`: every element lies on a path from a start event to an end event.
- `process-gateway-labelled`: every exclusive gateway has a question label and every outgoing flow has a label; labels at one gateway are unique.
- `process-has-start-end`: at least one start event and at least one end event.
- `process-parallel-joined`: every parallel split has a matching parallel join.
- `process-step-in-one-lane`: every task, gateway and event is in exactly one lane.
- `process-step-verb-object`: every task label has at least two words and its first word is in the verb list (warning).
- `process-timer-catching`: no timer event is a throw event.
- `process-wait-has-sla`: every task of type user has a timer boundary event or an `sla` attribute (warning, ops audience).

## Good example

```text
title: "Purchase approval: managers have 2 days, then it escalates; 5,000 EUR or more also needs finance"
audience: business
lanes: Requester | Line manager | Finance | Procurement system
start: "Purchase request submitted" (Requester)
Procurement system: Check budget -> gateway "Within budget?"
  no -> Requester: Revise request -> back to Check budget (rework) | Cancel -> end "Request cancelled"
  yes -> gateway "Amount 5,000 EUR or more?"
Line manager: Approve request [timer 2 days: remind; 5 days: escalate to manager's manager]
Finance: Approve request (only when 5,000 EUR or more) [same timers]
approved -> Procurement system: Create purchase order -> Send order to supplier -> end "Purchase order sent"
rejected -> Requester: notified -> end "Request rejected"
```

## Bad example

```text
title: "Process"
boxes: Submit, Check, Approve?, PO, Done (no lanes)
arrows: "Approve?" has two unlabelled outgoing arrows; no timer; one end box for every outcome
```

Wrong: no takeaway; no lanes so ownership is invisible; steps are single nouns; decision outcomes unlabelled; no SLA, escalation or rework loop; the three different end states collapsed into one.

## What today's renderer cannot draw

- Lanes as ordered bands (groups become unordered clusters).
- Start, end, timer and error event circles with icons.
- Gateway diamonds with markers.
- Boundary events attached to the task edge.
- Message flow style (dashed with open circle).
- An action-title bar and a legend.

`analyze_bpmn` parses all of these from a BPMN file but draws them as tinted boxes in nested clusters.

## Machine-readable

```json
{
  "kind": "business-process-lanes",
  "question": "Who does which step, in what order, where are the decisions and waits, and how does the process end?",
  "required": [
    "start-event",
    "lane-per-role",
    "steps-verb-object",
    "gateways-with-labelled-outcomes",
    "parallel-split-join",
    "handoffs",
    "waits-and-slas",
    "exceptions-and-rework",
    "named-end-states"
  ],
  "recommended": [
    "timer-escalation",
    "error-boundary-events",
    "collapsed-subprocesses",
    "ops-queues-and-fallbacks"
  ],
  "forbidden": [
    "gateway-doing-work",
    "sequence-flow-across-pools",
    "lanes-in-subprocess",
    "throwing-timer",
    "system-internals-in-business-view"
  ],
  "density": {
    "business": { "maxNodes": 12, "maxEdges": 16, "source": "proposal" },
    "newcomer": { "maxNodes": 9, "maxEdges": 12, "source": "proposal" },
    "ops": { "maxNodes": 25, "maxEdges": 32, "source": "proposal" }
  },
  "checks": [
    {
      "id": "process-end-reachable",
      "rule": "every element lies on a path from a start event to an end event"
    },
    {
      "id": "process-gateway-labelled",
      "rule": "every exclusive gateway has a question label and every outgoing flow a label, unique per gateway"
    },
    {
      "id": "process-has-start-end",
      "rule": "at least one start event and at least one end event"
    },
    {
      "id": "process-parallel-joined",
      "rule": "every parallel split has a matching parallel join"
    },
    {
      "id": "process-step-in-one-lane",
      "rule": "every task, gateway and event is in exactly one lane"
    },
    {
      "id": "process-step-verb-object",
      "rule": "every task label has at least two words and starts with a verb-list word (warning)"
    },
    { "id": "process-timer-catching", "rule": "no timer event is a throw event" },
    {
      "id": "process-wait-has-sla",
      "rule": "for audience ops, every user task has a timer boundary event or an sla attribute (warning)"
    }
  ]
}
```
