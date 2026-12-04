/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared fixtures and helpers for the sequence-frames tests (contract: docs/knowledge/spec/sequence-frames.md).
// Everything here is written from the spec text: FRAMES is the spec's own fixture, the expected findings come from an
// independent oracle that reads sections 2 and 5, and the layout checker reads only the numbers of the seam.
import { CANVAS_COLOURS } from '../../src/diagrams/canvas.ts';
import { measureText } from '../../src/render/font.ts';
import { callTool, errorOf, startServer, type Server } from './draw.ts';
import {
  clone,
  compareItems,
  cp,
  readRendered,
  reordered,
  type Finding,
  type Rendered,
} from './lifecycle.ts';

export { CANVAS_COLOURS, clone, compareItems, cp, errorOf, reordered, type Finding, type Rendered };

export const THEMES = ['light', 'dark'] as const;

/** A deep copy of `s` changed by `fn` (which edits the copy in place). */
export const edit = (s: any, fn: (c: any) => void): any => {
  const c = clone(s);
  fn(c);
  return c;
};

// ---------- the seam modules (paths in variables so the typecheck holds while they do not exist) -----------------

const PARSE = '../../src/diagrams/sequence.ts';
const CHECKS = '../../src/diagrams/sequence-checks.ts';
const LAYOUT = '../../src/diagrams/sequence-layout.ts';

export async function loadParse(): Promise<(raw: unknown) => any> {
  const m = (await import(/* @vite-ignore */ PARSE)) as any;
  if (typeof m.parseSequence !== 'function') throw new Error('parseSequence is not exported');
  return m.parseSequence;
}
export async function loadChecks(): Promise<(spec: any, opts?: any) => any[]> {
  const m = (await import(/* @vite-ignore */ CHECKS)) as any;
  if (typeof m.sequenceChecks !== 'function') throw new Error('sequenceChecks is not exported');
  return m.sequenceChecks;
}
export async function loadLayout(): Promise<(spec: any, theme: string) => any> {
  const m = (await import(/* @vite-ignore */ LAYOUT)) as any;
  if (typeof m.layoutSequence !== 'function') throw new Error('layoutSequence is not exported');
  return m.layoutSequence;
}

// ---------- the fixed tables of spec section 5 -------------------------------------------------------------------

export const HINTS: Record<string, string> = {
  'sequence-activation-unbalanced':
    'Nothing is active on the sender here; remove deactivate or activate it earlier.',
  'sequence-activation-branch':
    'The branches of this frame leave different activations open; end each branch the same way.',
  'sequence-activation-open':
    'This activation never ends; add deactivate on the reply that ends it.',
  'sequence-frame-empty': 'This frame or branch is empty; add a message or note, or remove it.',
  'sequence-alt-single': 'An alt with one branch reads as opt; add an else branch or use opt.',
  'sequence-guard-missing': 'Say the condition for this branch in guard.',
  'sequence-frame-span':
    'Something inside this frame lies outside its over range; widen over or remove it.',
  'sequence-legend-missing':
    'Colour or emphasis carries meaning here; add legend entries that say what each means.',
  'sequence-colour-unexplained':
    'This colour or emphasis is not in the legend; add an entry for it.',
  'sequence-legend-unused': 'No message uses this legend entry; remove it or use it.',
  'checks-incomplete': 'Checks stopped at the time limit; the picture is complete.',
};
export const SEVERITY: Record<string, 'error' | 'warn' | 'info'> = {
  'sequence-activation-unbalanced': 'error',
  'sequence-activation-branch': 'warn',
  'sequence-activation-open': 'info',
  'sequence-frame-empty': 'warn',
  'sequence-alt-single': 'warn',
  'sequence-guard-missing': 'warn',
  'sequence-frame-span': 'warn',
  'sequence-legend-missing': 'warn',
  'sequence-colour-unexplained': 'warn',
  'sequence-legend-unused': 'info',
  'checks-incomplete': 'info',
};
export const LIVE_CODES = Object.keys(HINTS).filter((c) => c !== 'checks-incomplete');

