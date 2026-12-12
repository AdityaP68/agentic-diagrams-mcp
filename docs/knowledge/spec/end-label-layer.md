# End labels on top, clear of boxes (`end-label-layer`)

End labels (`edge.draw.endLabels`: author texts, the `1` / `0..1` / `0..*` numbers of `graph.draw.dress`, types
association multiplicities) are painted inside each edge group today, so every node box painted later covers them
(`schema.ledger.dressed.svg`: 7 of 28 labels sit under a box). This change paints them in one layer after the nodes and
picks, for each label, the first spot near its end that is clear of boxes and of other labels. Layout never moves.
Builds on `member-rows.md` section 3 (anchor, halo, colours, cleaning) and `shapes-and-ends.md` (shape mode, both
engines share the painter). Plan: `docs/plans/end-label-layer.md`.

## 1. Paint order

- P1 Body order of the shared painter becomes: groups, edges (lines, mid-edge labels, step marks), nodes, then the
  end-label layer `<g class="end-label-layer">` holding every `<g class="end-label" data-end="head|tail">`.
- P2 Inside the layer: edges in the order their groups are painted, and per edge `head` then `tail` (today's order).
  The `end-label` groups keep today's element and attributes (`<text>` with `x`, `y`, `dy="0.35em"`, `text-anchor`,
  edge font size, `font-family` only in mono styles, fill, halo stroke `colour.page` width 3, `paint-order="stroke"`),
  plus `data-crowded` (rule N5) when set. No end-label group stays inside an edge group.
- P3 A picture with no drawn end label writes no layer element: its bytes are unchanged (every golden without end
  labels, every pinned hash, every file name).
- P4 Applies wherever end labels are drawn, which is shape mode only (`member-rows.md` section 1): ELK, and Graphviz
  laid out and read back into the same painter. The non-shape Graphviz writer (`dot.ts`) never draws end labels and is
  not touched. Framed pictures (title, notes, side panels) carry the layer inside the frame body unchanged.

## 2. Geometry the rules use (painter coordinates, the body group's own frame)

- G1 Label box: `w` = `measureText(text, edgeFontSize, mono)` (`src/render/font.ts`, the cleaned and cut text as
  drawn; `mono` when the style's node family is mono, which is when the `<text>` has a `font-family`), `h` = the edge
  font size; the box is `[x - w/2, x + w/2] x [y - h/2, y + h/2]` around the anchor `(x, y)` written on the `<text>`.
- G2 Clear: the label box, grown by 2 px on every side, does not intersect the obstacle box (a gap of at least 2 px;
  touching at the grown edge counts as clear).
- G3 Box obstacles: every laid node box (`x, y, w, h`, the outline of box shapes and of nodes with rows), every badge
  rect (`draw_badge`), every tone mark (the square around its circle), and the page: any part of the grown label box
  outside the painter's viewport (`0..width`, `0..height` of the painter's own `<svg>`, before framing) counts as box
  overlap with that area.
- G4 Label obstacles: every mid-edge label box (the halo rect in an edge group), every step mark (the square around
  its circle), and every end label already placed (earlier in the P2 order).
- G5 Group boxes, group titles, edge lines and arrow or crow ends are not obstacles (the halo keeps text readable over
  a line; group titles: owner default O3).

## 3. Nudge rule

- N1 Candidates, in fixed order. Let `L` be the route length (polyline, or the flattened Bezier for Graphviz routes,
  after the shape-mode end clipping, as today) and `base` the distance of `member-rows.md` section 3 (18 px; a third of
  `L` when `L` < 40). Distances `d = base + 6k` for `k = 0, 1, ..., 6`, keeping only `d <= 0.45 L` (the `k = 0`
  distance is always kept). At each `d`, first the left side then the right side of the direction of travel from
  source to target (as the viewer sees it), 10 px from the route, measured from the end the label belongs to. At most
  14 candidates; the first one is today's spot. A candidate with `k > 0` closer than 7.5 px to the route (a bend
  within reach) is skipped.
- N2 Choice: the first candidate that is clear (G2) of every box obstacle and every label obstacle. If none is: the
  candidate with the smallest total box-overlap area (grown box against G3 obstacles, page part included), ties by the
  smallest total label-overlap area (G4), ties by candidate order. Labels are never dropped, shrunk or cut further.
