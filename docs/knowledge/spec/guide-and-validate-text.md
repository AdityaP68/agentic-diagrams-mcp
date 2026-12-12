# guide-and-validate-text: contract

Plan: `docs/plans/guide-and-validate-text.md`. Black-box contract for the test-writer: tools `validate_diagram`,
`render_diagram`, `diagram_catalog` through the MCP server; guide files read from `docs/knowledge/syntax/`. No tool
definition changes; no picture changes.

## Hosts (inputs used below)

- CHAIN(c, a): process `{ title: "Chain", lanes: [{ id: "a", label: "Team" }], nodes, flows }` with nodes `s`
  (start, "Start"), `t1..tc` (task, "Do step i"), `e` (end, "Done"), all in lane `a`; flows chain them in that order
  (flow k joins node k to node k+1); with `a` given, `layout: { maxAspect: a }`.
- SEQ: the first fenced json example of `sequence.md`. MATRIX: the first fenced json example of
  `comparison-matrix.md` (it has `pairs.title` "One person may hold both?"). Rendered, all three hosts have
  `stats.truncatedLabels` 0 (the lead checked MATRIX; the tests assert it for CHAIN(10) and SEQ first, and T16 compares against the host's own count if it is not 0).
- `W(n)` = the letter `W` repeated n times.

## Rules

1. **Process guide, column order.** `docs/knowledge/syntax/process.md` contains G1 as its own bullet directly after
   the `- Flow:` bullet, and G2 inside its `## Layout` paragraph (both exactly, see Exact texts).
2. **Process link pairs in validate.** `validate_diagram` kind `process`:
   - 2.1 Without `layout`: `stats` keys stay exactly `boundaryEvents, columns, flows, lanes, nodes`.
   - 2.2 With `layout`: `stats` keys are exactly those plus `bands`, `links`, `linkFlows`. `links` is an integer
     0..30; `linkFlows` is an array of `links` distinct integers, each a valid index into `flows`; link n is
     `linkFlows[n - 1]`. No `crossings` key.
   - 2.3 `bands` 1: `links` 0, `linkFlows` `[]`.
   - 2.4 `stats.links` and `stats.bands` equal the `render_diagram` `stats.links` and `stats.bands` of the same spec.
   - 2.5 `checks` are identical with and without `layout` (png-scale rule kept).
3. **`text-cut` finding.** `validate_diagram` for kinds `process`, `sequence`, `comparison-matrix` adds one warn
   finding per text the renderer would cut with an ellipsis, in these places only:
   - side-panel texts (all three kinds), paths: `panels[i].title`; notes `panels[i].items[j]`; keyvalue
     `panels[i].items[j].key` and `panels[i].items[j].value`; table `panels[i].columns[j]` and `panels[i].rows[r][c]`;
     checklist `panels[i].items[j].text`; legend `panels[i].items[j].label`;
   - the matrix `pairs.title`, path `pairs.title`.
     Item shape as every check item: `{ code: "text-cut", severity: "warn", path, hint }`, no `related`, hint exactly
     G6.
   - 3.1 Order: the engine's usual summary order over all findings together (severity, then code, then path with
     numeric indexes), as every other check item; see C5.
   - 3.2 `text-cut` is a warn: it never changes `valid`; it counts in `checks.counts.warn` and `checks.total`;
     `checks.items` keeps its 100-item cap over all findings together.
   - 3.3 Oracle: for a host whose own texts are not cut, the number of `text-cut` items equals the `render_diagram`
     `stats.truncatedLabels` of the same spec.
   - 3.4 `render_diagram` `checks` never contain `text-cut` (render results are unchanged by this item).
   - 3.5 No finding for page `title` or `takeaway` (they need the drawn width; render's `truncatedLabels` counts them),
     none for kinds other than these three, none when nothing is cut.
   - 3.6 Untrusted text: a cut text of markup characters and CJK yields the same item shape; no character of any spec
     text appears in the result's `checks`. (Control, bidi, zero-width and emoji characters are refused by the panel
     schema today with `valid: false` and issues; that behaviour is unchanged.)
4. **Panel guide sentence.** `process.md`, `sequence.md` and `comparison-matrix.md` each contain G3 as a bullet in
   their panels section; `comparison-matrix.md` also contains G4 (both exactly).
5. **ER route to the dress format.** `docs/knowledge/syntax/analyzers.md` contains G5 exactly once, as a paragraph.
   - 5.1 `diagram_catalog { type: "er-diagram" }` returns `guide: "analyzers"` (unchanged), its `markdown` contains
     `"dress"` and `component-diagram`, and it has no `example` key (no json fence added).
   - 5.2 `diagram_catalog { type: "component-diagram" }` `markdown` still contains `Dressing a saved analyzer IR`.