/** Every path of a check item is built from field names and numeric indexes only. */
export const PATH_SHAPE =
  /^(?:\(root\)|legend(?:\[\d+\])?|notes\[\d+\]|messages\[\d+\](?:\.messages\[\d+\]|\.else\[\d+\]\.messages\[\d+\])*(?:\.else\[\d+\])?(?:\.(?:deactivate|activate|guard|over|color|strong))?)$/;

export const NO_FINDINGS = { counts: { error: 0, warn: 0, info: 0 }, items: [], total: 0 };

export const plain = (items: any[]): Finding[] =>
  items.map((i) => ({
    code: i.code,
    severity: i.severity,
    path: i.path,
    ...(i.related ? { related: i.related } : {}),
  }));
export const sortedFindings = (f: Finding[]): Finding[] => [...f].sort(compareItems);
export const itemsOf = (checks: any, code: string): any[] =>
  checks.items.filter((i: any) => i.code === code);
export const finding = (code: string, path: string, related?: string[]): Finding => ({
  code,
  severity: SEVERITY[code]!,
  path,
  ...(related ? { related } : {}),
});

/** Asserts-by-return the format promises of the engine on a checks object. */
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
    for (const r of it.related ?? []) if (!PATH_SHAPE.test(r)) problems.push(`related ${r}`);
  }
  for (let i = 1; i < checks.items.length; i++)
    if (compareItems(checks.items[i - 1], checks.items[i]) > 0) problems.push(`order at ${i}`);
  return problems;
}

// ---------- fixtures ---------------------------------------------------------------------------------------------

/** FRAMES of spec section 6: valid, zero findings. */
export const frames = (): any => ({
  title: 'Card authorization',
  takeaway: 'Approve and decline end the same way',
  numbered: true,
  participants: [
    { id: 'net', label: 'CardNet' },
    { id: 'auth', label: 'Card authorization' },
    { id: 'risk', label: 'Fraud scoring' },
    { id: 'ledger', label: 'Ledger' },
  ],
  messages: [
    { from: 'net', to: 'auth', text: '0100 request', activate: true, time: '10 ms' },
    { from: 'auth', to: 'risk', text: 'score(txn)', time: '60 ms' },
    {
      frame: 'alt',
      guard: 'score below 0.85',
      messages: [
        { from: 'risk', to: 'auth', text: 'allow', kind: 'reply' },
        {
          frame: 'loop',
          guard: 'at most 2 tries',
          messages: [{ from: 'auth', to: 'ledger', text: 'hold(amount, key)' }],
        },
        {
          from: 'auth',
          to: 'net',
          text: '0110 approve',
          kind: 'reply',
          color: 'green',
          deactivate: true,
        },
      ],
      else: [
        {
          guard: 'score 0.85 or above',
          messages: [
            { from: 'risk', to: 'auth', text: 'deny', kind: 'reply' },
            {
              from: 'auth',
              to: 'net',
              text: '0110 decline',
              kind: 'reply',
              color: 'red',
              deactivate: true,
            },
          ],
        },
      ],
    },
    {
      frame: 'opt',
      guard: 'hold was queued',
      messages: [{ note: 'release hold later', over: 'ledger' }],
    },
  ],
  legend: [
    { label: 'Approve path', color: 'green' },
    { label: 'Decline', color: 'red' },
  ],
});

/** The tree paths the spec names for FRAMES. */
export const P = {
  alt: 'messages[2]',
  loop: 'messages[2].messages[1]',
  loopMsg: 'messages[2].messages[1].messages[0]',
  approve: 'messages[2].messages[2]',
  else0: 'messages[2].else[0]',
  decline: 'messages[2].else[0].messages[1]',
  opt: 'messages[3]',
  note: 'messages[3].messages[0]',
} as const;

// accessors into a copy of FRAMES
export const altOf = (s: any): any => s.messages[2];
export const loopOf = (s: any): any => s.messages[2].messages[1];
export const loopMsgOf = (s: any): any => s.messages[2].messages[1].messages[0];
export const approveOf = (s: any): any => s.messages[2].messages[2];
export const declineOf = (s: any): any => s.messages[2].else[0].messages[1];
export const optOf = (s: any): any => s.messages[3];
export const noteOf = (s: any): any => s.messages[3].messages[0];

