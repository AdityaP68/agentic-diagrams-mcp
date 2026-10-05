// Sequence diagram: participants across the top and bottom, lifelines, messages (sync/async/reply/self) and notes.
// Shared contract with the Mermaid exporter: { title?, participants: [{id,label?}], messages: [{from,to,text,kind?}],
// notes?: [{over: id | [id,id], text, after?}] }.
import { z } from 'zod';
import {
  Canvas,
  FONT,
  addIssue,
  idStr,
  label,
  list,
  textOpt,
  uniqueIds,
  wrap,
  type DiagramSvg,
  type KindDef,
  type ThemeName,
} from './common.ts';

const Participant = z.strictObject({ id: idStr, label: label(80).optional() });
const Message = z.strictObject({
  from: idStr,
  to: idStr,
  text: textOpt(200),
  kind: z.enum(['sync', 'async', 'reply']).optional(),
});
const Note = z.strictObject({
  over: z.union([idStr, z.tuple([idStr, idStr])]),
  text: label(200),
  /** Number of messages that come before the note (0..messages.length); default: after the last message. */
  after: z.number().int().min(0).max(200).optional(),
});

export const SequenceSchema = z
  .strictObject({
    title: label(120).optional(),
    participants: list(Participant, 24, 1),
    messages: list(Message, 200),
    notes: list(Note, 50).optional(),
  })
  .superRefine((s, ctx) => {
    const ids = uniqueIds(
      ctx,
      s.participants.map((p) => p.id),
      'participants',
      'id',
    );
    const known = `one of the participant ids (${[...ids].slice(0, 8).join(', ')}${ids.size > 8 ? ', ...' : ''})`;
    s.messages.forEach((m, i) => {
      if (!ids.has(m.from)) addIssue(ctx, ['messages', i, 'from'], `must be ${known}`);
      if (!ids.has(m.to)) addIssue(ctx, ['messages', i, 'to'], `must be ${known}`);
    });
    (s.notes ?? []).forEach((nt, i) => {
      const over = typeof nt.over === 'string' ? [nt.over] : nt.over;
      over.forEach((id, k) => {
        if (!ids.has(id))
          addIssue(
            ctx,
            typeof nt.over === 'string' ? ['notes', i, 'over'] : ['notes', i, 'over', k],
            `must be ${known}`,
          );
      });
      if (nt.after !== undefined && nt.after > s.messages.length)
        addIssue(ctx, ['notes', i, 'after'], `must be <= the message count (${s.messages.length})`);
    });
  });
export type Sequence = z.infer<typeof SequenceSchema>;

type Row = { t: 'msg'; i: number } | { t: 'note'; i: number };

