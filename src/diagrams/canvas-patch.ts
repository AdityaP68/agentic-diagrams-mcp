// Patch ops of the canvas kind (spec section 2): set, add, delete and move by id on a base spec. Pure: no file access, the
// base is never changed (a deep copy is edited), and an issue holds a path and fixed words, never a value of the spec or
// of the ops. Item and field values are validated afterwards, as part of the merged spec, by `parseCanvas`.
import type { Issue } from './common.ts';
import { COLLECTIONS, MAX_OPS, safeKey, type CanvasSpec, type Collection } from './canvas.ts';

export type PatchResult =
  | { ok: true; spec: CanvasSpec; applied: number; removedEdges: number }
  | { ok: false; issues: Issue[] };

type Item = Record<string, unknown> & { id: string };
type Work = Record<Collection, Item[]>;

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
/** Keys that would reach the prototype of a plain object. */
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
const forbiddenKey = (o: Record<string, unknown>): string | undefined =>
  Object.keys(o)
    .filter((k) => FORBIDDEN.has(k))
    .sort(cmp)[0];
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Fields a `set` may touch, per collection (`id` never), and those that cannot be removed with null. */
const FIELDS: Record<Collection, readonly string[]> = {
  rows: ['label', 'color'],
  columns: ['label'],
  boxes: [
    'row',
    'col',
    'rowSpan',
    'colSpan',
    'label',
    'body',
    'shape',
    'color',
    'strong',
    'dashed',
  ],
  edges: ['from', 'to', 'label', 'style', 'color', 'head', 'tail', 'route', 'exit', 'enter'],
  zones: ['label', 'rows', 'cols', 'color'],
  legend: ['label', 'color', 'style', 'shape', 'strong'],
};
const REQUIRED: Record<Collection, readonly string[]> = {
  rows: [],
  columns: [],
  boxes: ['row', 'col', 'label'],
  edges: ['from', 'to'],
  zones: ['rows', 'cols'],
  legend: ['label'],
};
const OP_KEYS: Record<string, readonly string[]> = {
  set: ['op', 'id', 'fields'],
  add: ['op', 'in', 'item', 'after'],
  delete: ['op', 'id'],
  move: ['op', 'id', 'after'],
};
const NEEDED: Record<string, readonly string[]> = {
  set: ['id', 'fields'],
  add: ['in', 'item'],
  delete: ['id'],
  move: ['id', 'after'],
};

const fail = (path: string, expected: string, got: string): PatchResult => ({
  ok: false,
  issues: [{ path, expected, got }],
});

/** Where an id lives right now: its collection and index (one namespace, so at most one place). */
function locate(work: Work, id: string): { coll: Collection; index: number } | undefined {
  for (const coll of COLLECTIONS) {
    const index = work[coll].findIndex((x) => x.id === id);
    if (index >= 0) return { coll, index };
  }
  return undefined;
}

/** Whether a row or column id is named by a box or by an end of a zone. */
function inUse(work: Work, coll: 'rows' | 'columns', id: string): boolean {
  const key = coll === 'rows' ? 'row' : 'col';
  if (work.boxes.some((b) => b[key] === id)) return true;
  const zkey = coll === 'rows' ? 'rows' : 'cols';
  return work.zones.some((z) => {
    const ends = z[zkey];
    return Array.isArray(ends) && (ends[0] === id || ends[1] === id);
  });
}

