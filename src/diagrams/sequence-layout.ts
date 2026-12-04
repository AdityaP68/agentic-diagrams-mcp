// Geometry of a sequence diagram, in its own coordinates (heads at y = 0), and the seam `layoutSequence` that reports it
// in picture coordinates. Rich mode (frames, inline notes, bars, colour, marks, numbers, legend, takeaway) places labels
// beside the arrow; without it every number is what it has always been (the goldens pin it). Pure and worker-safe.
// Contract: docs/knowledge/spec/sequence-frames.md sections 2, 3 and 7.
import {
  FONT,
  SMALL,
  lineHeight,
  tw,
  wrap,
  type Rect,
  type ThemeName,
  type Wrapped,
} from './common.ts';
import { paintSequence } from './sequence-paint.ts';
import {
  FRAME_FONT,
  flatten,
  isFrame,
  isNoteItem,
  overIds,
  placeNotes,
  walkSequence,
  type Bar,
  type FrameKind,
  type MessageStep,
  type NamedColour,
  type SeqFrame,
  type SeqItem,
  type Sequence,
} from './sequence-spec.ts';

const BAR_W = 10;
const BAR_STEP = 6;
const SELF_W = 36;
const SELF_H = 18;
/** Room a frame leaves around the lifelines it covers, and around everything else inside it. */
const FRAME_PAD = 16;
const FRAME_INSET = 10;
/** Space above a frame inside its top row, so that neighbouring frames do not touch. */
const FRAME_LEAD = 4;
const BOTTOM_ROW = 10;
const TAB_H = 18;
const GUARD_W = 320;
/** Left edge of a rich label, from the left end of its line. */
const LABEL_INSET = 10;
/** Space a label or guard leaves after a bar it moved past. */
const PAST_BAR = 6;
/** Space between the end of a tab and a bar to its right. */
const TAB_CLEAR = 4;
/** Overlaps up to this are rounding, not contact. */
const EPS = 0.01;

export interface Label extends Rect {
  /** The page colour is painted behind the label: a lifeline lies strictly inside it, or it is `overBar`. */
  halo: boolean;
  /** No place on the line was clear of the bars: the backing is painted over them, under the text. */
  overBar: boolean;
}

export interface PlanMessage {
  step: MessageStep;
  self: boolean;
  x1: number;
  x2: number;
  /** The arrow (for a self call, where it leaves). */
  y: number;
  text: Wrapped | undefined;
  /** `n.` before the text (rich). */
  prefix: string | undefined;
  /** `[time]` after the text (rich). */
  mark: Wrapped | undefined;
  /** Distance from the label's left edge to its text. */
  indent: number;
  label: Label | undefined;
}

export interface PlanNote {
  id: string;
  text: Wrapped;
  color: NamedColour | undefined;
  box: Rect;
}

/** A wrapped `[guard]` and where it goes. */
export interface PlanGuard {
  text: Wrapped;
  box: Rect;
}

export interface PlanFrame extends Rect {
  path: string;
  kind: FrameKind;
  tab: Rect;
  guard: PlanGuard | undefined;
  dividers: { path: string; y: number; guard: PlanGuard | undefined }[];
}

export type PlanRow = { path: string; y: number; h: number } & (
  | { kind: 'message'; message: PlanMessage }
  | { kind: 'note'; note: PlanNote }
  | { kind: 'frame-top' | 'divider' | 'frame-bottom' }
);

export interface PlanBar extends Rect {
  participant: number;
  depth: number;
}

export interface SequencePlan {
  rich: boolean;
  heads: Wrapped[];
  boxW: number[];
  boxH: number;
  xs: number[];
  gap: number[];
  rows: PlanRow[];
  /** Outermost first. */
  frames: PlanFrame[];
  bars: PlanBar[];
  bottom: number;
}

type NoteSpec = { over: string | [string, string]; text: string; color?: NamedColour | undefined };

type Pre = { path: string } & (
  | { kind: 'message'; step: MessageStep }
  | { kind: 'note'; note: NoteSpec; id: string }
  | { kind: 'frame-top'; frame: SeqFrame }
  | { kind: 'divider'; guard: string | undefined; ended: Bar[]; restored: Bar[] }
  | { kind: 'frame-bottom' }
);