6. **Nothing else moves.** `npm run tools:cost` total stays 9,003; no file under `test/golden/` or
   `fixtures/**/expected/**` changes; `CLAUDE.md`, `docs/rules.md`, `docs/knowledge/ir-schema.md`,
   `docs/knowledge/pitfalls.md` byte sizes unchanged.

## Exact texts

Each block is one line of the target file (Markdown source, byte for byte).

G1 (process.md, bullet after `- Flow:`):

```text
- Column order comes from `sequence` flows only: a node sits one column right of the furthest node with a sequence flow into it. `message` and `rework` flows never move a node, so a node reached only by a message goes to the first free column of its lane. To put a step after another, connect them with a `sequence` flow; there is no other ordering key.
```

G2 (process.md, appended to the `## Layout` paragraph after its last sentence, one space before it):

```text
`validate_diagram` reports `bands`, `links` and `linkFlows` (the flow index of each pair of link circles, link 1 first) without drawing; the crossing count comes only from `render_diagram`, because it needs the drawn routes.
```

G3 (process.md, sequence.md, comparison-matrix.md, a bullet in the panels section after the `- Colours:` bullet):

```text
- A key-value `key` gets one line of at most 160 px (13 px text; 12 px less on a colour chip) and a panel `title` one line of the panel width (at most 420 px with padding); `validate_diagram` reports every panel text that will be cut as a `text-cut` warning at its path, such as `panels[1].items[0].key`.
```

G4 (comparison-matrix.md, appended to the bullet that starts ``- `pairs`:``, one space before it):

```text
`validate_diagram` also reports a cut `pairs.title` (3 lines at the pairs panel width) as `text-cut`; the page `title` and `takeaway` depend on the drawn width and are counted only in the render's `stats.truncatedLabels`.
```

G5 (analyzers.md, a paragraph before the `Reading results:` paragraph):

```text
Dressing a saved IR: to add a title, notes, member rows, key marks, crow's-foot ends, domain colours or `1` / `0..*` numbers to a saved `analyze_schema` (`er-diagram`), `analyze_infra` or `analyze_types` IR, put `"draw": { "dress": {} }` in it and draw it with `render_graph`. The format is the paragraph "Dressing a saved analyzer IR" of the Graph IR guide: call `diagram_catalog` with `type: "component-diagram"`.
```

G6 (the `text-cut` hint):

```text
This text is wider than the space the renderer gives it and will be cut with an ellipsis; shorten it.
```

## Test table (inputs and expected outputs)

| T   | Input (validate unless said)                                                                                                                        | Expected                                                                                                   |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| T1  | CHAIN(10)                                                                                                                                           | `stats` keys of 2.1, `columns` 12                                                                          |
| T2  | CHAIN(10, 4)                                                                                                                                        | `bands` 2, `links` 1, `linkFlows` `[5]`                                                                    |
| T3  | CHAIN(10, 2)                                                                                                                                        | `bands` 4, `links` 3, `linkFlows` `[2, 5, 8]`                                                              |
| T4  | CHAIN(3, 6)                                                                                                                                         | `bands` 1, `links` 0, `linkFlows` `[]`                                                                     |
| T5  | T2 and T3 through `render_diagram`                                                                                                                  | `stats.bands`, `stats.links` equal T2/T3                                                                   |
| T6  | CHAIN(10) + `panels: [{ kind: "keyvalue", title: "Deadlines", items: [{ key: "Owner", value: "Disputes team" }] }]`                                 | no `text-cut`; `checks` equal those of CHAIN(10)                                                           |
| T7  | CHAIN(10) + keyvalue item `{ key: W(40), value: "x" }`                                                                                              | one item, path `panels[0].items[0].key`                                                                    |
| T8  | CHAIN(10) + keyvalue item `{ key: "Owner", value: W(120) }`                                                                                         | one item at `panels[0].items[0].value`                                                                     |
| T9  | CHAIN(10) + keyvalue item `{ key: W(12), value: "x", color: "red" }`                                                                                | one item at `panels[0].items[0].key`                                                                       |
| T10 | CHAIN(10) + `{ kind: "notes", title: W(60), items: ["ok", W(200)] }`                                                                                | items at `panels[0].items[1]`, `panels[0].title`, in that order (C5)                                       |
| T11 | CHAIN(10) + `{ kind: "table", columns: ["A", W(40)], rows: [["x", "y"], [W(80), "z"]] }`                                                            | `panels[0].columns[1]`, `panels[0].rows[1][0]`, in that order                                              |
| T12 | CHAIN(10) + `{ kind: "checklist", items: [{ text: W(120) }] }` and `{ kind: "legend", items: [{ label: W(60), color: "blue" }] }` as panels 0 and 1 | `panels[0].items[0].text`, `panels[1].items[0].label`                                                      |
| T13 | MATRIX with `pairs.title` W(60)                                                                                                                     | one item at `pairs.title`                                                                                  |
| T14 | MATRIX unchanged                                                                                                                                    | no `text-cut`                                                                                              |
| T15 | SEQ + panel of T7                                                                                                                                   | one item at `panels[0].items[0].key`                                                                       |
| T16 | each of T7-T15 through `render_diagram`                                                                                                             | `stats.truncatedLabels` = number of `text-cut` items of the validate run; no `text-cut` in render `checks` |
| T17 | MATRIX + `takeaway` W(200), `title` W(120)                                                                                                          | no `text-cut` (rule 3.5)                                                                                   |
| T18 | CHAIN(10) + 5 keyvalue panels of 16 items each `{ key: W(40), value: W(120) }` (80 items, the panel cap)                                            | `checks.total` = own findings + 160, `checks.counts.warn` includes the 160, `items` length 100             |
| T19 | T7 with key = U+4E2D repeated 36 times + `<&">` (40 code points)                                                                                    | same item shape as T7; neither U+4E2D nor `<` nor `&` in `JSON.stringify(checks)`                          |
| T20 | `valid` for T7-T18                                                                                                                                  | `true` (warns only)                                                                                        |
| T21 | guide files                                                                                                                                         | G1-G5 present exactly once in each named file                                                              |
| T22 | `diagram_catalog`                                                                                                                                   | rule 5.1 and 5.2                                                                                           |

