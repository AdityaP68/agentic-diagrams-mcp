# Fable multi-scenario trial: do the same gaps repeat? (2026-11-10)

Follow-up to `docs/reviews/fable-picture-trial.md` (one scenario, 14 gaps). Five more scenarios from `test/scenarios/product-review.json`, drawn with today's tools only, at most 3 renders each, every PNG opened. Call log: `work/review/fable-trial-multi/log.md`. Pictures: `work/review/fable-trial-multi/pictures/`.

## For the owner (3 sentences)

Mostly the same gaps repeat: 11 of the 21 gaps now known show up in three or more of the six scenarios, and each new scenario added only 1 to 3 gaps of its own, all tied to its notation (table columns, lanes, timers, status colour). Two of the five new pictures are good on the first try (the discount table and the order lifecycle), two are poor (the data model and the approval process) and the KPI tree is misleading unless drawn as a plain table. So a small shared base (title, legend, second text line, emphasis, shapes, no silent cuts, a check per kind) fixes most of every case, and what stays per case is one notation each.

## Scenarios and results

| id  | scenario (audience)                                | type           | a good picture must show                                                                   | best route today                                     | best picture (in `pictures/`)                        | rating |
| --- | -------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------- | ---------------------------------------------------- | ------ |
| ER  | `code-er-private` (engineer)                       | data model     | every table with key columns, crow's-foot ends, the foreign-key cycle marked               | `render_graph` with columns typed into labels        | `s1-er-v2-graph-930e1e85d90c.png`                    | 2      |
| PA  | `auth-purchase-approval` (business)                | process, lanes | a lane per role, start and 3 ends, both decisions with outcomes, rework loop, SLA timers   | `analyze_bpmn` on a BPMN file I wrote, top to bottom | `s2-approval-v3-bpmn-tb-graph-ae65f7aa0ec2.png`      | 2      |
| DR  | `auth-discount-rules` (business)                   | decision table | 4 inputs, 5 rules with outcome, first match wins, default                                  | `render_diagram` `comparison-matrix`                 | `s3-discount-v1-comparison-matrix-2387531c17ea.png`  | 4      |
| OL  | `auth-order-lifecycle` (external)                  | lifecycle      | start, 3 final states marked, every transition with event and who triggers, 30 min timeout | `render_graph` Graphviz                              | `s4-lifecycle-v1-graph-583aa5f4d28d.png`             | 4      |
| KPI | `auth-subscription-kpis` (exec, not software)      | KPI tree       | tree, now against target on every node, status colour with legend, owners, takeaway        | `render_diagram` `comparison-matrix` (as a table)    | `s5-kpi-v2-table-comparison-matrix-32828eb052f4.png` | 3      |
| OP  | `auth-order-service` (engineer), the earlier trial | architecture   | see the earlier report                                                                     | `render_graph` ELK                                   | `work/review/fable-trial/tools/` v2 and v4           | 2 to 3 |

Ratings are mine (1 to 5, how the owner would see it), not blind. The data model has no authored scenario, so the code scenario was used with `work/review/stage2/inputs/shop.sql` (18 tables) as a stand-in for the pinned schema.

**Which existing `render_diagram` kind solved it.** DR: `comparison-matrix`, nearly complete; it cannot tell input columns from the outcome column, the finance note is a fake row and nothing checks the rules. KPI: `comparison-matrix` gives an honest table but no tree and no colour. ER, PA, OL: none; `render_graph` (or the analyzer that feeds it) is the only route. `export_mermaid` has state-machine, ER and flowchart forms but writes text only, no picture.

**Where a workaround made the picture dishonest.**

- ER: key and title sit in a fake group; the key is cut mid-sentence; the `customer_order` box lost its third foreign key to an ellipsis and the stats say nothing about it.
- PA: the two timers are ordinary boxes with arrows pointing into the task they belong to; stats count them as 2 extra steps and 2 extra flows.
- OL: the start is a tenth box (stats say 10 nodes for 9 statuses); "final" is typed into the name.
- KPI tree (`s5-kpi-v1-tree-graph-7298dfadb65b.png`): I used `kind` to get status fills. The fills differ from picture to picture for the same kind, so "behind" came out yellow and "close" green while the cut legend says yellow means close. The picture misleads; do not show it.
- DR: I expanded "first match wins" into explicit "none" and "no" cells by hand; nothing checked that expansion.
- The KPI scenario's own takeaway ("retention is the biggest gap") does not follow from share of target (retention 91%, reactivations 75%); no tool noticed.

## Matrix: scenarios by gaps

x = seen; (x) = seen in a weak form. G1 to G14 are the earlier trial's numbers.