/** A two-participant spec with the given items. */
export const mini = (messages: any[], extra: Record<string, unknown> = {}): any => ({
  participants: [{ id: 'a' }, { id: 'b' }],
  messages,
  ...extra,
});
export const msg = (extra: Record<string, unknown> = {}): any => ({
  from: 'a',
  to: 'b',
  text: 'go',
  ...extra,
});
export const frame = (kind: string, messages: any[], extra: Record<string, unknown> = {}): any => ({
  frame: kind,
  guard: 'g',
  messages,
  ...extra,
});
/** `depth` nested frames around `inner`. */
export const nest = (depth: number, inner: any[] = [msg()], kind = 'opt'): any => {
  let items = inner;
  for (let i = 0; i < depth; i++) items = [frame(kind, items)];
  return items[0];
};

export const depth4 = (): any =>
  mini(
    [
      msg(),
      frame(
        'alt',
        [frame('loop', [frame('par', [frame('critical', [msg(), msg({ from: 'b', to: 'a' })])])])],
        { else: [{ guard: 'other', messages: [frame('opt', [{ note: 'n', over: ['a', 'b'] }])] }] },
      ),
      msg({ from: 'b', to: 'b', text: 'self' }),
    ],
    { numbered: true },
  );

/** A one-participant frame whose guard measures about 300 px at 12 px. */
export const wideGuard = (): string => {
  let g = 'W';
  while (g.length < 78 && measureText(`[${g}W]`, 12) <= 300) g += 'W';
  return g;
};
export const oneParticipant = (): any => ({
  participants: [{ id: 'solo', label: 'Solo' }],
  messages: [
    { frame: 'loop', guard: wideGuard(), messages: [{ from: 'solo', to: 'solo', text: 'tick' }] },
  ],
});

/** Message count in flattened order, and each message with its tree path. */
export interface Walked {
  kind: 'message' | 'note' | 'frame';
  path: string;
  item: any;
  parent: string;
}
export function walk(items: any[], base = 'messages', parent = '', out: Walked[] = []): Walked[] {
  items.forEach((item, i) => {
    const path = `${base}[${i}]`;
    if (Object.hasOwn(item, 'frame')) {
      out.push({ kind: 'frame', path, item, parent });
      walk(item.messages, `${path}.messages`, path, out);
      (item.else ?? []).forEach((b: any, k: number) =>
        walk(b.messages, `${path}.else[${k}].messages`, path, out),
      );
    } else out.push({ kind: Object.hasOwn(item, 'note') ? 'note' : 'message', path, item, parent });
  });
  return out;
}

// ---------- the independent oracle (reads sections 2 and 5, not the implementation) ------------------------------

const used = (w: Walked): string[] =>
  w.kind === 'message' ? [w.item.from, w.item.to] : w.kind === 'note' ? [w.item.over].flat() : [];