/** Any feature that old specs do not have; `numbered: false`, `legend: []` and `false` flags are not features. */
function isRich(spec: Sequence): boolean {
  if (spec.takeaway !== undefined || spec.numbered === true || (spec.legend?.length ?? 0) > 0)
    return true;
  return flatten(spec.messages).some(
    ({ item }) =>
      isFrame(item) ||
      isNoteItem(item) ||
      item.activate === true ||
      item.deactivate === true ||
      item.color !== undefined ||
      item.strong === true ||
      item.time !== undefined,
  );
}

/** The rows in drawn order (top-level notes placed after their message), and the bars still open at the end. */
function sequenceRows(spec: Sequence): { pre: Pre[]; open: Bar[] } {
  const base: Pre[] = [];
  const open = walkSequence(spec, {
    message: (step) => base.push({ kind: 'message', path: step.path, step }),
    note: (path, n) =>
      base.push({
        kind: 'note',
        path,
        note: { over: n.over, text: n.note, color: n.color },
        id: `note:${path}`,
      }),
    frameStart: (path, frame) => base.push({ kind: 'frame-top', path, frame }),
    branch: (path, frame, k, ended, restored) =>
      base.push({ kind: 'divider', path, guard: frame.else![k]!.guard, ended, restored }),
    frameEnd: (path) => base.push({ kind: 'frame-bottom', path }),
  });

  const pre = placeNotes(
    base,
    (r) => r.kind === 'message',
    spec.notes ?? [],
    (note, i): Pre => ({ kind: 'note', path: `notes[${i}]`, note, id: `note:${i}` }),
  );
  return { pre, open };
}

/** How far a bar's edge lies from its lifeline, on the side facing right (+1) or left (-1). */
const edgeOf = (bar: Bar | undefined, side: 1 | -1): number =>
  bar ? (side * BAR_W) / 2 + BAR_STEP * bar.depth : 0;

const guardText = (guard: string | undefined): Wrapped | undefined =>
  guard === undefined ? undefined : wrap(`[${guard}]`, FRAME_FONT, GUARD_W, 2);

const tabWidth = (kind: FrameKind): number => Math.ceil(tw(kind, FRAME_FONT, true)) + 18;

/** A frame is at least its tab, its widest guard and a margin wide. */
const frameMinWidth = (frame: SeqFrame): number => {
  const guards = [frame.guard, ...(frame.else?.map((b) => b.guard) ?? [])];
  return tabWidth(frame.frame) + Math.max(0, ...guards.map((g) => guardText(g)?.width ?? 0)) + 24;
};

/** Participant indexes a frame covers: every one used inside it (any depth) and both ends of `over`. */
function usedBy(frame: SeqFrame, idx: Map<string, number>, out = new Set<number>()): Set<number> {
  for (const id of frame.over ?? []) out.add(idx.get(id)!);
  const visit = (items: SeqItem[]) => {
    for (const item of items) {
      if (isFrame(item)) usedBy(item, idx, out);
      else
        for (const id of isNoteItem(item) ? overIds(item.over) : [item.from, item.to])
          out.add(idx.get(id)!);
    }
  };
  visit(frame.messages);
  for (const b of frame.else ?? []) visit(b.messages);
  return out;
}

