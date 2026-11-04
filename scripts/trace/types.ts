// Shared shapes for the tool-call tracer (plan: docs/plans/docs-trace.md, spec: docs/plans/docs-site.md 5.1).

export type Stage = 'inventory' | 'generate' | 'review' | 'fix';
export type Label = 'right' | 'wrong' | 'avoidable' | 'unplaced';

export interface TurnTokens {
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
}

/** One tool call. Holds no prompt text, file contents or result text. */
export interface TraceCall {
  /** 0-based order within the whole trace (main first, then subagents in file-name order). */
  seq: number;
  /** `main` or the subagent's description from its .meta.json. */
  role: string;
  stage: Stage;
  tool: string;
  /** sha256 of the canonical JSON of the input, first 12 hex chars. */
  argHash: string;
  /** A file path (Read/Edit/Write/Grep path) or the MCP tool name; null when the input has neither. */
  target: string | null;
  resultBytes: number;
  error: string | null;
  /** The turn's tokens split evenly over the tool calls in that turn (rounded down). */
  tokens: TurnTokens;
  /** Milliseconds from the tool_use line to its tool_result line; null when unknown. */
  ms: number | null;
  label: Label;
  /** null when no delivered list was given. */
  used: boolean | null;
}

export type PromptKind = 'user' | 'agent-task' | 'agent-message' | 'tool-input' | 'skill-args';

/** One prompt or input, kept in prompts.jsonl, never in calls.jsonl. */
export interface PromptRecord {
  kind: PromptKind;
  from: string;
  to: string;
  stage: Stage;
  /** Ledger task id when known. */
  task: string | null;
  /** argHash of the call it belongs to; null for owner messages. */
  callHash: string | null;
  ts: string | null;
  hash: string;
  chars: number;
  text: string;
}

export interface SubagentInput {
  /** File name, e.g. agent-a5a0af.jsonl (used for ordering). */
  name: string;
  text: string;
  /** Parsed .meta.json (`description`, `agentType`); may be missing. */
  meta: { description?: string; agentType?: string } | null;
}

export interface RedundantPattern {
  pattern:
    'reread-same-agent' | 'same-hash' | 'rerender-no-change' | 'failed-retry' | 'cross-agent-read';
  /** What repeats: a path or a tool name. */
  subject: string;
  count: number;
  tokens: number;
}
