# Anatomy cards (first wave)

One card per authored diagram kind: what a good diagram of that kind must show, for which audience, and what software can check. Cards are documents during the product review; later `diagram_catalog {type, audience}` serves the machine-readable block of each card, cut to the audience. Research and sources: `../README.md`.

## Index

| kind                                                  | question                                                                                     | audiences                          | checks |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------- | ------ |
| [system-context](system-context.md)                   | Who uses the system, which outside systems does it depend on, and what flows between them?   | exec, business, engineer, newcomer | 8      |
| [architecture-containers](architecture-containers.md) | What are the deployable parts, what does each do, and how do they talk?                      | engineer, newcomer                 | 10     |
| [deployment](deployment.md)                           | What runs where, how does traffic get in, and what happens when a part fails?                | engineer, ops                      | 7      |
| [data-flow](data-flow.md)                             | Where does the data come from, what transforms it, where does it end, where is it sensitive? | business, engineer                 | 8      |
| [event-driven-map](event-driven-map.md)               | Who publishes and consumes which events, and where do messages go when a consumer fails?     | engineer, ops                      | 7      |
| [authored-sequence](authored-sequence.md)             | In what order do the participants talk, including alternative and error paths?               | engineer, learner                  | 7      |
| [business-process-lanes](business-process-lanes.md)   | Who does which step, in what order, with which decisions and waits, and how does it end?     | business, newcomer, ops            | 8      |
| [decision-logic](decision-logic.md)                   | Given these inputs, which outcome applies, and which rule decides it?                        | business, engineer                 | 10     |
| [lifecycle-state](lifecycle-state.md)                 | Which statuses can the object have, which are final, and what moves it between them?         | business, engineer, external       | 8      |
| [journey-and-blueprint](journey-and-blueprint.md)     | What does one customer go through, where does it hurt, what does the organisation do?        | exec, business                     | 8      |
| [capability-map](capability-map.md)                   | What is the business able to do, and where does a measure concentrate?                       | exec, business                     | 7      |
| [kpi-tree](kpi-tree.md)                               | Which drivers produce the top metric, where do they stand against target, who owns the gap?  | exec, business                     | 8      |
| [org-chart-and-raci](org-chart-and-raci.md)           | Who reports to whom; per activity, who does it, answers for it, is asked, is told?           | business, ops                      | 8      |

Kind-specific checks: 104. Common checks (below): 10. Total: 114.

Scenario kind names in `test/scenarios/product-review.json` differ for five cards: `architecture-block` = `architecture-containers`, `business-process` = `business-process-lanes`, `lifecycle` = `lifecycle-state`, `service-blueprint` = `journey-and-blueprint`, `org-raci` = `org-chart-and-raci`.

## Card format

Every card has these sections, in this order:

1. **Question**: the concern the kind answers (a viewpoint frames concerns [7b]) and "pick another kind when", naming the other card.
2. **Elements**: required, recommended, forbidden; one line each, each tagged with README source ids or `[proposal]`.
3. **Notation**: a shape per element type and a line style per relation type, with sources; then the reading direction.
4. **Title**: an action-title pattern stating the takeaway, with an example.
5. **Density**: per audience that uses the kind, `max nodes` and `max edges`, with what counts as a node for that kind.
6. **Content checks**: kind-specific rules, each written so a deterministic check can be coded from it; ids are kebab-case with a kind prefix.
7. **Good example** (spec-like outline, fitted to a frozen scenario where one exists) and **bad example** with what is wrong.
8. **What today's renderer cannot draw**: one line per gap, from `docs/reviews/notation-fidelity.md`.
9. **Machine-readable**: a `json` block `{ kind, question, required, recommended, forbidden, density, checks }`. Element lists keep the card's order; `density` keys follow the profile order exec, business, engineer, newcomer, ops, external, learner; `checks` are sorted by id. Check ids are unique across all cards.

Field names the checks use (`type`, `tech`, `mode`, `step`, `ref`, `owner`, `by`, ...) follow the semantic-spec sketch in `docs/plans/product-review.md` 13d. Where a card needs a field 13d does not name (for example `removesPersonal`, `impactIfDown`, `replicas`, `better`), the card states it; the spec design (13d) decides the final names.

## Density and audience profiles

Profile defaults (README section 4, all proposals): exec 7, business 12, engineer 20, newcomer 9, ops 25, external 8, learner 8 elements. A card's density overrides the default for its kind. Six cards raise it because a frozen scenario needs more, or because the kind groups elements into chunks (grid, tree, matrix):

| card                    | audience | default | card value | why                                                                       |
| ----------------------- | -------- | ------- | ---------- | ------------------------------------------------------------------------- |
| system-context          | exec     | 7       | 9          | `auth-grocery-context` asks for at most 9 boxes                           |
| architecture-containers | newcomer | 9       | 12         | `auth-self-containers` asks for about 12 boxes                            |
| event-driven-map        | engineer | 20      | 26         | `auth-event-mesh` needs about 23 nodes with dead-letter queues            |
| lifecycle-state         | external | 8       | 10         | `auth-order-lifecycle` has 9 states                                       |
| kpi-tree                | exec     | 7       | 10         | `auth-subscription-kpis` has 8 nodes in 3 levels                          |
| capability-map          | exec     | 7       | 30         | 24 boxes in 5 level 1 areas; the chunk limit applies to areas (at most 7) |

The working-memory finding (about 4 chunks [22]) supports limiting top-level chunks, not total boxes; the numbers themselves are proposals.

## Common checks (every card)

- `common-contrast`: text contrast at least 4.5:1 and graphics at least 3:1 against adjacent colours [29][29b].
- `common-count-within-density`: node and edge counts are within the card's density for the audience (proposal).
- `common-element-label`: every element has a non-empty label [2].
- `common-legend-when-styles`: a legend is present when more than one shape, line style or colour class is used [2][3].
- `common-no-colour-only`: every colour class also differs by shape, pattern, icon or text [30].
- `common-no-jargon-for-audience`: for exec, business and external, no label contains a file path, a class-like name (dotted or CamelCase identifier) or a protocol-list word (proposal).
- `common-no-orphans`: in kinds with relations, every element has at least one relation (warning; capability-map and RACI exempt) (proposal).
- `common-relation-label-not-vague`: no relation label is exactly "uses", "calls" or "data" [3].
- `common-takeaway-title`: for exec, business and external, the title is present and is a sentence with a verb, not only the kind name [28b] (proposal).
- `common-unique-labels`: no two elements of the same type share a label (proposal).

## How statements are sourced

- Each line carries README source ids in brackets (`[3]`, `[8c]`, `[20b]`) or `[proposal]`. Ids resolve in `../README.md` section 8.
- A statement the verification pass (`work/review/anatomy/verification.md`, 2026-11-09) could not confirm appears only as a proposal, sometimes with the unconfirmed source named in the text (UML final-state notation and the "event [guard] / action" label, capability-map naming, DMN completeness, owners and units in KPI trees).
- Corrections from that pass are applied: at most one initial pseudostate per region; an else branch on a choice is recommended, not required; error boundary events interrupt in BPMN generally (two vendors), not only in Camunda; only orange events and blue commands are stable event-storming colours; enclosure as grouping is credited to Palmer [27b].
- "(practitioner opinion)" marks a source that is a practitioner guide, not a standard.
- Cards hold our own wording. No source text, figures, icons or example diagrams are copied; the examples are built from the frozen scenarios.
- Densities, shapes not named by a source, and title patterns are proposals until the comprehension tests (`docs/plans/product-review.md` 13h) measure them.
