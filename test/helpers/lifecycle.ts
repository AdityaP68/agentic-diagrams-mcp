/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared fixtures and helpers for the lifecycle tests (contract: docs/knowledge/spec/lifecycle.md).
// Everything here is written from the spec text: the fixtures are the spec's own (BASE, CHAIN, FAN, CANARY), the
// expected findings come from an independent oracle that reads the rule table, and the results are read over stdio.
import { readFileSync } from 'node:fs';
import { callTool, errorOf, startServer, type Server } from './draw.ts';

export { errorOf };

export type Audience = 'engineer' | 'business' | 'external';
export const AUDIENCES: Audience[] = ['engineer', 'business', 'external'];

export const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
/** Hostile strings are built from code points (a write hook rewrites unicode escapes in literals). */
export const cp = (...n: number[]): string => String.fromCodePoint(...n);

// ---------- the fixed tables of spec section 4 -------------------------------------------------------------------

export const HINTS: Record<string, string> = {
  'lifecycle-reachable': 'No transition leads to this state from the initial one.',
  'lifecycle-no-dead-end': 'A non-final state needs an outgoing transition, or mark it final.',
  'lifecycle-deterministic': 'Two transitions from this state have the same event and no guard.',
  'lifecycle-guard-overlap':
    'Two transitions from this state have the same event and may both apply; make the guards distinct.',
  'lifecycle-final-marked': 'Mark at least one final state, or give noFinalReason.',
  'lifecycle-trigger-stated': 'Say who or what triggers the transition.',
  'lifecycle-density':
    'More than this audience reads well; split the diagram (a business or external diagram may also switch to the engineer audience), or give densityReason if the size is deliberate.',
  'lifecycle-state-names': 'Name states as nouns or adjectives ("Paid"), not commands.',
  'checks-incomplete': 'Checks stopped at the time limit; the picture is complete.',
  // state-machine-readability spec section 5
  'lifecycle-spine-empty':
    'No happy-path transition leaves the initial state, so nothing is lined up; mark the main path with happy: true.',
  'lifecycle-jump-fallback':
    'Every way into this state is a jump; this one is drawn as a normal arrow so the state stays connected.',
};
export const SEVERITY: Record<string, 'error' | 'warn' | 'info'> = {
  'lifecycle-reachable': 'error',
  'lifecycle-no-dead-end': 'error',
  'lifecycle-deterministic': 'error',
  'lifecycle-guard-overlap': 'warn',
  'lifecycle-final-marked': 'warn',
  'lifecycle-trigger-stated': 'warn',
  'lifecycle-density': 'warn',
  'lifecycle-state-names': 'info',
  'checks-incomplete': 'info',
  'lifecycle-spine-empty': 'warn',
  'lifecycle-jump-fallback': 'info',
};
export const CAPS: Record<Audience, { states: number; transitions: number }> = {
  business: { states: 12, transitions: 16 },
  engineer: { states: 20, transitions: 30 },
  external: { states: 10, transitions: 14 },
};
export const VERBS = new Set(
  'add approve archive assign cancel check confirm create delete deliver do finish get handle make pay process reject remove retry review run send ship start submit update validate verify'.split(
    ' ',
  ),
);
/** Every path of a check item is built from field names and numeric indexes only. */
export const PATH_SHAPE =
  /^(?:\(root\)|states|transitions|states\[\d+\]|states\[\d+\]\.label|transitions\[\d+\]|transitions\[\d+\]\.by|layout\.spine|transitions\[\d+\]\.jump)$/;
export const RELATED_SHAPE = /^transitions\[\d+\]$/;

// ---------- fixtures ---------------------------------------------------------------------------------------------

