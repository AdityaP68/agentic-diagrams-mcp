// BST, AVL and red-black trees built from insert/delete sequences. Pure.
import { CAPS, brief, cmpKeys, limit, type Built, type Key, Warnings } from '../common.ts';
import type { BinNode, TreeModel } from '../model.ts';
import { fields, keyItems, sameType, type RawOp } from './ops.ts';

interface TreeParams {
  keys: Key[];
  ops: RawOp[];
}

interface PNode {
  key: Key;
  left: PNode | null;
  right: PNode | null;
  h: number;
}

/** Tree behaviour: insert/remove return whether the tree changed. */
interface Impl {
  insert(k: Key): boolean;
  remove(k: Key): boolean;
  flatten(): { nodes: BinNode[]; root: number };
  extra(): Record<string, unknown>;
}

function flatten(root: PNode | null, red?: (n: PNode) => boolean, withH = false) {
  const nodes: BinNode[] = [];
  if (!root) return { nodes, root: -1 };
  // pre-order, iterative; the child index is patched after the child is numbered
  const stack: { n: PNode; parent: number; side: 'left' | 'right' | 'root' }[] = [
    { n: root, parent: -1, side: 'root' },
  ];
  while (stack.length) {
    const { n, parent, side } = stack.pop()!;
    const idx = nodes.length;
    nodes.push({
      key: n.key,
      left: -1,
      right: -1,
      ...(red ? { red: red(n) } : {}),
      ...(withH ? { h: n.h } : {}),
    });
    if (parent >= 0) nodes[parent]![side as 'left' | 'right'] = idx;
    if (n.right) stack.push({ n: n.right, parent: idx, side: 'right' });
    if (n.left) stack.push({ n: n.left, parent: idx, side: 'left' });
  }
  return { nodes, root: 0 };
}

function bstImpl(): Impl {
  let root: PNode | null = null;
  const mk = (key: Key): PNode => ({ key, left: null, right: null, h: 1 });
  return {
    insert(k) {
      if (!root) {
        root = mk(k);
        return true;
      }
      let cur = root;
      for (;;) {
        const c = cmpKeys(k, cur.key);
        if (c === 0) return false;
        const side = c < 0 ? 'left' : 'right';
        if (!cur[side]) {
          cur[side] = mk(k);
          return true;
        }
        cur = cur[side]!;
      }
    },
    remove(k) {
      let parent: PNode | null = null;
      let side: 'left' | 'right' = 'left';
      let cur = root;
      while (cur && cmpKeys(k, cur.key) !== 0) {
        parent = cur;
        side = cmpKeys(k, cur.key) < 0 ? 'left' : 'right';
        cur = cur[side];
      }
      if (!cur) return false;
      const replace = (r: PNode | null) => {
        if (parent) parent[side] = r;
        else root = r;
      };
      if (!cur.left) replace(cur.right);
      else if (!cur.right) replace(cur.left);
      else {
        // in-order successor: leftmost node of the right subtree
        let sp = cur;
        let s = cur.right;
        while (s.left) {
          sp = s;
          s = s.left;
        }
        cur.key = s.key;
        if (sp === cur) sp.right = s.right;
        else sp.left = s.right;
      }
      return true;
    },
    flatten: () => flatten(root),
    extra: () => ({}),
  };
}

