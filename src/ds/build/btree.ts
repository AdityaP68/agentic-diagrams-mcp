// B-tree (CLRS, minimum degree t): insert with split on the way down. Pure.
import { brief, cmpKeys, type Built, type Key, Warnings } from '../common.ts';
import type { BTreeModel } from '../model.ts';
import { sameType } from './ops.ts';

interface BN {
  keys: Key[];
  kids: BN[];
  leaf: boolean;
}

export function buildBTree(p: { keys: Key[]; minDegree: number }): Built<BTreeModel> {
  sameType(p.keys.map((key, i) => ({ path: `params.keys[${i}]`, key })));
  const t = p.minDegree;
  const w = new Warnings();
  let root: BN = { keys: [], kids: [], leaf: true };
  const lowerBound = (keys: Key[], k: Key) => {
    let lo = 0;
    let hi = keys.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cmpKeys(keys[mid]!, k) < 0) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const has = (k: Key) => {
    let x = root;
    for (;;) {
      const i = lowerBound(x.keys, k);
      if (i < x.keys.length && cmpKeys(x.keys[i]!, k) === 0) return true;
      if (x.leaf) return false;
      x = x.kids[i]!;
    }
  };
  const split = (x: BN, i: number) => {
    const y = x.kids[i]!;
    const z: BN = { keys: y.keys.slice(t), kids: y.leaf ? [] : y.kids.slice(t), leaf: y.leaf };
    const median = y.keys[t - 1]!;
    y.keys = y.keys.slice(0, t - 1);
    if (!y.leaf) y.kids = y.kids.slice(0, t);
    x.keys.splice(i, 0, median);
    x.kids.splice(i + 1, 0, z);
  };
  let count = 0;
  p.keys.forEach((k, ki) => {
    if (has(k)) {
      w.add(`params.keys[${ki}]: key ${brief(k)} already present; ignored`);
      return;
    }
    if (root.keys.length === 2 * t - 1) {
      const s: BN = { keys: [], kids: [root], leaf: false };
      root = s;
      split(s, 0);
    }
    let x = root;
    while (!x.leaf) {
      let i = lowerBound(x.keys, k);
      if (x.kids[i]!.keys.length === 2 * t - 1) {
        split(x, i);
        if (cmpKeys(k, x.keys[i]!) > 0) i++;
      }
      x = x.kids[i]!;
    }
    x.keys.splice(lowerBound(x.keys, k), 0, k);
    count++;
  });

  // level-order flatten
  const order: BN[] = count === 0 ? [] : [root];
  const out: BTreeModel['nodes'] = [];
  for (let qi = 0; qi < order.length; qi++) {
    const n = order[qi]!;
    const children: number[] = [];
    for (const c of n.kids) {
      children.push(order.length);
      order.push(c);
    }
    out.push({ keys: n.keys, children });
  }
  let height = 1;
  for (let x = root; !x.leaf; x = x.kids[0]!) height++;
  return {
    model: { kind: 'b-tree', minDegree: t, nodes: out, root: count === 0 ? -1 : 0 },
    summary: { keys: count, nodes: out.length, height: count === 0 ? 0 : height },
    warnings: w.done(),
  };
}
