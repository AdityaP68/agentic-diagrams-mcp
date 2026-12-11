// The sequence kind's spec: strict shapes, the raw pre-check that refuses over-cap input before zod walks it, the parse
// (items are chosen by their own key: `frame`, else `note`, else a message), and the one ordered walk with the
// activation state that the checks and the bars both follow. Contract: docs/knowledge/spec/sequence-frames.md.
// Pure and worker-safe. No default is added: the parsed spec of an old spec equals the input (file names are hashes).
import { z } from 'zod';
import { NAMED_COLOURS, type NamedColour } from './canvas.ts';
import { PanelsSchema } from './panels.ts';
import {
  idStr,
  issuesFromZod,
  label,
  list,
  rawLimits,
  safeGot,
  showText,
  textOpt,
  type Issue,
  type Parsed,
} from './common.ts';

export const MAX_MESSAGES = 200;
export const MAX_FRAMES = 50;
export const MAX_NOTES = 50;
export const MAX_FRAME_DEPTH = 4;
export const MAX_ELSE = 8;
export const MAX_LEGEND = 12;
export const FRAME_FONT = 12;
const MAX_ISSUES = 50;

export const FRAME_KINDS = ['alt', 'opt', 'loop', 'par', 'critical', 'break'] as const;
export type FrameKind = (typeof FRAME_KINDS)[number];
const WITH_ELSE: ReadonlySet<FrameKind> = new Set(['alt', 'par', 'critical']);

const MessageKind = z.enum(['sync', 'async', 'reply']);
export type MessageKind = z.infer<typeof MessageKind>;
const Named = z.enum(NAMED_COLOURS);
const Pair = z.tuple([idStr, idStr]);
const Over = z.union([idStr, Pair]);

const Participant = z.strictObject({ id: idStr, label: label(80).optional() });
const Message = z.strictObject({
  from: idStr,
  to: idStr,
  text: textOpt(200),
  kind: MessageKind.optional(),
  activate: z.boolean().optional(),
  deactivate: z.boolean().optional(),
  color: Named.optional(),
  strong: z.boolean().optional(),
  time: label(24).optional(),
});
const InlineNote = z.strictObject({ note: label(200), over: Over, color: Named.optional() });
// the item arrays of a frame are read one item at a time by `parseItems`
const Items = list(z.unknown(), MAX_MESSAGES);
const Branch = z.strictObject({ guard: label(80).optional(), messages: Items });
const FrameShell = z.strictObject({
  frame: z.enum(FRAME_KINDS),
  guard: label(80).optional(),
  over: Pair.optional(),
  messages: Items,
  else: list(Branch, MAX_ELSE, 1).optional(),
});
const Note = z.strictObject({
  over: Over,
  text: label(200),
  /** Number of messages (flattened order) before the note; default: after everything. */
  after: z.number().int().min(0).max(MAX_MESSAGES).optional(),
});
const LegendEntry = z
  .strictObject({
    label: label(60),
    color: Named.optional(),
    kind: MessageKind.optional(),
    strong: z.literal(true).optional(),
  })
  .refine(
    (l) => l.color !== undefined || l.kind !== undefined || l.strong !== undefined,
    'needs at least one of color, kind or strong',
  );

const Top = z.strictObject({
  title: label(120).optional(),
  takeaway: label(200).optional(),
  numbered: z.boolean().optional(),
  participants: list(Participant, 24, 1),
  messages: Items,
  notes: list(Note, MAX_NOTES).optional(),
  legend: list(LegendEntry, MAX_LEGEND).optional(),
  panels: PanelsSchema.optional(),
});

/** The shapes `parseSequence` reads, for the guide consistency test. */
export const SEQUENCE_SCHEMAS = { Top, Message, InlineNote, FrameShell };

export type SeqMessage = z.infer<typeof Message>;
export type SeqNoteItem = z.infer<typeof InlineNote>;
export interface SeqBranch {
  guard?: string | undefined;
  messages: SeqItem[];
}
export interface SeqFrame {
  frame: FrameKind;
  guard?: string | undefined;
  over?: [string, string] | undefined;
  messages: SeqItem[];
  else?: SeqBranch[] | undefined;
}
export type SeqItem = SeqMessage | SeqFrame | SeqNoteItem;
export type Sequence = Omit<z.infer<typeof Top>, 'messages'> & { messages: SeqItem[] };
export type { NamedColour };