| #   | gap (what was wanted)                                   | OP  | ER  | PA  | DR  | OL  | KPI | count |
| --- | ------------------------------------------------------- | --- | --- | --- | --- | --- | --- | ----- |
| G1  | title and takeaway                                      | x   | x   | x   |     | x   | x   | 5     |
| G2  | legend generated from what is drawn                     | x   | x   | x   |     | x   | x   | 5     |
| G3  | line style with meaning (async, optional)               | x   | x   |     |     |     |     | 2     |
| G4  | step number badges                                      | x   |     |     |     |     |     | 1     |
| G5  | emphasis on the main path or the main item              | x   |     | x   | x   | x   | x   | 5     |
| G6  | second text line in a box (newlines are collapsed)      | x   | x   | x   |     |     | x   | 4     |
| G7  | shapes (store, start dot, final ring, diamond, event)   | x   |     | x   |     | x   |     | 3     |
| G8  | groups in a chosen order and direction                  | x   | x   | x   |     |     |     | 3     |
| G9  | hub drawn as a bar                                      | x   |     |     |     |     |     | 1     |
| G10 | edge labels readable and next to their line             | x   | x   | x   |     |     |     | 3     |
| G11 | board or studio look                                    | x   | x   | x   | x   | x   | x   | 6     |
| G12 | text cut with an ellipsis, not reported                 | x   | x   |     |     |     | x   | 3     |
| G13 | a check that knows what this kind must show             | x   | x   | x   | x   | x   | x   | 6     |
| G14 | an authored kind for this picture                       | x   | x   | x   | (x) | x   | x   | 6     |
| G15 | columns inside the box and crow's-foot ends             |     | x   |     |     |     |     | 1     |
| G16 | lanes as full-width bands in order                      |     |     | x   |     |     |     | 1     |
| G17 | timers and boundary events as notation                  |     |     | x   |     | x   |     | 2     |
| G18 | fill from a value (status, heat), stable and documented |     |     |     |     |     | x   | 1     |
| G19 | two audience views from one spec                        |     |     | x   | x   |     |     | 2     |
| G20 | decision-table parts (inputs, outcome, policy, notes)   |     |     |     | x   |     | (x) | 2     |
| G21 | who triggers a transition                               |     |     |     |     | x   |     | 1     |

Per scenario: ER repeats 10 old gaps and adds 1; PA repeats 10 and adds 3; DR repeats 4 and adds 2; OL repeats 7 and adds 2; KPI repeats 8 and adds 2 (a new gap is counted for each scenario that shows it).

## New gaps (same columns as the earlier table)

| #   | what I wanted                                                           | what the tool did                                                                                                                              | severity | area             |
| --- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------- |
| G15 | key columns in each table box; one, many and optional at the line ends  | `analyze_schema` keeps columns in the IR but draws name-only boxes with arrows; typed into labels they are collapsed to one line and cut       | high     | D2               |
| G16 | four lanes as bands, in the order given, flow left to right             | groups are loose boxes placed anywhere; LR gives a 5:1 strip, TB puts the start in the middle; `analyze_bpmn` "swimlane" is the same picture   | high     | D5               |
| G17 | a timer on the border of the waiting task; the 30 minute timeout marked | boundary events become boxes with an arrow into the task; in the lifecycle the timeout is words in a label                                     | medium   | D5, D6           |
| G18 | green, amber, red from now against target, with a legend                | fills only through `kind`, and the same kind gets different fills in different pictures; no "lower is better"; comparison-matrix has no colour | high     | D3 (palette), D8 |
| G19 | business and operations (or engineer) views from one description        | no audience field anywhere; each view is a second hand-made spec                                                                               | medium   | D4               |
| G20 | input columns apart from the outcome, "first match" marker, a note line | all columns look alike; the note is a fake rule row; no overlap or gap check                                                                   | medium   | D6               |
| G21 | shopper, system, store or driver shown on each transition               | typed as a prefix in the edge label                                                                                                            | low      | D6               |

G12 is worse than first rated: on a node it removes facts (a foreign key, half a legend) and `render_graph` stats have no cut counter, while `render_diagram` reports `truncatedLabels`. Raise it to high.

## The plain answer

- 21 gaps over six scenarios. **11 are shared by three or more** (G1, G2, G5, G6, G7, G8, G10, G11, G12, G13, G14): build once, fixes many cases.
- 4 are shared by two (G3, G17, G19, G20). **6 are one-offs** (G4, G9, G15, G16, G18, G21), each the core notation of one diagram type.
- Every new case brought something new, but little: 1 to 3 gaps, against 4 to 10 repeats. The count of new gaps per case is not growing.
- The two kinds where the tool owns the layout and the content is rows or a small graph (DR, OL) are good now; the three that need structure inside or around boxes (ER, PA, KPI tree) are not.
- G15 is a one-off here but the bake-off lost 13 answers to it (class model, compose), so "one-off in this matrix" does not mean low value.

## Five features, most scenarios fixed per unit of work

1. **Draw block plus a cut report (D1, size M).** Title, takeaway, generated legend, subtitle lines, emphasis, edge style; add a `truncatedLabels` count to `render_graph` stats. Closes G1, G2, G3, G5, G6, G12: touches 5 of 6 scenarios and removes every fake title, fake legend and silent cut seen here.
2. **Shapes and one stable, documented fill table (D3, size M).** Start dot, final ring, diamond, store; a fill follows a declared role or status, never the order of kinds. Closes G7 and the palette half of G18: OP, PA, OL, KPI.
3. **Check engine and the common spec fields first, kinds after (the core of D4, size M if split from the architecture kind).** Closes G13 and G19 and gives G14 a frame; all 6 scenarios. The checks would have caught the cut foreign key, the unmarked cycle and the KPI takeaway that the numbers do not support.
4. **Decision and lifecycle kinds (D6, size M).** Small work because the two pictures are already at 4 of 5; closes G20, G21 and the timer half of G17 and locks in the two best results.
5. **Compartments and line-end labels (D2, size M).** One scenario here (ER) but also class and compose in the bake-off; `analyze_schema` already has the columns.

After these: layout polish (D7, large; G8, G9, G10 in three scenarios) and lanes (D5, large and risky; PA only). KPI tree and capability map (D8) need item 2 first.

## Limits and token use

One maker, one run, ratings not blind, five scenarios chosen to differ (bank capabilities, RACI, journey and deployment not drawn). Two catalog reads instead of one (the list, then the `comparison-matrix` format). About 115k tokens in this seat by my own count, against the 150k aim; no helper agents.
