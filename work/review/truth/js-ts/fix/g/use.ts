import { list } from './lib.ts';
export const a = list(1);
export const b = [1].map((x) => { const list = [x]; return list.length; });
export async function dyn(): Promise<number> { return (await import('./lib.ts')).mk(); }
export const sq = [1, 2].map((v) => list(v));
