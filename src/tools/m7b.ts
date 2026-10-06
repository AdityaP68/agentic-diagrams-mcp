// Tools owned by milestone M7B: analyze_calls and analyze_types.
import type { ToolContext } from './context.ts';
import { register as registerCalls } from './analyze-calls.ts';
import { register as registerTypes } from './analyze-types.ts';

export function register(ctx: ToolContext): void {
  registerCalls(ctx);
  registerTypes(ctx);
}
