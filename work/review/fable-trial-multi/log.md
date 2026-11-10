# Fable multi-scenario trial: call log (2026-11-10)

Pictures are copied to `work/review/fable-trial-multi/pictures/` (originals in `diagram-out/2026-11-10/`). Every PNG was opened.

| #   | scenario               | call                                                                      | result                                                                                                                 |
| --- | ---------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 1   | all                    | `diagram_catalog` (supported list)                                        | 95 types; swimlane and bpmn only through `analyze_bpmn`; state machine, decision tree, org chart are "plain boxes"     |
| 2   | data model             | `analyze_schema` on `work/review/stage2/inputs/shop.sql`, render png      | `s1-er-v1`: 18 name-only boxes, 1995 x 600, no columns, no cardinality, cycle not marked (summary lists it)            |
| 3   | data model             | `render_graph` ELK, key columns typed into labels, 4 groups, key note     | `s1-er-v2`: 1297 x 1626; newlines collapsed; `customer_order` label cut ("FK…"), key note cut; stats report nothing    |
| 4   | purchase approval      | `render_graph` ELK LR, 4 groups as lanes                                  | `s2-approval-v1`: 2400 x 441 strip; lanes are loose boxes in no order                                                  |
| 5   | purchase approval      | `analyze_bpmn` on `inputs/purchase-approval.bpmn` (written by me), LR     | `s2-approval-v2-bpmn`: same strip; timers are boxes with arrows into the task                                          |
| 6   | purchase approval      | same, TB                                                                  | `s2-approval-v3-bpmn-tb`: 1276 x 954, readable text, start buried in the middle, flow reads upward                     |
| 7   | discount rules         | `diagram_catalog` type `comparison-matrix`                                | spec format                                                                                                            |
| 8   | discount rules         | `render_diagram` `comparison-matrix`                                      | `s3-discount-v1`: good table, first try                                                                                |
| 9   | order lifecycle        | `render_graph` Graphviz TB                                                | `s4-lifecycle-v1`: clear, first try; start and final are plain boxes                                                   |
| 10  | subscription KPIs      | `render_graph` Graphviz TB, status through `kind` fills, note as title    | `s5-kpi-v1-tree`: fills came out different from the lifecycle picture, legend cut, colours contradict the legend       |
| 11  | subscription KPIs      | `render_diagram` `comparison-matrix`                                      | `s5-kpi-v2-table`: honest table, no tree, no colour                                                                    |

No call failed. One shell command (a node one-liner that would have generated the BPMN file) was refused by a safety check as unparseable; the file was written directly instead. Nothing was deleted.

Fill by `kind`, as observed: ELK picture 4: start yellow, task pink, decision blue, end green. Graphviz picture 9: start green, state yellow, end blue. Graphviz picture 10: note blue, task yellow, state green. So the same kind has different fills in different pictures.