/** Findings sections 2 and 5 demand for a schema-valid spec, unsorted. */
export function oracle(spec: any): Finding[] {
  const out: Finding[] = [];
  const add = (code: string, path: string, related?: string[]) =>
    out.push(finding(code, path, related));
  const order = new Map<string, number>();
  (spec.participants as any[]).forEach((p, i) => order.set(p.id, i));
  type Stacks = Map<string, string[]>;
  const copy = (s: Stacks): Stacks => new Map([...s].map(([k, v]) => [k, [...v]]));
  const depths = (s: Stacks) => [...order.keys()].map((p) => s.get(p)?.length ?? 0).join(',');
  let stacks: Stacks = new Map();

  const visit = (items: any[], base: string): void => {
    items.forEach((it, i) => {
      const path = `${base}[${i}]`;
      if (Object.hasOwn(it, 'note') && !Object.hasOwn(it, 'frame')) return;
      if (!Object.hasOwn(it, 'frame')) {
        if (it.deactivate === true) {
          const s = stacks.get(it.from);
          if (s?.length) s.pop();
          else add('sequence-activation-unbalanced', `${path}.deactivate`);
        }
        if (it.activate === true) {
          const s = stacks.get(it.to) ?? [];
          s.push(path);
          stacks.set(it.to, s);
        }
        return;
      }
      const branches: { messages: any[]; base: string; guard?: string; path: string }[] = [
        { messages: it.messages, base: `${path}.messages`, guard: it.guard, path },
        ...(it.else ?? []).map((b: any, k: number) => ({
          messages: b.messages,
          base: `${path}.else[${k}].messages`,
          guard: b.guard,
          path: `${path}.else[${k}]`,
        })),
      ];
      for (const b of branches) if (!b.messages.length) add('sequence-frame-empty', b.path);
      if (it.frame === 'alt' && !it.else) add('sequence-alt-single', path);
      if (['alt', 'opt', 'loop', 'break'].includes(it.frame) && it.guard === undefined)
        add('sequence-guard-missing', `${path}.guard`);
      if (it.frame === 'alt')
        branches.slice(1).forEach((b) => {
          if (b.guard === undefined) add('sequence-guard-missing', `${b.path}.guard`);
        });
      if (it.over) {
        const [x, y] = it.over.map((id: string) => order.get(id)!);
        const lo = Math.min(x, y);
        const hi = Math.max(x, y);
        const first = walk(it.messages, `${path}.messages`)
          .concat(
            (it.else ?? []).flatMap((b: any, k: number) =>
              walk(b.messages, `${path}.else[${k}].messages`),
            ),
          )
          .find((w) => used(w).some((id) => order.get(id)! < lo || order.get(id)! > hi));
        if (first) add('sequence-frame-span', `${path}.over`, [first.path]);
      }
      if (it.frame === 'alt' || it.frame === 'critical') {
        const entry = copy(stacks);
        const ends: Stacks[] = [];
        for (const b of branches) {
          stacks = copy(entry);
          visit(b.messages, b.base);
          ends.push(stacks);
        }
        if (new Set(ends.map(depths)).size > 1) add('sequence-activation-branch', path);
      } else for (const b of branches) visit(b.messages, b.base);
    });
  };
  visit(spec.messages, 'messages');
  for (const s of stacks.values())
    for (const path of s) add('sequence-activation-open', `${path}.activate`);

  const all = walk(spec.messages);
  const legend: any[] = spec.legend ?? [];
  const uses = all.filter(
    (w) => w.kind !== 'frame' && (w.item.color !== undefined || w.item.strong === true),
  );
  if (uses.length && !legend.length) add('sequence-legend-missing', 'legend');
  if (legend.length) {
    const seen = new Set<string>();
    for (const w of uses) {
      const c = w.item.color;
      if (c !== undefined && !seen.has(c)) {
        seen.add(c);
        if (!legend.some((l) => l.color === c))
          add('sequence-colour-unexplained', `${w.path}.color`);
      }
      if (w.item.strong === true && !seen.has('strong')) {
        seen.add('strong');
        if (!legend.some((l) => l.strong === true))
          add('sequence-colour-unexplained', `${w.path}.strong`);
      }
    }
  }
  const messages = all.filter((w) => w.kind === 'message');
  legend.forEach((l, i) => {
    const hit =
      (l.color !== undefined && uses.some((w) => w.item.color === l.color)) ||
      (l.kind !== undefined && messages.some((w) => (w.item.kind ?? 'sync') === l.kind)) ||
      (l.strong === true && messages.some((w) => w.item.strong === true));
    if (!hit) add('sequence-legend-unused', `legend[${i}]`);
  });
  return out;
}

// ---------- the layout rules of section 3 (reads only the numbers of the seam) -----------------------------------

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const EPS = 0.01;
const meet = (a: Box, b: Box): boolean =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > EPS &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > EPS;
/** `inner` lies inside `outer` with at least `m` px on every side. */
const holds = (outer: Box, inner: Box, m: number): boolean =>
  inner.x - outer.x >= m - EPS &&
  inner.y - outer.y >= m - EPS &&
  outer.x + outer.w - (inner.x + inner.w) >= m - EPS &&
  outer.y + outer.h - (inner.y + inner.h) >= m - EPS;

