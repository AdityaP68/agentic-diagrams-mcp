// Helpers for operation lists (shared by the builders). Pure.
import { invalid, type Key } from '../common.ts';

export interface RawOp {
  op: string;
  value?: Key;
  key?: Key;
  index?: number;
  a?: Key;
  b?: Key;
  x?: Key;
}

const FIELDS = ['value', 'key', 'index', 'a', 'b', 'x'] as const;

/** Require `required` fields, allow `optional` ones, reject any other field of the op. */
export function fields(o: RawOp, i: number, required: string[], optional: string[] = []): void {
  const base = `params.ops[${i}]`;
  for (const f of required)
    if ((o as unknown as Record<string, unknown>)[f] === undefined)
      throw invalid(
        `${base}.${f}`,
        f === 'index' ? 'an integer index' : 'a number or string',
        'undefined',
        `op "${o.op}" needs "${f}"`,
      );
  for (const f of FIELDS) {
    if (
      (o as unknown as Record<string, unknown>)[f] !== undefined &&
      !required.includes(f) &&
      !optional.includes(f)
    )
      throw invalid(
        `${base}.${f}`,
        `no "${f}" field`,
        (o as unknown as Record<string, unknown>)[f],
        `op "${o.op}" does not take "${f}"`,
      );
  }
}

/** All items must be of one type (all numbers or all strings), like the first one. */
export function sameType(items: { path: string; key: Key }[]): void {
  const first = items[0];
  if (!first) return;
  const t = typeof first.key;
  for (const it of items)
    if (typeof it.key !== t)
      throw invalid(
        it.path,
        `${t} (same type as ${first.path})`,
        typeof it.key,
        'ordered structures need all keys to be numbers, or all strings',
      );
}

/** keys then op keys, with paths, for the type check. */
export function keyItems(
  keys: Key[],
  ops: RawOp[],
  keyField: 'key' | 'value',
  keyOps: string[],
): { path: string; key: Key }[] {
  const items = keys.map((key, i) => ({
    path: `params.${keyField === 'key' ? 'keys' : 'values'}[${i}]`,
    key,
  }));
  ops.forEach((o, i) => {
    const k = o[keyField];
    if (keyOps.includes(o.op) && k !== undefined)
      items.push({ path: `params.ops[${i}].${keyField}`, key: k });
  });
  return items;
}