/** BASE of spec section 5: zero findings for every audience. */
export const base = (audience?: Audience): any => {
  const s: any = {
    title: 'Order statuses',
    subject: 'order',
    initial: 'pending',
    states: [
      { id: 'pending', label: 'Pending' },
      { id: 'paid', label: 'Paid' },
      { id: 'failed', label: 'Payment failed' },
      { id: 'delivered', label: 'Delivered', type: 'final' },
      { id: 'cancelled', label: 'Cancelled', type: 'final' },
    ],
    transitions: [
      { from: 'pending', to: 'paid', event: 'payment captured', by: 'system' },
      { from: 'pending', to: 'failed', event: 'payment declined', by: 'system' },
      { from: 'failed', to: 'pending', event: 'retry with another card', by: 'shopper' },
      { from: 'failed', to: 'cancelled', event: 'no retry', after: '30 min', by: 'system' },
      { from: 'paid', to: 'delivered', event: 'driver confirms', by: 'driver' },
    ],
  };
  if (audience) s.audience = audience;
  return s;
};

/** CHAIN(n): n states, n - 1 transitions, the last state final. */
export const chain = (n: number, audience?: Audience): any => {
  const s: any = {
    title: 'Chain',
    subject: 'process',
    initial: 'p1',
    states: Array.from({ length: n }, (_, i) => ({
      id: `p${i + 1}`,
      label: `Phase ${i + 1}`,
      ...(i === n - 1 ? { type: 'final' } : {}),
    })),
    transitions: Array.from({ length: n - 1 }, (_, i) => ({
      from: `p${i + 1}`,
      to: `p${i + 2}`,
      event: `next ${i + 1}`,
      by: 'system',
    })),
  };
  if (audience) s.audience = audience;
  return s;
};

/** FAN(k): three states, 2 + k transitions (k parallel p1 -> p2 transitions with distinct events). */
export const fan = (k: number, audience?: Audience): any => {
  const s: any = {
    title: 'Fan',
    subject: 'process',
    initial: 'p1',
    states: [
      { id: 'p1', label: 'Phase 1' },
      { id: 'p2', label: 'Phase 2' },
      { id: 'p3', label: 'Phase 3', type: 'final' },
    ],
    transitions: [
      { from: 'p1', to: 'p2', event: 'next 1', by: 'system' },
      { from: 'p2', to: 'p3', event: 'next 2', by: 'system' },
      ...Array.from({ length: k }, (_, i) => ({
        from: 'p1',
        to: 'p2',
        event: `alt ${i + 1}`,
        by: 'system',
      })),
    ],
  };
  if (audience) s.audience = audience;
  return s;
};

/** CHAIN(10) plus one choice state between p1 and p2 (spec: `p1 -> c "next"`, `c -> p2 [ok]`, `c -> p3 [skip]`). */
export const chainWithChoice = (n: number, audience?: Audience): any => {
  const s = chain(n, audience);
  s.states.push({ id: 'c', label: 'Route', type: 'choice' });
  s.transitions.push(
    { from: 'p1', to: 'c', event: 'next', by: 'system' },
    { from: 'c', to: 'p2', guard: 'ok', by: 'system' },
    { from: 'c', to: 'p3', guard: 'skip', by: 'system' },
  );
  return s;
};

export const without = (s: any, ...keys: string[]): any => {
  const c = clone(s);
  for (const k of keys) delete c[k];
  return c;
};
export const withAudience = (s: any, audience: Audience): any => ({ ...clone(s), audience });
export const noBy = (s: any): any => {
  const c = clone(s);
  for (const t of c.transitions) delete t.by;
  return c;
};

/** The same value with the keys of every object in reverse order (the bytes must not depend on key order). */
export const reordered = (v: any): any =>
  Array.isArray(v)
    ? v.map(reordered)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v)
            .reverse()
            .map(([k, x]) => [k, reordered(x)]),
        )
      : v;

/**
 * CANARY of spec section 5: every id and text field holds `zqx` plus the field name. Fires reachable, no-dead-end,
 * deterministic, final-marked, trigger-stated (business and external) and state-names. `noFinalReason` is the
 * second variant (no final-marked item).
 */
