# Stage 3 draft: other, data structures, algorithm traces

All PNG paths are relative to `work/review/stage3/`. Scores: C S L H T K D (1-5). Only PNGs I opened and looked at are scored; kinds marked (not opened) carry no score. Showcase PNGs were copied to `showcase/` but NOT opened (budget); my own hard inputs were rendered and opened instead.

## other
| kind | input | C | S | L | H | T | K | D | comment | PNG |
|---|---|---|---|---|---|---|---|---|---|---|
| gantt | hard: 4 sections x 18 tasks, 72 bars, Jan-Jun 2026, long labels | 3 | 3 | 4 | 3 | 3 | 4 | 2 | One row per task with two-line labels, so 72 rows make a 912x2783 strip; bars are tiny and the staircase shape hides the plan. Section colours are clear, labels are not cut. No dependencies, milestones or today line. | ot-gantt-hard-gantt-b8c942c4ebdc.png |
| timeline | hard: 14 events, 3-line text each | 4 | 4 | 5 | 3 | 3 | 4 | 3 | Clean vertical card list, nothing truncated. Not proportional (2012..2025 evenly spaced); rotating pastel colours carry no meaning. 542x1186 is tall for a slide. | ot-timeline-hard-timeline-f8843d0ec38f.png |
| railroad | hard: URL grammar with optionals, loop with separator, 2 rules | 4 | 4 | 5 | 4 | 3 | 4 | 4 | Standard shapes: rounded green terminals, blue rect non-terminals, start/end bars, bypass and loop-back with arrow. Best of the category. Wide 1407x386 but readable. | ot-railroad-hard-railroad-3f14471ad3ca.png |
| roadmap (text) | gantt spec 12 tasks; timeline spec 2 events | n/a | n/a | n/a | n/a | n/a | n/a | n/a | Mermaid text is valid (`gantt`, `dateFormat`, `section`, `Label :id, date, Nd`; `timeline` with `date : text`). Warning "N text(s) had characters substituted": my colon in "Public beta: with colon" became a space-free "Public beta with colon" (colon dropped). Warning does not say which text or char; all 12 gantt labels warned (they contain a colon). | ot-roadmap-gantt-*.mmd, ot-roadmap-tl-*.mmd |