export function planSequence(spec: Sequence): SequencePlan {
  const rich = isRich(spec);
  const P = spec.participants;
  const idx = new Map(P.map((p, i) => [p.id, i]));
  const heads = P.map((p) => wrap(p.label ?? p.id, FONT, 150, 2, true));
  const boxW = heads.map((h) => Math.max(72, h.width + 20));
  const boxH = Math.max(...heads.map((h) => h.height)) + 14;
  const { pre, open } = sequenceRows(spec);
  const lh = lineHeight(FONT);

  // ---- texts ----
  const parts = (step: MessageStep) => {
    const m = step.message;
    const text = m.text.trim() ? wrap(m.text, FONT, 240, 3) : undefined;
    const prefix = spec.numbered === true ? `${step.index + 1}.` : undefined;
    const mark = m.time === undefined ? undefined : wrap(`[${m.time}]`, SMALL, 280, 1);
    const indent = prefix === undefined ? 0 : tw(prefix, SMALL) + (text || mark ? 4 : 0);
    const lastW = text ? tw(text.lines[text.lines.length - 1]!, FONT) + 5 : 0;
    const w = indent + Math.max(text?.width ?? 0, mark ? lastW + mark.width : 0);
    const h = text ? text.height : prefix !== undefined || mark ? lh : 0;
    return { text, prefix, mark, indent, w, h };
  };
  const messageParts = new Map<Pre, ReturnType<typeof parts>>();
  const noteParts = new Map<Pre, { a: number; b: number; text: Wrapped }>();
  for (const r of pre) {
    if (r.kind === 'message') messageParts.set(r, parts(r.step));
    else if (r.kind === 'note') {
      const over = overIds(r.note.over);
      const a = idx.get(over[0]!)!;
      const b = idx.get(over[over.length - 1]!)!;
      noteParts.set(r, {
        a: Math.min(a, b),
        b: Math.max(a, b),
        text: wrap(r.note.text, FONT, a === b ? 220 : 320, 4),
      });
    }
  }

  // ---- lifeline distances: grow gaps until every label fits between its endpoints ----
  const gap = P.slice(1).map((_, k) => (boxW[k]! + boxW[k + 1]!) / 2 + 28);
  const needs: { a: number; b: number; need: number }[] = [];
  for (const r of pre) {
    if (r.kind !== 'message') continue;
    const { from: a, to: b, source, target } = r.step;
    const { w } = messageParts.get(r)!;
    if (a !== b) {
      const [left, right] = a < b ? [source, target] : [target, source];
      const need = rich ? (w > 0 ? w + 24 : 28) + edgeOf(left, 1) - edgeOf(right, -1) : w + 28;
      needs.push({ a: Math.min(a, b), b: Math.max(a, b), need });
    } else if (a < P.length - 1) {
      const need = rich
        ? Math.max(edgeOf(source, 1), edgeOf(target, 1)) + SELF_W + 8 + w + 14
        : SELF_W + 10 + w + 16;
      needs.push({ a, b: a + 1, need });
    }
  }
  for (const r of pre) {
    if (r.kind !== 'note') continue;
    const { a, b, text } = noteParts.get(r)!;
    if (a !== b) needs.push({ a, b, need: text.width + 16 - 40 });
  }
  for (const r of pre) {
    if (r.kind !== 'frame-top') continue;
    const used = [...usedBy(r.frame, idx)];
    if (used.length === 0) continue;
    const a = Math.min(...used);
    const b = Math.max(...used);
    if (a !== b) needs.push({ a, b, need: frameMinWidth(r.frame) - 2 * FRAME_PAD });
  }
  needs.sort((p, q) => p.b - p.a - (q.b - q.a) || p.a - q.a || p.b - q.b);
  for (const nd of needs) {
    let sum = 0;
    for (let k = nd.a; k < nd.b; k++) sum += gap[k]!;
    if (sum < nd.need) for (let k = nd.a; k < nd.b; k++) gap[k]! += (nd.need - sum) / (nd.b - nd.a);
  }
  const xs: number[] = [0];
  gap.forEach((g, k) => xs.push(xs[k]! + g));

  // ---- row heights ----
  const guards = new Map<Pre, Wrapped | undefined>();
  const heights = pre.map((r) => {
    if (r.kind === 'note') return noteParts.get(r)!.text.height + 16 + 12;
    if (r.kind === 'message') {
      const th = messageParts.get(r)!.h;
      return r.step.from === r.step.to ? Math.max(th, SELF_H) + 20 : th + 22;
    }
    if (r.kind === 'frame-bottom') return BOTTOM_ROW;
    const guard = guardText(r.kind === 'frame-top' ? r.frame.guard : r.guard);
    guards.set(r, guard);
    if (r.kind === 'divider') return guard ? guard.height + 10 : 10;
    return FRAME_LEAD + Math.max(TAB_H, (guard?.height ?? 0) + 2) + 6;
  });
  const top0 = boxH + 14;
  const total = heights.reduce((a, b) => a + b, 0);
  const bottom = top0 + total + 8;

  // ---- rows ----
  const rows: PlanRow[] = [];
  let y = top0;
  pre.forEach((r, i) => {
    const h = heights[i]!;
    const at = { path: r.path, y, h };
    if (r.kind === 'message') {
      const { step } = r;
      const { text, prefix, mark, indent, w, h: th } = messageParts.get(r)!;
      const a = xs[step.from]!;
      const b = xs[step.to]!;
      const self = step.from === step.to;
      const dir = b > a ? 1 : -1;
      const x1 = a + edgeOf(step.source, self || dir > 0 ? 1 : -1);
      const x2 = b + edgeOf(step.target, self || dir < 0 ? 1 : -1);
      const ay = self ? y + 6 + Math.max(0, th / 2 - 9) : y + (th ? th + 14 : 12);
      let place: Rect | undefined;
      if (self) {
        const left = rich ? Math.max(x1, x2) + SELF_W + 8 : a + SELF_W + 8;
        if (th) place = { x: left, y: ay + 9 - th / 2, w, h: th };
      } else if (th) {
        const left = rich ? Math.min(x1, x2) + LABEL_INSET : (a + b) / 2 - w / 2;
        place = { x: left, y: y + 2, w, h: th };
      }
      rows.push({
        ...at,
        kind: 'message',
        message: {
          step,
          self,
          x1,
          x2,
          y: ay,
          text,
          prefix,
          mark,
          indent,
          label: place ? { ...place, halo: false, overBar: false } : undefined,
        },
      });
    } else if (r.kind === 'note') {
      const { a, b, text } = noteParts.get(r)!;
      const w = a === b ? text.width + 16 : xs[b]! - xs[a]! + 40;
      const box = { x: (xs[a]! + xs[b]!) / 2 - w / 2, y: y + 2, w, h: text.height + 16 };
      rows.push({ ...at, kind: 'note', note: { id: r.id, text, color: r.note.color, box } });
    } else rows.push({ ...at, kind: r.kind });
    y += h;
  });

  const bars = activationBars(pre, rows, open, xs, top0 + total);
  const byX = [...bars].sort((a, b) => a.x - b.x);
  if (rich) placeLabels(rows, byX, xs);
  const frames = frameRects(pre, rows, guards, byX, xs, idx);
  return { rich, heads, boxW, boxH, xs, gap, rows, frames, bars, bottom };
}

