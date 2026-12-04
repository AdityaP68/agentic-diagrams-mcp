// Draws a planned sequence diagram with the SVG kit. Pure and worker-safe. The drawing of an old spec (not rich) is
// call for call what it has always been: the goldens pin its bytes.
import { CANVAS_COLOURS } from './canvas.ts';
import {
  Canvas,
  FONT,
  SMALL,
  lineHeight,
  tw,
  wrap,
  type DiagramSvg,
  type ThemeName,
} from './common.ts';
import { baseTheme } from '../render/theme.ts';
import {
  type PlanFrame,
  type PlanGuard,
  type PlanMessage,
  type PlanNote,
  type SequencePlan,
} from './sequence-layout.ts';
import { FRAME_FONT, type NamedColour, type Sequence } from './sequence-spec.ts';

const SAMPLE_W = 28;
const TAKEAWAY_FONT = 14;
/** Baseline of a text line below its top, as Canvas.block places it. */
const baseline = (size: number): number => lineHeight(size) / 2 + (size * (0.93 - 0.24)) / 2;

interface Paint {
  c: Canvas;
  swatch(color: NamedColour): { fill: string; stroke: string; text: string };
}

function paintMessage(p: Paint, m: PlanMessage, plan: SequencePlan): void {
  const { c } = p;
  const t = c.t;
  const { step, x1, x2, text } = m;
  const message = step.message;
  const kind = message.kind ?? 'sync';
  const dash = kind === 'reply' ? '6 4' : undefined;
  const named = message.color === undefined ? undefined : p.swatch(message.color).stroke;
  const stroke = named ?? t.edge;
  const sw = message.strong === true ? 2.5 : 1.5;
  const line = { stroke, sw, ...(dash ? { dash } : {}) };
  const ay = m.y;
  const dir = x2 > x1 ? 1 : -1;
  if (m.self) {
    const right = Math.max(x1, x2) + 36;
    const d = `M${x1} ${ay}H${right}V${ay + 18}H${x2 + 1}`;
    c.path(d, { x: Math.min(x1, x2), y: ay, w: right - Math.min(x1, x2), h: 18 }, line);
    c.arrowHead(x2, ay + 18, Math.PI, kind === 'sync', stroke);
  } else {
    c.line(x1, ay, x2 - dir, ay, line);
    c.arrowHead(x2, ay, dir > 0 ? 0 : Math.PI, kind === 'sync', stroke);
  }
  const label = m.label;
  if (!label) return;
  if (!plan.rich) {
    if (!text) return;
    if (m.self) {
      const k = step.from;
      // the text must end before the next lifeline (the last participant has free space to its right)
      const room = k < plan.gap.length ? plan.gap[k]! - 44 - 6 : text.width;
      const within = { x: label.x, y: label.y, w: room, h: label.h };
      c.block(text, label.x, label.y, { within });
    } else {
      const within = { x: Math.min(x1, x2) + 6, y: label.y, w: Math.abs(x2 - x1) - 12, h: label.h };
      c.block(text, (x1 + x2) / 2, label.y, { anchor: 'middle', within });
    }
    return;
  }
  const first = label.y + baseline(FONT);
  if (m.prefix !== undefined)
    c.text(m.prefix, label.x, first, { size: SMALL, fill: t.mutedText, within: label });
  const left = label.x + m.indent;
  if (text) c.block(text, left, label.y, { fill: named ?? t.text, within: label });
  if (m.mark) {
    // after the last line of the text, on its baseline
    const last = text ? text.lines.length - 1 : 0;
    const x = text ? left + tw(text.lines[last]!, FONT) + 5 : left;
    const top = first + last * lineHeight(FONT) - baseline(SMALL);
    c.block(m.mark, x, top, { fill: t.mutedText, within: label });
  }
}

function paintNote(p: Paint, note: PlanNote): void {
  const { c } = p;
  const t = c.t;
  const { box, text } = note;
  const colour = note.color === undefined ? undefined : p.swatch(note.color);
  c.rect(box, {
    fill: colour?.fill ?? t.kindFills[3]!,
    stroke: colour?.stroke ?? t.nodeStroke,
    sw: 1,
    id: note.id,
    group: 'notes',
  });
  c.block(text, box.x + box.w / 2, box.y + 8, {
    anchor: 'middle',
    within: box,
    ...(colour ? { fill: colour.text } : {}),
  });
}

/** The tab with the operator word. */
function paintTab(c: Canvas, f: PlanFrame): void {
  const { x, y, w, h } = f.tab;
  const shape: [number, number][] = [
    [x, y],
    [x + w, y],
    [x + w, y + h - 6],
    [x + w - 6, y + h],
    [x, y + h],
  ];
  // the page colour first: a style may leave the zone fill see-through
  c.polygon(shape, { fill: c.t.bg });
  c.polygon(shape, { fill: c.t.clusterFill, stroke: c.t.mutedText, sw: 1 });
  c.text(f.kind, x + 8, y + 13, { size: FRAME_FONT, bold: true, within: f.tab });
}

