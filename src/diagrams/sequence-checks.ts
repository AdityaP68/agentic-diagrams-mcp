// Live checks of the sequence kind (docs/knowledge/spec/sequence-frames.md section 5), run by the shared engine. One walk
// over the items collects every finding's path; the rules only report them. A finding holds a fixed code, severity and
// hint and tree paths built from field names and numeric indexes: no value of the spec reaches it.
import { runChecks, summarize, type Finding, type Rule, type Summary } from '../checks/engine.ts';
import {
  flatten,
  isFrame,
  isNoteItem,
  overIds,
  placeNotes,
  walkSequence,
  type SeqItem,
  type SeqMessage,
  type Sequence,
} from './sequence-spec.ts';

/** The time slice the checks may use out of the call's remaining budget. */
const CHECK_SLICE_MS = 250;

interface Facts {
  [key: string]: unknown;
  unbalanced: string[];
  branch: string[];
  open: string[];
  empty: string[];
  altSingle: string[];
  guard: string[];
  span: { path: string; first: string }[];
  legendMissing: boolean;
  unexplained: string[];
  unused: string[];
}

const GUARDED: ReadonlySet<string> = new Set(['alt', 'opt', 'loop', 'break']);

interface OverFrame {
  path: string;
  lo: number;
  hi: number;
  first?: string;
}

const outside = (p: number, f: OverFrame): boolean => p < f.lo || p > f.hi;

/** The frame tree in drawn order, flat: where each `over` range opens and closes, and each item with what it uses. */
type Event =
  | { open: OverFrame | undefined }
  | { close: OverFrame | undefined }
  | { path: string; used: string[]; message: boolean };

/** Empty bodies, lone alts, missing guards and (with the frames around each item) the first item outside `over`. */
function frameFacts(spec: Sequence, facts: Facts): void {
  const index = new Map(spec.participants.map((p, i) => [p.id, i]));
  const spans: OverFrame[] = [];
  const events: Event[] = [];
  const visit = (items: SeqItem[], base: string): void => {
    items.forEach((item, i) => {
      const path = `${base}[${i}]`;
      if (!isFrame(item)) {
        const message = !isNoteItem(item);
        const used = isNoteItem(item) ? overIds(item.over) : [item.from, item.to];
        events.push({ path, used, message });
        return;
      }
      if (item.messages.length === 0) facts.empty.push(path);
      if (item.frame === 'alt' && item.else === undefined) facts.altSingle.push(path);
      if (GUARDED.has(item.frame) && item.guard === undefined) facts.guard.push(`${path}.guard`);
      item.else?.forEach((b, k) => {
        if (b.messages.length === 0) facts.empty.push(`${path}.else[${k}]`);
        if (item.frame === 'alt' && b.guard === undefined)
          facts.guard.push(`${path}.else[${k}].guard`);
      });
      let own: OverFrame | undefined;
      if (item.over !== undefined) {
        const a = index.get(item.over[0])!;
        const b = index.get(item.over[1])!;
        own = { path, lo: Math.min(a, b), hi: Math.max(a, b) };
        spans.push(own);
      }
      events.push({ open: own });
      visit(item.messages, `${path}.messages`);
      item.else?.forEach((b, k) => visit(b.messages, `${path}.else[${k}].messages`));
      events.push({ close: own });
    });
  };
  visit(spec.messages, 'messages');

  // a top-level note drawn inside a frame is one of its items
  const drawn = placeNotes(
    events,
    (e) => 'message' in e && e.message,
    spec.notes ?? [],
    (note, i): Event => ({ path: `notes[${i}]`, used: overIds(note.over), message: false }),
  );
  const around: OverFrame[] = [];
  for (const e of drawn) {
    if ('open' in e) {
      if (e.open) around.push(e.open);
    } else if ('close' in e) {
      if (e.close) around.pop();
    } else
      for (const f of around)
        if (f.first === undefined && e.used.some((id) => outside(index.get(id)!, f)))
          f.first = e.path;
  }
  for (const f of spans)
    if (f.first !== undefined) facts.span.push({ path: `${f.path}.over`, first: f.first });
}