const sharesHeight = (bar: Rect, y: number, h: number): boolean =>
  Math.min(bar.y + bar.h, y + h) - Math.max(bar.y, y) > EPS;

/**
 * The first x from `from` where a box of this size meets no bar: after each bar it would meet, that bar's right edge
 * plus a margin. `byX` is sorted by left edge and every bar has one width, so one pass is enough.
 */
function clearOfBars(byX: PlanBar[], from: number, y: number, w: number, h: number): number {
  let x = from;
  for (const bar of byX) {
    if (!sharesHeight(bar, y, h)) continue;
    if (bar.x >= x + w - EPS) break;
    if (bar.x + bar.w > x + EPS) x = bar.x + bar.w + PAST_BAR;
  }
  return x;
}

/** Move each label clear of the bars while it stays on its line; else leave it and mark it `overBar`. */
function placeLabels(rows: PlanRow[], byX: PlanBar[], xs: number[]): void {
  for (const row of rows) {
    if (row.kind !== 'message') continue;
    const { label, self, x1, x2, step } = row.message;
    if (!label) continue;
    const x = clearOfBars(byX, label.x, label.y, label.w, label.h);
    if (x !== label.x) {
      // a self call has room up to the next lifeline (the last participant has free space to its right)
      const next = xs[step.from + 1];
      const end = !self ? Math.max(x1, x2) : next === undefined ? Infinity : next - BAR_W / 2;
      if (x + label.w <= end) label.x = x;
      else label.overBar = true;
    }
    label.halo = label.overBar || xs.some((l) => l > label.x && l < label.x + label.w);
  }
}

/**
 * One rectangle per stretch a bar is on screen. A divider of `alt`/`critical` cuts only the bars that differ between
 * the end of the branch before and the frame's start, so the number of rectangles is linear in the messages.
 */
