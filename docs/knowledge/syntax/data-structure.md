# Syntax notes: `render_data_structure`

Call: `render_data_structure({ kind, params, format?, theme?, name?, preview? })`. You give values or operations; the tool builds the structure, so invariants (BST order, AVL balance, red-black rules, heap property, B-tree key counts) hold by construction. Full contract: `docs/knowledge/spec/render_data_structure.md`.

`Key` = number or string (1..64 characters). Ordered kinds (bst, avl-tree, red-black-tree, heap, b-tree, skip-list) need keys of one type. Duplicate inserts and deletes of absent keys are ignored and listed in `warnings`.

| kind                                                                 | params example                                                                                                           |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `array`                                                              | `{"values":[5,3,8],"highlight":[1],"pointers":[{"label":"i","index":0}]}`                                                |
| `singly-linked-list` / `doubly-linked-list` / `circular-linked-list` | `{"values":[1,2,3],"ops":[{"op":"push_front","value":0},{"op":"insert","index":2,"value":9},{"op":"remove","index":1}]}` |
| `stack`                                                              | `{"values":[1,2],"ops":[{"op":"push","value":3},{"op":"pop"}]}`                                                          |
| `queue`                                                              | `{"ops":[{"op":"enqueue","value":"a"},{"op":"enqueue","value":"b"},{"op":"dequeue"}]}`                                   |
| `deque`                                                              | `{"ops":[{"op":"push_front","value":1},{"op":"push_back","value":2},{"op":"pop_front"}]}`                                |
| `bst` / `avl-tree` / `red-black-tree`                                | `{"keys":[50,30,70,20,40],"ops":[{"op":"delete","key":30}]}`                                                             |
| `heap`                                                               | `{"type":"max","values":[3,9,2],"build":"heapify","ops":[{"op":"extract"}]}`                                             |
| `trie`                                                               | `{"words":["tea","ten","to"]}`                                                                                           |
| `b-tree`                                                             | `{"keys":[1,2,3,4,5,6,7],"minDegree":2}` (insert only)                                                                   |
| `segment-tree`                                                       | `{"values":[2,5,1,4],"op":"sum","query":{"l":1,"r":3}}`                                                                  |
| `graph` / `adjacency-list` / `adjacency-matrix`                      | `{"edges":[{"from":"A","to":"B","weight":3}],"directed":true}` (nodes optional)                                          |
| `union-find`                                                         | `{"size":6,"ops":[{"op":"union","a":0,"b":1},{"op":"find","x":1}],"byRank":true,"pathCompression":true}`                 |
| `hash-table`                                                         | `{"mode":"open-addressing","capacity":7,"keys":[1,8,"abc"],"ops":[{"op":"delete","key":8}],"probing":"quadratic"}`       |
| `lru-cache`                                                          | `{"capacity":2,"ops":[{"op":"put","key":"a","value":1},{"op":"get","key":"a"}]}`                                         |
| `skip-list`                                                          | `{"keys":[3,6,9],"maxLevel":4,"seed":7}` or explicit `"heights":[2,1,3]`                                                 |

Caps (`LIMIT_EXCEEDED` with a hint): 200 elements for arrays, trees, heaps, stacks, queues; 60 for lists and graph vertices (40 for matrices); 300 edges; 400 trie nodes; 64 segment-tree leaves; 100 for union-find and skip lists; 200 hash inserts, capacity 64; 32 LRU capacity.

Reading the picture: red-black red nodes are dashed with a light fill, black nodes are dark; AVL nodes show `h<height> b<balance>`; hashes follow the documented formula (integers by modulo, otherwise djb2); open-addressing tombstones show a dagger. Wide labels are truncated with an ellipsis (hover or read `data-key` / `<title>` for the full text). Large drawings (200 wide keys) are very wide: use the SVG, or fewer keys, because the PNG is downscaled to 2400 px.