export const canary = (audience: Audience, opts: { noFinalReason?: boolean } = {}): any => {
  const s: any = {
    title: 'zqxtitle',
    takeaway: 'zqxtakeaway',
    subject: 'zqxsubject',
    audience,
    initial: 'zqxa',
    states: [
      {
        id: 'zqxa',
        label: 'Create zqxlabel',
        description: 'zqxdescription',
        internalName: 'zqxinternalname',
      },
      { id: 'zqxb', label: 'Zqx waiting' },
      { id: 'zqxc', label: 'Zqx orphan' },
    ],
    transitions: [
      { from: 'zqxa', to: 'zqxb', event: 'zqxevent' },
      { from: 'zqxa', to: 'zqxb', event: 'zqxevent' },
      {
        from: 'zqxa',
        to: 'zqxb',
        event: 'zqxother',
        guard: 'zqxguard',
        action: 'zqxaction',
        after: 'zqxafter',
        by: 'zqxby',
      },
      { from: 'zqxc', to: 'zqxc', event: 'zqxtick' },
    ],
  };
  if (opts.noFinalReason) s.noFinalReason = 'zqxnofinalreason';
  return s;
};
/** CANARY for the density rule: external CHAIN(11) whose labels read `Zqx phase i`. */
export const canaryChain = (): any => {
  const s = chain(11, 'external');
  s.title = 'zqxtitle';
  s.subject = 'zqxsubject';
  s.states.forEach((st: any, i: number) => (st.label = `Zqx phase ${i + 1}`));
  return s;
};

/** The order status lifecycle of the product review scenario `auth-order-lifecycle` (test/scenarios/product-review.json). */
export const orderSpec = (audience: Audience = 'external'): any => ({
  title: 'Order statuses',
  takeaway: 'Only Delivered, Cancelled and Refunded are final.',
  subject: 'order',
  audience,
  initial: 'pending',
  states: [
    { id: 'pending', label: 'Pending', internalName: 'order-svc.created' },
    { id: 'paid', label: 'Paid', internalName: 'order-svc.paid' },
    {
      id: 'failed',
      label: 'Payment failed',
      description: 'The payment was declined or timed out.',
    },
    { id: 'picking', label: 'Picking', internalName: 'store-svc.picking' },
    { id: 'ready', label: 'Ready' },
    { id: 'out', label: 'Out for delivery' },
    { id: 'delivered', label: 'Delivered', type: 'final' },
    { id: 'cancelled', label: 'Cancelled', type: 'final' },
    { id: 'refunded', label: 'Refunded', type: 'final' },
  ],
  transitions: [
    { from: 'pending', to: 'paid', event: 'payment captured', by: 'system' },
    { from: 'pending', to: 'failed', event: 'payment declined or timed out', by: 'system' },
    { from: 'failed', to: 'pending', event: 'retry with another card', by: 'shopper' },
    { from: 'failed', to: 'cancelled', event: 'no retry', by: 'system', after: '30 min' },
    { from: 'paid', to: 'picking', event: 'picking starts', by: 'store' },
    { from: 'picking', to: 'ready', event: 'all items picked', by: 'store' },
    { from: 'ready', to: 'out', event: 'driver collects', by: 'driver' },
    { from: 'out', to: 'delivered', event: 'driver confirms', by: 'driver' },
    {
      from: 'paid',
      to: 'cancelled',
      event: 'shopper cancels',
      guard: 'before picking',
      action: 'start refund',
      by: 'shopper',
    },
    {
      from: 'picking',
      to: 'cancelled',
      event: 'shopper cancels',
      action: 'start refund',
      by: 'shopper',
    },
    {
      from: 'cancelled',
      to: 'refunded',
      event: 'refund completed',
      guard: 'payment captured',
      by: 'system',
    },
  ],
});

// ---------- the independent oracle (reads the rule table of spec section 4, not the implementation) -------------

export interface Finding {
  code: string;
  severity: 'error' | 'warn' | 'info';
  path: string;
  related?: string[];
}
const NUL = String.fromCodePoint(0);

