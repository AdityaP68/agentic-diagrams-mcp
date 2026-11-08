import { valueOf, toString2, list, hasOwnProperty, isPrototypeOf } from './lib.ts';
export function callsValueOf(): number { return valueOf(1); }
export function callsToString2(): number { return toString2(1); }
export function callsHasOwn(): number { return hasOwnProperty(1) + isPrototypeOf(1); }
export const top = list(1);
export function other(items: number[]): number[] {
  return items.map((x) => { const list = [x]; return list.length; });
}
export function inner(): number {
  const g = (list: number[]) => list.length;
  return g([1]);
}
export function usesListOutside(): number { return list(2); }
