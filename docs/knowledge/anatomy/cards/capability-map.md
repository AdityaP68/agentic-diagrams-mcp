# Anatomy card: capability map

Kind id: `capability-map`. Audiences: exec, business. Scenario: `auth-bank-capabilities` (exec). Sources: README ids in brackets; "proposal" means ours. The capability-map source [17] could not be confirmed, so every rule here is a proposal.

## Question

What is the business able to do, grouped into a few areas, and where does a measure (investment, maturity, risk) concentrate?

Pick another kind when:

- the reader needs how work flows step by step: `business-process-lanes`;
- the reader needs the systems behind the capabilities: `system-context`;
- the reader needs one customer's experience: `journey-and-blueprint`;
- the reader needs a metric broken into drivers: `kpi-tree`.

## Elements

Required:

- Level 1 capabilities as labelled areas [proposal].
- Level 2 capabilities inside their level 1 area [proposal].
- Capabilities named as noun phrases (what the business does, not how) [proposal].
- One heat measure (investment, maturity or risk) on every level 2 capability, with a legend that names the measure [proposal].
- Heat shown by colour plus a text or pattern cue [30].
- A takeaway title for exec and business [28b] (proposal).

Recommended:

- Level 1 areas ordered strategic, core, supporting [proposal].
- Three heat levels (high, medium, low) at most for exec [proposal].
- A short note naming the measure's source and date [proposal].

Forbidden:

- Process steps or verbs-first names ("Approve loan") [proposal].
- Org units, teams or systems as capabilities [proposal].
- Arrows between capabilities (a capability map shows structure, not flow) [proposal].
- Heat colour without a legend [30].

## Notation

| element or relation | drawn as                                                     | source              |
| ------------------- | ------------------------------------------------------------ | ------------------- |
| level 1 capability  | large tinted enclosure with the name in a header band        | [27b] (proposal)    |
| level 2 capability  | box inside its area, in a regular grid                       | proposal            |
| heat level          | fill from a sequential palette, plus a level word or pattern | [30][31] (proposal) |
| legend              | the heat scale with the measure's name                       | [2]                 |

Reading direction: areas as columns or rows in a grid, read left to right then top to bottom; no arrows [proposal].

## Title

Pattern: `<organisation>: <where the measure concentrates>`. Example: "Retail bank: investment goes to onboarding, lending, mobile and fraud".

## Density

| audience | max nodes | max edges | source   |
| -------- | --------- | --------- | -------- |
| exec     | 30        | 0         | proposal |
| business | 45        | 0         | proposal |

Nodes are level 1 plus level 2 boxes; level 1 areas stay at 7 or fewer (`capability-l1-count`) so the grid reads as at most 7 chunks [22].

## Content checks

- `capability-heat-legend`: when any capability has a heat value, a legend names the measure and every level used.
- `capability-heat-on-every-l2`: every level 2 capability has a heat value from the declared levels.
- `capability-l1-count`: there are 2 to 7 level 1 areas.
- `capability-l2-in-l1`: every level 2 capability has exactly one level 1 parent.
- `capability-no-edges`: the spec has no relations.
- `capability-no-org-units`: no capability name contains a word from the org-unit list (team, department, division, squad) (warning).
- `capability-noun-phrase`: no capability name starts with a word from the verb list (warning).

## Good example

```text
title: "Retail bank: investment goes to onboarding, lending, mobile and fraud"
audience: exec; measure: planned investment (high, medium, low)
Customer management: Onboarding and KYC (high), Customer data (medium), Complaints (low)
Products: Current accounts (low), Savings (low), Cards (medium), Personal loans (high), Mortgages (medium)
Channels: Mobile app (high), Web banking (medium), Branches (low), Contact centre (medium)
Risk and compliance: Credit risk (medium), Fraud detection (high), Regulatory reporting (medium)
Operations: Payments processing (medium), Collections (low), Document management (low)
legend: high / medium / low with words on each box
```

## Bad example

```text
title: "Capabilities"
boxes: "Approve loan", "Core banking system", "Mobile squad", "Onboarding" ... with arrows between them
colour: five shades, no legend
```

Wrong: mixes a process step, a system and a team with capabilities; arrows imply flow; heat shades without a legend or text cue; no takeaway.

## What today's renderer cannot draw

- The capability grid (level 2 boxes packed inside level 1 areas); only treemap or layer-stack as workarounds.
- A heat legend with a named measure.
- A text or pattern cue next to the heat colour.
- An action-title bar.

## Machine-readable

```json
{
  "kind": "capability-map",
  "question": "What is the business able to do, grouped into a few areas, and where does a measure concentrate?",
  "required": [
    "level-1-areas",
    "level-2-inside-level-1",
    "noun-phrase-names",
    "heat-measure-with-legend",
    "heat-not-colour-only",
    "takeaway-title"
  ],
  "recommended": [
    "strategic-core-supporting-order",
    "three-heat-levels-for-exec",
    "measure-source-note"
  ],
  "forbidden": ["process-steps", "org-units-or-systems", "arrows", "heat-without-legend"],
  "density": {
    "exec": { "maxNodes": 30, "maxEdges": 0, "source": "proposal" },
    "business": { "maxNodes": 45, "maxEdges": 0, "source": "proposal" }
  },
  "checks": [
    {
      "id": "capability-heat-legend",
      "rule": "when any capability has a heat value, a legend names the measure and every level used"
    },
    {
      "id": "capability-heat-on-every-l2",
      "rule": "every level 2 capability has a heat value from the declared levels"
    },
    { "id": "capability-l1-count", "rule": "there are 2 to 7 level 1 areas" },
    {
      "id": "capability-l2-in-l1",
      "rule": "every level 2 capability has exactly one level 1 parent"
    },
    { "id": "capability-no-edges", "rule": "the spec has no relations" },
    {
      "id": "capability-no-org-units",
      "rule": "no capability name contains an org-unit-list word (warning)"
    },
    {
      "id": "capability-noun-phrase",
      "rule": "no capability name starts with a verb-list word (warning)"
    }
  ]
}
```