function avlImpl(): Impl {
  let root: PNode | null = null;
  let rotations = 0;
  const hh = (n: PNode | null) => (n ? n.h : 0);
  const upd = (n: PNode) => {
    n.h = 1 + Math.max(hh(n.left), hh(n.right));
  };
  const rotR = (y: PNode): PNode => {
    const x = y.left!;
    y.left = x.right;
    x.right = y;
    upd(y);
    upd(x);
    rotations++;
    return x;
  };
  const rotL = (x: PNode): PNode => {
    const y = x.right!;
    x.right = y.left;
    y.left = x;
    upd(x);
    upd(y);
    rotations++;
    return y;
  };
  const rebalance = (n: PNode): PNode => {
    upd(n);
    const b = hh(n.left) - hh(n.right);
    if (b > 1) {
      if (hh(n.left!.left) < hh(n.left!.right)) n.left = rotL(n.left!);
      return rotR(n);
    }
    if (b < -1) {
      if (hh(n.right!.right) < hh(n.right!.left)) n.right = rotR(n.right!);
      return rotL(n);
    }
    return n;
  };
  let changed = false;
  const ins = (n: PNode | null, k: Key): PNode => {
    if (!n) {
      changed = true;
      return { key: k, left: null, right: null, h: 1 };
    }
    const c = cmpKeys(k, n.key);
    if (c === 0) return n;
    if (c < 0) n.left = ins(n.left, k);
    else n.right = ins(n.right, k);
    return changed ? rebalance(n) : n;
  };
  const del = (n: PNode | null, k: Key): PNode | null => {
    if (!n) return null;
    const c = cmpKeys(k, n.key);
    if (c < 0) n.left = del(n.left, k);
    else if (c > 0) n.right = del(n.right, k);
    else {
      changed = true;
      if (!n.left) return n.right;
      if (!n.right) return n.left;
      let s = n.right;
      while (s.left) s = s.left;
      n.key = s.key;
      n.right = del(n.right, s.key);
    }
    return changed ? rebalance(n) : n;
  };
  return {
    insert(k) {
      changed = false;
      root = ins(root, k);
      return changed;
    },
    remove(k) {
      changed = false;
      root = del(root, k);
      return changed;
    },
    flatten: () => flatten(root, undefined, true),
    extra: () => ({ rotations }),
  };
}

interface RN {
  key: Key;
  left: RN;
  right: RN;
  p: RN;
  red: boolean;
}

function rbImpl(): Impl {
  const nil = { key: 0, red: false } as RN;
  nil.left = nil;
  nil.right = nil;
  nil.p = nil;
  let root: RN = nil;
  const rotL = (x: RN) => {
    const y = x.right;
    x.right = y.left;
    if (y.left !== nil) y.left.p = x;
    y.p = x.p;
    if (x.p === nil) root = y;
    else if (x === x.p.left) x.p.left = y;
    else x.p.right = y;
    y.left = x;
    x.p = y;
  };
  const rotR = (x: RN) => {
    const y = x.left;
    x.left = y.right;
    if (y.right !== nil) y.right.p = x;
    y.p = x.p;
    if (x.p === nil) root = y;
    else if (x === x.p.right) x.p.right = y;
    else x.p.left = y;
    y.right = x;
    x.p = y;
  };
  const insertFix = (z0: RN) => {
    let z = z0;
    while (z.p.red) {
      const left = z.p === z.p.p.left;
      const y = left ? z.p.p.right : z.p.p.left;
      if (y.red) {
        z.p.red = false;
        y.red = false;
        z.p.p.red = true;
        z = z.p.p;
      } else {
        if (left ? z === z.p.right : z === z.p.left) {
          z = z.p;
          if (left) rotL(z);
          else rotR(z);
        }
        z.p.red = false;
        z.p.p.red = true;
        if (left) rotR(z.p.p);
        else rotL(z.p.p);
      }
    }
    root.red = false;
  };
  const transplant = (u: RN, v: RN) => {
    if (u.p === nil) root = v;
    else if (u === u.p.left) u.p.left = v;
    else u.p.right = v;
    v.p = u.p;
  };
  const minimum = (x0: RN) => {
    let x = x0;
    while (x.left !== nil) x = x.left;
    return x;
  };
  const deleteFix = (x0: RN) => {
    let x = x0;
    while (x !== root && !x.red) {
      const left = x === x.p.left;
      let w = left ? x.p.right : x.p.left;
      if (w.red) {
        w.red = false;
        x.p.red = true;
        if (left) rotL(x.p);
        else rotR(x.p);
        w = left ? x.p.right : x.p.left;
      }
      if (!w.left.red && !w.right.red) {
        w.red = true;
        x = x.p;
      } else {
        if (left ? !w.right.red : !w.left.red) {
          if (left) w.left.red = false;
          else w.right.red = false;
          w.red = true;
          if (left) rotR(w);
          else rotL(w);
          w = left ? x.p.right : x.p.left;
        }
        w.red = x.p.red;
        x.p.red = false;
        if (left) w.right.red = false;
        else w.left.red = false;
        if (left) rotL(x.p);
        else rotR(x.p);
        x = root;
      }
    }
    x.red = false;
  };
  const find = (k: Key): RN => {
    let x = root;
    while (x !== nil && cmpKeys(k, x.key) !== 0) x = cmpKeys(k, x.key) < 0 ? x.left : x.right;
    return x;
  };
  return {
    insert(k) {
      if (find(k) !== nil) return false;
      const z: RN = { key: k, left: nil, right: nil, p: nil, red: true };
      let y = nil;
      let x = root;
      while (x !== nil) {
        y = x;
        x = cmpKeys(k, x.key) < 0 ? x.left : x.right;
      }
      z.p = y;
      if (y === nil) root = z;
      else if (cmpKeys(k, y.key) < 0) y.left = z;
      else y.right = z;
      insertFix(z);
      return true;
    },
    remove(k) {
      const z = find(k);
      if (z === nil) return false;
      let y = z;
      let yRed = y.red;
      let x: RN;
      if (z.left === nil) {
        x = z.right;
        transplant(z, z.right);
      } else if (z.right === nil) {
        x = z.left;
        transplant(z, z.left);
      } else {
        y = minimum(z.right);
        yRed = y.red;
        x = y.right;
        if (y.p === z) x.p = y;
        else {
          transplant(y, y.right);
          y.right = z.right;
          y.right.p = y;
        }
        transplant(z, y);
        y.left = z.left;
        y.left.p = y;
        y.red = z.red;
      }
      if (!yRed) deleteFix(x);
      nil.p = nil; // the sentinel's parent is scratch space during fix-up
      return true;
    },
    flatten() {
      // same walk as flatten(), over the sentinel-based nodes
      const nodes: BinNode[] = [];
      if (root === nil) return { nodes, root: -1 };
      const stack: { n: RN; parent: number; side: 'left' | 'right' | 'root' }[] = [
        { n: root, parent: -1, side: 'root' },
      ];
      while (stack.length) {
        const { n, parent, side } = stack.pop()!;
        const idx = nodes.length;
        nodes.push({ key: n.key, left: -1, right: -1, red: n.red });
        if (parent >= 0) nodes[parent]![side as 'left' | 'right'] = idx;
        if (n.right !== nil) stack.push({ n: n.right, parent: idx, side: 'right' });
        if (n.left !== nil) stack.push({ n: n.left, parent: idx, side: 'left' });
      }
      return { nodes, root: 0 };
    },
    extra: () => ({}),
  };
}

