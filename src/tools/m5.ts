// Tools owned by milestone M5 (data structures and algorithm traces).
import type { ToolContext } from './context.ts';
import { register as renderAlgorithmTrace } from './render-algorithm-trace.ts';
import { register as renderDataStructure } from './render-data-structure.ts';

export function register(ctx: ToolContext): void {
  renderDataStructure(ctx);
  renderAlgorithmTrace(ctx);
}