export function applyPatch(base: CanvasSpec, ops: unknown): PatchResult {
  if (!Array.isArray(ops) || ops.length < 1)
    return fail('ops', 'a non-empty array of ops', Array.isArray(ops) ? 'array(0)' : typeof ops);
  if (ops.length > MAX_OPS) return fail('ops', `<= ${MAX_OPS} ops`, `array(${ops.length})`);
  const copy = structuredClone(base) as unknown as Record<string, unknown>;
  const work: Work = {
    rows: copy['rows'] as Item[],
    columns: copy['columns'] as Item[],
    boxes: copy['boxes'] as Item[],
    edges: (copy['edges'] as Item[] | undefined) ?? [],
    zones: (copy['zones'] as Item[] | undefined) ?? [],
    legend: (copy['legend'] as Item[] | undefined) ?? [],
  };
  let removedEdges = 0;

  for (let i = 0; i < ops.length; i++) {
    const op: unknown = ops[i];
    const at = (rest: string): string => `ops[${i}]${rest}`;
    if (!isPlain(op)) return fail(at(''), 'an op object', typeof op);
    const kind = op['op'];
    if (typeof kind !== 'string' || !Object.hasOwn(OP_KEYS, kind))
      return fail(at('.op'), 'one of set, add, delete, move', 'unknown op');
    const unknownKey = Object.keys(op)
      .filter((k) => !OP_KEYS[kind]!.includes(k))
      .sort(cmp)[0];
    if (unknownKey !== undefined)
      return fail(at(`.${safeKey(unknownKey)}`), `a key of ${kind}`, 'unknown key');
    for (const key of NEEDED[kind]!)
      if (!Object.hasOwn(op, key)) return fail(at(`.${key}`), `${key} is required`, 'missing');

    if (kind === 'add') {
      const coll = op['in'];
      if (typeof coll !== 'string' || !(COLLECTIONS as readonly string[]).includes(coll))
        return fail(at('.in'), `one of ${COLLECTIONS.join(', ')}`, 'unknown collection');
      const target = work[coll as Collection];
      const item = op['item'];
      if (!isPlain(item)) return fail(at('.item'), 'an object', typeof item);
      const badItemKey = forbiddenKey(item);
      if (badItemKey !== undefined)
        return fail(at(`.item.${badItemKey}`), 'a field of the element', 'reserved key');
      if (typeof item['id'] !== 'string')
        return fail(at('.item.id'), 'a string id', typeof item['id']);
      if (locate(work, item['id']) !== undefined)
        return fail(at('.item.id'), 'an id not used by any element', 'duplicate id');
      let position = target.length;
      if (Object.hasOwn(op, 'after') && op['after'] !== undefined) {
        const after = op['after'];
        if (after === null) position = 0;
        else {
          const k = typeof after === 'string' ? target.findIndex((x) => x.id === after) : -1;
          if (k < 0)
            return fail(at('.after'), `the id of an element of ${coll}`, 'not in that collection');
          position = k + 1;
        }
      }
      // the keys of an added item are written in code-unit order, so the key order of the ops never shows
      const sorted: Record<string, unknown> = {};
      for (const key of Object.keys(item).sort(cmp)) sorted[key] = structuredClone(item[key]);
      target.splice(position, 0, sorted as Item);
      continue;
    }

    const id = op['id'];
    const where = typeof id === 'string' ? locate(work, id) : undefined;
    if (where === undefined) return fail(at('.id'), 'the id of an element', 'unknown id');
    const { coll, index } = where;
    const target = work[coll];

    if (kind === 'set') {
      const fields = op['fields'];
      if (!isPlain(fields)) return fail(at('.fields'), 'an object of fields', typeof fields);
      const badFieldKey = forbiddenKey(fields);
      if (badFieldKey !== undefined)
        return fail(at(`.fields.${badFieldKey}`), `a field of ${coll}`, 'reserved key');
      const el = target[index]!;
      for (const key of Object.keys(fields).sort(cmp)) {
        if (key === 'id') return fail(at('.fields.id'), 'an id is never changed', 'id given');
        if (!FIELDS[coll].includes(key))
          return fail(at(`.fields.${safeKey(key)}`), `a field of ${coll}`, 'unknown field');
        const v = fields[key];
        if (v === null) {
          if (REQUIRED[coll].includes(key))
            return fail(at(`.fields.${safeKey(key)}`), 'a value (this field is required)', 'null');
          delete el[key];
        } else el[key] = structuredClone(v);
      }
    } else if (kind === 'delete') {
      if ((coll === 'rows' || coll === 'columns') && inUse(work, coll, id as string))
        return fail(at('.id'), 'a row or column no box or zone uses', 'in use');
      target.splice(index, 1);
      if (coll === 'boxes') {
        const kept = work.edges.filter((e) => e['from'] !== id && e['to'] !== id);
        removedEdges += work.edges.length - kept.length;
        work.edges = kept;
      }
    } else {
      const after = op['after'];
      if (after !== null && typeof after !== 'string')
        return fail(at('.after'), 'an id or null', typeof after);
      if (typeof after === 'string' && (after === id || !target.some((x) => x.id === after)))
        return fail(at('.after'), `the id of another element of ${coll}`, 'not usable');
      const [moved] = target.splice(index, 1);
      // the index of `after` is read again, the removal may have shifted it
      const to = typeof after === 'string' ? target.findIndex((x) => x.id === after) + 1 : 0;
      target.splice(to, 0, moved!);
    }
  }

  const out: Record<string, unknown> = { ...copy, ...work };
  return { ok: true, spec: out as unknown as CanvasSpec, applied: ops.length, removedEdges };
}