- N3 Bounds this gives: a label moves at most 36 px further along its route than today's spot and never past 45% of
  the route, so `head` always stays nearer the target end and `tail` nearer the source end. A label already clear at
  today's spot does not move (byte-equal `x`, `y`).
- N4 Each placed label is an obstacle for the later ones (G4); placement uses only the inputs above, so it is the same
  in light and dark (same `x`, `y`; only colours differ) and on every run.
- N5 Reported in the SVG, not in the tool result (owner default O2): `data-crowded="box"` when the chosen spot still
  has box overlap, `data-crowded="label"` when it is clear of boxes but has label overlap, no attribute when clear.
  `data-crowded="unchecked"` for labels placed under the work cap (B2). No `truncated` or result field changes.

## 4. Bounds and determinism

- B1 Obstacles are found through a uniform grid index (64 px cells) built once per picture; no scan of all
  obstacles per candidate.
- B2 Work cap per picture, counted in P2 order: at most 10,000 labels are placed by search and at most 5,000,000
  units of work are made (one per obstacle test, per obstacle added to the grid and per grid cell entry; obstacles
  spanning more than 64 cells are kept in a list tested by every query). The count never passes the cap: the search
  that meets it is stopped and, like every later label, takes candidate 1 with `data-crowded="unchecked"`. Both counts
  depend on the input only.
- B3 Same input, same bytes (SVG and PNG), both engines, light and dark, every style. Numbers go through `n()` as
  today; no locale, time or randomness; no new dependency.

## 5. Tests (black box: `render_graph`, or `renderIn` / `drawStyled` from `test/helpers/`, reading the SVG text)

Folder `test/end-label-layer/`. Helper (in `test/helpers/end-label-layer.ts`): label boxes by G1 from each
`end-label` `<text>` (x, y, font-size, `font-family` present means mono, text unescaped), node boxes as the bbox of the
first `rect`/`path`/`circle` of each `<g class="node">` (via `elements` and `flattenPath` of `test/helpers/shapes.ts`),
badge and tone boxes, mid-label rects (rects that are direct children of `<g class="edge">`), the painter viewport (the
`frame-body` `<svg>` when framed, else the root) and the body `translate`. Fixtures are small IRs with `shape: "box"`
or compartments, crow ends, `endLabels` on both ends:
`hub` (one table with 6 rows, 8 tables with 3 rows, each with an fk to the hub), `both` (a, b, c with a->b, b->a, a->c,
c->b), `self` (a->a and a->b), `parallel` (5 parallel edges a->b), `sheet` (`test/fixtures/member-rows/sheet.json`).
Gap checks allow 0.1 px for rounding (`gap >= 1.9`).