/** Findings the spec's rule table demands for a schema-valid spec, unsorted. */
export function oracle(spec: any): Finding[] {
  const audience: Audience = spec.audience ?? 'engineer';
  const out: Finding[] = [];
  const add = (code: string, path: string, related?: string[]) =>
    out.push({ code, severity: SEVERITY[code]!, path, ...(related ? { related } : {}) });
  const states: any[] = spec.states;
  const trs: any[] = spec.transitions;
  const index = new Map<string, number>();
  states.forEach((s, i) => index.set(s.id, i));
  const adj = new Map<number, number[]>();
  for (const t of trs) {
    const f = index.get(t.from)!;
    (adj.get(f) ?? adj.set(f, []).get(f)!).push(index.get(t.to)!);
  }
  const seen = new Set<number>([index.get(spec.initial)!]);
  const queue = [index.get(spec.initial)!];
  for (let q = 0; q < queue.length; q++)
    for (const n of adj.get(queue[q]!) ?? [])
      if (!seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
  states.forEach((s, i) => {
    if (!seen.has(i)) add('lifecycle-reachable', `states[${i}]`);
    if ((s.type ?? 'normal') !== 'final' && !(adj.get(i)?.length ?? 0))
      add('lifecycle-no-dead-end', `states[${i}]`);
  });
  const groups = new Map<string, number[]>();
  trs.forEach((t, j) => {
    const key = `${t.from}${NUL}${t.event === undefined ? `${NUL}absent` : `e${t.event}`}`;
    const earlier = groups.get(key) ?? [];
    const det = earlier.find((i) => trs[i].guard === undefined && t.guard === undefined);
    if (det !== undefined)
      add('lifecycle-deterministic', `transitions[${j}]`, [`transitions[${det}]`]);
    const ov = earlier.find((i) => {
      const a = trs[i].guard;
      const b = t.guard;
      return (a !== undefined && a === b) || (a === undefined) !== (b === undefined);
    });
    if (ov !== undefined)
      add('lifecycle-guard-overlap', `transitions[${j}]`, [`transitions[${ov}]`]);
    earlier.push(j);
    groups.set(key, earlier);
  });
  if (!states.some((s) => s.type === 'final') && spec.noFinalReason === undefined)
    add('lifecycle-final-marked', 'states');
  if (audience !== 'engineer')
    trs.forEach((t, i) => {
      if (t.by === undefined) add('lifecycle-trigger-stated', `transitions[${i}].by`);
    });
  const counted = states.filter((s) => s.type !== 'choice').length;
  if (counted > CAPS[audience].states) add('lifecycle-density', 'states');
  if (trs.length > CAPS[audience].transitions) add('lifecycle-density', 'transitions');
  states.forEach((s, i) => {
    const word = /^[A-Za-z]+/.exec(s.label)?.[0]?.toLowerCase();
    if (word !== undefined && VERBS.has(word)) add('lifecycle-state-names', `states[${i}].label`);
  });
  return out;
}

const RANK = { error: 0, warn: 1, info: 2 } as const;
/** Path segments with numeric indexes compared as numbers; code-unit order otherwise. */
export function comparePaths(a: string, b: string): number {
  const sa = a.match(/\d+|\D+/g) ?? [];
  const sb = b.match(/\d+|\D+/g) ?? [];
  for (let i = 0; i < Math.min(sa.length, sb.length); i++) {
    const x = sa[i]!;
    const y = sb[i]!;
    if (x === y) continue;
    if (/^\d/.test(x) && /^\d/.test(y)) return Number(x) - Number(y);
    return x < y ? -1 : 1;
  }
  return sa.length - sb.length;
}
export function compareItems(a: Finding, b: Finding): number {
  if (RANK[a.severity] !== RANK[b.severity]) return RANK[a.severity] - RANK[b.severity];
  if (a.code !== b.code) return a.code < b.code ? -1 : 1;
  return comparePaths(a.path, b.path);
}
export const sortedFindings = (f: Finding[]): Finding[] => [...f].sort(compareItems);
export const countsOf = (f: { severity: string }[]) => ({
  error: f.filter((x) => x.severity === 'error').length,
  warn: f.filter((x) => x.severity === 'warn').length,
  info: f.filter((x) => x.severity === 'info').length,
});

/** Items of a check result: code, severity, path and hint only (plus related when the rule has one). */
export const plain = (items: any[]): Finding[] =>
  items.map((i) => ({
    code: i.code,
    severity: i.severity,
    path: i.path,
    ...(i.related ? { related: i.related } : {}),
  }));
/** The findings without their `related` lists (the property test compares code, severity and path). */
export const stripRelated = (f: Finding[]): Omit<Finding, 'related'>[] =>
  f.map((x) => ({ code: x.code, severity: x.severity, path: x.path }));
export const codes = (checks: any): string[] => checks.items.map((i: any) => i.code);
export const itemsOf = (checks: any, code: string): any[] =>
  checks.items.filter((i: any) => i.code === code);

/** Asserts the format promises of spec section 3 on a checks object. Returns the checks for chaining. */
export function wellFormedChecks(checks: any, limit: number): string[] {
  const problems: string[] = [];
  const keys = Object.keys(checks).sort();
  if (JSON.stringify(keys) !== JSON.stringify(['counts', 'items', 'total']))
    problems.push(`keys ${keys}`);
  const c = checks.counts;
  if (checks.total !== c.error + c.warn + c.info) problems.push('total is not the sum of counts');
  if (checks.items.length > limit) problems.push(`more than ${limit} items`);
  if (checks.items.length > checks.total) problems.push('more items than total');
  for (const it of checks.items) {
    const k = Object.keys(it).sort().join(',');
    if (!['code,hint,path,severity', 'code,hint,path,related,severity'].includes(k))
      problems.push(`item keys ${k}`);
    if (!(it.code in HINTS)) problems.push(`unknown code ${it.code}`);
    if (it.hint !== HINTS[it.code]) problems.push(`hint of ${it.code}`);
    if (it.severity !== SEVERITY[it.code]) problems.push(`severity of ${it.code}`);
    if (!PATH_SHAPE.test(it.path)) problems.push(`path ${it.path}`);
    for (const r of it.related ?? []) if (!RELATED_SHAPE.test(r)) problems.push(`related ${r}`);
  }
  for (let i = 1; i < checks.items.length; i++)
    if (compareItems(checks.items[i - 1], checks.items[i]) > 0) problems.push(`order at ${i}`);
  return problems;
}

// ---------- the server ---------------------------------------------------------------------------------------------

export interface Rendered {
  sc: any;
  files: { kind: string; path: string }[];
  names: string[];
  svg: string;
  png: Buffer | undefined;
  ir: any;
  irText: string;
}
export interface Lifecycle {
  server: Server;
  /** The raw render_diagram result (a tool error comes back with isError). */
  render(spec: unknown, extra?: Record<string, unknown>): Promise<any>;
  /** The raw validate_diagram result. */
  validate(spec: unknown): Promise<any>;
  /** render_diagram that must succeed; files are read back. */
  drawn(spec: unknown, extra?: Record<string, unknown>): Promise<Rendered>;
  close(): Promise<void>;
}

export function readRendered(r: any): Rendered {
  if (r.isError) throw new Error(`render_diagram failed: ${JSON.stringify(r).slice(0, 700)}`);
  const sc = r.structuredContent;
  const files: { kind: string; path: string }[] = sc.files;
  const f = (k: string) => files.find((x) => x.kind === k);
  const irText = f('source') ? readFileSync(f('source')!.path, 'utf8') : '';
  return {
    sc,
    files,
    names: files.map((x) => x.path.split('/').pop()!).sort(),
    svg: f('svg') ? readFileSync(f('svg')!.path, 'utf8') : '',
    png: f('png') ? readFileSync(f('png')!.path) : undefined,
    irText,
    ir: irText ? JSON.parse(irText) : undefined,
  };
}

export async function openLifecycle(env: Record<string, string> = {}): Promise<Lifecycle> {
  const server = await startServer(env);
  const render = (spec: unknown, extra: Record<string, unknown> = {}) =>
    callTool(server, 'render_diagram', { kind: 'lifecycle', spec, ...extra }, 240_000);
  return {
    server,
    render,
    validate: (spec) => callTool(server, 'validate_diagram', { kind: 'lifecycle', source: spec }),
    async drawn(spec, extra = {}) {
      return readRendered(await render(spec, { preview: false, ...extra }));
    },
    close: () => server.close(),
  };
}

/** The strings of a structured value, keys included. */
export function allStrings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) allStrings(x, out);
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) {
      out.push(k);
      allStrings(x, out);
    }
  return out;
}