/** Height in nodes (empty 0) and black height (nodes counted on one root-to-nil path). */
export function measure(nodes: BinNode[], root: number): { height: number; blackHeight: number } {
  if (root < 0) return { height: 0, blackHeight: 0 };
  let height = 0;
  const st: { i: number; d: number }[] = [{ i: root, d: 1 }];
  while (st.length) {
    const { i, d } = st.pop()!;
    height = Math.max(height, d);
    const n = nodes[i]!;
    if (n.left >= 0) st.push({ i: n.left, d: d + 1 });
    if (n.right >= 0) st.push({ i: n.right, d: d + 1 });
  }
  let bh = 0;
  let cur = root;
  while (cur >= 0) {
    if (nodes[cur]!.red === false) bh++;
    cur = nodes[cur]!.left;
  }
  return { height, blackHeight: bh };
}

export function buildTree(kind: TreeModel['kind'], p: TreeParams): Built<TreeModel> {
  sameType(keyItems(p.keys, p.ops, 'key', ['insert', 'delete']));
  const impl = kind === 'bst' ? bstImpl() : kind === 'avl-tree' ? avlImpl() : rbImpl();
  const w = new Warnings();
  let size = 0;
  const apply = (op: 'insert' | 'delete', k: Key, path: string) => {
    if (op === 'insert') {
      if (size >= CAPS.treeKeys)
        throw limit(
          'tree size',
          size + 1,
          CAPS.treeKeys,
          `at most ${CAPS.treeKeys} keys alive at once (${path})`,
        );
      if (impl.insert(k)) size++;
      else w.add(`${path}: key ${brief(k)} already present; insert ignored`);
    } else if (impl.remove(k)) size--;
    else w.add(`${path}: key ${brief(k)} not found; delete ignored`);
  };
  p.keys.forEach((k, i) => apply('insert', k, `params.keys[${i}]`));
  p.ops.forEach((o, i) => {
    fields(o, i, ['key']);
    apply(o.op as 'insert' | 'delete', o.key!, `params.ops[${i}]`);
  });
  const { nodes, root } = impl.flatten();
  const m = measure(nodes, root);
  const summary: Record<string, unknown> = { size, height: m.height, ...impl.extra() };
  if (kind === 'red-black-tree') summary.blackHeight = m.blackHeight;
  return { model: { kind, nodes, root }, summary, warnings: w.done() };
}