| #   | Test                                                                                                                                                                                                                                                                                                                    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | P1/P2: in `hub`, `both`, `sheet` (ELK and Graphviz, TB and LR) the SVG index of every `class="end-label"` is greater than the index of the last `class="node"`; all end labels sit in one `end-label-layer` group; no `<g class="edge">` slice contains `end-label`; order head-then-tail per edge in edge paint order. |
| T2  | P3: a graph with ends but no `endLabels`, and one with `endLabels: {}`, writes no `end-label-layer` element (byte-unchanged pictures are covered by T12 and the existing hash pins).                                                                                                                                    |
| T3  | N2 boxes: in `hub`, `both`, `self`, `parallel`, `sheet`, both engines, TB and LR, every end label has gap >= 1.9 to every node box, badge and tone box, and lies inside the viewport; none has `data-crowded="box"`.                                                                                                    |
| T4  | N2 labels: in `hub` (ELK TB and LR, Graphviz TB) and `both`, no two end labels and no end label and mid label are closer than 1.9 unless one carries `data-crowded="label"`; in every fixture each label with `data-crowded="label"` truly overlaps (gap < 2) some label obstacle, and each label without it is clear.  |
| T5  | N1/N3: for every end label, with the route of its edge (`routeOf`, `pathLength`): its distance along the route from its own end (projection) is between `base - 1` and `base + 36 + 1` and at most `0.45 L + 1`; head nearer the target end, tail nearer the source; distance to the route 10 +- 2.5.                   |
| T6  | N3 no needless moves: the `linked` two-node graph of `test/member-rows/painter.test.ts` keeps today's spot (left side, about hypot(18, 10) from the end); the existing painter tests stay green unedited.                                                                                                               |
| T7  | N2 uses the right side: in `hub` (Graphviz TB, where the scratch model puts today's left spots under boxes) at least one end label is on the right side of its route and none is under a box. If the layout gives no such label, the writer reports it instead of weakening T3.                                         |
| T8  | Badges: `hub` with `draw.badge: "12"` on every node: T3 holds including badge boxes.                                                                                                                                                                                                                                    |
| T9  | Hostile: end labels with C0, DEL, bidi, zero-width, U+2028/9, `]]>`, `-->`, `<script>`, `&`, and 24 x `W` (wide) on `hub`, both engines: well-formed SVG (XML parse), PNG signature, text escaped, label count unchanged, every label still drawn (wide ones may carry `data-crowded`).                                 |
| T10 | Bounds: 300 parallel edges a->b with both labels (ELK): renders within the test timeout; same bytes twice; every label present; labels after the work cap would carry `unchecked` (not reached here: assert none).                                                                                                      |
| T11 | B3: `hub` and `sheet` twice per engine: identical SVG and PNG bytes; light vs dark: identical end-label `x`, `y` and `data-crowded`; ELK classic vs line: each picture passes T3 (font sizes differ).                                                                                                                   |
| T12 | Golden guard: `git diff --name-status ca05a6c -- test/golden fixtures` (tracked and untracked under `test/golden`, `fixtures/**/expected`) lists exactly the 6 files of section 6, each `M`. Skips when the commit is absent.                                                                                           |
| T13 | Surface: `npm run tools:cost` stays 9,003 and tool definitions are byte-identical (the existing tool-surface tests); always-loaded docs keep their byte sizes (the existing guard in `test/guide-and-validate-text/nothing-moves.test.ts`).                                                                             |
| T14 | Dressed ER: `schema.ledger.dressed.svg` golden (re-recorded) passes T3; its 28 labels are all present and in the layer.                                                                                                                                                                                                 |

## 6. Goldens

Expected to move (found by `grep -l 'class="end-label"'` over `test/golden` and `fixtures`; nothing else contains an
end label), through `npm run snapshots:update -- --reason "end-label-layer: end labels painted after nodes, nudged clear of boxes"`:

- `test/golden/member-rows-sheet.elk.classic-light.svg`
- `test/golden/member-rows-sheet.elk.classic-dark.svg`
- `test/golden/member-rows-sheet.elk.line-light.svg`
- `test/golden/member-rows-sheet.elk.line-dark.svg`
- `test/golden/member-rows-sheet.graphviz.classic-light.svg`
- `test/golden/schema.ledger.dressed.svg`

All six move by order (P1). Positions, measured on the current goldens with a scratch model of N1-N2: in the four ELK
sheets one label moves (head and tail of a short edge 1 px apart); in the Graphviz sheet one label flips side; in the
ledger 7 labels leave a box (all by flipping to the right side) and about 7 more carry `data-crowded="label"` against
mid-edge labels (`rule_id -> id`), which member-rows section 3 accepted before. No other golden, IR golden, pin table or
expected fixture may move. `test/guide-and-validate-text/nothing-moves.test.ts` (base `authored-retest-3`) gets a
written-out allow list of exactly these six names, marked as moved later by this item; the other golden guards
(`member-rows`, `styles`, `routing-and-labels`) already list them as added or moved.

## 7. Constraints

- Tool definitions byte-identical; `npm run tools:cost` 9,003. No tool result field added.
- Always-loaded docs do not grow (`CLAUDE.md`, `docs/rules.md`, `ir-schema.md`, `pitfalls.md`; STATE edits
  byte-neutral). `member-rows.md` section 3 gets one line pointing here (it is read on demand).
- No new dependency; no IR or JSON Schema change; render file names unchanged (no input changes).
- `src/render/paint/paint.ts` is the only source file expected to change (helpers may go in a new
  `src/render/paint/end-labels.ts`).
