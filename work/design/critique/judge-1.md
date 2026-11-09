# Blind critique, judge 1

Scores C S L H T K D (1-5). Scores are in judge-1.json; this file holds ranks, flaws, targets.

## 01-import-graph

Rank: B > C > A. B: role colour plus a red path read fastest; C is calmer but roles blur; A loses edges on navy.
Copy as design target: B.

- A (C3 S3 L3 H3 T3 K4 D2): biggest flaw: Navy-on-navy edges are low contrast and the parallel grey bundle is spaghetti; mono text is small.
- B (C4 S3 L4 H4 T4 K4 D3): biggest flaw: Long parallel edge bundle runs through the whole module and cannot be traced edge by edge.
- C (C4 S3 L4 H3 T4 K4 D3): biggest flaw: Role tints (cream, peach, stone) are too close to tell apart; same edge bundle.

## 02-class-diagram

Rank: A > C > B. A: coloured headers separate the types, notation correct (filled diamond on owner, open refs, dashed flat map); C is polished but flat; B has the faintest lines.
Copy as design target: A.

- A (C4 S4 L4 H4 T4 K4 D4): biggest flaw: Four diamonds crowd the base of Graph and edge labels are tiny.
- B (C4 S4 L4 H3 T3 K4 D3): biggest flaw: Thin, low-contrast edges; all headers identical so only green fields carry colour.
- C (C4 S4 L4 H3 T4 K4 D4): biggest flaw: Every header is the same cream, so colour only marks the orange fields; weak hierarchy between types.

## 03-architecture

Rank: A > B > C. A: coloured roles and bold numbered path read in seconds; B is gentle but undifferentiated; C is tiny and monochrome.
Copy as design target: A.

- A (C4 S4 L4 H4 T4 K4 D4): biggest flaw: Step 7 reply runs as a dotted line along the top, crossing zone edges and crowding its badge.
- B (C4 S4 L4 H3 T4 K4 D4): biggest flaw: Nodes mostly white or cream, so roles barely differ; small labels.
- C (C3 S3 L3 H2 T3 K3 D2): biggest flaw: Every node the same navy fill, small mono text, wide flat canvas: little hierarchy, tiny at laptop size.

## 04-sequence

Rank: B > A > C. B: filled sync heads and a quiet opt box are most correct; A uses open heads on sync calls; C is faint. All have a lifeline through a label.
Copy as design target: B.

- A (C4 S3 L3 H4 T4 K4 D3): biggest flaw: opt fragment label runs together with its guard, error text touches the Agent lifeline; open arrowheads on solid sync calls.
- B (C4 S3 L3 H4 T4 K4 D4): biggest flaw: Sandbox lifeline cuts through the 'submit render job' label; fragment text touches the lifeline.
- C (C4 S3 L3 H3 T3 K4 D3): biggest flaw: Hairline lifelines and small mono text are faint; same lifeline-through-label collisions.

## 05-bar-chart

Rank: B > A > C. B: one accent on muted rivals, direct labels, honest 0-100 axis; A is fine but dim; C's heavy outlines and red-for-ours add junk.
Copy as design target: B.

- A (C4 S4 L3 H4 T4 K4 D3): biggest flaw: Secondary text ('86 of 95', axis ticks) is low contrast on navy; gridlines and axis duplicate the direct labels.
- B (C5 S4 L4 H5 T4 K4 D4): biggest flaw: Gridlines and axis still repeat the in-bar numbers; target line cuts the 86% bar.
- C (C4 S4 L4 H3 T3 K4 D3): biggest flaw: Heavy black outlines and saturated blue bars compete with the focus bar; red reads as 'bad' not 'ours'.

## 06-swot

Rank: A > C > B. A: restrained and polished with a hint of quadrant colour; C is clearer at a glance but loud; B gives four identical cards.
Copy as design target: A.

- A (C4 S4 L4 H4 T4 K4 D4): biggest flaw: Quadrant colour is only a thin stripe and Opportunities is a dull taupe; bottom third of each card is empty.
- B (C3 S4 L4 H2 T4 K4 D3): biggest flaw: Four identical cards: no colour or emphasis tells the quadrants apart or says which matters.
- C (C4 S4 L4 H3 T4 K4 D3): biggest flaw: Loud saturated fills with heavy outlines; empty bottom third in each card.

## 07-order-platform

Rank: B > A > C. B: DB cylinders, cloud externals and numbered badges tell the story; A is tangled with clipped labels; C is unreadable grey with tiny text.
Copy as design target: B.

- A (C3 S2 L3 H3 T3 K3 D2): biggest flaw: Tangled broker arrows, labels clipped by white patches at the broker border, 'charge (sync)' sits on the zone border; DBs and externals are plain boxes.
- B (C4 S3 L3 H4 T4 K4 D3): biggest flaw: Several labels collide with borders (payment.captured on broker edge, 'charge (sync)', HTTPS on zone edge); labels shrink to about 11px at laptop width.
- C (C2 S2 L2 H1 T3 K3 D2): biggest flaw: No colour or roles; edge labels sit in one band so you cannot tell which line they belong to, long lines hug zone borders, text about 10px at native size.

## Across slots

- Winning: a single strong accent on a calm base (orange or red path, coloured one-off focus bar); role colour on node fills where roles exist; real shape vocabulary (cylinders for DB, clouds for external); numbered badges on the path; filled-head arrowheads on solid calls.
- Winning: label text at least as big as the arrows' weight, dark text on light fills; consistent corner radius, outline weight and caption style across all seven.
- Losing: monochrome fills (dark slot 3 and 6, grey slot 7C) give no hierarchy; faint hairline edges and lifelines; heavy black outlines everywhere (pastel slots 5 and 6) feel loud; near-identical tints (cream/peach/stone) that blur roles; labels that sit on a border or lifeline; very wide canvases that shrink text.
- Dark theme is polished but is the weakest to paste into a doc or slide; cream is the nicest paste target; pastel is the clearest but the loudest.
- Not usable at laptop size (about 1440 px wide): slot07-C (text about 10px, labels ambiguous) and slot03-C (small mono text on a flat canvas). Borderline: slot07-A and slot07-B at 3420 px source shrink to about 11px edge labels, and slot01 edge bundles are untraceable in all three.
