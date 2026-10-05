// Shared types and limits for the M5 data-structure and trace builders. Pure: no fs, no value imports of
// errors.ts (the tool layer converts ModelError into DiagramError).
import { cleanLabel } from '../render/labels.ts';

export type Key = string | number;

export type ModelErrorCode = 'INVALID_INPUT' | 'LIMIT_EXCEEDED';

export class ModelError extends Error {
  code: ModelErrorCode;
  path: string | undefined;
  expected: string | undefined;
  got: unknown;
  hint: string | undefined;
  constructor(
    code: ModelErrorCode,
    message: string,
    d: { path?: string; expected?: string; got?: unknown; hint?: string } = {},
  ) {
    super(message);
    this.name = 'ModelError';
    this.code = code;
    this.path = d.path;
    this.expected = d.expected;
    this.got = d.got;
    this.hint = d.hint;
  }
}

export const invalid = (path: string, expected: string, got: unknown, hint?: string): ModelError =>
  new ModelError('INVALID_INPUT', `${path}: expected ${expected}`, {
    path,
    expected,
    got,
    ...(hint ? { hint } : {}),
  });

export const limit = (what: string, got: number, max: number, hint: string): ModelError =>
  new ModelError('LIMIT_EXCEEDED', `${what} ${got} exceeds limit ${max}`, {
    expected: `<= ${max}`,
    got,
    hint,
  });

/** Size caps (also documented in docs/knowledge/spec/render_data_structure.md). */
export const CAPS = {
  array: 200,
  list: 60,
  linear: 200,
  linearOps: 200,
  treeKeys: 200,
  treeOps: 400,
  heap: 200,
  trieWords: 100,
  trieNodes: 400,
  btreeKeys: 200,
  segLeaves: 64,
  graphNodes: 60,
  matrixNodes: 40,
  graphEdges: 300,
  ufElements: 100,
  ufOps: 200,
  hashKeys: 200,
  hashCapacity: 64,
  lruOps: 200,
  lruCapacity: 32,
  skipKeys: 100,
  /** Whole-run caps for traces. */
  frames: 1000,
  calls: 127,
  dpCells: 400,
  events: 400,
  sortValues: 32,
  traceNodes: 60,
  traceEdges: 300,
} as const;

/** Display text of a key (-0 prints as 0). */
export const keyText = (k: Key): string =>
  typeof k === 'number' ? (Object.is(k, -0) ? '0' : String(k)) : k;

/** Total order over keys of one type: numbers numerically, strings by UTF-16 code units. */
export const cmpKeys = (a: Key, b: Key): number => (a < b ? -1 : a > b ? 1 : 0);

export interface Built<M> {
  model: M;
  summary: Record<string, unknown>;
  warnings: string[];
}

/** Warning collector with a cap so adversarial input cannot flood the result. */
export class Warnings {
  list: string[] = [];
  extra = 0;
  add(msg: string): void {
    if (this.list.length < 20) this.list.push(msg);
    else this.extra++;
  }
  done(): string[] {
    return this.extra ? [...this.list, `... and ${this.extra} more`] : this.list;
  }
}

/** A short, safe rendering of a key for warning text. */
export const brief = (k: Key): string => {
  const s = keyText(k);
  return JSON.stringify(s.length > 24 ? `${s.slice(0, 24)}...` : s);
};

/** Text that is safe inside XML: control, bidi, zero-width, noncharacters and lone surrogates become spaces. */
export function safeText(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    const bad =
      (c >= 0xd800 && c <= 0xdfff) ||
      (c >= 0x80 && c <= 0x9f) ||
      (c >= 0xfdd0 && c <= 0xfdef) ||
      (c & 0xfffe) === 0xfffe ||
      (c >= 0xe0000 && c <= 0xe007f);
    out += bad ? ' ' : ch;
  }
  return cleanLabel(out);
}
