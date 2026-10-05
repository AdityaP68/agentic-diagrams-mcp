// Railroad (syntax) diagrams from a small structured grammar spec. The model translates a regex or grammar into
// this tree; nothing here parses regular-expression text. Nodes: terminal, nonterminal, sequence, choice,
// optional, repeat (one-or-more, or zero-or-more with min 0, with an optional separator on the return path).
import { z } from 'zod';
import {
  Canvas,
  FONT,
  addIssue,
  label,
  list,
  n,
  slotFill,
  tw,
  uniqueIds,
  type DiagramSvg,
  type Issue,
  type KindDef,
  type ThemeName,
} from './common.ts';

export type RNode =
  | { type: 'terminal'; text: string }
  | { type: 'nonterminal'; text: string }
  | { type: 'sequence'; items: RNode[] }
  | { type: 'choice'; items: RNode[] }
  | { type: 'optional'; item: RNode }
  | { type: 'repeat'; item: RNode; min?: 0 | 1; separator?: RNode };

const NodeSchema: z.ZodType<RNode> = z.lazy(() =>
  z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('terminal'), text: label(60) }),
    z.strictObject({ type: z.literal('nonterminal'), text: label(60) }),
    z.strictObject({ type: z.literal('sequence'), items: z.array(NodeSchema).min(1).max(60) }),
    z.strictObject({ type: z.literal('choice'), items: z.array(NodeSchema).min(2).max(30) }),
    z.strictObject({ type: z.literal('optional'), item: NodeSchema }),
    z.strictObject({
      type: z.literal('repeat'),
      item: NodeSchema,
      min: z.union([z.literal(0), z.literal(1)]).optional(),
      separator: NodeSchema.optional(),
    }),
  ]),
);

export const MAX_NODES = 400;
export const MAX_WIDTH = 4_000;
export const MAX_HEIGHT = 6_000;
export const RAILROAD_MAX_DEPTH = 40;

const Rule = z.strictObject({ name: label(40), body: NodeSchema });
export const RailroadSchema = z
  .strictObject({ title: label(120).optional(), rules: list(Rule, 12, 1) })
  .superRefine((s, ctx) => {
    uniqueIds(
      ctx,
      s.rules.map((r) => r.name),
      'rules',
      'name',
    );
    let count = 0;
    const stack: RNode[] = s.rules.map((r) => r.body);
    while (stack.length) {
      const nd = stack.pop()!;
      count++;
      if (nd.type === 'sequence' || nd.type === 'choice') stack.push(...nd.items);
      else if (nd.type === 'optional') stack.push(nd.item);
      else if (nd.type === 'repeat') {
        stack.push(nd.item);
        if (nd.separator) stack.push(nd.separator);
      }
    }
    if (count > MAX_NODES)
      addIssue(
        ctx,
        ['rules'],
        `at most ${MAX_NODES} nodes in total (got ${count}); split into several diagrams`,
      );
  });
export type Railroad = z.infer<typeof RailroadSchema>;

const R = 10; // corner radius
const VG = 10; // vertical gap between alternatives
const HG = 14; // horizontal gap between sequence items
const NODE_H = 28;

interface Box {
  w: number;
  up: number;
  down: number;
  draw(c: Canvas, x: number, y: number): void;
}

const EMPTY: Box = { w: 0, up: 0, down: 0, draw: () => undefined };

function arc(rx: number, sweep: 0 | 1, dx: number, dy: number): string {
  return `a${rx} ${rx} 0 0 ${sweep} ${n(dx)} ${n(dy)}`;
}

function leaf(text: string, terminal: boolean): Box {
  const w = Math.ceil(tw(text, FONT)) + 24;
  return {
    w,
    up: NODE_H / 2,
    down: NODE_H / 2,
    draw(c, x, y) {
      const r = { x, y: y - NODE_H / 2, w, h: NODE_H };
      c.rect(r, {
        fill: slotFill(c.t, terminal ? 1 : 0),
        stroke: c.t.nodeStroke,
        sw: 1.5,
        rx: terminal ? NODE_H / 2 : 3,
        id: `${terminal ? 't' : 'n'}${c.drawn}:${text}`,
        group: 'nodes',
      });
      c.text(text, x + w / 2, y + (FONT * (0.93 - 0.24)) / 2, { anchor: 'middle', within: r });
      c.drawn++;
    },
  };
}

function sequence(items: Box[]): Box {
  const w = items.reduce((a, b) => a + b.w, 0) + HG * (items.length - 1);
  return {
    w,
    up: Math.max(...items.map((b) => b.up)),
    down: Math.max(...items.map((b) => b.down)),
    draw(c, x, y) {
      let cx = x;
      items.forEach((b, i) => {
        if (i > 0) c.line(cx - HG, y, cx, y, { stroke: c.t.edge, sw: 1.5 });
        b.draw(c, cx, y);
        cx += b.w + HG;
      });
    },
  };
}