T18 note: 80 items x 2 texts = 160 `text-cut` findings (checked by the lead with the panel painter: 160 cuts); text bytes 12,800, under the 16,384 cap.

## Clarifications

- C1 The cut decision is the renderer's own (same wrap, font, widths), not a character count; tests use `W(n)` strings
  far over the limits and short words far under, never strings near a limit.
- C2 The chain columns: CHAIN(c) has `c + 2` columns; band size and link indexes in T2-T4 were read from the current
  lowering by the lead (`lowerProcess`).
- C3 A panel title of 60 characters is accepted by the schema (1..60), so T10 is valid input.
- C4 Existing contracts amended by rule 2: `png-scale.md` rule 3 and C11 (validate gained `bands` only); the
  `test/png-scale/wrap-bands.test.ts` keys assertion moves to rule 2.2. By rule 3: `process.md` spec line 80 (process
  codes only) and `side-panels.md` T3 ("no new findings") hold for panels whose texts fit.
- C5 **Order (supersedes the first draft of 3.1).** `text-cut` findings join the kind's findings in one
  `summarize`, so items follow the engine sort (severity error, warn, info; code in code-unit order; path by
  `comparePaths`, indexes numeric, other segments code-unit). The summary depends only on the multiset of findings,
  as all existing helpers check. Consequences: an own `info` (`checks-incomplete`) stays after the cuts; own warns with
  codes below `text-cut` (all `process-*`, `matrix-*`, `sequence-*`) come before them; within a panel `items` sorts
  before `title`, `columns` before `rows`, `key` before `value`; `pairs.title` before `panels[...]`.
- C6 **T18 cap.** `items` = the first 100 of that order over all findings; `counts` and `total` count all.
- C7 **T7 panel.** Any keyvalue panel whose only cut is `items[0].key` satisfies T7 (T6's panel with its item replaced
  is fine: "Deadlines" is not cut).
- C8 **G3 place.** The next bullet after the `- Colours:` bullet of the `## Panels` section (in `sequence.md` the
  second `- Colours:` bullet, the one under `## Panels`).
- C9 **G5 place.** Its own paragraph (blank line before and after), directly before the paragraph starting
  `Reading results:`.
- C10 **G2 place.** `## Layout` stays one paragraph; G2 is appended to it after one space.
- C11 **Other kinds.** Rule 3.5 may be tested with the catalog examples of lifecycle, canvas, swot, timeline and gantt
  carrying long texts, provided each spec is still valid; assert no `text-cut` anywhere in the validate result.
- C12 **Catalog markdown** is the whole guide file (`readNote`, 64 KB cap; these guides are far under), so
  `diagram_catalog` for process, sequence and comparison-matrix carries G1-G4 as placed.
- C13 **T19** may assert that U+4E2D, `<` and `&` are absent from the whole validate result (it holds only `valid`,
  `kind`, `stats` and `checks`).
- C14 **Existing tests checked by the lead (2026-12-12):** `largest()` of matrix-styling: its 60-character
  `pairs w w ...` title is not cut (matrix `truncatedLabels` 745 with it and with a 1-character title), so
  `NO_FINDINGS` holds. `styled()` pairs title, plain and with the `zqx` canary, is not cut, so
  `test/matrix-styling/render.test.ts:261` (render checks equal validate checks) needs no exception. The side-panels
  `modelExample()` panels have 0 cuts, so `test/side-panels/tool.test.ts` T3 holds.
