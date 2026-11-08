# Anatomy card: KPI or metric tree

Kind id: `kpi-tree`. Audiences: exec, business. Scenario: `auth-subscription-kpis` (exec). Sources: README ids in brackets; "proposal" means ours. Practitioner guides [20b] support the structure; there is no primary source.

## Question

Which drivers produce the top metric, where does each stand against target, and who owns the gap?

Pick another kind when:

- the reader needs a value per category, not a decomposition: a bar chart;
- the reader needs the rule that picks an outcome: `decision-logic`;
- the reader needs where investment goes across the business: `capability-map`.

## Elements

Required:

- One root metric (the north star) [20b].
- Drivers under the root, then inputs under drivers, as a tree [20b].
- Children that produce their parent by a stated relation (sum, product, rate) [20b].
- Current value and target on every node [proposal].
- A status (on track, at risk, off track) on every node, shown by colour plus a text or icon cue, with a legend [proposal][30].
- An owner on every driver [proposal].
- Direction marked where lower is better [proposal].
- A takeaway title [28b] (proposal).

Recommended:

- Drivers that do not overlap and together cover the parent (MECE) [20b].
- Stop at inputs a team can move [20b].
- The unit on every node [proposal].
- The biggest gap highlighted, the rest muted [proposal].

Forbidden:

- More than one root [20b].
- A node with two parents (the tree becomes a graph) [20b] (proposal).
- Status shown by colour alone [30].
- Targets without the current value, or the reverse [proposal].

## Notation

| element or relation | drawn as                                                            | source           |
| ------------------- | ------------------------------------------------------------------- | ---------------- |
| root metric         | wide box with name, current / target, status, larger type           | proposal         |
| driver, input       | box with name, current / target, unit, owner tag                    | proposal         |
| status              | left-edge stripe colour plus a word or icon (check, warning, cross) | [30] (proposal)  |
| lower-is-better     | down-arrow marker next to the target                                | proposal         |
| decomposition link  | plain line, no arrowhead; relation symbol (+, x) at the parent      | [20b] (proposal) |

Reading direction: top-down (root on top) or left to right (root on the left) [proposal].

## Title

Pattern: `<north star>: <which driver is furthest from target and who owns it>`. Example: "Weekly active subscribers: retention is the biggest gap (71% against 78%, owned by product)".

## Density

| audience | max nodes | max edges | source                                                        |
| -------- | --------- | --------- | ------------------------------------------------------------- |
| exec     | 10        | 9         | proposal (profile default 7 [22], raised: the scenario has 8) |
| business | 15        | 14        | proposal                                                      |

Depth stays at 3 levels or fewer for exec (`kpi-depth`).

## Content checks

- `kpi-current-and-target`: every node has both a current value and a target.
- `kpi-depth`: for audience exec, the tree depth is at most 3.
- `kpi-direction-stated`: every node has `better: higher` or `better: lower`, defaulting to higher (lower-is-better nodes are marked).
- `kpi-owner-on-drivers`: every node at depth 2 has an owner.
- `kpi-relation-stated`: every node with children states how they combine (sum, product, rate, other).
- `kpi-single-root`: exactly one node has no parent, and every other node has exactly one parent.
- `kpi-status-consistent`: a node's status matches its current versus target and direction under the declared thresholds (warning).
- `kpi-status-legend`: when statuses are shown, a legend lists every status used.

## Good example

```text
title: "Weekly active subscribers: retention is the biggest gap (71% against 78%, owned by product)"
audience: exec
root: Weekly active subscribers 182k / 220k (off track)
  New subscribers per week 4.1k / 5k (growth, at risk)
    Trial starts 12k / 14k; Trial conversion 34% / 36%
  Retention at 90 days 71% / 78% (product, off track) [highlight]
    Weekly sessions per subscriber 3.2 / 3.8; Support tickets per 1k subscribers 14 / 10 (lower is better)
  Reactivations per week 0.9k / 1.2k (CRM, at risk)
legend: on track / at risk / off track, each with an icon
```

## Bad example

```text
title: "KPIs"
nodes: 8 boxes with names only; colours red and green without values or legend; support tickets green because 14 > 10
```

Wrong: no current or target values; status by colour only, with no legend; lower-is-better not marked, so the status of support tickets is wrong; no owners; no takeaway.

## What today's renderer cannot draw

- Compartment nodes with current / target, unit and owner rows.
- Status stripe with an icon, and a status legend.
- A lower-is-better marker.
- Undirected links with a relation symbol (the tree has arrowheads).
- An action-title bar and a highlighted gap.

## Machine-readable

```json
{
  "kind": "kpi-tree",
  "question": "Which drivers produce the top metric, where does each stand against target, and who owns the gap?",
  "required": [
    "single-root",
    "drivers-and-inputs-tree",
    "combining-relation",
    "current-and-target",
    "status-with-legend",
    "owners",
    "lower-is-better-marked",
    "takeaway-title"
  ],
  "recommended": ["mece-drivers", "stop-at-levers", "units", "biggest-gap-highlighted"],
  "forbidden": ["several-roots", "node-with-two-parents", "colour-only-status", "half-values"],
  "density": {
    "exec": { "maxNodes": 10, "maxEdges": 9, "source": "proposal" },
    "business": { "maxNodes": 15, "maxEdges": 14, "source": "proposal" }
  },
  "checks": [
    { "id": "kpi-current-and-target", "rule": "every node has both a current value and a target" },
    { "id": "kpi-depth", "rule": "for audience exec, the tree depth is at most 3" },
    {
      "id": "kpi-direction-stated",
      "rule": "every node has better higher or lower (default higher); lower-is-better nodes are marked"
    },
    { "id": "kpi-owner-on-drivers", "rule": "every node at depth 2 has an owner" },
    {
      "id": "kpi-relation-stated",
      "rule": "every node with children states how they combine (sum, product, rate, other)"
    },
    {
      "id": "kpi-single-root",
      "rule": "exactly one node has no parent and every other node has exactly one parent"
    },
    {
      "id": "kpi-status-consistent",
      "rule": "a node's status matches current versus target and direction under the declared thresholds (warning)"
    },
    {
      "id": "kpi-status-legend",
      "rule": "when statuses are shown, a legend lists every status used"
    }
  ]
}
```
