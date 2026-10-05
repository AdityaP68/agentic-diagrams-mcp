// Built-in recursive programs (shared by recursion-tree and call-stack-snapshot): the call tree. Pure.
import { CAPS, limit } from '../common.ts';
import type { Call } from './types.ts';

export interface ProgramParams {
  fn: 'fibonacci' | 'factorial' | 'gcd' | 'hanoi' | 'merge-sort';
  n?: number;
  memo?: boolean;
  a?: number;
  b?: number;
  values?: number[];
}

const HINTS: Record<string, string> = {
  fibonacci: 'use memo: true or a smaller n',
  hanoi: 'use a smaller n',
  'merge-sort': 'use fewer values (at most 64 values give 127 calls)',
  factorial: 'use a smaller n',
  gcd: 'use smaller numbers',
};

export function runProgram(p: ProgramParams): { calls: Call[]; result: string } {
  const calls: Call[] = [];
  const enter = (name: string, args: string, parent: number): number => {
    if (calls.length >= CAPS.calls)
      throw limit(
        'recursive calls',
        calls.length + 1,
        CAPS.calls,
        HINTS[p.fn] ?? 'use smaller input',
      );
    const id = calls.length;
    calls.push({ name, args, parent, children: [], last: id, result: '' });
    if (parent >= 0) calls[parent]!.children.push(id);
    return id;
  };
  const leave = (id: number, result: string) => {
    const c = calls[id]!;
    c.result = result;
    c.last = calls.length - 1;
  };
  let result = '';
  switch (p.fn) {
    case 'fibonacci': {
      const cache = new Map<number, number>();
      const f = (n: number, parent: number): number => {
        const id = enter('fib', String(n), parent);
        let r: number;
        if (n < 2) r = n;
        else if (p.memo && cache.has(n)) {
          calls[id]!.hit = true;
          r = cache.get(n)!;
        } else {
          r = f(n - 1, id) + f(n - 2, id);
          if (p.memo) cache.set(n, r);
        }
        leave(id, String(r));
        return r;
      };
      result = String(f(p.n!, -1));
      break;
    }
    case 'factorial': {
      const f = (n: number, parent: number): bigint => {
        const id = enter('fact', String(n), parent);
        const r = n <= 1 ? 1n : BigInt(n) * f(n - 1, id);
        leave(id, r.toString());
        return r;
      };
      result = f(p.n!, -1).toString();
      break;
    }
    case 'gcd': {
      const g = (a: number, b: number, parent: number): number => {
        const id = enter('gcd', `${a}, ${b}`, parent);
        const r = b === 0 ? a : g(b, a % b, id);
        leave(id, String(r));
        return r;
      };
      result = String(g(p.a!, p.b!, -1));
      break;
    }
    case 'hanoi': {
      const h = (n: number, from: string, to: string, via: string, parent: number): number => {
        const id = enter('hanoi', `${n}, ${from}, ${to}, ${via}`, parent);
        let moves = 0;
        if (n > 0) {
          moves = h(n - 1, from, via, to, id) + 1 + h(n - 1, via, to, from, id);
        }
        leave(id, String(moves));
        return moves;
      };
      result = String(h(p.n!, 'A', 'C', 'B', -1));
      break;
    }
    case 'merge-sort': {
      const v = p.values!;
      const ms = (lo: number, hi: number, parent: number): number[] => {
        const id = enter('sort', `${lo}..${hi}`, parent);
        let out: number[];
        if (lo === hi) out = [v[lo]!];
        else {
          const mid = lo + ((hi - lo + 1) >> 1) - 1; // left half is floor(len/2) elements
          const l = ms(lo, mid, id);
          const r = ms(mid + 1, hi, id);
          out = [];
          let i = 0;
          let j = 0;
          while (i < l.length && j < r.length) out.push(l[i]! <= r[j]! ? l[i++]! : r[j++]!);
          while (i < l.length) out.push(l[i++]!);
          while (j < r.length) out.push(r[j++]!);
        }
        leave(id, `[${out.join(', ')}]`);
        return out;
      };
      ms(0, v.length - 1, -1);
      result = calls[0]!.result;
      break;
    }
  }
  return { calls, result };
}

export const callLabel = (c: Call): string => `${c.name}(${c.args})`;
