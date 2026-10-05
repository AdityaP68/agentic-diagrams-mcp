// Hash table (chaining, open addressing), LRU cache, skip list. Pure.
import {
  CAPS,
  ModelError,
  brief,
  cmpKeys,
  invalid,
  limit,
  type Built,
  type Key,
  Warnings,
} from '../common.ts';
import type { HashModel, LruModel, SkipModel } from '../model.ts';
import { fields, sameType, type RawOp } from './ops.ts';

/** Documented hash: safe integers by modulo, anything else djb2 over UTF-16 code units of String(key). */
export function hashKey(k: Key, capacity: number): number {
  if (typeof k === 'number' && Number.isSafeInteger(k))
    return ((k % capacity) + capacity) % capacity;
  const s = String(k);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) + s.charCodeAt(i)) >>> 0;
  return h % capacity;
}

interface HashParams {
  mode: 'chaining' | 'open-addressing';
  capacity: number;
  keys: Key[];
  ops: RawOp[];
  probing: 'linear' | 'quadratic';
}

export function buildHash(p: HashParams): Built<HashModel> {
  const cap = p.capacity;
  const buckets: Key[][] = Array.from({ length: cap }, () => []);
  const slots: (Key | null | { tomb: true })[] = new Array(cap).fill(null);
  const w = new Warnings();
  let stored = 0;
  let collisions = 0;
  let inserts = 0;
  const isKey = (s: Key | null | { tomb: true }): s is Key => s !== null && typeof s !== 'object';
  const probe = (home: number, i: number) =>
    p.probing === 'linear' ? (home + i) % cap : (home + i * i) % cap;

  const insert = (k: Key, path: string) => {
    if (++inserts > CAPS.hashKeys)
      throw limit(
        'insert count',
        inserts,
        CAPS.hashKeys,
        `at most ${CAPS.hashKeys} inserts (${path})`,
      );
    const home = hashKey(k, cap);
    if (p.mode === 'chaining') {
      const b = buckets[home]!;
      if (b.includes(k)) return w.add(`${path}: key ${brief(k)} already present; ignored`);
      if (b.length) collisions++;
      b.push(k);
      stored++;
      return;
    }
    let firstTomb = -1;
    let target = -1;
    for (let i = 0; i < cap; i++) {
      const idx = probe(home, i);
      const s = slots[idx]!;
      if (s === null) {
        target = firstTomb >= 0 ? firstTomb : idx;
        break;
      }
      if (typeof s === 'object') {
        if (firstTomb < 0) firstTomb = idx;
      } else if (s === k) return w.add(`${path}: key ${brief(k)} already present; ignored`);
    }
    if (target < 0) target = firstTomb;
    if (target < 0)
      throw new ModelError('LIMIT_EXCEEDED', `no free slot reachable for key ${brief(k)}`, {
        path,
        expected: 'a free slot on the probe sequence',
        got: `${stored} of ${cap} slots in use`,
        hint:
          p.probing === 'quadratic'
            ? 'quadratic probing can skip free slots: raise "capacity" (a prime works best), use linear probing, or reduce the keys'
            : 'raise "capacity" or reduce the keys',
      });
    if (isKey(slots[probe(home, 0)]!)) collisions++;
    slots[target] = k;
    stored++;
  };
  const remove = (k: Key, path: string) => {
    const home = hashKey(k, cap);
    if (p.mode === 'chaining') {
      const b = buckets[home]!;
      const at = b.indexOf(k);
      if (at < 0) return w.add(`${path}: key ${brief(k)} not found; delete ignored`);
      b.splice(at, 1);
      stored--;
      return;
    }
    for (let i = 0; i < cap; i++) {
      const idx = probe(home, i);
      const s = slots[idx]!;
      if (s === null) break;
      if (s === k) {
        slots[idx] = { tomb: true };
        stored--;
        return;
      }
    }
    w.add(`${path}: key ${brief(k)} not found; delete ignored`);
  };
  p.keys.forEach((k, i) => insert(k, `params.keys[${i}]`));
  p.ops.forEach((o, i) => {
    fields(o, i, ['key']);
    if (o.op === 'insert') insert(o.key!, `params.ops[${i}]`);
    else remove(o.key!, `params.ops[${i}]`);
  });
  return {
    model: { kind: 'hash-table', mode: p.mode, capacity: cap, buckets, slots },
    summary: {
      stored,
      size: stored,
      capacity: cap,
      loadFactor: Math.round((stored / cap) * 100) / 100,
      collisions,
    },
    warnings: w.done(),
  };
}

export function buildLru(p: { capacity: number; ops: RawOp[] }): Built<LruModel> {
  const entries: { key: Key; value?: Key }[] = [];
  let hits = 0;
  let misses = 0;
  const evicted: Key[] = [];
  p.ops.forEach((o, i) => {
    fields(o, i, ['key'], o.op === 'put' ? ['value'] : []);
    const at = entries.findIndex((e) => e.key === o.key);
    if (o.op === 'get') {
      if (at < 0) return void misses++;
      hits++;
      entries.unshift(entries.splice(at, 1)[0]!);
      return;
    }
    const entry: { key: Key; value?: Key } = {
      key: o.key!,
      ...(o.value !== undefined ? { value: o.value } : {}),
    };
    if (at >= 0) entries.splice(at, 1);
    entries.unshift(entry);
    if (entries.length > p.capacity) evicted.push(entries.pop()!.key);
  });
  return {
    model: { kind: 'lru-cache', capacity: p.capacity, entries },
    summary: { size: entries.length, hits, misses, evictions: evicted.length, evicted },
    warnings: [],
  };
}

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildSkipList(p: {
  keys: Key[];
  maxLevel: number;
  seed: number;
  heights?: number[] | undefined;
}): Built<SkipModel> {
  sameType(p.keys.map((key, i) => ({ path: `params.keys[${i}]`, key })));
  if (p.heights && p.heights.length !== p.keys.length)
    throw invalid('params.heights', `${p.keys.length} items (one per key)`, p.heights.length);
  p.heights?.forEach((h, i) => {
    if (h > p.maxLevel)
      throw invalid(`params.heights[${i}]`, `at most maxLevel (${p.maxLevel})`, h);
  });
  const rnd = mulberry32(p.seed);
  const w = new Warnings();
  const seen = new Set<Key>();
  const pairs: { key: Key; h: number }[] = [];
  p.keys.forEach((k, i) => {
    if (seen.has(k)) return w.add(`params.keys[${i}]: key ${brief(k)} already present; ignored`);
    seen.add(k);
    let h = p.heights ? p.heights[i]! : 1;
    if (!p.heights) while (h < p.maxLevel && rnd() < 0.5) h++;
    pairs.push({ key: k, h });
  });
  pairs.sort((a, b) => cmpKeys(a.key, b.key));
  return {
    model: {
      kind: 'skip-list',
      keys: pairs.map((x) => x.key),
      heights: pairs.map((x) => x.h),
      levels: Math.max(1, ...pairs.map((x) => x.h)),
    },
    summary: { size: pairs.length, levels: Math.max(1, ...pairs.map((x) => x.h)) },
    warnings: w.done(),
  };
}