export const isFrame = (it: SeqItem): it is SeqFrame => Object.hasOwn(it, 'frame');
export const isNoteItem = (it: SeqItem): it is SeqNoteItem =>
  !Object.hasOwn(it, 'frame') && Object.hasOwn(it, 'note');
export const overIds = (over: string | [string, string]): string[] =>
  typeof over === 'string' ? [over] : over;

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Count items over the raw input (iterative), so over-cap input is refused with one issue before zod walks it. */
function preCheck(input: unknown): Issue | undefined {
  if (!isPlain(input)) return undefined;
  let messages = 0;
  let frames = 0;
  let notes = 0;
  const stack: unknown[] = [];
  const pushAll = (v: unknown) => {
    if (Array.isArray(v)) for (const x of v) stack.push(x);
  };
  pushAll(input.messages);
  while (stack.length) {
    const item = stack.pop();
    if (isPlain(item) && Object.hasOwn(item, 'frame')) {
      frames++;
      pushAll(item.messages);
      if (Array.isArray(item.else)) for (const b of item.else) if (isPlain(b)) pushAll(b.messages);
    } else if (isPlain(item) && Object.hasOwn(item, 'note')) notes++;
    else messages++;
  }
  const over = (n: number, max: number, what: string): Issue | undefined =>
    n > max
      ? {
          path: 'messages',
          expected: `<= ${max} ${what}`,
          got: String(n),
          hint: `split the diagram: at most ${max} ${what}`,
        }
      : undefined;
  // top-level notes alone over their own cap keep the issue at `notes` (the list's schema rule)
  const top = Array.isArray(input.notes) ? input.notes.length : 0;
  return (
    over(messages, MAX_MESSAGES, 'messages') ??
    over(frames, MAX_FRAMES, 'frames') ??
    (notes > 0 ? over(notes + top, MAX_NOTES, 'notes') : undefined)
  );
}

const joinPath = (base: string, rest: string): string =>
  rest === '(root)' ? base : rest.startsWith('[') ? base + rest : `${base}.${rest}`;

/** `schema` is the item's own: the item arrays above are `unknown`, so the walk cannot start at `Top`. */
const prefixed = (base: string, error: z.ZodError, value: unknown, schema: z.ZodType): Issue[] =>
  issuesFromZod(error, value, schema).map((i) => ({ ...i, path: joinPath(base, i.path) }));

/** Parse one item array; `depth` is the number of frames around it. Recursion is bounded by MAX_FRAME_DEPTH. */
function parseItems(raw: unknown[], base: string, depth: number, issues: Issue[]): SeqItem[] {
  const out: SeqItem[] = [];
  for (let i = 0; i < raw.length && issues.length < MAX_ISSUES; i++) {
    const item = raw[i];
    const path = `${base}[${i}]`;
    if (isPlain(item) && Object.hasOwn(item, 'frame')) {
      if (depth >= MAX_FRAME_DEPTH) {
        issues.push({
          path: `${path}.frame`,
          expected: `frame depth <= ${MAX_FRAME_DEPTH}`,
          got: `depth ${depth + 1}`,
          hint: `nest at most ${MAX_FRAME_DEPTH} frames`,
        });
        continue;
      }
      const r = FrameShell.safeParse(item);
      if (!r.success) {
        issues.push(...prefixed(path, r.error, item, FrameShell).slice(0, MAX_ISSUES));
        continue;
      }
      const f = r.data;
      if (f.else !== undefined && !WITH_ELSE.has(f.frame))
        issues.push({
          path: `${path}.else`,
          expected: 'else only on alt, par or critical',
          got: safeGot(f.else),
          hint: 'else only on alt, par or critical',
        });
      // assigning keys that exist keeps their order: the parsed spec deep-equals the input
      const frame = { ...f } as SeqFrame;
      frame.messages = parseItems(f.messages, `${path}.messages`, depth + 1, issues);
      if (f.else !== undefined)
        frame.else = f.else.map((b, k) => ({
          ...b,
          messages: parseItems(b.messages, `${path}.else[${k}].messages`, depth + 1, issues),
        }));
      out.push(frame);
      continue;
    }
    const schema = isPlain(item) && Object.hasOwn(item, 'note') ? InlineNote : Message;
    const r = schema.safeParse(item);
    if (r.success) out.push(r.data);
    else issues.push(...prefixed(path, r.error, item, schema).slice(0, MAX_ISSUES));
  }
  return out;
}