## data-structure
| kind | input | C | S | L | H | T | K | D | comment | PNG |
|---|---|---|---|---|---|---|---|---|---|---|
| array | hard: 12 values, 2 highlights, 3 pointers | 5 | 5 | 5 | 4 | 3 | 5 | 5 | Index row and lo/mid/hi pointer arrows; clean. | ds-array-ds-array-2fd9d8c69494.png |
| singly-linked-list | easy (ops) | not opened | | | | | | | | ds-sll-*.png |
| doubly-linked-list | easy 9 values | not opened | | | | | | | | ds-dll-*.png |
| circular-linked-list | easy 6 values | 4 | 4 | 5 | 3 | 3 | 5 | 4 | Two-cell nodes with dot pointers, head label, wrap-around line from last to first. Wrap line is a long underline that reads a bit like a border. | ds-cll-ds-circular-linked-list-444b393f24ae.png |
| stack | easy | 4 | 4 | 5 | 3 | 3 | 5 | 3 | Top/bottom labels, top highlighted. Only 150x158 px, fine. | ds-stack-ds-stack-7bf691950356.png |
| queue | easy | 3 | 3 | 4 | 2 | 3 | 5 | 2 | 120x101 px; front/back labels but only 2 elements shown, and the png is too small to use. (Deque same size: not opened.) | ds-queue-ds-queue-842e2d9d636f.png |
| bst | hard: 31 keys perfect tree | 5 | 5 | 5 | 3 | 3 | 5 | 5 | Even spacing, readable at 834 px. In-order sorted by construction. No NIL leaves. | ds-bst-31-ds-bst-0caaec1bc1dc.png |
| avl-tree | hard: keys 1..27 inserted in order | 3 | 5 | 2 | 3 | 3 | 5 | 2 | Tree correct and balanced, but every second line is cut: `h5...`, `h1...`: height and balance factor (the AVL point) are not readable. Clear label bug. | ds-avl-27-ds-avl-tree-d1477a795269.png |
| red-black-tree | frozen scenario [10,20,30,15,25,5,1] | 5 | 4 | 5 | 5 | 3 | 5 | 4 | Black filled nodes, red dashed pink nodes; valid tree (root 20 black, no red-red, black height 2 on every path). Small (222x230). No NIL leaves. Red is shown by dash+pink, not saturated red: OK for print. | ds-rb-ds-red-black-tree-095ce7998467.png |
| red-black-tree | hard: 20 keys | 5 | 5 | 5 | 5 | 3 | 5 | 5 | Valid (checked black height 3 on every path). Colour distinction works at a glance. | ds-rb-20-ds-red-black-tree-1b2d7edcdb09.png |
| heap | hard: min-heap 11 values | 5 | 4 | 5 | 3 | 3 | 5 | 5 | Tree plus array view with indexes: both views drawn. Heap property holds. | ds-heap-ds-heap-d2d07bc41347.png |
| trie | hard: 13 words | 4 | 4 | 5 | 4 | 3 | 5 | 4 | End-of-word nodes double-bordered green; "in" and "input" show the nested case. Edges carry no letters because nodes are letters, fine. | ds-trie-ds-trie-59efdeb46fab.png |
| b-tree | hard: 30 keys, minDegree 2 | 5 | 4 | 5 | 3 | 3 | 5 | 5 | Multi-key nodes with dividers, 3 levels, children lines to the right gaps. | ds-btree-ds-b-tree-d5bed930c3d5.png |
| segment-tree | easy: 8 values, sum query [2..6] | 5 | 5 | 5 | 5 | 3 | 5 | 5 | Range under each node, query-covering nodes highlighted (5+12+7=24 correct). Result value is not printed. | ds-segtree-ds-segment-tree-06e2ab392deb.png |
| graph | hard: 12 nodes, 20 weighted edges | 2 | 2 | 3 | 2 | 3 | 3 | 2 | Circle layout of 12 nodes with long chords crossing in the middle; weights sit on edges but several are ambiguous (21, 24, 27 near crossings). 328x354 is small for this density. | ds-graph12-ds-graph-86d5d3132e52.png |
| adjacency-list | same 12 nodes, directed | 4 | 4 | 5 | 3 | 3 | 5 | 4 | Rows of chained boxes with weights in brackets; neat. | ds-adjlist-ds-adjacency-list-1c328c93d7ca.png |
| adjacency-matrix | same, 12x12 | 4 | 4 | 4 | 4 | 3 | 5 | 4 | Header letters, non-zero cells tinted. Zero cells dominate; OK. | ds-adjmat-ds-adjacency-matrix-a2d2e3a2df9b.png |
| union-find | hard: 16 elements, 15 unions, find | 5 | 4 | 5 | 4 | 3 | 5 | 5 | Forest drawn with arrows to parents plus parent/rank table; root 0 highlighted. Path compression visible (leaves under 0). | ds-uf-ds-union-find-46a0055a334a.png |
| hash-table (chaining) | hard: 12 keys, capacity 7, collisions | 5 | 5 | 5 | 3 | 3 | 5 | 5 | Buckets with chains and empty marker, load factor in caption. Placement right (22 mod 7 = 1). | ds-hash-ds-hash-table-9209c7ae92f8.png |
| hash-table (open addr.) | 8 keys, cap 11, delete | 5 | 4 | 5 | 3 | 3 | 5 | 4 | Tombstone dagger on dashed slot; linear probing positions correct. | ds-hash-oa-ds-hash-table-439b5ea38293.png |
| lru-cache | easy cap 3 | 5 | 4 | 5 | 4 | 3 | 5 | 4 | Doubly linked list with head (most recent) and tail labels plus key map. | ds-lru-ds-lru-cache-712f2baff11a.png |
| skip-list | hard: 10 keys, 4 levels | 5 | 4 | 5 | 3 | 3 | 5 | 5 | Levels L0..L3 with express lanes and dotted drops, head/tail. Textbook. | ds-skip-ds-skip-list-afc8dcaa69ce.png |

## algorithm-trace
| kind | input | C | S | L | H | T | K | D | comment | PNG |
|---|---|---|---|---|---|---|---|---|---|---|
| bfs-dfs-trace | hard: 10 nodes, 10 edges, BFS (DFS also run, not opened) | 2 | 2 | 4 | 4 | 3 | 4 | 2 | 11 frames, queue text per frame, visit order #n, orange current, blue frontier, green done. But the graph sits on a circle with curved/crossing edges running through nodes, so the tree structure of the traversal is lost; edge highlight is thick dark but hard to follow. | tr-bfs-trace-bfs-dfs-trace-201673ada059.png |
| recursion-tree | hard: fib(6), 25 calls, 12 frames drawn | 4 | 3 | 4 | 4 | 3 | 4 | 3 | Frames show call tree growth, active node orange, pending dashed, results `-> n`. 1880x2684 is huge; first frames mostly white space; pending nodes show "...". Drawn 12 of 25 (reported). | tr-rec-trace-recursion-tree-a7da9e0b0044.png |
| dp-table (edit distance) | frozen: kitten/sitting, 12 of 43 frames | 5 | 5 | 5 | 5 | 3 | 5 | 4 | Headers with both strings and index 0 row/col, filled cell orange, dependencies blue dashed, last frame green traceback; final cell 3 (correct). Good. | tr-dp-edit-trace-dp-table-8af6e997b553.png |
| dp-table (all frames) | same with maxFrames 48 | 3 | 4 | 3 | 5 | 3 | 5 | 2 | 43 frames, 2312x2126 down-scaled: cell text too small to read when fitted to a slide. Useful only as SVG. | tr-dp-edit-all-trace-dp-table-6224973c67f1.png |
| dp-table (knapsack) | 4 items cap 8 | not opened | | | | | | | | tr-dp-knap-*.png |
| sorting-frames | hard: quick sort 12 values (merge, bubble run, not opened) | 5 | 4 | 5 | 5 | 3 | 5 | 4 | Bars plus value row, orange moved, pink dashed pivot, green final, blue active range underline. Full legend missing but caption says "pivot x placed at n". Compared elements in bubble not checked. | tr-sort-quick-trace-sorting-frames-d49bb3f5a7a8.png |
| call-stack-snapshot | factorial(5), 10 frames | 4 | 4 | 5 | 4 | 3 | 5 | 4 | Stack grows/shrinks, top marker, return values in caption. Clear. | tr-callstack-trace-call-stack-snapshot-16b1bc2f0f72.png |