/** One wrapped row of samples: a short line in the entry's colour, dash, width and head, then the label. */
function paintLegend(p: Paint, legend: NonNullable<Sequence['legend']>, width: number): void {
  const { c } = p;
  const t = c.t;
  const { x0, y0 } = c.bounds();
  let x = 0;
  let y = 0;
  let rowH = 0;
  const placed = legend.map((entry) => {
    const text = wrap(entry.label, FRAME_FONT, Math.max(width - SAMPLE_W - 6, 100), 2);
    const w = SAMPLE_W + 6 + text.width;
    if (x > 0 && x + w > width) {
      x = 0;
      y += rowH + 4;
      rowH = 0;
    }
    const at = { entry, text, x, y };
    x += w + 18;
    rowH = Math.max(rowH, text.height);
    return at;
  });
  const top = y0 - 10 - (y + rowH);
  for (const { entry, text, x: ex, y: ey } of placed) {
    const left = x0 + ex;
    const cy = top + ey + text.lh / 2;
    const stroke = entry.color === undefined ? t.edge : p.swatch(entry.color).stroke;
    c.line(left, cy, left + SAMPLE_W - (entry.kind ? 1 : 0), cy, {
      stroke,
      sw: entry.strong ? 2.5 : 1.5,
      ...(entry.kind === 'reply' ? { dash: '6 4' } : {}),
    });
    if (entry.kind) c.arrowHead(left + SAMPLE_W, cy, 0, entry.kind === 'sync', stroke);
    c.block(text, left + SAMPLE_W + 6, top + ey, {});
  }
}

/** The drawing, and how far finish() moved the plan's coordinates. */
export function paintSequence(
  plan: SequencePlan,
  spec: Sequence,
  theme: ThemeName,
): { diagram: DiagramSvg; dx: number; dy: number } {
  const { rich, heads, boxW, boxH, xs, rows, frames, bars, bottom } = plan;
  const c = new Canvas(theme);
  const t = c.t;
  const variant = baseTheme(theme);
  const p: Paint = { c, swatch: (color) => CANVAS_COLOURS[color][variant] };
  const P = spec.participants;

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

  // under everything in the rows: frame borders, the page-colour backings that cut lifelines behind labels and guards,
  // then the bars, then the backings of the labels that found no place clear of them
  for (const f of frames) c.rect(f, { stroke: t.mutedText, sw: 1 });
  const guards: PlanGuard[] = frames
    .flatMap((f) => [f.guard, ...f.dividers.map((d) => d.guard)])
    .filter((g) => g !== undefined);
  const backings = (overBar: boolean) => {
    for (const row of rows) {
      const label = row.kind === 'message' ? row.message.label : undefined;
      if (label?.halo && label.overBar === overBar) c.rect(label, { fill: t.bg });
    }
  };
  backings(false);
  for (const { box } of guards)
    c.rect({ x: box.x - 3, y: box.y, w: box.w + 6, h: box.h }, { fill: t.bg });
  // nested bars on top of the ones they sit in
  for (const b of [...bars].sort((a, b2) => a.depth - b2.depth))
    c.rect(b, { fill: t.kindFills[1]!, stroke: t.nodeStroke, sw: 1 });
  backings(true);

  for (const row of rows) {
    if (row.kind === 'message') paintMessage(p, row.message, plan);
    else if (row.kind === 'note') paintNote(p, row.note);
  }
  for (const f of frames) {
    paintTab(c, f);
    for (const d of f.dividers)
      c.line(f.x, d.y, f.x + f.w, d.y, { stroke: t.mutedText, sw: 1, dash: '6 4' });
  }
  for (const g of guards) c.block(g.text, g.box.x, g.box.y, {});
  c.drawn += rows.length + bars.length;

  let titleWidth = xs[xs.length - 1]! - xs[0]! + (boxW[0]! + boxW[boxW.length - 1]!) / 2;
  if (rich) {
    // header, bottom up: the legend above the heads, the takeaway above it, the title on top
    const { x0, x1 } = c.bounds();
    titleWidth = Math.max(x1 - x0, 320);
    if (spec.legend?.length) paintLegend(p, spec.legend, titleWidth);
    if (spec.takeaway !== undefined) {
      const w = wrap(spec.takeaway, TAKEAWAY_FONT, titleWidth, 3);
      const at = c.bounds();
      c.block(w, at.x0, at.y0 - w.height - 8, { fill: t.mutedText });
    }
  }
  c.title(spec.title, titleWidth);
  const { dx, dy } = c.offset();
  return { diagram: c.finish(spec.title ?? 'Sequence diagram'), dx, dy };
}
