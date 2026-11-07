// Transcript builders for the tool-call tracer tests (spec: docs/plans/docs-trace.md). No implementation imports.
import type { Label, Stage, SubagentInput, TraceCall } from '../../scripts/trace/types.ts';

export interface Usage {
  input_tokens: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
  output_tokens: number;
}

export const DEFAULT_USAGE: Usage = {
  input_tokens: 10,
  cache_creation_input_tokens: 20,
  cache_read_input_tokens: 5,
  output_tokens: 30,
};

export const T0 = Date.parse('2026-11-04T10:00:00.000Z');
export const iso = (ms: number): string => new Date(T0 + ms).toISOString();

export const mcp = (name: string): string => `mcp__diagram-mcp__${name}`;

export const jsonl = (lines: unknown[]): string =>
  lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n';

export interface ToolUse {
  id: string;
  name: string;
  input: unknown;
}

/** One assistant line (a streamed snapshot of a turn). */
export function assistantLine(o: {
  requestId: string;
  tsMs: number;
  tools: ToolUse[];
  usage?: Partial<Usage>;
  text?: string;
  sidechain?: boolean;
}): Record<string, unknown> {
  const content: unknown[] = [];
  if (o.text !== undefined) content.push({ type: 'text', text: o.text });
  for (const t of o.tools)
    content.push({ type: 'tool_use', id: t.id, name: t.name, input: t.input });
  return {
    type: 'assistant',
    requestId: o.requestId,
    timestamp: iso(o.tsMs),
    isSidechain: o.sidechain ?? false,
    message: { id: `msg_${o.requestId}`, content, usage: { ...DEFAULT_USAGE, ...o.usage } },
  };
}

export function resultLine(o: {
  toolUseId: string;
  tsMs: number;
  text?: string;
  asString?: boolean;
  isError?: boolean;
}): Record<string, unknown> {
  const text = o.text ?? 'ok';
  const block: Record<string, unknown> = {
    type: 'tool_result',
    tool_use_id: o.toolUseId,
    content: o.asString ? text : [{ type: 'text', text }],
  };
  if (o.isError !== undefined) block.is_error = o.isError;
  return { type: 'user', timestamp: iso(o.tsMs), message: { role: 'user', content: [block] } };
}

export function ownerLine(text: string, tsMs = 0, asBlocks = false): Record<string, unknown> {
  return {
    type: 'user',
    timestamp: iso(tsMs),
    message: { role: 'user', content: asBlocks ? [{ type: 'text', text }] : text },
  };
}

export interface Step {
  tool: string;
  input: Record<string, unknown>;
  /** Result text; null = no result line at all. */
  result?: string | null;
  error?: boolean;
  usage?: Partial<Usage>;
  /** Time from tool_use to tool_result (default 1000). */
  ms?: number;
}

/** One turn per step, each with its own requestId; clock advances. `prefix` keeps ids unique across files. */
export function transcript(
  steps: Step[],
  o: { prefix?: string; ownerFirst?: string } = {},
): string {
  const p = o.prefix ?? 'm';
  const lines: unknown[] = [];
  let t = 0;
  if (o.ownerFirst !== undefined) lines.push(ownerLine(o.ownerFirst, t));
  steps.forEach((s, i) => {
    const id = `toolu_${p}${i}`;
    t += 500;
    lines.push(
      assistantLine({
        requestId: `req_${p}${i}`,
        tsMs: t,
        tools: [{ id, name: s.tool, input: s.input }],
        usage: s.usage,
      }),
    );
    const ms = s.ms ?? 1000;
    t += ms;
    if (s.result !== null) {
      lines.push(resultLine({ toolUseId: id, tsMs: t, text: s.result ?? 'ok', isError: s.error }));
    }
  });
  return jsonl(lines);
}

export function sub(name: string, description: string | null, text: string): SubagentInput {
  return { name, text, meta: description === null ? null : { description } };
}

export const read = (file_path: string): Step => ({ tool: 'Read', input: { file_path } });
export const edit = (file_path: string): Step => ({
  tool: 'Edit',
  input: { file_path, old_string: 'a', new_string: 'b' },
});
export const write = (file_path: string): Step => ({
  tool: 'Write',
  input: { file_path, content: 'x' },
});
export const grep = (pattern: string, path?: string): Step => ({
  tool: 'Grep',
  input: path === undefined ? { pattern } : { pattern, path },
});
export const bash = (command: string): Step => ({ tool: 'Bash', input: { command } });
export const analyze = (name = 'analyze_imports'): Step => ({
  tool: mcp(name),
  input: { root: '/repo/src' },
});

let counter = 0;
/** Build a TraceCall directly (for modules that take calls, not transcripts). */
export type CallInit = Partial<Omit<TraceCall, 'tokens'>> & {
  tokens?: Partial<TraceCall['tokens']>;
};
export function mkCall(p: CallInit = {}): TraceCall {
  const { tokens, ...rest } = p;
  const seq = rest.seq ?? counter++;
  return {
    seq,
    role: 'main',
    stage: 'generate' as Stage,
    tool: 'Read',
    argHash: `h${String(seq).padStart(11, '0')}`,
    target: null,
    resultBytes: 0,
    error: null,
    ms: null,
    label: 'unplaced' as Label,
    used: null,
    ...rest,
    tokens: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, ...tokens },
  };
}

/** Build several calls with seq 0..n-1. */
export function mkCalls(ps: CallInit[]): TraceCall[] {
  return ps.map((p, i) => mkCall({ ...p, seq: i }));
}

// ---- performance and task-class helpers (docs/plans/docs-trace.md addendum) ----

let timedCounter = 0;
/** The tool_use line and its tool_result line at exact times (ms after T0). */
export function timedCall(o: {
  name: string;
  input?: Record<string, unknown>;
  useMs: number;
  resMs: number | null;
  isError?: boolean;
  sidechain?: boolean;
  id?: string;
}): Record<string, unknown>[] {
  const n = timedCounter++;
  const id = o.id ?? `toolu_t${n}`;
  const out: Record<string, unknown>[] = [
    assistantLine({
      requestId: `req_t${n}`,
      tsMs: o.useMs,
      tools: [{ id, name: o.name, input: o.input ?? { root: '/repo/src' } }],
      sidechain: o.sidechain,
    }),
  ];
  if (o.resMs !== null) {
    out.push(resultLine({ toolUseId: id, tsMs: o.resMs, isError: o.isError }));
  }
  return out;
}

/** One line of the server's index.jsonl / failures.jsonl; `tsMs` is on the T0 clock. */
export function srvRec(o: {
  tsMs: number;
  tool: string;
  ms?: number;
  ok?: boolean;
  nodes?: number;
  edges?: number;
}): Record<string, unknown> {
  const rec: Record<string, unknown> = {
    v: 1,
    time: new Date(T0 + o.tsMs).toISOString(),
    tool: o.tool,
    ok: o.ok ?? true,
    ms: o.ms ?? 100,
    input: { root: '/repo/src' },
    files: [],
  };
  if (o.ok === false) rec.error = 'boom';
  if (o.nodes !== undefined || o.edges !== undefined) {
    const stats: Record<string, number> = {};
    if (o.nodes !== undefined) stats.nodes = o.nodes;
    if (o.edges !== undefined) stats.edges = o.edges;
    rec.stats = stats;
  }
  return rec;
}