## Notation
| kind | expected | drawn | gap | effort |
|---|---|---|---|---|
| gantt | sections, bars, date axis, dependencies, milestones, today line, % complete | sections yes, bars yes, axis yes (ticks every 30 days, 6 only), deps no, milestones no, today no | no dependencies/milestone/today; row per task makes long charts tall | M |
| timeline | proportional axis, markers | order yes, proportional no, markers yes | not time-scaled | M |
| railroad | rounded terminals, rect non-terminals, loops, bypass, start/end | all yes | none | - |
| red-black | red/black colours, NIL leaves | colours yes, NIL no | NIL leaves absent (textbook usually shows them) | S |
| avl | height, balance factor | drawn but truncated | `h5...` cut | S |
| heap | tree plus array | both yes | - | - |
| b-tree | multi-key nodes | yes | - | - |
| skip-list | levels, express lanes, drops | yes | - | - |
| trie | end markers | yes | - | - |
| union-find | forest, parent/rank | yes | - | - |
| hash | buckets, chains, tombstones, load | yes | - | - |
| segment-tree | ranges, query nodes | yes | result sum not shown | S |
| graph (ds) | weights, readable layout | weights yes, layout poor | circle layout with crossings | M |
| dp-table | headers, dependency, traceback | yes, yes, yes | - | - |
| sorting | compared/swapped, pivot, final | swapped/pivot/final yes | compared pair not distinct from swapped | S |
| bfs-dfs | visit order, queue/stack, frontier | yes | graph layout | M |
| recursion tree | calls, results, memo | calls yes, results yes | "..." placeholder | S |

## Correctness checks
- bst 31 keys: perfect tree, in-order 1..31 (by reading picture). AVL 27 keys: heights consistent, balanced.
- Red-black [10,20,30,15,25,5,1] and 20-key tree: root black, no red-red, equal black height (hand-checked: 2 and 3).
- Heap: min-heap property holds, array view matches.
- DP edit distance kitten/sitting = 3, traceback path drawn. 43 frames = 1 + 6x7 cells, matches spec.
- Frame counts: bfs 11 = 1+10, callstack 10 = 2x5, quick 9, merge and bubble 12, recursion fib(6) 25.
- Hash placement (mod 7 / mod 11 and probing) verified by hand; segment tree sum 24 = highlighted nodes.
- graph: 2 duplicate edges in my generated input were ignored with a warning (fine).

## Agent friction
Every call succeeded on first try (all params guessed from `docs/knowledge/syntax/*.md`; no rejections). Guesses: trace `fn:"factorial"` for call-stack (worked from doc), graph/trace edges as `{from,to}` objects (doc). Points: (1) roadmap warning "N text(s) had characters substituted" does not say which text or character (colon was dropped); (2) no warning when AVL labels are truncated; (3) 43-frame sheets need the agent to know to use SVG; (4) duplicate-edge warning names the index (good).

## Best 5
1. bst-31: perfect, even, readable. 2. red-black 20: colours + validity at a glance. 3. skip-list: textbook express lanes. 4. dp-table edit distance (12 frames): headers, dependencies, traceback. 5. heap (tree + array) and railroad URL (tie).

## Worst 5
1. ds graph12: circle layout, crossing chords. 2. bfs trace: circle layout with curves through nodes. 3. avl-27: `h5...` truncation. 4. gantt 72 rows: tall strip, no deps/today. 5. dp-table 43 frames: unreadable when downscaled (queue 120x101 as runner-up).

## Counts
Cases run: 40 (37 renders + 2 roadmap exports... total 40 results incl. 2 export_mermaid). Failed calls: 0. PNGs opened: 31 of 39 rendered (unopened: sll, dll, deque, dfs, merge, bubble, knapsack, plus all showcase copies).