export interface Walked {
  path: string;
  item: SeqItem;
}

/** Every item in drawn order (a frame, then its first body, then each else branch) with its tree path. */
export function flatten(items: SeqItem[], base = 'messages', out: Walked[] = []): Walked[] {
  items.forEach((item, i) => {
    const path = `${base}[${i}]`;
    out.push({ path, item });
    if (!isFrame(item)) return;
    flatten(item.messages, `${path}.messages`, out);
    item.else?.forEach((b, k) => flatten(b.messages, `${path}.else[${k}].messages`, out));
  });
  return out;
}

/**
 * The one placement of top-level notes in a drawn-order list (layout and checks share it): `after: 0` first, `after: k`
 * directly after message k - 1 (flattened order), no `after` at the very end; one position keeps the array order.
 */
export function placeNotes<E, N extends { after?: number | undefined }>(
  entries: readonly E[],
  isMessage: (entry: E) => boolean,
  notes: readonly N[],
  entry: (note: N, i: number) => E,
): E[] {
  const afterMessage: number[] = [0];
  entries.forEach((e, i) => {
    if (isMessage(e)) afterMessage.push(i + 1);
  });
  const at = new Map<number, E[]>();
  notes.forEach((note, i) => {
    const pos = note.after === undefined ? entries.length : afterMessage[note.after]!;
    const list = at.get(pos) ?? [];
    list.push(entry(note, i));
    at.set(pos, list);
  });
  const out: E[] = [];
  for (let i = 0; i <= entries.length; i++) {
    for (const e of at.get(i) ?? []) out.push(e);
    if (i < entries.length) out.push(entries[i]!);
  }
  return out;
}

/** Ids that must name a participant, and `after` within the flattened message count. */
function crossChecks(spec: Sequence): Issue[] {
  const issues: Issue[] = [];
  const add = (path: string, message: string, got: unknown) => {
    if (issues.length < MAX_ISSUES)
      issues.push({ path, expected: message, got: safeGot(got), hint: message });
  };
  const ids = new Set<string>();
  spec.participants.forEach((p, i) => {
    if (ids.has(p.id)) add(`participants[${i}].id`, `duplicate id "${showText(p.id, 40)}"`, p.id);
    ids.add(p.id);
  });
  const known = `one of the participant ids (${[...ids].slice(0, 8).join(', ')}${ids.size > 8 ? ', ...' : ''})`;
  const check = (id: string, path: string) => {
    if (!ids.has(id)) add(path, `must be ${known}`, id);
  };
  const checkOver = (over: string | [string, string], path: string) => {
    if (typeof over === 'string') check(over, path);
    else over.forEach((id, k) => check(id, `${path}[${k}]`));
  };
  let messages = 0;
  for (const { path, item } of flatten(spec.messages)) {
    if (isFrame(item)) {
      if (item.over !== undefined) checkOver(item.over, `${path}.over`);
    } else if (isNoteItem(item)) checkOver(item.over, `${path}.over`);
    else {
      messages++;
      check(item.from, `${path}.from`);
      check(item.to, `${path}.to`);
    }
  }
  spec.notes?.forEach((nt, i) => {
    checkOver(nt.over, `notes[${i}].over`);
    if (nt.after !== undefined && nt.after > messages)
      add(`notes[${i}].after`, `must be <= the message count (${messages})`, nt.after);
  });
  return issues;
}

