# Anatomy card: customer journey and service blueprint

Kind id: `journey-and-blueprint` (scenario kind `service-blueprint`). Audiences: business, exec. Scenario: `auth-return-blueprint` (business, blueprint form). Sources: README ids in brackets; "proposal" means ours.

Two forms share this card: a **journey map** (what one customer does, thinks and feels) and a **service blueprint** (the same stages plus what the organisation does in front of and behind the customer).

## Question

Journey: what does one customer go through to reach a goal, and where does it hurt? Blueprint: what does the organisation do at each stage to deliver that experience, and who owns it?

Pick another kind when:

- the reader needs the internal steps by role with decisions and SLAs: `business-process-lanes`;
- the reader needs the systems and how they connect: `system-context` or `architecture-containers`;
- the reader needs what the business is able to do, not one journey: `capability-map`.

## Elements

Required (both forms):

- One actor and one scenario with the actor's goal [15][14].
- Stages (phases) as ordered columns [15].
- Customer actions per stage [15][14].
- Touchpoints or channels per stage [15].
- Pain points marked on the stage where they occur [proposal].
- Opportunities tied to a stage [15].
- An owner per stage or opportunity [15].

Required (blueprint form, in addition):

- Rows for frontstage actions, backstage actions and support processes [14].
- The line of interaction, the line of visibility and the line of internal interaction between those rows [14].
- The business goal the blueprint serves [14].

Recommended:

- An emotion or score line across stages (journey form) [15].
- Evidence row (what the customer sees or receives) [14].
- Times or durations per stage ("2 to 5 days") [14].
- Arrows only where a dependency between rows matters [14].

Forbidden:

- More than one actor or scenario in one map [14][15].
- Stages that are internal departments instead of customer phases [proposal].
- Pain points shown by colour alone [30].
- Personal data from interviews (names, quotes tied to a person) [proposal].

## Notation

| element or relation          | drawn as                                      | source          |
| ---------------------------- | --------------------------------------------- | --------------- |
| stage                        | column header across the top, in order        | [15]            |
| row (lane)                   | horizontal band with a row label at the left  | [14]            |
| action, touchpoint, step     | card (small rounded box) in its stage and row | [14] (proposal) |
| line of interaction          | solid horizontal line                         | [14] (proposal) |
| line of visibility           | dashed horizontal line, labelled              | [14] (proposal) |
| line of internal interaction | dotted horizontal line                        | [14] (proposal) |
| pain point                   | card with a warning icon and a "pain" tag     | [30] (proposal) |
| opportunity                  | card with a light-bulb icon and an "idea" tag | proposal        |
| emotion line                 | line chart across stages, above the grid      | [15] (proposal) |
| owner                        | small tag under the stage header              | proposal        |

Reading direction: stages left to right in time; rows top to bottom from the customer down to support systems [14].

## Title

Pattern: `<journey>: <where it hurts and who owns that stage>`. Example: "Returns: customers wait 9 days without news after drop-off; finance owns that stage".

## Density

| audience | max nodes | max edges | source   |
| -------- | --------- | --------- | -------- |
| exec     | 15        | 4         | proposal |
| business | 35        | 10        | proposal |

Nodes are cards in the grid (headers not counted); edges are dependency arrows. Stages stay at 7 or fewer (`journey-stage-count`).

## Content checks

- `journey-blueprint-lines`: in blueprint form, the three lines are present and in order (interaction above visibility above internal interaction).
- `journey-blueprint-rows`: in blueprint form, rows customer, frontstage, backstage and support exist in that order.
- `journey-card-placed`: every card has exactly one stage and one row that exist.
- `journey-goal-stated`: the spec has a non-empty goal (and business goal in blueprint form).
- `journey-owner-per-stage`: every stage has an owner.
- `journey-pain-has-stage`: every pain point and opportunity has a stage.
- `journey-single-actor`: exactly one actor.
- `journey-stage-count`: 2 to 7 stages.

## Good example

```text
title: "Returns: customers wait 9 days without news after drop-off; finance owns that stage"
form: blueprint, audience business
actor: online shopper; goal: get money back for an unwanted item; business goal: keep repeat purchases
stages: Request return (owner app team) | Pack and drop off (logistics) | Refund (finance)
customer:   pick items and reason | print label or show QR, drop at partner shop | wait for refund
--- line of interaction
frontstage: app return screen | partner shop counter | refund email
--- line of visibility
backstage:  carrier integration creates label | warehouse receives and inspects (2-5 days) | support handles disputes
--- line of internal interaction
support:    order system | carrier API | payment provider
pain: "no printer at home" (stage 2); "no update for 9 days on average" (stage 3); "disputes need a call" (stage 3)
ideas: QR by default (2); status push at warehouse receipt (3); refund on drop-off scan for trusted customers (3)
```

## Bad example

```text
title: "Customer journey"
columns: App team | Logistics | Finance
rows: one row of steps; pain points coloured red with no label
```

Wrong: columns are departments, not customer stages; no frontstage and backstage rows or line of visibility; pain points carried by colour only; no goal; no owners per stage.

## What today's renderer cannot draw

- The blueprint grid of stages by rows (comparison-matrix is the only workaround).
- The three horizontal lines, styled and labelled.
- Pain-point and opportunity markers.
- The emotion line (user-journey is text only).
- An action-title bar.

## Machine-readable

```json
{
  "kind": "journey-and-blueprint",
  "question": "What does one customer go through to reach a goal, where does it hurt, and what does the organisation do at each stage?",
  "required": [
    "single-actor-scenario-goal",
    "stages-as-columns",
    "customer-actions",
    "touchpoints",
    "pain-points-on-stage",
    "opportunities",
    "owners",
    "blueprint-rows",
    "blueprint-three-lines",
    "business-goal"
  ],
  "recommended": ["emotion-line", "evidence-row", "stage-durations", "selective-arrows"],
  "forbidden": [
    "several-actors",
    "departments-as-stages",
    "colour-only-pain",
    "interview-personal-data"
  ],
  "density": {
    "exec": { "maxNodes": 15, "maxEdges": 4, "source": "proposal" },
    "business": { "maxNodes": 35, "maxEdges": 10, "source": "proposal" }
  },
  "checks": [
    {
      "id": "journey-blueprint-lines",
      "rule": "in blueprint form, the lines of interaction, visibility and internal interaction are present in that order"
    },
    {
      "id": "journey-blueprint-rows",
      "rule": "in blueprint form, rows customer, frontstage, backstage and support exist in that order"
    },
    {
      "id": "journey-card-placed",
      "rule": "every card has exactly one existing stage and one existing row"
    },
    {
      "id": "journey-goal-stated",
      "rule": "the spec has a non-empty goal, and a business goal in blueprint form"
    },
    { "id": "journey-owner-per-stage", "rule": "every stage has an owner" },
    { "id": "journey-pain-has-stage", "rule": "every pain point and opportunity has a stage" },
    { "id": "journey-single-actor", "rule": "the spec has exactly one actor" },
    { "id": "journey-stage-count", "rule": "the spec has 2 to 7 stages" }
  ]
}
```
