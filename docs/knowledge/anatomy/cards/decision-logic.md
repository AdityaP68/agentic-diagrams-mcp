# Anatomy card: decision logic

Kind id: `decision-logic`. Audiences: business, engineer. Scenario: `auth-discount-rules`. Sources: README ids in brackets; "proposal" means ours.

## Question

Given these inputs, which outcome applies, and which rule decides it?

Pick another kind when:

- the decision is one step among many done by different roles: `business-process-lanes`;
- the logic is a sequence of statuses over time: `lifecycle-state`;
- the reader needs to see a calculation from drivers to a result: `kpi-tree`.

## Elements

Required:

- Every input, with its value range or allowed values [10].
- Every rule with its conditions and its outcome [10].
- The hit policy stated (Unique, Any, First, Priority, Rule order, Collect) [10][10b].
- The default case: a final catch-all rule or a stated "no match" result [proposal].
- A table when there are more than 3 conditions, a tree at 3 or fewer [proposal].
- Every branch of a tree labelled with its condition [8].

Recommended:

- Rule numbers in priority order, so a reader can say which rule decided [proposal].
- A worked example for a known question ("gold first-time customer gets 10%: rule 2 matches first") [proposal].
- Business view: plain words for inputs ("customer tier"); engineer view: input names and types [proposal].
- Completeness over declared input domains reported as a check, not assumed [10b] (vendor guidance; formal definition could not be confirmed).

Forbidden:

- Overlapping rules under a Unique policy [10].
- Overlapping rules with different outcomes under an Any policy [10].
- A Collect aggregation (SUM, MIN, MAX, COUNT) over more than one output column [10].
- Rule order or "first match" implied by layout but not stated [proposal].

## Notation

| element or relation  | drawn as                                                                                                                | source          |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------- | --------------- |
| decision table       | header row of inputs, then outputs set apart by a double rule; one row per rule; hit-policy letter in the top-left cell | [10] (proposal) |
| condition cell       | comparison text ("= gold", ">= 100"), "-" for any value                                                                 | [10] (proposal) |
| decision node (tree) | diamond with the question                                                                                               | [8][11]         |
| outcome leaf (tree)  | rounded box, outcome in bold                                                                                            | proposal        |
| branch               | solid line labelled with the condition value                                                                            | [8]             |

Reading direction: tables top to bottom in rule order; trees left to right or top to bottom from the first question [proposal].

## Title

Pattern: `<decision>: <how it is decided in one line>`. Example: "Discounts: a valid promo code wins, then first order, then tier and basket; otherwise none".

## Density

| audience | max nodes | max edges | source   |
| -------- | --------- | --------- | -------- |
| business | 8         | 12        | proposal |
| engineer | 15        | 20        | proposal |

Nodes are rules (table rows) or tree nodes; edges are tree branches (0 for a table). A table also keeps inputs at 6 or fewer (`decision-inputs-limit`).

## Content checks

- `decision-any-consistent`: under hit policy Any, every pair of rules that can match the same input has equal outputs.
- `decision-collect-single-output`: under Collect with an aggregation, the table has exactly one output column.
- `decision-default-present`: the last rule matches any input, or the spec states a no-match result.
- `decision-domain-complete`: when every input declares a finite domain, every combination matches at least one rule (optional; reports the uncovered combinations).
- `decision-form-by-size`: more than 3 conditions are drawn as a table (warning when drawn as a tree).
- `decision-hit-policy-stated`: the table has a hit policy.
- `decision-inputs-limit`: a table has at most 6 input columns (warning).
- `decision-tree-branches-labelled`: every branch of a tree has a condition label, and the branches of one node are unique.
- `decision-unique-disjoint`: under hit policy Unique, no two rules can match the same input.
- `decision-unreachable-rule`: under First, no rule is fully covered by the rules above it.

## Good example

```text
title: "Discounts: a valid promo code wins, then first order, then tier and basket; otherwise none"
audience: business
hit policy: F (first match wins)
inputs: Promo code (valid, none) | First order (yes, no) | Tier (standard, silver, gold) | Basket (EUR)
rules:
  1 valid | - | - | -        -> promo discount only
  2 none  | yes | - | -      -> 10%
  3 none  | no | gold | >=100 -> 15%
  4 none  | no | gold | <100  -> 10%
  5 none  | no | silver | >=100 -> 5%
  6 -     | - | - | -        -> no discount (default)
example: gold first-time customer -> rule 2 -> 10%
```

## Bad example

```text
title: "Discount rules"
form: a tree of 5 nested diamonds; branches "yes" and "no" only; no default leaf; rule numbers missing
```

Wrong: four inputs drawn as a deep tree instead of a table; priority not stated, so the reader cannot answer the finance question; no default case; no way to say which rule decided.

## What today's renderer cannot draw

- A hit-policy cell and input versus output column separation (comparison-matrix draws a plain table).
- Diamond decision nodes and distinct outcome leaves in a tree.
- Completeness and overlap results shown on the table (no such check exists).
- An action-title bar.

## Machine-readable

```json
{
  "kind": "decision-logic",
  "question": "Given these inputs, which outcome applies, and which rule decides it?",
  "required": [
    "inputs-with-domains",
    "rules-with-outcomes",
    "hit-policy",
    "default-case",
    "table-above-three-conditions",
    "tree-branches-labelled"
  ],
  "recommended": ["rule-numbers", "worked-example", "audience-wording", "completeness-reported"],
  "forbidden": [
    "unique-overlap",
    "any-overlap-different-outputs",
    "collect-aggregation-multi-output",
    "implied-rule-order"
  ],
  "density": {
    "business": { "maxNodes": 8, "maxEdges": 12, "source": "proposal" },
    "engineer": { "maxNodes": 15, "maxEdges": 20, "source": "proposal" }
  },
  "checks": [
    {
      "id": "decision-any-consistent",
      "rule": "under hit policy Any, rules that can match the same input have equal outputs"
    },
    {
      "id": "decision-collect-single-output",
      "rule": "under Collect with an aggregation, the table has exactly one output column"
    },
    {
      "id": "decision-default-present",
      "rule": "the last rule matches any input, or the spec states a no-match result"
    },
    {
      "id": "decision-domain-complete",
      "rule": "when every input has a finite domain, every combination matches at least one rule (optional; uncovered combinations listed)"
    },
    {
      "id": "decision-form-by-size",
      "rule": "more than 3 conditions are drawn as a table (warning when drawn as a tree)"
    },
    { "id": "decision-hit-policy-stated", "rule": "the table has a hit policy" },
    { "id": "decision-inputs-limit", "rule": "a table has at most 6 input columns (warning)" },
    {
      "id": "decision-tree-branches-labelled",
      "rule": "every tree branch has a condition label, unique among its siblings"
    },
    {
      "id": "decision-unique-disjoint",
      "rule": "under hit policy Unique, no two rules can match the same input"
    },
    {
      "id": "decision-unreachable-rule",
      "rule": "under hit policy First, no rule is fully covered by the rules above it"
    }
  ]
}
```
