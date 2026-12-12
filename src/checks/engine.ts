// Shared check engine: pure rules over a prepared input, emitted into one list, then sorted, counted and cut.
// A finding only ever holds a fixed code, a severity word, a fixed hint and paths built from field names and numeric
// indexes: no value of the checked document reaches it. Contract: docs/knowledge/spec/lifecycle.md sections 3 and 6.

export type Severity = 'error' | 'warn' | 'info';

export interface Finding {
  code: string;
  severity: Severity;
  path: string;
  related?: string[];
  hint: string;
}

/**
 * What every rule is handed: the checked document's lists and optional audience (the engine reads only these). A
 * document without `states` and `transitions` (a canvas) passes `RunOptions.cap` instead.
 */
export interface CheckInput {
  states?: readonly unknown[];
  transitions?: readonly unknown[];
  audience?: string | undefined;
  [key: string]: unknown;
}

/** The only way a rule reports: a path and, optionally, related paths. */
export type Emit = (path: string, related?: readonly string[]) => void;

export interface Rule<I extends CheckInput = CheckInput> {
  code: string;
  severity: Severity;
  hint: string;
  audiences?: readonly string[];
  /** `expired()` is true once the time slice is spent (checked every 1,024 calls); a rule then returns early. */
  run(input: I, emit: Emit, expired: () => boolean): void;
}

export interface RunOptions {
  /** Absolute time, in the units of `now`, after which no further rule starts. */
  deadline: number;
  now?: () => number;
  /** Most findings one rule may emit (default: the input's states plus transitions); a rule past it adds `checks-incomplete`. */
  cap?: number;
}

export const INCOMPLETE_CODE = 'checks-incomplete';
export const INCOMPLETE_HINT = 'Checks stopped at the time limit; the picture is complete.';
const DEFAULT_AUDIENCE = 'engineer';
const CLOCK_STEPS = 1024;
const SEP = String.fromCodePoint(0);

/** Run the rules in list order; returns the findings in emission order plus at most one `checks-incomplete`. */
export function runChecks<I extends CheckInput>(
  rules: readonly Rule<I>[],
  input: I,
  opts: RunOptions,
): Finding[] {
  const now = opts.now ?? Date.now;
  const audience = input.audience ?? DEFAULT_AUDIENCE;
  const cap = opts.cap ?? (input.states?.length ?? 0) + (input.transitions?.length ?? 0);
  const seen = new Set<string>();
  for (const r of rules) {
    if (seen.has(r.code)) throw new Error(`duplicate check code: ${r.code}`);
    seen.add(r.code);
  }
  const out: Finding[] = [];
  let incomplete = false;
  for (const rule of rules) {
    if (now() >= opts.deadline) {
      incomplete = true;
      break;
    }
    if (rule.audiences !== undefined && !rule.audiences.includes(audience)) continue;
    let emitted = 0;
    let steps = 0;
    let expired = false;
    const emit: Emit = (path, related) => {
      if (emitted >= cap) {
        incomplete = true;
        return;
      }
      emitted++;
      out.push({
        code: rule.code,
        severity: rule.severity,
        path,
        ...(related !== undefined ? { related: [...related] } : {}),
        hint: rule.hint,
      });
    };
    const tick = (): boolean => {
      if (expired) return true;
      if (++steps % CLOCK_STEPS === 0 && now() >= opts.deadline) {
        expired = true;
        incomplete = true;
      }
      return expired;
    };
    rule.run(input, emit, tick);
  }
  if (incomplete)
    out.push({ code: INCOMPLETE_CODE, severity: 'info', path: '(root)', hint: INCOMPLETE_HINT });
  return out;
}

const RANK: Record<Severity, number> = { error: 0, warn: 1, info: 2 };

/** Digit runs and other runs of a path, without a regex. */
function segments(path: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (let i = 1; i <= path.length; i++) {
    const isDigit = (k: number): boolean => {
      const c = path.charCodeAt(k);
      return c >= 48 && c <= 57;
    };
    if (i === path.length || isDigit(i) !== isDigit(i - 1)) {
      out.push(path.slice(start, i));
      start = i;
    }
  }
  return out;
}
const isNum = (s: string): boolean => {
  const c = s.charCodeAt(0);
  return c >= 48 && c <= 57;
};

/** Path order: every `[n]` index compared as a number, everything else in code-unit order. */
export function comparePaths(a: string, b: string): number {
  if (a === b) return 0;
  const sa = segments(a);
  const sb = segments(b);
  const n = Math.min(sa.length, sb.length);
  for (let i = 0; i < n; i++) {
    const x = sa[i]!;
    const y = sb[i]!;
    if (x === y) continue;
    if (isNum(x) && isNum(y)) {
      const nx = x.replace(/^0+(?=\d)/, '');
      const ny = y.replace(/^0+(?=\d)/, '');
      if (nx.length !== ny.length) return nx.length - ny.length;
      if (nx !== ny) return nx < ny ? -1 : 1;
      continue;
    }
    return x < y ? -1 : 1;
  }
  return sa.length - sb.length || (a < b ? -1 : a > b ? 1 : 0);
}

function compareFindings(a: Finding, b: Finding): number {
  if (a.severity !== b.severity) return RANK[a.severity] - RANK[b.severity];
  if (a.code !== b.code) return a.code < b.code ? -1 : 1;
  const p = comparePaths(a.path, b.path);
  if (p !== 0) return p;
  const ra = a.related?.join(SEP) ?? '';
  const rb = b.related?.join(SEP) ?? '';
  return ra === rb ? 0 : ra < rb ? -1 : 1;
}

export interface Summary {
  counts: { error: number; warn: number; info: number };
  items: Finding[];
  total: number;
}

/** Counts every finding, then keeps the first `limit` in sort order; depends only on the multiset of findings. */
export function summarize(findings: readonly Finding[], limit: number): Summary {
  const counts = { error: 0, warn: 0, info: 0 };
  for (const f of findings) counts[f.severity]++;
  const items = [...findings].sort(compareFindings).slice(0, Math.max(0, limit));
  return {
    counts,
    items: items.map((f) => ({
      code: f.code,
      severity: f.severity,
      path: f.path,
      ...(f.related !== undefined ? { related: [...f.related] } : {}),
      hint: f.hint,
    })),
    total: findings.length,
  };
}
