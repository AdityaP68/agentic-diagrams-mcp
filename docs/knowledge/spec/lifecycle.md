# Lifecycle diagrams and live checks

A new `render_diagram` kind `lifecycle` (state machine / object lifecycle: which statuses an object has, which are final, what moves it from one to the next), plus the shared check engine it is the first user of. The spec is lowered to a Graph IR with `draw` and drawn by the graph pipeline (ELK, shared painter). Checks run live, inside `render_diagram` and `validate_diagram`; there is no new tool. Plan: `docs/plans/lifecycle-kind.md`. Card: `docs/knowledge/anatomy/cards/lifecycle-state.md`. Sources: `phase6-design-review.md` 2.3, 2.5, row 12; `authored-diagrams.md` B7, C6.

Paths in this document are relative to the spec (`states[2].label`). `render_diagram` INVALID_INPUT issues prefix them with `spec.` as for every kind; `validate_diagram` issues and all check items do not.

## 1. Spec (strict objects; unknown keys rejected)

```text
{ title: Text<=120, takeaway?: Text<=160, subject: Text<=60, audience?: "engineer"|"business"|"external" (default "engineer"),
  initial: Id,
  states: [{ id: Id, label: Text<=60, type?: "normal"|"final"|"choice" (default "normal"),
             description?: Text<=160, internalName?: Text<=60 }]  (1..60),
  transitions: [{ from: Id, to: Id, event?: Text<=60, guard?: Text<=80, action?: Text<=80,
                  by?: Text<=40, after?: Text<=40 }]  (0..240),
  noFinalReason?: Text<=120 }
Id   = string matching ^[A-Za-z0-9_-]{1,64}$
Text = 1..N code points, not blank, no control, bidi, zero-width or non-characters (the existing label() rule)
```

Schema rules, all `INVALID_INPUT` at the exact path (these are not check items):