/** The three legend rules. Top-level notes have no colour, so the items are the whole story. */
function legendFacts(spec: Sequence, facts: Facts): void {
  const legend = spec.legend ?? [];
  const colours = new Set<string>();
  const kinds = new Set<string>();
  let strong = false;
  const first: { path: string; colour?: string }[] = [];
  for (const { path, item } of flatten(spec.messages)) {
    if (isFrame(item)) continue;
    if (item.color !== undefined && !colours.has(item.color)) {
      colours.add(item.color);
      first.push({ path: `${path}.color`, colour: item.color });
    }
    if (isNoteItem(item)) continue;
    const m: SeqMessage = item;
    kinds.add(m.kind ?? 'sync');
    if (m.strong === true && !strong) {
      strong = true;
      first.push({ path: `${path}.strong` });
    }
  }
  if (legend.length === 0) {
    facts.legendMissing = first.length > 0;
    return;
  }
  const explained = new Set<string>(legend.flatMap((l) => (l.color ? [l.color] : [])));
  const explainsStrong = legend.some((l) => l.strong === true);
  for (const f of first)
    if (f.colour === undefined ? !explainsStrong : !explained.has(f.colour))
      facts.unexplained.push(f.path);
  legend.forEach((l, i) => {
    const used =
      (l.color !== undefined && colours.has(l.color)) ||
      (l.kind !== undefined && kinds.has(l.kind)) ||
      (l.strong === true && strong);
    if (!used) facts.unused.push(`legend[${i}]`);
  });
}

function prepare(spec: Sequence): Facts {
  const facts: Facts = {
    unbalanced: [],
    branch: [],
    open: [],
    empty: [],
    altSingle: [],
    guard: [],
    span: [],
    legendMissing: false,
    unexplained: [],
    unused: [],
  };
  const open = walkSequence(spec, {
    message: (s) => {
      if (s.unbalanced) facts.unbalanced.push(`${s.path}.deactivate`);
    },
    frameEnd: (path, _frame, differ) => {
      if (differ) facts.branch.push(path);
    },
  });
  for (const bar of open) facts.open.push(`${bar.openedBy}.activate`);
  frameFacts(spec, facts);
  legendFacts(spec, facts);
  return facts;
}

/** A rule that reports one list of paths. */
const listed = (
  code: string,
  severity: Finding['severity'],
  hint: string,
  paths: (f: Facts) => string[],
): Rule<Facts> => ({
  code,
  severity,
  hint,
  run(input, emit, expired) {
    for (const p of paths(input)) {
      if (expired()) return;
      emit(p);
    }
  },
});

const RULES: readonly Rule<Facts>[] = [
  listed(
    'sequence-activation-unbalanced',
    'error',
    'Nothing is active on the sender here; remove deactivate or activate it earlier.',
    (f) => f.unbalanced,
  ),
  listed(
    'sequence-activation-branch',
    'warn',
    'The branches of this frame leave different activations open; end each branch the same way.',
    (f) => f.branch,
  ),
  listed(
    'sequence-activation-open',
    'info',
    'This activation never ends; add deactivate on the reply that ends it.',
    (f) => f.open,
  ),
  listed(
    'sequence-frame-empty',
    'warn',
    'This frame or branch is empty; add a message or note, or remove it.',
    (f) => f.empty,
  ),
  listed(
    'sequence-alt-single',
    'warn',
    'An alt with one branch reads as opt; add an else branch or use opt.',
    (f) => f.altSingle,
  ),
  listed(
    'sequence-guard-missing',
    'warn',
    'Say the condition for this branch in guard.',
    (f) => f.guard,
  ),
  {
    code: 'sequence-frame-span',
    severity: 'warn',
    hint: 'Something inside this frame lies outside its over range; widen over or remove it.',
    run(input, emit) {
      for (const s of input.span) emit(s.path, [s.first]);
    },
  },
  listed(
    'sequence-legend-missing',
    'warn',
    'Colour or emphasis carries meaning here; add legend entries that say what each means.',
    (f) => (f.legendMissing ? ['legend'] : []),
  ),
  listed(
    'sequence-colour-unexplained',
    'warn',
    'This colour or emphasis is not in the legend; add an entry for it.',
    (f) => f.unexplained,
  ),
  listed(
    'sequence-legend-unused',
    'info',
    'No message uses this legend entry; remove it or use it.',
    (f) => f.unused,
  ),
];

/** Every finding in emission order. Default deadline: the check slice from now. */
export function sequenceChecks(
  spec: Sequence,
  opts: { deadline?: number; now?: () => number } = {},
): Finding[] {
  const now = opts.now ?? Date.now;
  const deadline = opts.deadline ?? now() + CHECK_SLICE_MS;
  // items (messages, notes, frames), branches, top-level notes, legend entries, plus one
  let cap = (spec.notes?.length ?? 0) + (spec.legend?.length ?? 0) + 1;
  for (const { item } of flatten(spec.messages))
    cap += isFrame(item) ? 2 + (item.else?.length ?? 0) : 1;
  return runChecks(RULES, prepare(spec), { deadline, now, cap });
}

/** Counts, the first `limit` items and the total, within `min(250 ms, remainingMs)`. */
export function sequenceSummary(spec: Sequence, limit: number, remainingMs: number): Summary {
  const deadline = Date.now() + Math.max(0, Math.min(CHECK_SLICE_MS, remainingMs));
  return summarize(sequenceChecks(spec, { deadline }), limit);
}
