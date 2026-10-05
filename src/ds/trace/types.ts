// Trace models: step frames for the contact sheet. Plain JSON data; frames[i].index === i.
export interface FrameBase {
  index: number;
  caption: string;
}

export interface BfsDfsFrame extends FrameBase {
  /** Vertex just visited, or -1 in the initial frame. */
  current: number;
  /** Visit order so far (vertex indexes). */
  visited: number[];
  /** BFS: queue front to back. DFS: the current recursion path, root first. */
  frontier: number[];
  /** Edges (from, to) that discovered a vertex so far. */
  treeEdges: [number, number][];
}
export interface BfsDfsModel {
  kind: 'bfs-dfs-trace';
  traversal: 'bfs' | 'dfs';
  nodes: string[];
  edges: { from: number; to: number }[];
  directed: boolean;
  start: number;
  frames: BfsDfsFrame[];
}

export interface Call {
  name: string;
  args: string;
  parent: number;
  children: number[];
  /** Index of the last descendant (itself when a leaf). */
  last: number;
  result: string;
  hit?: boolean;
}
export interface RecursionFrame extends FrameBase {
  /** Call entered by this frame (calls are numbered in preorder). */
  current: number;
  /** Calls whose result is shown. */
  done: number[];
}
export interface RecursionModel {
  kind: 'recursion-tree';
  fn: string;
  calls: Call[];
  frames: RecursionFrame[];
}

export interface DpFrame extends FrameBase {
  cell: [number, number] | null;
  deps: [number, number][];
  /** Interior cells filled so far (row-major). */
  filled: number;
  showPath: boolean;
}
export interface DpModel {
  kind: 'dp-table';
  problem: 'lcs' | 'edit-distance' | 'knapsack';
  rowLabels: string[];
  colLabels: string[];
  table: number[][];
  path: [number, number][];
  frames: DpFrame[];
}

export interface SortFrame extends FrameBase {
  values: number[];
  /** Indexes in their final position. */
  sorted: number[];
  /** Indexes moved or swapped by this step. */
  swap: number[];
  pivot: number;
  /** Active range or sorted prefix (inclusive), or null. */
  range: [number, number] | null;
}
export interface SortModel {
  kind: 'sorting-frames';
  algorithm: 'bubble' | 'insertion' | 'merge' | 'quick';
  frames: SortFrame[];
}

export interface StackFrameRow {
  label: string;
}
export interface CallStackFrame extends FrameBase {
  op: 'call' | 'return';
  /** Bottom first. */
  stack: StackFrameRow[];
}
export interface CallStackModel {
  kind: 'call-stack-snapshot';
  frames: CallStackFrame[];
}

export type TraceModel = BfsDfsModel | RecursionModel | DpModel | SortModel | CallStackModel;