- Duplicate state id: at the second `states[i].id`. An `Id` with any other character (`@`, `:`, `.`, space, non-ASCII) or longer than 64: at that path.
- `initial` not a state id: at `initial`. `from` or `to` not a state id: at `transitions[i].from` / `.to`.
- `event` missing on a transition whose `from` is not a `choice` state: at `transitions[i].event` (this is the card's `lifecycle-transition-event`; it never appears as a check item).
- `guard` missing on a transition whose `from` is a `choice` state: at `transitions[i].guard`.
- Exactly one `initial` is guaranteed by the schema (the card's `lifecycle-initial-per-region`; never a check item; there are no regions).
- `audiences`, `views`, `notes`, regions and composite states are not part of this kind: unknown key.

**Over-cap input is rejected before zod walks it.** In order: the existing raw guard (more than 20,000 values or nesting deeper than 24: one issue at `(root)`); then a raw pre-check on the unparsed object: `states` an array longer than 60 gives exactly one issue at `states` (expected `<= 60 states`), `transitions` longer than 240 exactly one issue at `transitions` (expected `<= 240 transitions`). When a pre-check fires, no other issue is reported, even if elements are also invalid.

## 2. Lowering to Graph IR (saved as the source `.json` beside the render)

- Node `@start`: `label: ""`, `kind: "start"`, `draw: { shape: "circle" }`. User ids cannot contain `@`, so it never collides (a state with id `start`, `_start` or `initial` keeps its own id).
- One edge `@start -> initial`, no label, `kind: "transition"`.
- Per state, in spec order: node `id` = state id (unchanged), `label` = state label, `kind: "state"`, `draw.shape`: `rounded` (normal), `bullseye` (final, plus `draw.badge: "final"`), `diamond` (choice). `description` gives `draw.description`. `internalName` gives `draw.subtitle` only when `audience` is `engineer`; otherwise it is absent from the IR and the picture.
- Per transition, in spec order: edge `source` = `from`, `target` = `to`, `kind`: `"timeout"` when `after` is present, otherwise `"transition"` (the legend then names both), `label`:
  - engineer: `event`, then ` [guard]` if any, then ` / action` if any, then the group (below) with `after` only (`by` is not shown to engineers);
  - business, external: `event`, then the group with `by` and `after`; guard and action are not in the IR;
  - from a choice state without event: the label starts at `[guard]` (engineer) or is the guard text (others), then the group as above;
  - **one bracket group**, appended only when it has a part: ` (` + the parts joined by `, ` + `)`, parts in this order: `by` (business, external only), then `after <after>`. Examples: `no retry (system, after 30 min)`, `payment captured (system)`, `no retry (after 30 min)` (engineer); never two bracket groups;
  - `after` present: also `draw.style: "dashed"`.
- Graph `draw: { title, takeaway? }`; `provenance: { analyzer: "lifecycle", version: "1" }`; no edge ids; no `meta` keys.
- Spec text reaches only labels and draw text, through the existing cleaning and escaping. Ids are never built from labels, events or any other free text.
- The saved IR passes `validate_diagram` with kind `graph` and `render_graph` on it gives the same SVG bytes.
- **Start dot.** A `circle` node whose label is empty after cleaning is painted as a solid dot (`colour.ink` fill, the minimum circle size). This is the only painter change; every existing golden stays byte-identical (if one would move, plan fallback F1 applies and this bullet changes to a circle labelled `start`).

## 3. Result fields

`render_diagram` with `kind: "lifecycle"` returns `{ kind, files, stats, checks, warnings?, preview? }`:

- `files`: svg, png, source as today; file stem `lifecycle` (or `<name>-lifecycle`), then the content hash.
- `stats: { states, finals, choices, transitions, width, height, truncatedLabels, pngWidth?, pngHeight?, durationMs }`. Counts are **spec counts**: `@start` and its edge are not counted.
- `checks: { counts: { error, warn, info }, items: Item[], total }`; `Item = { code, severity, path, related?: string[], hint }`.
- The picture is drawn even when `counts.error > 0`; then `warnings` holds `"<n> check error(s): see checks"`.

`validate_diagram` with `kind: "lifecycle"`: schema problems throw `INVALID_INPUT` as today; otherwise `{ valid: counts.error === 0, kind: "lifecycle", stats: { states, finals, choices, transitions }, checks }`.

Engine rules (both tools):

- `counts` and `total` count every finding before any cut. `items` holds the first 10 findings in sort order for `render_diagram`, the first 100 for `validate_diagram`.
- Sort key: severity (`error`, `warn`, `info`), then `code` (code-unit order), then `path` with every `[n]` index compared as a number (`transitions[9]` before `transitions[10]`).
- Every string in an item is either a fixed code, a fixed severity word, a fixed hint from the table below, or a path built from field names and numeric indexes. No id, label, event, guard or any other spec value ever appears in `checks`, `warnings` or `stats`.
- Checks share the call's time budget (a slice of at most 250 ms). If the slice runs out, the remaining rules are skipped and one `info` item `checks-incomplete` at path `(root)` is added (hint `Checks stopped at the time limit; the picture is complete.`).

## 4. Live check codes

Two codes from C6 are schema-enforced (section 1) and never fire as items: `lifecycle-initial-per-region`, `lifecycle-transition-event`. The live codes:

| code                       | severity | path                      | audiences          | rule                                                                                                                                                                      | hint (exact)                                                                                        |
| -------------------------- | -------- | ------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `lifecycle-reachable`      | error    | `states[i]`               | all                | one item per state not reachable from `initial` along transitions                                                                                                         | `No transition leads to this state from the initial one.`                                           |
| `lifecycle-no-dead-end`    | error    | `states[i]`               | all                | one item per `normal` or `choice` state with no outgoing transition (final states may have outgoing ones)                                                                 | `A non-final state needs an outgoing transition, or mark it final.`                                 |
| `lifecycle-deterministic`  | error    | `transitions[j]`          | all                | `j` has the same `from` and the same `event` (exact string, or both absent) as an earlier `i`, and neither has a guard; `related: ["transitions[i]"]`, `i` the first such | `Two transitions from this state have the same event and no guard.`                                 |
| `lifecycle-guard-overlap`  | warn     | `transitions[j]`          | all                | same `from` and `event` as an earlier `i`, and the guards are equal strings or exactly one is absent; `related` as above                                                  | `Two transitions from this state have the same event and may both apply; make the guards distinct.` |
| `lifecycle-final-marked`   | warn     | `states`                  | all                | no state has `type: "final"` and `noFinalReason` is absent (one item)                                                                                                     | `Mark at least one final state, or give noFinalReason.`                                             |
| `lifecycle-trigger-stated` | warn     | `transitions[i].by`       | business, external | one item per transition without `by` (not run for engineer)                                                                                                               | `Say who or what triggers the transition.`                                                          |
| `lifecycle-density`        | warn     | `states` or `transitions` | all                | counted states (`normal` + `final`, not `choice`) above the audience's node cap, or transitions above its edge cap; one item per exceeded measure; nothing dropped        | `More than this audience reads well; split the diagram or choose the engineer audience.`            |
| `lifecycle-state-names`    | info     | `states[i].label`         | all                | the label's first word (leading run of ASCII letters, lowercased, whole word) is in the verb list below                                                                   | `Name states as nouns or adjectives ("Paid"), not commands.`                                        |

Density caps (states / transitions): business 12 / 16, engineer 20 / 30, external 10 / 14. At the cap: no item.

Verb list (fixed): `add approve archive assign cancel check confirm create delete deliver do finish get handle make pay process reject remove retry review run send ship start submit update validate verify`.

## 5. Fixtures

**BASE** (every audience: zero findings, `counts {0,0,0}`, `valid: true`):

```json
{
  "title": "Order statuses",
  "subject": "order",
  "initial": "pending",
  "states": [
    { "id": "pending", "label": "Pending" },
    { "id": "paid", "label": "Paid" },
    { "id": "failed", "label": "Payment failed" },
    { "id": "delivered", "label": "Delivered", "type": "final" },
    { "id": "cancelled", "label": "Cancelled", "type": "final" }
  ],
  "transitions": [
    { "from": "pending", "to": "paid", "event": "payment captured", "by": "system" },
    { "from": "pending", "to": "failed", "event": "payment declined", "by": "system" },
    { "from": "failed", "to": "pending", "event": "retry with another card", "by": "shopper" },
    { "from": "failed", "to": "cancelled", "event": "no retry", "after": "30 min", "by": "system" },
    { "from": "paid", "to": "delivered", "event": "driver confirms", "by": "driver" }
  ]
}
```

**CHAIN(n)**: states `p1..pn`, labels `Phase 1..Phase n`, `pn` final, initial `p1`; transitions `p_i -> p_(i+1)`, event `next i`, by `system` (n states, n - 1 transitions). **FAN(k)**: states `p1, p2, p3` (`p3` final), transitions `p1->p2 "next 1"`, `p2->p3 "next 2"`, plus `k` transitions `p1->p2` with events `alt 1..alt k`, all by `system` (2 + k transitions).

| case                         | positive fixture (rule holds: no item of this code)                                                                                                                                                                                                                | negative fixture (expected result)                                                                                                                                                                                                                          |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| cycle                        | BASE (cycle `pending <-> failed`): returns, zero items, same bytes twice                                                                                                                                                                                           | BASE + states `x` "Loop A", `y` "Loop B" + transitions `x->y "tick"`, `y->x "tock"` (by set): exactly 2 items, `lifecycle-reachable` at `states[5]` and `states[6]`; no dead-end item; the call returns well within the time budget                         |
| `lifecycle-reachable`        | BASE                                                                                                                                                                                                                                                               | BASE + state `archived` "Archived" final, no incoming: one error at `states[5]`, `counts.error 1`, `valid: false`, picture still written with 6 state nodes                                                                                                 |
| `lifecycle-no-dead-end`      | BASE + `cancelled -> refunded "refund done"` (by system) + state `refunded` "Refunded" final: zero items (final with outgoing is fine)                                                                                                                             | BASE + state `held` "On hold" (normal) + `paid -> held "hold placed"` (by system): one error at `states[5]`                                                                                                                                                 |
| `lifecycle-deterministic`    | BASE + `pending -> cancelled "payment captured" [guard "fraud flagged"]` (by system): no deterministic item (one guard-overlap warn, see next row)                                                                                                                 | BASE + `pending -> cancelled "payment captured"` (by system, no guard): one error at `transitions[5]`, `related: ["transitions[0]"]`                                                                                                                        |
| `lifecycle-guard-overlap`    | BASE with transitions[0] guard `card` + appended `pending -> cancelled "payment captured" [guard "voucher"]`: zero items; also the same event from two different states: zero items                                                                                | both with guard `amount > 0`: one warn at `transitions[5]`, `related ["transitions[0]"]`; one guarded and one unguarded: one warn at the later one                                                                                                          |
| `lifecycle-final-marked`     | `{a "Active", b "Suspended"}`, initial `a`, `a->b "suspend"`, `b->a "resume"` (by set) + `noFinalReason "renews forever"`: zero items                                                                                                                              | same without `noFinalReason`: exactly one warn at `states`                                                                                                                                                                                                  |
| `lifecycle-trigger-stated`   | BASE without `by` on transitions[1], audience `engineer`: zero items                                                                                                                                                                                               | same with audience `business` (and `external`): one warn at `transitions[1].by`                                                                                                                                                                             |
| `lifecycle-density`          | external CHAIN(10); business CHAIN(12); engineer CHAIN(20); external FAN(12) (14 transitions); business FAN(14); engineer FAN(28); external CHAIN(10) plus one choice state between `p1` and `p2` (`p1 -> c "next"`, `c -> p2 [ok]`, `c -> p3 [skip]`): zero items | external CHAIN(11), business CHAIN(13), engineer CHAIN(21): one warn at `states`; external FAN(13), business FAN(15), engineer FAN(29): one warn at `transitions`. Never drops: external CHAIN(11) has `stats.states 11` and 11 state nodes in the saved IR |
| `lifecycle-state-names`      | labels `Created`, `Payment failed`, `Paid`, `Cancelled`, `Über`: no item                                                                                                                                                                                           | BASE with states[1].label `Create order` (or `PAY`, `Cancel-request`): one info at `states[1].label`; `valid` stays true                                                                                                                                    |
| start id collision           | states with ids `start`, `_start`, `initial` (chained, last final): valid; saved IR has unique ids, exactly one `@start` (shape `circle`, label `""`) and the state nodes keep their ids                                                                           | a state id `@start` (or `a:b`, `a.b`, 65 characters): `INVALID_INPUT` at `states[i].id`                                                                                                                                                                     |
| same bytes twice             | BASE rendered twice (and in two server processes, and with object keys reordered in the input): identical file names, SVG bytes and `checks` JSON; validate twice: identical JSON                                                                                  | n/a (no negative; any difference fails)                                                                                                                                                                                                                     |
| over-cap spec                | 60 states and 240 transitions: accepted                                                                                                                                                                                                                            | 61 states whose `states[0].label` is 500 characters: exactly one issue, at `states`, expected `<= 60 states`; 241 transitions likewise at `transitions`; 20,001 values: one issue at `(root)`                                                               |
| render cut at 10             | business CHAIN(12) with every `by` removed: `validate_diagram` returns all 11 items (`transitions[0]..[10].by`, numeric order)                                                                                                                                     | same spec through `render_diagram`: `checks.items` length 10 (`transitions[0]..[9].by`), `total 11`, `counts.warn 11`                                                                                                                                       |
| canary text never in results | n/a                                                                                                                                                                                                                                                                | CANARY spec below through both tools (every audience): `JSON.stringify(checks)`, every `warnings` string and `JSON.stringify(stats)` contain no `zqx` (case-insensitive); every item string is a fixed code, severity, hint or path                         |

**CANARY** (fires reachable, no-dead-end, deterministic, final-marked, trigger-stated, state-names; density via external CHAIN(11) with labels `Zqx phase i`): every id and text field holds `zqx` plus the field name (ids `zqxa`, `zqxb`, `zqxc`; title, takeaway, subject, labels, description, internalName, event, guard, action, after, noFinalReason). States: `zqxa` "Create zqxlabel" (initial), `zqxb` "Zqx waiting" (no outgoing), `zqxc` "Zqx orphan" (only `zqxc->zqxc "zqxtick"`). Transitions `zqxa->zqxb "zqxevent"` twice, no guard, no `by`, plus `zqxa->zqxb "zqxother"` with guard `zqxguard`, action `zqxaction`, after `zqxafter`, by `zqxby` (not a duplicate: different event). Run it with audience `engineer` too (shows internalName, guard and action in the picture; still no canary in results). Audience `business`, no final state, no `noFinalReason` (add it to a second variant: then no `final-marked` item, and still no canary).

## 6. Engine seam (unit tests of the shared core)

`src/checks/engine.ts` exports `runChecks(rules, input, { deadline, now })` and `summarize(findings, limit)`. A rule is `{ code, severity, hint, audiences?, run(input, emit) }`; `emit(path, related?)` only. With a fake `now` that passes the deadline after the first rule: the later rules do not run and `checks-incomplete` is present. A rule that emits more than its cap (states plus transitions count of the input) is stopped and counted. `summarize` on findings given in reverse order returns the same bytes as in forward order.

## 7. Bounds and other guarantees

- Zero network; no new dependency. Same input gives the same bytes (no time, no randomness, code-unit sorting).
- All rule work is linear: adjacency and the `(from, event)` index are built once with `Map`; reachability is one breadth-first pass with a visited set; no `find`, `includes` or spread over spec arrays inside loops.
- Hostile text (C0, bidi, zero-width, U+2028/9, `]]>`, `-->`, `<script>`, 60-character labels) in every text field renders a well-formed SVG and a PNG.
- Tool definitions stay at or under 9,400 tokens (`test/harness/tool-definition-budget.test.ts`); this kind adds about 6.

## 8. Clarifications (2026-12-02, settled after the first test pass; they add to the sections above)

- **C1 `runChecks` shape.** `runChecks(rules, input, { deadline, now })` returns a plain array `Finding[]` in emission order (rules in list order). `input` is any object with `initial`, `states`, `transitions` and optional `audience` (absent means `engineer`); every rule's `run` receives that same object unchanged (the lifecycle kind passes the parsed spec plus its prepared indexes). A rule with `audiences` runs only when `input.audience` (or its default) is listed.
- **C2 Finding and `summarize`.** `Finding = { code, severity, path, related?, hint }`; the engine copies `code`, `severity` and `hint` from the rule (rules never write them); `related` is present only when the rule passed it. `summarize(findings, limit)` returns `{ counts: { error, warn, info }, items, total }`, `items` the first `limit` findings in the section 3 sort order, same shape as findings. Its output depends only on the multiset of findings (input order is irrelevant).
- **C3 Emit cap.** A rule's cap is `input.states.length + input.transitions.length`. Emits beyond it are ignored (the rule still returns normally and the next rule runs) and the engine adds one `info` finding `checks-incomplete` at `(root)`. At most one `checks-incomplete` per call, whether the cause is the deadline, the cap or both; it counts in `counts.info` and `total`. Real lifecycle rules never reach the cap.
- **C4 Hostile text.** Section 1 is the rule: control, bidi, zero-width, U+2028/9 and non-characters in any text field are `INVALID_INPUT` at that field's path. The section 7 render guarantee covers only accepted text: markup characters (`<`, `>`, `&`, quotes, `]]>`, `-->`, `<script>`), astral characters and labels at their maximum length give a well-formed SVG and a PNG.
- **C5 Choice labels, business and external.** A transition from a choice state without event: label = guard text, then the single bracket group of section 2 (`balance ok (system, after 1 day)`). With an event, the normal rule applies (`event` then the group; guard hidden).
- **C6 Both determinism codes on one transition.** Yes: transition `j` can get one `lifecycle-deterministic` item and one `lifecycle-guard-overlap` item. At most one item per code per transition; each item's `related` is the first earlier transition (lowest index) that meets that code's own condition with `j`.
- **C7 Density choice fixture.** External CHAIN(10) keeps all its transitions, including `p1 -> p2 "next 1"`, and adds the choice state `c` (label `Route`) with `p1 -> c "next"` (by `system`), `c -> p2 [ok]`, `c -> p3 [skip]` (both by `system`, else `lifecycle-trigger-stated` fires for external): 10 counted states and 12 transitions, zero items.
- **C8 Timeout edges and merged label group (2026-12-02, after the golden check; replaces the earlier two-group labels).** A transition with `after` lowers to edge `kind: "timeout"` (dashed); every other transition and the `@start` edge keep `kind: "transition"`. Labels carry at most one bracket group as defined in section 2. Expected strings: BASE transitions[3] is `no retry (system, after 30 min)` for business and external, `no retry (after 30 min)` for engineer; CANARY `zqxother` is `zqxother (zqxby, after zqxafter)` for business and external, `zqxother [zqxguard] / zqxaction (after zqxafter)` for engineer.

## 9. Side panels (2026-12-12)

The spec takes an optional last key `panels` (the side panels of `side-panels.md`, six kinds); non-empty panels are copied as given to `draw.panels` of the lowered IR and drawn beside the framed picture; absent or `[]` changes nothing. Contract: `panels-for-lifecycle-and-graph.md` section 3 (LC1-LC5).

The spec also takes `layout.finalShape` (`box`), `layout.toneArrows`, state `jumpsInto` and top-level `densityReason`, all opt-in; absent, nothing changes. Contract: `lifecycle-weight-and-colour.md` (W1-W19).
