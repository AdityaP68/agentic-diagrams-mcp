// Array, linked lists, stack, queue, deque. Pure.
import { CAPS, invalid, limit, type Built, type Key, Warnings } from '../common.ts';
import type { ArrayModel, LinearModel, ListModel } from '../model.ts';
import { fields, type RawOp } from './ops.ts';

interface ArrayParams {
  values: Key[];
  highlight: number[];
  pointers: { label: string; index: number }[];
}

export function buildArray(p: ArrayParams): Built<ArrayModel> {
  const n = p.values.length;
  p.highlight.forEach((h, i) => {
    if (h >= n) throw invalid(`params.highlight[${i}]`, `an index below ${n}`, h);
  });
  p.pointers.forEach((q, i) => {
    if (q.index >= n) throw invalid(`params.pointers[${i}].index`, `an index below ${n}`, q.index);
  });
  return {
    model: {
      kind: 'array',
      values: p.values,
      highlight: [...new Set(p.highlight)].sort((a, b) => a - b),
      pointers: p.pointers,
    },
    summary: { size: n, removed: [] },
    warnings: [],
  };
}

interface ListParams {
  values: Key[];
  ops: RawOp[];
}
const grow = (len: number, cap: number, path: string, what: string) => {
  if (len >= cap) throw limit(`${what} size`, len + 1, cap, `at most ${cap} elements; ${path}`);
};

export function buildList(kind: ListModel['kind'], p: ListParams): Built<ListModel> {
  const arr = [...p.values];
  const removed: Key[] = [];
  p.ops.forEach((o, i) => {
    const path = `params.ops[${i}]`;
    const empty = () => {
      throw invalid(path, 'a non-empty list', 'empty list', `op "${o.op}" on an empty list`);
    };
    switch (o.op) {
      case 'push_front':
      case 'push_back':
        fields(o, i, ['value']);
        grow(arr.length, CAPS.list, path, 'list');
        if (o.op === 'push_front') arr.unshift(o.value!);
        else arr.push(o.value!);
        break;
      case 'insert':
        fields(o, i, ['index', 'value']);
        if (o.index! > arr.length)
          throw invalid(
            path,
            `an index in 0..${arr.length}`,
            o.index,
            'params.ops[].index is out of range',
          );
        grow(arr.length, CAPS.list, path, 'list');
        arr.splice(o.index!, 0, o.value!);
        break;
      case 'remove':
        fields(o, i, ['index']);
        if (o.index! >= arr.length)
          throw invalid(
            path,
            `an index in 0..${arr.length - 1}`,
            o.index,
            'params.ops[].index is out of range',
          );
        removed.push(arr.splice(o.index!, 1)[0]!);
        break;
      case 'pop_front':
        fields(o, i, []);
        if (!arr.length) empty();
        removed.push(arr.shift()!);
        break;
      case 'pop_back':
        fields(o, i, []);
        if (!arr.length) empty();
        removed.push(arr.pop()!);
        break;
    }
  });
  return { model: { kind, values: arr }, summary: { size: arr.length, removed }, warnings: [] };
}

export function buildLinear(kind: LinearModel['kind'], p: ListParams): Built<LinearModel> {
  const arr = [...p.values]; // stack: bottom..top; queue/deque: front..back
  const removed: Key[] = [];
  const w = new Warnings();
  p.ops.forEach((o, i) => {
    const path = `params.ops[${i}]`;
    const push = (front: boolean) => {
      fields(o, i, ['value']);
      grow(arr.length, CAPS.linear, path, kind);
      if (front) arr.unshift(o.value!);
      else arr.push(o.value!);
    };
    const pop = (front: boolean) => {
      fields(o, i, []);
      if (!arr.length)
        throw invalid(
          path,
          `a non-empty ${kind}`,
          'empty',
          `${kind === 'stack' ? 'stack underflow' : `${kind} underflow`}: "${o.op}" on an empty ${kind}`,
        );
      removed.push(front ? arr.shift()! : arr.pop()!);
    };
    switch (o.op) {
      case 'push':
      case 'push_back':
      case 'enqueue':
        push(false);
        break;
      case 'push_front':
        push(true);
        break;
      case 'pop':
      case 'pop_back':
        pop(false);
        break;
      case 'dequeue':
      case 'pop_front':
        pop(true);
        break;
    }
  });
  return {
    model: { kind, values: arr },
    summary: { size: arr.length, removed },
    warnings: w.done(),
  };
}
