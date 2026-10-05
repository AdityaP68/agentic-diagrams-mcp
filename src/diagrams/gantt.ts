// Gantt chart: sections of tasks on a day-resolution time axis.
// Shared contract with the Mermaid exporter: { title?, sections: [{ name, tasks: [{ id, label, start: "YYYY-MM-DD",
// end?: "YYYY-MM-DD" (exclusive), days?: number }] }] }. A task without end and days lasts one day.
import { z } from 'zod';
import {
  Canvas,
  addIssue,
  idStr,
  label,
  list,
  showText,
  slotFill,
  wrap,
  type DiagramSvg,
  type KindDef,
  type ThemeName,
} from './common.ts';

const DAY = 86_400_000;
export const MAX_TASKS = 120;
export const MAX_SPAN_DAYS = 7_300;

/** Day number (days since 1970-01-01) of a real calendar date, or undefined. */
export function dayNumber(s: string): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1900 || y > 2200) return undefined;
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d)
    return undefined;
  return ms / DAY;
}
export function isoDate(day: number): string {
  return new Date(day * DAY).toISOString().slice(0, 10);
}

const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD')
  .refine((s) => dayNumber(s) !== undefined, 'must be a real date between 1900 and 2200');

const Task = z.strictObject({
  id: idStr,
  label: label(120),
  start: IsoDate,
  end: IsoDate.optional(),
  days: z.number().int().min(1).max(MAX_SPAN_DAYS).optional(),
});
const Section = z.strictObject({ name: label(80), tasks: list(Task, 60, 1) });

export const GanttSchema = z
  .strictObject({ title: label(120).optional(), sections: list(Section, 20, 1) })
  .superRefine((g, ctx) => {
    const seen = new Set<string>();
    let count = 0;
    let lo = Infinity;
    let hi = -Infinity;
    g.sections.forEach((s, si) =>
      s.tasks.forEach((t, ti) => {
        const at = (f: string) => ['sections', si, 'tasks', ti, f];
        if (++count > MAX_TASKS) {
          if (count === MAX_TASKS + 1)
            addIssue(ctx, at('id'), `at most ${MAX_TASKS} tasks in total`);
          return;
        }
        if (seen.has(t.id)) addIssue(ctx, at('id'), `duplicate task id "${showText(t.id, 40)}"`);
        seen.add(t.id);
        const a = dayNumber(t.start);
        if (a === undefined) return;
        const b = t.end === undefined ? undefined : dayNumber(t.end);
        if (b !== undefined && b <= a) addIssue(ctx, at('end'), 'must be after start');
        else if (b !== undefined && t.days !== undefined && b - a !== t.days)
          addIssue(
            ctx,
            at('days'),
            `end (exclusive) and days disagree: ${b - a} days between start and end`,
          );
        const last = b ?? a + (t.days ?? 1);
        lo = Math.min(lo, a);
        hi = Math.max(hi, last);
      }),
    );
    if (hi - lo > MAX_SPAN_DAYS)
      addIssue(
        ctx,
        ['sections'],
        `the chart may span at most ${MAX_SPAN_DAYS} days (got ${hi - lo})`,
      );
  });
export type Gantt = z.infer<typeof GanttSchema>;

const STEPS = [1, 2, 5, 7, 14, 30, 61, 91, 182, 365, 730, 1826];
const SIZE = 12;

export function renderGantt(spec: Gantt, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const tasks = spec.sections.flatMap((s, si) =>
    s.tasks.map((k) => {
      const a = dayNumber(k.start)!;
      const b = k.end !== undefined ? dayNumber(k.end)! : a + (k.days ?? 1);
      return { si, k, a, b };
    }),
  );
  const lo = Math.min(...tasks.map((x) => x.a));
  const hi = Math.max(...tasks.map((x) => x.b));
  const span = Math.max(1, hi - lo);
  const ppd = Math.min(60, 640 / span);
  const chartW = span * ppd;
  const labels = new Map(tasks.map((x) => [x.k.id, wrap(x.k.label, SIZE, 220, 2)]));
  const labelColW = Math.max(120, ...[...labels.values()].map((w) => w.width));
  const x0 = labelColW + 20;
  const names = spec.sections.map((s) => wrap(s.name, 13, x0 + chartW - 16, 1, true));
  const HEAD = 24;
  const ROW = 36;
  const SEC = 26;
  const bodyH = spec.sections.reduce((h, s) => h + SEC + s.tasks.length * ROW, 0);

  // time axis
  const step = STEPS.find((s) => s * ppd >= 90) ?? STEPS[STEPS.length - 1]!;
  for (let d = lo; d <= hi; d += step) {
    const x = x0 + (d - lo) * ppd;
    c.line(x, HEAD - 4, x, HEAD + bodyH, { stroke: t.clusterStroke, sw: 0.75, dash: '2 3' });
    c.text(isoDate(d), x, 12, { anchor: 'middle', size: 11, fill: t.mutedText });
  }
  c.line(x0, HEAD, x0 + chartW, HEAD, { stroke: t.edge, sw: 1 });

  let y = HEAD;
  let ti = 0;
  spec.sections.forEach((s, si) => {
    const band = { x: 0, y, w: x0 + chartW, h: SEC - 2 };
    c.rect(band, { fill: t.clusterFill, stroke: t.clusterStroke, sw: 0.75 });
    c.block(names[si]!, 8, y + (SEC - 2 - names[si]!.height) / 2, {
      fill: t.text,
      within: { x: 0, y: band.y, w: band.w, h: band.h },
    });
    y += SEC;
    s.tasks.forEach((k) => {
      const tk = tasks[ti++]!;
      const lw = labels.get(k.id)!;
      c.block(lw, 8, y + (ROW - lw.height) / 2, {
        size: SIZE,
        within: { x: 0, y, w: labelColW + 8, h: ROW },
      });
      const bar = {
        x: x0 + (tk.a - lo) * ppd,
        y: y + 8,
        w: Math.max(3, (tk.b - tk.a) * ppd),
        h: ROW - 16,
      };
      c.rect(bar, {
        fill: slotFill(t, si),
        stroke: t.nodeStroke,
        sw: 1.25,
        rx: 4,
        id: k.id,
        group: 'bars',
        title: `${k.label}: ${k.start} to ${isoDate(tk.b)} (${tk.b - tk.a} day${tk.b - tk.a === 1 ? '' : 's'}, end exclusive)`,
      });
      y += ROW;
    });
  });
  c.drawn = tasks.length;
  c.title(spec.title, x0 + chartW);
  return c.finish(spec.title ?? 'Gantt chart');
}

export const GANTT: KindDef<Gantt> = { id: 'gantt', schema: GanttSchema, render: renderGantt };
