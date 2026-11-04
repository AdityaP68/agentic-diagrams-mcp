# Plan: `layer-stack` diagram kind

Goal: draw stacked-layer architecture overviews (full-width rows, even gaps, centered arrows, optional side panel, a loop-back arrow) the way a person lays them out by hand, from a small spec, with no layout engine. `render_graph` cannot do this: ELK/Graphviz decide placement, so alignment and spacing are theirs. Catalog row: `layer-stack`, category `architecture`, engine `C` (custom SVG kit), tool `render_diagram`.

## Spec (strict, zod; `render_diagram` `kind: "layer-stack"`)

```json
{
  "title": "optional",
  "rows": [
    { "title": "Claude Code", "text": "first client" },
    [
      { "title": "Code intelligence", "text": "LSP, SCIP", "span": 2 },
      { "title": "Experience", "tone": "optional" }
    ]
  ],
  "side": {
    "title": "Measurement",
    "text": "across every layer",
    "items": ["A: tests", "B: benchmark"],
    "position": "right"
  },
  "loopBack": { "from": "retrieval", "to": "client", "label": "labelled results" }
}
```

- `rows` 1..40; a row is one box or an array of 1..6 boxes. Box: `id?` (1..64, unique), `title` (1..120), `text?` (1..240), `tone?` (`normal` default, `accent` = highlighted border, `optional` = dashed and not linked downward, `muted`), `span?` (1..12, width weight, default 1).
- Arrows are automatic between consecutive rows (`arrows: false` turns them off): one source and one target = one straight arrow; one to many = fan out from a shared bus; many to one = merge into a bus; equal counts = pairwise straight; otherwise via a bus. `optional` boxes get no arrow down. Arrow gap is one fixed band so every gap is the same.
- `side` (optional): panel as tall as the stack, on `right` (default) or `left`; `items` 0..16 lines. `loopBack` (optional): from one box id to another, drawn in a gutter on the right of the rows (left of the panel); label optional.
- `width` 480..1600 (stack width, default 720; the panel and gutter add to it).

## Layout rules (versatility is the requirement, not one picture)

- Grid of 4 px: row gap 40 (arrow band), box gap 16, box padding 14, panel gap 24.
- Box widths split the row width by `span` weights; every box in a row has the row's tallest height (alignment); text wraps to the box width, so a long label makes the row taller, never overflows; title up to 3 lines, text up to 4, cut with an ellipsis and a tooltip with the full text (existing `wrap`).
- Rows with different counts stay centered on the same axis; a one-box row spans the full width.
- 1 row, 40 rows, one box with 240 characters, six narrow boxes, left or right panel, no panel, loop-back between adjacent rows or across the whole stack: all must satisfy the invariants.
- Deterministic: same spec, same bytes. No locale, time or randomness.

## Invariants the tests check

1. Valid specs draw; unknown keys, duplicate ids, `loopBack` ids that do not exist, control characters, too many rows/boxes are rejected with path/expected/got (as the other kinds).
2. Every text stays inside its box (`texts[].within`), no two boxes in a group overlap, panel and gutter do not overlap rows.
3. Within a row all boxes share top and height; rows share left and right edges; vertical gaps between consecutive rows are equal.
4. Arrow ends sit on box edges, centered for single boxes; `optional` boxes have none below.
5. Output is stable x3, PNG renders (resvg is the XML check), hostile text is escaped, classic and line style both draw.

Placed boxes reported to the tests: `box:<row>:<index>` in group `rows`, `panel` in group `panel`; `drawn` is the number of boxes.

## Touch list

`src/diagrams/layer-stack.ts` (new), `src/diagrams/index.ts` (KIND_IDS, KINDS), `src/catalog.ts`, `src/catalog-status/`, `src/catalog-tools.ts`, `docs/knowledge/diagram-catalog.md` row, `docs/knowledge/syntax/layer-stack.md`, `plugin/skills/diagrams/SKILL.md` (one line), `scripts/showcase.ts` (an example), tests in `test/layer-stack/`, one golden (via `snapshots:update` on just that test), `docs/decisions.md` entry. Names carry no milestone codes.

## Process and budget

Tests first from this spec; run only `test/layer-stack/` and the files that list kinds (catalog, authoring); no full suite today. Estimate 150k-250k fresh tokens (previous similar kind: M11 charts, many kinds, 1.3M; one kind is much less); stop and report at 1.4x. An independent review of the layout code is still due before a tag; not spawned unless the owner asks.