/** The rows section 3 Q1 demands for the item tree (top-level `notes` left out). */
export function expectedRows(items: any[], base = 'messages'): [string, string][] {
  const out: [string, string][] = [];
  items.forEach((it, i) => {
    const path = `${base}[${i}]`;
    if (!Object.hasOwn(it, 'frame')) {
      out.push([Object.hasOwn(it, 'note') ? 'note' : 'message', path]);
      return;
    }
    out.push(['frame-top', path], ...expectedRows(it.messages, `${path}.messages`));
    (it.else ?? []).forEach((b: any, k: number) =>
      out.push(
        ['divider', `${path}.else[${k}]`],
        ...expectedRows(b.messages, `${path}.else[${k}].messages`),
      ),
    );
    out.push(['frame-bottom', path]);
  });
  return out;
}

/** Violations of Q1-Q6 and Q9 (empty = the layout keeps the rules). */
export function layoutProblems(spec: any, l: any): string[] {
  const bad: string[] = [];
  const say = (s: string) => bad.push(s);
  const all = walk(spec.messages);
  const lx = new Map<string, number>(l.lifelines.map((x: any) => [x.id, x.x]));
  if (l.rich !== true) say('rich is not true');
  const ids = (spec.participants as any[]).map((p) => p.id);
  if (JSON.stringify(l.lifelines.map((x: any) => x.id)) !== JSON.stringify(ids))
    say('lifelines are not the participants in order');
  for (let i = 1; i < l.lifelines.length; i++)
    if (!(l.lifelines[i].x > l.lifelines[i - 1].x)) say(`lifeline ${i} not right of ${i - 1}`);

  // Q1 rows
  const rows: any[] = l.rows;
  const got = rows.filter((r) => !r.path.startsWith('notes[')).map((r) => [r.kind, r.path]);
  if (JSON.stringify(got) !== JSON.stringify(expectedRows(spec.messages)))
    say(`rows are ${JSON.stringify(got)}`);
  for (let i = 1; i < rows.length; i++)
    if (!(rows[i].y > rows[i - 1].y)) say(`row y not increasing at ${i} (${rows[i].path})`);
  for (const r of rows)
    if (r.kind === 'frame-bottom' && Math.abs(r.h - 10) > EPS) say(`bottom row of ${r.path} h`);

  const want = (kind: Walked['kind']) => all.filter((w) => w.kind === kind).map((w) => w.path);
  const sameSet = (what: string, paths: string[], expected: string[]) => {
    const a = paths.filter((p) => !p.startsWith('notes[')).sort();
    if (JSON.stringify(a) !== JSON.stringify([...expected].sort()))
      say(`${what} paths ${JSON.stringify(a)}`);
  };
  sameSet(
    'message',
    l.messages.map((m: any) => m.path),
    want('message'),
  );
  sameSet(
    'note',
    l.notes.map((m: any) => m.path),
    want('note'),
  );
  sameSet(
    'frame',
    l.frames.map((m: any) => m.path),
    want('frame'),
  );
  if (l.notes.filter((n: any) => n.path.startsWith('notes[')).length !== (spec.notes?.length ?? 0))
    say('top-level notes missing');

  const itemAt = new Map(all.map((w) => [w.path, w]));
  const parentOf = (path: string) => itemAt.get(path)?.parent ?? '';
  for (let i = 0; i < l.frames.length; i++)
    for (let j = i + 1; j < l.frames.length; j++) {
      const a = l.frames[i];
      const b = l.frames[j];
      if (parentOf(a.path) !== parentOf(b.path)) continue;
      if (Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > EPS)
        say(`sibling frames ${a.path} and ${b.path} overlap vertically`);
    }

  // Q2 span, Q3 tab
  for (const f of l.frames) {
    const node = itemAt.get(f.path)?.item;
    if (!node) continue;
    const inside = (p: string) => p.startsWith(`${f.path}.`);
    const need = (what: string, box: Box) => {
      if (!holds(f, box, 8)) say(`Q2 ${what} not inside ${f.path} by 8 px`);
    };
    for (const m of l.messages.filter((m: any) => inside(m.path))) {
      need(`line of ${m.path}`, {
        x: Math.min(m.x1, m.x2),
        y: m.y,
        w: Math.abs(m.x2 - m.x1),
        h: 0,
      });
      if (m.label) need(`label of ${m.path}`, m.label);
    }
    for (const n of l.notes.filter((n: any) => inside(n.path))) need(`note ${n.path}`, n);
    for (const g of l.frames.filter((g: any) => inside(g.path))) need(`frame ${g.path}`, g);
    const people = new Set<string>(node.over ?? []);
    for (const w of all.filter((w) => inside(w.path))) for (const id of used(w)) people.add(id);
    for (const id of people) {
      const x = lx.get(id)!;
      if (x < f.x + 8 - EPS || x > f.x + f.w - 8 + EPS) say(`Q2 lifeline ${id} outside ${f.path}`);
    }
    for (const b of l.bars)
      if (people.has(b.participant) && b.y >= f.y && b.y + b.h <= f.y + f.h)
        if (b.x - f.x < 8 - EPS || f.x + f.w - (b.x + b.w) < 8 - EPS)
          say(`Q2 bar of ${b.participant} not inside ${f.path}`);
    if (!holds(f, f.tab, 0)) say(`Q3 tab outside ${f.path}`);
    if (f.tab.x - f.x > 2 || f.tab.y - f.y > 2) say(`Q3 tab of ${f.path} not top left`);
    if (f.tab.w < measureText(node.frame, 12) - EPS) say(`Q3 tab of ${f.path} narrower than word`);
    const guard = node.guard ? Math.min(320, measureText(`[${node.guard}]`, 11)) : 0;
    // a guard longer than 320 px wraps, so its drawn width is not known: only the short ones are measured
    const short = !node.guard || measureText(`[${node.guard}]`, 13) <= 320;
    if (short && f.w < f.tab.w + guard + 24 - 1) say(`Q3 ${f.path} narrower than tab+guard`);

    // Q4 dividers
    const branches: string[] = [
      `${f.path}.messages[`,
      ...(node.else ?? []).map((_: any, k: number) => `${f.path}.else[${k}].messages[`),
    ];
    const extent = (prefix: string): [number, number] => {
      let top = Infinity;
      let bottom = -Infinity;
      const take = (a: number, b: number) => {
        top = Math.min(top, a);
        bottom = Math.max(bottom, b);
      };
      for (const m of l.messages)
        if (m.path.startsWith(prefix)) take(m.label ? Math.min(m.y, m.label.y) : m.y, m.y);
      for (const n of [...l.notes, ...l.frames])
        if (n.path.startsWith(prefix)) take(n.y, n.y + n.h);
      return [top, bottom];
    };
    const wanted = (node.else ?? []).map((_: any, k: number) => `${f.path}.else[${k}]`);
    if (JSON.stringify(f.dividers.map((d: any) => d.path)) !== JSON.stringify(wanted))
      say(`Q4 dividers of ${f.path}`);
    else
      f.dividers.forEach((d: any, k: number) => {
        const [, prevBottom] = extent(branches[k]!);
        const [nextTop] = extent(branches[k + 1]!);
        if (!(d.y > f.y && d.y < f.y + f.h)) say(`Q4 ${d.path} outside its frame`);
        if (!(d.y > prevBottom)) say(`Q4 ${d.path} not below the previous branch`);
        if (!(d.y < nextTop)) say(`Q4 ${d.path} not above its branch`);
      });
  }

  // Q5 bars
  for (const b of l.bars) {
    if (Math.abs(b.w - 10) > EPS) say(`Q5 bar width ${b.w}`);
    if (!lx.has(b.participant)) say(`Q5 bar of unknown participant`);
    const shift = (b.x + 5 - lx.get(b.participant)!) / 6;
    if (shift < -EPS || Math.abs(shift - Math.round(shift)) > EPS)
      say(`Q5 bar of ${b.participant} not centred or shifted by 6 per level (${shift})`);
    if (!(b.h >= 0)) say('Q5 negative bar');
  }

  // Q6 labels
  const labels: (Box & { who: string })[] = [];
  for (const m of l.messages) {
    const node = itemAt.get(m.path)?.item;
    if (!m.label) {
      if (node && node.text !== '') say(`Q6 ${m.path} has text but no label rect`);
      continue;
    }
    labels.push({ ...m.label, who: `label ${m.path}` });
    if (node && node.from !== node.to) {
      const left = Math.min(m.x1, m.x2);
      const right = Math.max(m.x1, m.x2);
      // C13: left end + 10, or 6 px right of a bar that an earlier candidate met
      const starts = [left + 10, ...l.bars.map((b: any) => b.x + b.w + 6)];
      if (!starts.some((x) => Math.abs(m.label.x - x) <= 0.5))
        say(`Q6 label ${m.path} not at a candidate x`);
      if (m.label.x + m.label.w > right + 0.5) say(`Q6 label ${m.path} passes the right end`);
      if (m.label.y + m.label.h > m.y + 0.5) say(`Q6 label ${m.path} not above its line`);
    }
    const crossed = [...lx.values()].some(
      (x) => x > m.label.x + EPS && x < m.label.x + m.label.w - EPS,
    );
    if (crossed && m.label.halo !== true) say(`Q6 label ${m.path} crosses a lifeline, no halo`);
  }
  const solid = [
    ...labels,
    ...l.notes.map((n: any) => ({ ...n, who: `note ${n.path}` })),
    ...l.frames.map((f: any) => ({ ...f.tab, who: `tab ${f.path}` })),
  ];
  for (let i = 0; i < solid.length; i++)
    for (let j = i + 1; j < solid.length; j++) {
      const a = solid[i]!;
      const b = solid[j]!;
      const isLabel = a.who.startsWith('label ') || b.who.startsWith('label ');
      if (isLabel && meet(a, b)) say(`Q6 ${a.who} meets ${b.who}`);
    }

  // Q9 inside the picture
  const page = { x: 0, y: 0, w: l.width, h: l.height };
  const guards = l.frames
    .flatMap((f: any) => [f.guard, ...f.dividers.map((d: any) => d.guard)])
    .filter(Boolean);
  for (const r of [...solid, ...l.frames, ...l.bars, ...guards])
    if (!holds(page, r, 0)) say(`Q9 ${(r as any).who ?? (r as any).path ?? 'bar'} outside`);
  return bad;
}

