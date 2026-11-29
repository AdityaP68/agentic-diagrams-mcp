# Patterns that read as modern in 2026

Source rows refer to `docs/design/moodboard.md`. "Sourced" values come from a page we read; "proposal" values are our own choices that fit the owner's taste (Excalidraw clarity, clean type, no wobble) and need a visual check against real renders. The moodboard could read page text only, not pictures, so every look claim below is an inference from documented rules and defaults.

## 1. Big, plain type with two levels

Titles lead with the takeaway; everything else is small and quiet. Regular weight, bold only for titles and key values. Sourced: floor of 12px (rows 20, 24), default annotation 14px (row 24), two text levels only (row 25), base font 16 with line height 1.35 (row 15), near-black text (row 24). Proposal: node labels 16px, title 28px bold, legend 13px grey. Clean sans (system stack), no hand font (rows 6, 13 show the rough face is a default we reject).

## 2. Pastel fill by role, darker stroke of the same hue

Fill carries meaning, stroke keeps the edge crisp. Sourced: pastel is the default colour mode in Eraser (row 6); Excalidraw maps canvas to the lightest step, strokes to the darkest (row 14); tldraw keeps separate fill and solid variants per colour (row 15). Limit to 4 fill hues per picture (row 23, plus the design-guide hint seen in search). Proposal roles: service #DBEAFE / stroke #1D4ED8; data store #DCFCE7 / #15803D; external #F3F4F6 / #4B5563; queue or async #FEF3C7 / #B45309; warning or hot path #FEE2E2 / #B91C1C.

## 3. Grey context, one accent

One red-ish accent marks the main path; everything else is grey or pastel. Sourced: row 23 (grey plus accent, mute by tint, soft pastel via opacity). Proposal: accent #DC2626 for the numbered path, 2.5px.

## 4. Rounded but restrained corners, flat, no shadow in docs

Sourced: D2 radius range 0 to 20 (row 8); Mermaid current default look is flatter and softer (row 10); AWS guidance says no outer border or shadow (row 20); Eraser shadow is a style option (row 6). Proposal: radius 10px on nodes, 14px on zone boxes, no shadow by default, 1px #D1D5DB hairline only on zones.

## 5. Strokes: 1.5 to 2px, dashed for async

Sourced: base stroke 2 (row 15); minimum 1pt (row 20); dashed for secondary containers and return traffic (rows 19, 20); sync vs async needs a legend (row 4); dash range up to 10 (row 8). Proposal: node stroke 1.5px, edge 2px, async dash 6 4, zone dash 4 4.

## 6. Elbow edges, single-ended open arrowheads, labelled

Sourced: elbow is Eraser's default (row 6) and Excalidraw invests in elbow routing (row 13); single-ended arrows over double (row 4); open arrowheads (row 20); one label per line, not a vague one (row 2). Proposal: orthogonal routing with 6px corner round, label chips with 2px canvas-coloured halo (row 25 text outline advice).

## 7. Title, one-line legend, small source note

Sourced: title naming type and scope (row 2); legend for every line and border style (rows 2, 4); metadata such as date and version (row 4); subtitle holds the precise scope (row 25). Proposal: title top-left 28px, subtitle 14px grey, legend row bottom-left with 4 swatches at most, tool name and node counts bottom-right 12px grey.

## 8. Zoned layout with generous spacing

Sourced: boundary boxes for account, region, subnet (rows 19, 20); 8px padding floor (row 20); one or two flows per picture (row 19); layered detail (rows 1, 4). Proposal: 24px padding inside zones, 48px gap between nodes, 96px canvas margin, zone label inside top-left in small caps (tracking 0.1em, row 24).

## 9. Icons only where they carry meaning

Sourced: official icons unmodified, never recoloured (row 3); generic shapes for abstract boxes (row 4); consistent icon per resource type (row 19). Proposal: no icons in v1 look; a 20px kind glyph slot reserved at the node's left, filled later.

## 10. Never colour alone

Sourced: pair colour with pattern or shape (rows 2, 4); 4.5:1 contrast (row 20). Proposal: kind also changes shape or border (cylinder for data, double border for external).

## For our renderer: 10 tokens (proposal, tune after a render review)

1. `font.family`: system sans stack (Inter if bundled later); `font.node` 16px regular, `font.title` 28px bold, `font.legend` 13px, floor 12px.
2. `canvas.bg` #FFFFFF, `canvas.margin` 96px, `text.primary` #111827, `text.muted` #6B7280.
3. `fill.service` #DBEAFE, `fill.data` #DCFCE7, `fill.external` #F3F4F6, `fill.async` #FEF3C7, `fill.alert` #FEE2E2, each with a 700-level stroke (see section 2).
4. `accent.path` #DC2626, 2.5px, numbered badges 22px circle, white 12px bold digits.
5. `node.radius` 10px, `zone.radius` 14px, `node.stroke` 1.5px, `zone.stroke` 1px #D1D5DB.
6. `node.padding` 16px horizontal, 12px vertical; minimum node 120 by 48; gap between nodes 48px; zone padding 24px.
7. `edge.stroke` 2px #4B5563, `edge.async.dash` "6 4", elbow routing with 6px corner radius, open arrowhead 10px.
8. `edge.label` 13px on a canvas-coloured chip with 4px padding, radius 4px.
9. `shadow` none by default; optional `softShadow` 0 1px 2px rgba(0,0,0,.08) for a board look.
10. `legend` one line under the title, max 4 entries (path, async, external, data), each a 14px swatch plus 13px label; title and legend are part of the picture, never omitted.
