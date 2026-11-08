import { Dep } from './dep.ts';
export interface Base { id: string; }
export interface Mid extends Base { name: string; abstract?: boolean; dep: Dep; }
export class Impl implements Mid { id = 'x'; name = 'y'; abstract = true; dep = new Dep(); run(): void {} }
export function afterError(): number { return helper(); }
function helper(): number { return 1; }