/** The raw guard, the count pre-check, the strict shapes item by item, then the cross-reference rules. */
export function parseSequence(raw: unknown): Parsed<Sequence> {
  const lim = rawLimits(raw);
  if (lim) return { ok: false, issues: [lim] };
  const pre = preCheck(raw);
  if (pre) return { ok: false, issues: [pre] };
  const top = Top.safeParse(raw);
  const issues = top.success ? [] : issuesFromZod(top.error, raw, Top);
  const items =
    isPlain(raw) && Array.isArray(raw.messages) && raw.messages.length <= MAX_MESSAGES
      ? parseItems(raw.messages, 'messages', 0, issues)
      : [];
  if (!top.success || issues.length) return { ok: false, issues: issues.slice(0, MAX_ISSUES) };
  const spec: Sequence = { ...top.data, messages: items };
  const cross = crossChecks(spec);
  return cross.length ? { ok: false, issues: cross } : { ok: true, spec };
}

// ---------------------------------------------------------------------------------------------------------
// The walk with the activation state (spec section 2)

export interface Bar {
  /** Index of the participant the bar is on. */
  participant: number;
  /** 0 for the first open bar of that participant, plus one per nested bar. */
  depth: number;
  /** Tree path of the message that opened it. */
  openedBy: string;
}

export interface MessageStep {
  path: string;
  message: SeqMessage;
  /** Position in flattened message order, from 0. */
  index: number;
  from: number;
  to: number;
  /** The bar the arrow starts on (the sender's top bar before any pop). */
  source: Bar | undefined;
  /** The bar the arrow ends on (the target's top bar after any push). */
  target: Bar | undefined;
  closed: Bar | undefined;
  opened: Bar | undefined;
  /** `deactivate` with no open bar on the sender. */
  unbalanced: boolean;
}

export interface Visitor {
  message?(step: MessageStep): void;
  note?(path: string, note: SeqNoteItem): void;
  frameStart?(path: string, frame: SeqFrame): void;
  /**
   * Before else branch `k`. In `alt` and `critical` every branch starts from the frame's entry state: `ended` are the
   * bars open at the end of the branch before, `restored` the bars open at the frame's start. Both empty otherwise.
   */
  branch?(path: string, frame: SeqFrame, k: number, ended: Bar[], restored: Bar[]): void;
  frameEnd?(path: string, frame: SeqFrame, branchesDiffer: boolean): void;
}

/** Walk the items in drawn order; returns the bars still open after the last item. */
export function walkSequence(spec: Sequence, v: Visitor): Bar[] {
  const index = new Map(spec.participants.map((p, i) => [p.id, i]));
  let stacks: Bar[][] = spec.participants.map(() => []);
  let count = 0;
  const snapshot = () => stacks.map((s) => s.slice());
  const open = () => stacks.flat();
  const visit = (items: SeqItem[], base: string): void => {
    items.forEach((item, i) => {
      const path = `${base}[${i}]`;
      if (isFrame(item)) {
        v.frameStart?.(path, item);
        const restarts = item.frame === 'alt' || item.frame === 'critical';
        const entry = restarts ? snapshot() : undefined;
        const depths = new Set<string>();
        const end = () => depths.add(stacks.map((s) => s.length).join(','));
        visit(item.messages, `${path}.messages`);
        end();
        item.else?.forEach((b, k) => {
          const ended = entry ? open() : [];
          if (entry) stacks = entry.map((s) => s.slice());
          v.branch?.(`${path}.else[${k}]`, item, k, ended, entry ? open() : []);
          visit(b.messages, `${path}.else[${k}].messages`);
          end();
        });
        v.frameEnd?.(path, item, restarts && depths.size > 1);
        return;
      }
      if (isNoteItem(item)) {
        v.note?.(path, item);
        return;
      }
      const from = index.get(item.from)!;
      const to = index.get(item.to)!;
      const source = stacks[from]!.at(-1);
      const closed = item.deactivate ? stacks[from]!.pop() : undefined;
      let opened: Bar | undefined;
      if (item.activate) {
        opened = { participant: to, depth: stacks[to]!.length, openedBy: path };
        stacks[to]!.push(opened);
      }
      v.message?.({
        path,
        message: item,
        index: count++,
        from,
        to,
        source,
        target: stacks[to]!.at(-1),
        closed,
        opened,
        unbalanced: item.deactivate === true && closed === undefined,
      });
    });
  };
  visit(spec.messages, 'messages');
  return open();
}