function activationBars(
  pre: Pre[],
  rows: PlanRow[],
  open: Bar[],
  xs: number[],
  end: number,
): PlanBar[] {
  const bars: PlanBar[] = [];
  const start = new Map<Bar, number>();
  const close = (bar: Bar, to: number) => {
    const from = start.get(bar);
    start.delete(bar);
    if (from === undefined || !(to > from)) return;
    bars.push({
      participant: bar.participant,
      depth: bar.depth,
      x: xs[bar.participant]! - BAR_W / 2 + BAR_STEP * bar.depth,
      y: from,
      w: BAR_W,
      h: to - from,
    });
  };
  pre.forEach((r, i) => {
    const row = rows[i]!;
    if (r.kind === 'divider') {
      const kept = new Set(r.restored);
      for (const bar of r.ended) if (!kept.has(bar)) close(bar, row.y);
      // still on screen: open through the whole branch; else closed in it and back for the next one
      for (const bar of r.restored) if (!start.has(bar)) start.set(bar, row.y + row.h);
    } else if (row.kind === 'message') {
      const { step, self, y } = row.message;
      if (step.closed) close(step.closed, y);
      if (step.opened) start.set(step.opened, self ? y + SELF_H : y);
    }
  });
  for (const bar of open) close(bar, end);
  return bars;
}

interface OpenFrame {
  frame: SeqFrame;
  out: PlanFrame;
  top: PlanRow;
  topGuard: Wrapped | undefined;
  used: Set<number>;
  dividerGuards: (Wrapped | undefined)[];
  lo: number;
  hi: number;
}

/** The left edge moved so that the tab ends before every bar of the top row it would meet. */
function tabClear(byX: PlanBar[], left: number, tabW: number, top: PlanRow): number {
  let x = left;
  for (let i = byX.length - 1; i >= 0; i--) {
    const bar = byX[i]!;
    if (sharesHeight(bar, top.y, top.h) && bar.x + bar.w > x + EPS && bar.x < x + tabW + TAB_CLEAR)
      x = bar.x - TAB_CLEAR - tabW;
  }
  return x;
}

const placed = (text: Wrapped | undefined, byX: PlanBar[], from: number, y: number) =>
  text && {
    text,
    box: {
      x: clearOfBars(byX, from, y, text.width, text.height),
      y,
      w: text.width,
      h: text.height,
    },
  };

/**
 * Frame rectangles, innermost first: each contains its rows' content, its bars and its nested frames; its tab and
 * guards are clear of the bars.
 */
function frameRects(
  pre: Pre[],
  rows: PlanRow[],
  guards: Map<Pre, Wrapped | undefined>,
  byX: PlanBar[],
  xs: number[],
  idx: Map<string, number>,
): PlanFrame[] {
  const frames: PlanFrame[] = [];
  const stack: OpenFrame[] = [];
  const cover = (lo: number, hi: number) => {
    const f = stack[stack.length - 1];
    if (!f) return;
    f.lo = Math.min(f.lo, lo - FRAME_INSET);
    f.hi = Math.max(f.hi, hi + FRAME_INSET);
  };
  pre.forEach((r, i) => {
    const row = rows[i]!;
    if (r.kind === 'frame-top') {
      const out: PlanFrame = {
        path: r.path,
        kind: r.frame.frame,
        x: 0,
        y: row.y + FRAME_LEAD,
        w: 0,
        h: 0,
        tab: { x: 0, y: row.y + FRAME_LEAD, w: tabWidth(r.frame.frame), h: TAB_H },
        // placed when the frame closes and its left edge is known
        guard: undefined,
        dividers: [],
      };
      frames.push(out);
      const used = usedBy(r.frame, idx);
      stack.push({
        frame: r.frame,
        out,
        top: row,
        topGuard: guards.get(r),
        used,
        dividerGuards: [],
        lo: Infinity,
        hi: -Infinity,
      });
    } else if (r.kind === 'divider') {
      const f = stack[stack.length - 1]!;
      f.out.dividers.push({ path: r.path, y: row.y + FRAME_LEAD, guard: undefined });
      f.dividerGuards.push(guards.get(r));
    } else if (row.kind === 'message') {
      const { x1, x2, self, label } = row.message;
      cover(Math.min(x1, x2), Math.max(x1, x2) + (self ? SELF_W : 0));
      if (label) cover(label.x, label.x + label.w);
    } else if (row.kind === 'note') {
      cover(row.note.box.x, row.note.box.x + row.note.box.w);
    } else if (r.kind === 'frame-bottom') {
      const f = stack.pop()!;
      const out = f.out;
      out.h = row.y + row.h - out.y;
      for (const p of f.used) {
        f.lo = Math.min(f.lo, xs[p]! - FRAME_PAD);
        f.hi = Math.max(f.hi, xs[p]! + FRAME_PAD);
      }
      for (const b of byX)
        if (f.used.has(b.participant) && b.y >= out.y && b.y + b.h <= out.y + out.h) {
          f.lo = Math.min(f.lo, b.x - FRAME_INSET);
          f.hi = Math.max(f.hi, b.x + b.w + FRAME_INSET);
        }
      // nothing inside and no `over`: across every lifeline
      if (f.lo === Infinity) {
        f.lo = xs[0]! - FRAME_PAD;
        f.hi = xs[xs.length - 1]! + FRAME_PAD;
      }
      out.x = tabClear(byX, f.lo, out.tab.w, f.top);
      out.tab.x = out.x;
      // the top guard starts right of the tab; a divider has no tab, so its guard starts at the frame's left
      out.guard = placed(f.topGuard, byX, out.x + out.tab.w + 8, out.y + 1);
      out.dividers.forEach((d, k) => {
        d.guard = placed(f.dividerGuards[k], byX, out.x + 8, d.y + 2);
      });
      // wide enough for the content, the tab with its guard, and every guard where it was placed
      let right = Math.max(f.hi, out.x + frameMinWidth(f.frame));
      for (const g of [out.guard, ...out.dividers.map((d) => d.guard)])
        if (g) right = Math.max(right, g.box.x + g.box.w + 16);
      out.w = right - out.x;
      cover(out.x, out.x + out.w);
    }
  });
  return frames;
}

