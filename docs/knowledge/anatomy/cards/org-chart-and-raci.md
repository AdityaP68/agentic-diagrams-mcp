# Anatomy card: org chart and RACI

Kind id: `org-chart-and-raci` (scenario kind `org-raci`). Audiences: business, ops. Scenario: `auth-incident-raci` (ops, RACI form). Sources: README ids in brackets; "proposal" means ours.

Two forms share this card: an **org chart** (roles and reporting lines) and a **RACI matrix** (activities by roles, with Responsible, Accountable, Consulted, Informed).

## Question

Org chart: who reports to whom? RACI: for each activity, who does it, who answers for it, who is asked and who is told?

Pick another kind when:

- the reader needs the order of steps and handoffs: `business-process-lanes`;
- the reader needs who owns which system: `system-context` or `architecture-containers` with owners;
- the reader needs who owns a metric: `kpi-tree`.

## Elements

Required (org chart):

- Roles (or named people in role) as boxes [proposal].
- Reporting lines from manager to report [proposal].
- One root per chart, or one per stated unit [proposal].

Required (RACI):

- Activities as rows, in the order they happen [proposal].
- Roles as columns [21].
- R, A, C, I letters in the cells, told apart by more than colour [21][30].
- At least one R per activity [21].
- Exactly one A per activity, as the default (opt-out allowed, because the rule is contested) [21][proposal].
- A legend explaining the four letters [2].

Recommended:

- Roles rather than personal names, so the chart survives staff changes [proposal].
- Activities written as verb plus object [proposal].
- For incident or on-call use, the escalation order noted [proposal].
- Variant letters (S for support, V for verify) only with a legend entry [21].

Forbidden:

- Two A letters in one row unless the opt-out is set [21][proposal].
- A role column with no letter in any row [proposal].
- Combined letters written ambiguously ("RA" without a rule); write "R, A" [proposal].
- Personal contact data (phone numbers, emails) [proposal].

## Notation

| element or relation | drawn as                                         | source          |
| ------------------- | ------------------------------------------------ | --------------- |
| role (org chart)    | box with role title, optional name below         | proposal        |
| reporting line      | orthogonal line without arrowhead, manager above | proposal        |
| matrix              | header row of roles, first column of activities  | [21]            |
| R                   | filled letter badge                              | [30] (proposal) |
| A                   | filled badge with bold border (strongest)        | [30] (proposal) |
| C                   | outlined badge                                   | [30] (proposal) |
| I                   | light outlined badge                             | [30] (proposal) |

Reading direction: org chart top-down; RACI rows top to bottom in activity order, roles left to right from most to least involved [proposal].

## Title

Pattern: `<scope>: <who is accountable for what, in one line>`. Example: "Incident response: the incident commander is accountable for 5 of 7 steps; on-call and the service owner hold the other two".

## Density

| audience | max nodes | max edges | source   |
| -------- | --------- | --------- | -------- |
| business | 20        | 19        | proposal |
| ops      | 25        | 24        | proposal |

Org chart: nodes are role boxes, edges reporting lines. RACI: nodes are activities plus roles; edges are filled cells and are not limited (set equal to the cell count). RACI keeps roles at 8 or fewer (`raci-role-count`).

## Content checks

- `org-single-manager`: in an org chart, every role has at most one reporting line upward.
- `org-tree-acyclic`: reporting lines form no cycle.
- `raci-legend`: a legend lists every letter used.
- `raci-letter-valid`: every cell holds a subset of the declared letters (default R, A, C, I).
- `raci-one-accountable`: every activity has exactly one A (configurable off).
- `raci-responsible-present`: every activity has at least one R.
- `raci-role-count`: at most 8 role columns (warning).
- `raci-role-used`: every role has a letter in at least one activity.

## Good example

```text
title: "Incident response: the incident commander is accountable for 5 of 7 steps; on-call and the service owner hold the other two"
form: RACI, audience ops
roles: On-call engineer | Incident commander | Service owner | Communications lead | Head of operations
Detect and acknowledge:          R, A | - | - | - | -
Open incident and set severity:  R | A | - | - | -
Diagnose and mitigate:           R | C | A | - | -
Update customers and status page: - | A | - | R | I
Decide on rollback:              - | A | R | - | -
Close incident:                  I | R, A | I | I | I
Write post-incident review:      - | A | R | - | I
legend: R does the work, A answers for it, C is asked, I is told
```

## Bad example

```text
title: "RACI"
rows: activities in alphabetical order; "Decide on rollback" has A for both service owner and incident commander
cells: letters coloured but otherwise identical; no legend
```

Wrong: rows not in the order work happens; two A in one row; letters told apart by colour only; no legend; the title has no takeaway.

## What today's renderer cannot draw

- RACI letter badges with distinct styles (comparison-matrix draws plain letters).
- The one-A and at-least-one-R checks (no RACI content rule exists).
- Org-chart reporting lines without arrowheads, and compact stacking of wide levels.
- An action-title bar.

## Machine-readable

```json
{
  "kind": "org-chart-and-raci",
  "question": "Who reports to whom, and for each activity who does it, who answers for it, who is asked and who is told?",
  "required": [
    "roles",
    "reporting-lines",
    "single-root",
    "activities-as-rows-in-order",
    "roles-as-columns",
    "distinct-letters",
    "at-least-one-r",
    "exactly-one-a",
    "letter-legend"
  ],
  "recommended": [
    "roles-not-names",
    "activities-verb-object",
    "escalation-order",
    "variant-letters-with-legend"
  ],
  "forbidden": [
    "two-a-in-row",
    "unused-role-column",
    "ambiguous-combined-letters",
    "personal-contact-data"
  ],
  "density": {
    "business": { "maxNodes": 20, "maxEdges": 19, "source": "proposal" },
    "ops": { "maxNodes": 25, "maxEdges": 24, "source": "proposal" }
  },
  "checks": [
    {
      "id": "org-single-manager",
      "rule": "in an org chart, every role has at most one reporting line upward"
    },
    { "id": "org-tree-acyclic", "rule": "reporting lines form no cycle" },
    { "id": "raci-legend", "rule": "a legend lists every letter used" },
    {
      "id": "raci-letter-valid",
      "rule": "every cell holds a subset of the declared letters (default R, A, C, I)"
    },
    { "id": "raci-one-accountable", "rule": "every activity has exactly one A (configurable off)" },
    { "id": "raci-responsible-present", "rule": "every activity has at least one R" },
    { "id": "raci-role-count", "rule": "at most 8 role columns (warning)" },
    { "id": "raci-role-used", "rule": "every role has a letter in at least one activity" }
  ]
}
```
