// Structured errors the model can act on. Tool handlers never leak stack traces or file contents.
import type { z } from 'zod';
import { unknownFieldHint } from './ir/allowed-keys.ts';

export type ErrorCode =
  | 'INVALID_INPUT'
  | 'PATH_DENIED'
  | 'NOT_FOUND'
  | 'LIMIT_EXCEEDED'
  | 'TIMEOUT'
  | 'CANCELLED'
  | 'NOT_IMPLEMENTED'
  | 'INTERNAL';

export interface ErrorDetail {
  /** JSON-path-like location in the input, e.g. `nodes[3].id`. */
  path?: string;
  /** 1-based line when the input is text source. */
  line?: number;
  expected?: string;
  got?: unknown;
  hint?: string;
}

// Written without parameter properties so it also runs under Node's type stripping (render workers import it).
export class DiagramError extends Error {
  readonly code: ErrorCode;
  readonly detail: ErrorDetail;
  readonly issues: ErrorDetail[];
  constructor(
    code: ErrorCode,
    message: string,
    detail: ErrorDetail = {},
    issues: ErrorDetail[] = [],
  ) {
    super(message);
    this.code = code;
    this.detail = detail;
    this.issues = issues;
    this.name = 'DiagramError';
  }
}

const SAFE_GOT_MAX = 80;

/** Bounded, JSON-safe rendering of an offending value (never echoes large content). */
export function safeGot(v: unknown): unknown {
  if (v === undefined) return 'undefined';
  if (typeof v === 'string')
    return v.length > SAFE_GOT_MAX ? `${v.slice(0, SAFE_GOT_MAX)}…(${v.length} chars)` : v;
  if (Array.isArray(v)) return `array(${v.length})`;
  if (v && typeof v === 'object') return 'object';
  return v;
}

export function pathToString(path: ReadonlyArray<PropertyKey>): string {
  let s = '';
  for (const p of path) s += typeof p === 'number' ? `[${p}]` : s ? `.${String(p)}` : String(p);
  return s || '(root)';
}

function valueAt(input: unknown, path: ReadonlyArray<PropertyKey>): unknown {
  let cur: unknown = input;
  for (const p of path) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<PropertyKey, unknown>)[p];
  }
  return cur;
}

/** Map a zod error to per-issue details (path, expected, got). With `schema`, unknown keys list the allowed ones. */
export function issuesFromZod(err: z.ZodError, input: unknown, schema?: z.ZodType): ErrorDetail[] {
  return err.issues.map((i) => {
    const issue = i as { expected?: unknown; message: string; path: PropertyKey[] };
    return {
      path: pathToString(i.path),
      expected: typeof issue.expected === 'string' ? issue.expected : issue.message,
      got: safeGot(valueAt(input, i.path)),
      hint:
        schema && i.code === 'unrecognized_keys' ? unknownFieldHint(schema, i.path) : issue.message,
    };
  });
}

export function invalidInput(
  err: z.ZodError,
  input: unknown,
  what = 'input',
  schema?: z.ZodType,
): DiagramError {
  const issues = issuesFromZod(err, input, schema);
  const first = issues[0];
  return new DiagramError(
    'INVALID_INPUT',
    `Invalid ${what}: ${issues.length} issue(s); first at ${first?.path}: ${first?.hint}`,
    first ?? {},
    issues.slice(0, 50),
  );
}

export interface ToolResult {
  [key: string]: unknown;
  isError?: boolean;
  content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[];
  structuredContent?: Record<string, unknown>;
}

export function ok(structured: Record<string, unknown>, text?: string): ToolResult {
  return {
    content: [{ type: 'text', text: text ?? JSON.stringify(structured) }],
    structuredContent: structured,
  };
}

/** Convert anything thrown into an MCP tool error result. Unknown errors become a generic INTERNAL error. */
export function toToolResult(e: unknown): ToolResult {
  let body: Record<string, unknown>;
  if (e instanceof DiagramError) {
    body = {
      code: e.code,
      message: e.message,
      ...e.detail,
      ...(e.issues.length ? { issues: e.issues } : {}),
    };
  } else {
    // Details go to stderr only (stdout is the protocol channel); the client gets no internals.
    process.stderr.write(
      `[diagram-mcp] internal error: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`,
    );
    body = { code: 'INTERNAL', message: 'Internal error; see server stderr.' };
  }
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify({ error: body }) }],
    structuredContent: { error: body },
  };
}