function choice(alts: Box[]): Box {
  const W = Math.max(...alts.map((a) => a.w));
  const ys: number[] = [0];
  for (let i = 1; i < alts.length; i++) ys.push(ys[i - 1]! + alts[i - 1]!.down + VG + alts[i]!.up);
  const last = alts.length - 1;
  return {
    w: W + 4 * R,
    up: alts[0]!.up,
    down: ys[last]! + alts[last]!.down,
    draw(c, x, y) {
      const st = { stroke: c.t.edge, sw: 1.5 };
      const xi = x + 2 * R;
      const xr = xi + W;
      alts.forEach((a, i) => {
        const ay = y + ys[i]!;
        if (i === 0) {
          c.line(x, y, xi, y, st);
          c.line(xi + a.w, y, xr + 2 * R, y, st);
        } else {
          const bounds = { x, y, w: W + 4 * R, h: ys[i]! };
          c.path(`M${n(x)} ${n(y)}${arc(R, 1, R, R)}V${n(ay - R)}${arc(R, 0, R, R)}`, bounds, st);
          c.path(
            `M${n(xi + a.w)} ${n(ay)}H${n(xr)}${arc(R, 0, R, -R)}V${n(y + R)}${arc(R, 1, R, -R)}`,
            bounds,
            st,
          );
        }
        a.draw(c, xi, ay);
      });
    },
  };
}

function repeat(item: Box, sep: Box | undefined): Box {
  const W = Math.max(item.w, sep ? sep.w + 38 : 24);
  const yb = item.down + (sep ? VG + sep.up : 16);
  return {
    w: W + 4 * R,
    up: item.up,
    down: yb + (sep ? sep.down : 0),
    draw(c, x, y) {
      const st = { stroke: c.t.edge, sw: 1.5 };
      const xi = x + 2 * R;
      const xe = xi + W;
      const off = (W - item.w) / 2;
      c.line(x, y, xi + off, y, st);
      c.line(xi + off + item.w, y, xe + 2 * R, y, st);
      item.draw(c, xi + off, y);
      const by = y + yb;
      const bounds = { x: xi - R, y, w: W + 2 * R + 2 * R, h: yb };
      // right turn down and back to the left, then up again on the left
      c.path(`M${n(xe)} ${n(y)}${arc(R, 1, R, R)}V${n(by - R)}${arc(R, 1, -R, R)}`, bounds, st);
      c.path(`M${n(xi)} ${n(by)}${arc(R, 1, -R, -R)}V${n(y + R)}${arc(R, 1, R, -R)}`, bounds, st);
      if (sep) {
        const sx = xi + (W - sep.w) / 2;
        c.line(xe, by, sx + sep.w, by, st);
        c.line(sx, by, xi, by, st);
        sep.draw(c, sx, by);
        c.arrowHead(xi + 10, by, Math.PI, true, c.t.edge);
      } else {
        c.line(xe, by, xi, by, st);
        c.arrowHead((xi + xe) / 2, by, Math.PI, true, c.t.edge);
      }
    },
  };
}

function build(nd: RNode): Box {
  switch (nd.type) {
    case 'terminal':
      return leaf(nd.text, true);
    case 'nonterminal':
      return leaf(nd.text, false);
    case 'sequence':
      return nd.items.length === 1 ? build(nd.items[0]!) : sequence(nd.items.map(build));
    case 'choice':
      return choice(nd.items.map(build));
    case 'optional':
      return choice([EMPTY, build(nd.item)]);
    case 'repeat': {
      const r = repeat(build(nd.item), nd.separator ? build(nd.separator) : undefined);
      return nd.min === 0 ? choice([EMPTY, r]) : r;
    }
  }
}

const LEAD = 22;

function ruleBoxes(spec: Railroad) {
  return spec.rules.map((r) => ({ rule: r, box: build(r.body) }));
}

export function checkRailroad(spec: Railroad): Issue[] {
  const issues: Issue[] = [];
  ruleBoxes(spec).forEach(({ box }, i) => {
    const w = box.w + 2 * LEAD + 12;
    const h = box.up + box.down + 40;
    if (w > MAX_WIDTH || h > MAX_HEIGHT)
      issues.push({
        path: `rules[${i}].body`,
        expected: `diagram at most ${MAX_WIDTH} x ${MAX_HEIGHT} px`,
        got: `${Math.round(w)} x ${Math.round(h)} px`,
        hint: 'split the rule into several named rules (use nonterminals for the parts)',
      });
  });
  return issues;
}

export function renderRailroad(spec: Railroad, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  let y = 0;
  let maxW = 0;
  for (const { rule, box } of ruleBoxes(spec)) {
    c.text(rule.name, 0, y + 14, { size: 14, bold: true });
    y += 26;
    const base = y + box.up + 4;
    const bar = (x: number) => c.line(x, base - 9, x, base + 9, { stroke: t.nodeStroke, sw: 2.5 });
    bar(0);
    c.line(0, base, LEAD, base, { stroke: t.edge, sw: 1.5 });
    box.draw(c, LEAD, base);
    const end = LEAD + box.w;
    c.line(end, base, end + LEAD, base, { stroke: t.edge, sw: 1.5 });
    bar(end + LEAD);
    bar(end + LEAD + 5);
    maxW = Math.max(maxW, end + LEAD + 8);
    y = base + box.down + 30;
  }
  c.title(spec.title, maxW);
  return c.finish(spec.title ?? 'Railroad diagram');
}

export const RAILROAD: KindDef<Railroad> = {
  id: 'railroad',
  schema: RailroadSchema,
  render: renderRailroad,
  check: checkRailroad,
  maxDepth: RAILROAD_MAX_DEPTH,
};