// ---------------------------------------------------------------------------------------------------------
// The seam

export interface SequenceLayout {
  width: number;
  height: number;
  rich: boolean;
  lifelines: { id: string; x: number }[];
  rows: { kind: PlanRow['kind']; path: string; y: number; h: number }[];
  messages: { path: string; x1: number; x2: number; y: number; label?: Label }[];
  notes: ({ path: string } & Rect)[];
  frames: ({
    path: string;
    tab: Rect;
    guard?: Rect;
    dividers: { path: string; y: number; guard?: Rect }[];
  } & Rect)[];
  bars: ({ participant: string; depth: number } & Rect)[];
}

/** The layout in picture coordinates (as computed, not rounded). */
export function layoutSequence(spec: Sequence, theme: ThemeName): SequenceLayout {
  const plan = planSequence(spec);
  const { diagram, dx, dy } = paintSequence(plan, spec, theme);
  const move = (r: Rect): Rect => ({ x: r.x + dx, y: r.y + dy, w: r.w, h: r.h });
  const messages: SequenceLayout['messages'] = [];
  const notes: SequenceLayout['notes'] = [];
  for (const row of plan.rows) {
    if (row.kind === 'message') {
      const m = row.message;
      messages.push({
        path: row.path,
        x1: m.x1 + dx,
        x2: m.x2 + dx,
        y: m.y + dy,
        ...(m.label
          ? { label: { ...move(m.label), halo: m.label.halo, overBar: m.label.overBar } }
          : {}),
      });
    } else if (row.kind === 'note') notes.push({ path: row.path, ...move(row.note.box) });
  }
  return {
    width: diagram.width,
    height: diagram.height,
    rich: plan.rich,
    lifelines: spec.participants.map((p, i) => ({ id: p.id, x: plan.xs[i]! + dx })),
    rows: plan.rows.map((r) => ({ kind: r.kind, path: r.path, y: r.y + dy, h: r.h })),
    messages,
    notes,
    frames: plan.frames.map((f) => ({
      path: f.path,
      ...move(f),
      tab: move(f.tab),
      ...(f.guard ? { guard: move(f.guard.box) } : {}),
      dividers: f.dividers.map((d) => ({
        path: d.path,
        y: d.y + dy,
        ...(d.guard ? { guard: move(d.guard.box) } : {}),
      })),
    })),
    bars: plan.bars.map((b) => ({
      participant: spec.participants[b.participant]!.id,
      depth: b.depth,
      ...move(b),
    })),
  };
}