// ---------- the server ---------------------------------------------------------------------------------------------

export interface Seq {
  server: Server;
  render(spec: unknown, extra?: Record<string, unknown>): Promise<any>;
  validate(spec: unknown): Promise<any>;
  /** render_diagram that must succeed; files are read back (`ir` is the saved source). */
  drawn(spec: unknown, extra?: Record<string, unknown>): Promise<Rendered>;
  mermaid(spec: unknown): Promise<any>;
  close(): Promise<void>;
}

export async function openSequence(env: Record<string, string> = {}): Promise<Seq> {
  const server = await startServer(env);
  const render = (spec: unknown, extra: Record<string, unknown> = {}) =>
    callTool(server, 'render_diagram', { kind: 'sequence', spec, ...extra }, 240_000);
  return {
    server,
    render,
    validate: (spec) => callTool(server, 'validate_diagram', { kind: 'sequence', source: spec }),
    async drawn(spec, extra = {}) {
      return readRendered(await render(spec, { preview: false, ...extra }));
    },
    mermaid: (spec) => callTool(server, 'export_mermaid', { type: 'sequence', spec }),
    close: () => server.close(),
  };
}

/** The structured content of a tool call that must have succeeded. */
export const okContent = (r: any): any => {
  if (r.isError) throw new Error(`tool call failed: ${JSON.stringify(r).slice(0, 600)}`);
  return r.structuredContent;
};