export function renderSequence(spec: Sequence, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const P = spec.participants;
  const idx = new Map(P.map((p, i) => [p.id, i]));
  const heads = P.map((p) => wrap(p.label ?? p.id, FONT, 150, 2, true));
  const boxW = heads.map((h) => Math.max(72, h.width + 20));
  const boxH = Math.max(...heads.map((h) => h.height)) + 14;

  const msgText = spec.messages.map((m) =>
    m.text.trim() ? wrap(m.text, FONT, 240, 3) : undefined,
  );
  const notes = spec.notes ?? [];
  const noteSpan = notes.map((nt) => {
    const over = typeof nt.over === 'string' ? [nt.over] : nt.over;
    const a = idx.get(over[0]!)!;
    const b = idx.get(over[over.length - 1]!)!;
    return { a: Math.min(a, b), b: Math.max(a, b) };
  });
  const noteText = notes.map((nt, i) =>
    wrap(nt.text, FONT, noteSpan[i]!.a === noteSpan[i]!.b ? 220 : 320, 4),
  );

  // lifeline distances: grow gaps until every label fits between its endpoints
  const gap = P.slice(1).map((_, k) => (boxW[k]! + boxW[k + 1]!) / 2 + 28);
  const needs: { a: number; b: number; need: number }[] = [];
  spec.messages.forEach((m, i) => {
    const a = idx.get(m.from)!;
    const b = idx.get(m.to)!;
    const w = msgText[i]?.width ?? 0;
    if (a !== b) needs.push({ a: Math.min(a, b), b: Math.max(a, b), need: w + 28 });
    else if (a < P.length - 1) needs.push({ a, b: a + 1, need: 36 + 10 + w + 16 });
  });
  notes.forEach((_, i) => {
    const { a, b } = noteSpan[i]!;
    if (a !== b) needs.push({ a, b, need: noteText[i]!.width + 16 - 40 });
  });
  needs.sort((p, q) => p.b - p.a - (q.b - q.a) || p.a - q.a || p.b - q.b);
  for (const nd of needs) {
    let sum = 0;
    for (let k = nd.a; k < nd.b; k++) sum += gap[k]!;
    if (sum < nd.need) for (let k = nd.a; k < nd.b; k++) gap[k]! += (nd.need - sum) / (nd.b - nd.a);
  }
  const xs: number[] = [0];
  gap.forEach((g, k) => xs.push(xs[k]! + g));

  // rows in order: notes follow the message they are attached to
  const rows: Row[] = [];
  const noteAt = (k: number) =>
    notes.forEach((nt, i) => {
      if ((nt.after ?? spec.messages.length) === k) rows.push({ t: 'note', i });
    });
  noteAt(0);
  spec.messages.forEach((_, i) => {
    rows.push({ t: 'msg', i });
    noteAt(i + 1);
  });

  const heights = rows.map((r) => {
    if (r.t === 'note') return noteText[r.i]!.height + 16 + 12;
    const m = spec.messages[r.i]!;
    const th = msgText[r.i]?.height ?? 0;
    return m.from === m.to ? Math.max(th, 18) + 20 : th + 22;
  });
  const top0 = boxH + 14;
  const bottom = top0 + heights.reduce((a, b) => a + b, 0) + 8;

  const head = (k: number, y: number, group: string) => {
    const r = { x: xs[k]! - boxW[k]! / 2, y, w: boxW[k]!, h: boxH };
    c.rect(r, { fill: t.kindFills[1]!, stroke: t.nodeStroke, rx: 6, id: P[k]!.id, group });
    c.block(heads[k]!, xs[k]!, y + 7, { anchor: 'middle', within: r });
  };
  P.forEach((_, k) => {
    c.line(xs[k]!, boxH, xs[k]!, bottom, { stroke: t.edge, sw: 1, dash: '5 4' });
  });
  P.forEach((_, k) => {
    head(k, 0, 'participants-top');
    head(k, bottom, 'participants-bottom');
  });
  c.drawn += P.length;

  let y = top0;
  rows.forEach((r, ri) => {
    if (r.t === 'note') {
      const { a, b } = noteSpan[r.i]!;
      const tx = noteText[r.i]!;
      const w = a === b ? tx.width + 16 : xs[b]! - xs[a]! + 40;
      const box = { x: (xs[a]! + xs[b]!) / 2 - w / 2, y: y + 2, w, h: tx.height + 16 };
      c.rect(box, {
        fill: t.kindFills[3]!,
        stroke: t.nodeStroke,
        sw: 1,
        id: `note:${r.i}`,
        group: 'notes',
      });
      c.block(tx, box.x + w / 2, box.y + 8, { anchor: 'middle', within: box });
    } else {
      const m = spec.messages[r.i]!;
      const a = xs[idx.get(m.from)!]!;
      const b = xs[idx.get(m.to)!]!;
      const tx = msgText[r.i];
      const th = tx?.height ?? 0;
      const kind = m.kind ?? 'sync';
      const dash = kind === 'reply' ? '6 4' : undefined;
      if (a === b) {
        const ay = y + 6 + Math.max(0, th / 2 - 9);
        const d = `M${a} ${ay}H${a + 36}V${ay + 18}H${a + 1}`;
        c.path(
          d,
          { x: a, y: ay, w: 36, h: 18 },
          { stroke: t.edge, sw: 1.5, ...(dash ? { dash } : {}) },
        );
        c.arrowHead(a, ay + 18, Math.PI, kind === 'sync', t.edge);
        if (tx) {
          const k = idx.get(m.from)!;
          // the text must end before the next lifeline (the last participant has free space to its right)
          const room = k < gap.length ? gap[k]! - 44 - 6 : tx.width;
          const within = { x: a + 44, y: ay + 9 - th / 2, w: room, h: th };
          c.block(tx, a + 44, ay + 9 - th / 2, { within });
        }
      } else {
        const dir = b > a ? 1 : -1;
        const lo = Math.min(a, b);
        const ay = y + (tx ? th + 14 : 12);
        c.line(a, ay, b - dir, ay, { stroke: t.edge, sw: 1.5, ...(dash ? { dash } : {}) });
        c.arrowHead(b, ay, dir > 0 ? 0 : Math.PI, kind === 'sync', t.edge);
        if (tx) {
          const within = { x: lo + 6, y: y + 2, w: Math.abs(b - a) - 12, h: th };
          c.block(tx, (a + b) / 2, y + 2, { anchor: 'middle', within });
        }
      }
    }
    y += heights[ri]!;
  });
  c.drawn += rows.length;

  c.title(spec.title, xs[xs.length - 1]! - xs[0]! + (boxW[0]! + boxW[boxW.length - 1]!) / 2);
  return c.finish(spec.title ?? 'Sequence diagram');
}

export const SEQUENCE: KindDef<Sequence> = {
  id: 'sequence',
  schema: SequenceSchema,
  render: renderSequence,
};
