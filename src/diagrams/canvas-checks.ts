// Live checks of the canvas kind (docs/knowledge/spec/authoring-canvas.md section 5), run by the shared check engine.
// Spec-phase rules read the parsed spec only; layout-phase rules read the layout the drawing used. Every rule is linear
// or bounded (cells of boxes, pairs of zones) and reports a path and related paths built from numeric indexes: no value
// of the spec reaches a finding. The per-rule emit cap is 2 x boxes + edges + rows + columns + zones + legend (C11).
import { runChecks, summarize, type Finding, type Rule, type Summary } from '../checks/engine.ts';
import type { CheckInput } from '../checks/engine.ts';
import { contrastRatio } from '../render/styles/contrast.ts';
import { colourKey, type CanvasSpec } from './canvas.ts';

/** The numbers and flags of a layout that the layout-phase rules read (the full layout has more). */
export interface CheckLayout {
  boxes: readonly { clipped: readonly string[]; crowded?: boolean }[];
  edges: readonly {
    label?: { clipped: boolean; overlap?: boolean };
    through: readonly number[];
    fallback?: boolean;
    points?: readonly (readonly [number, number])[];
  }[];
  rows: readonly { clipped: boolean }[];
  columns: readonly { clipped: boolean }[];
  crossings: number;
  textCuts?: {
    title: boolean;
    takeaway: boolean;
    legend: readonly boolean[];
    zones: readonly boolean[];
  };
}

type Theme = 'light' | 'dark';
const PAGE: Record<Theme, string> = { light: '#ffffff', dark: '#0f172a' };
const LABEL_CONTRAST = 4.5;
const LINE_CONTRAST = 3;

/** The spec plus the indexes every rule shares, built once. */
interface CanvasInput extends CheckInput {
  spec: CanvasSpec;
  theme: Theme;
  layout: CheckLayout | undefined;
  rowIndex: ReadonlyMap<string, number>;
  colIndex: ReadonlyMap<string, number>;
  /** colour value (hex lowercased) to the path of its first use, boxes before edges */
  colourUse: ReadonlyMap<string, string>;
  /** edge style other than solid to the path of its first use */
  styleUse: ReadonlyMap<string, string>;
  legendColours: ReadonlySet<string>;
  legendStyles: ReadonlySet<string>;
}

function prepare(spec: CanvasSpec, theme: Theme, layout: CheckLayout | undefined): CanvasInput {
  const rowIndex = new Map<string, number>();
  spec.rows.forEach((r, i) => rowIndex.set(r.id, i));
  const colIndex = new Map<string, number>();
  spec.columns.forEach((c, i) => colIndex.set(c.id, i));
  const colourUse = new Map<string, string>();
  spec.boxes.forEach((b, i) => {
    if (b.color === undefined) return;
    const k = colourKey(b.color);
    if (!colourUse.has(k)) colourUse.set(k, `boxes[${i}].color`);
  });
  const styleUse = new Map<string, string>();
  (spec.edges ?? []).forEach((e, i) => {
    if (e.color !== undefined) {
      const k = colourKey(e.color);
      if (!colourUse.has(k)) colourUse.set(k, `edges[${i}].color`);
    }
    if (e.style !== undefined && e.style !== 'solid' && !styleUse.has(e.style))
      styleUse.set(e.style, `edges[${i}].style`);
  });
  const legendColours = new Set<string>();
  const legendStyles = new Set<string>();
  for (const l of spec.legend ?? []) {
    if (l.color !== undefined) legendColours.add(colourKey(l.color));
    if (l.style !== undefined) legendStyles.add(l.style);
  }
  return {
    spec,
    theme,
    layout,
    rowIndex,
    colIndex,
    colourUse,
    styleUse,
    legendColours,
    legendStyles,
    boxes: spec.boxes,
    edges: spec.edges ?? [],
    rows: spec.rows,
    columns: spec.columns,
  };
}

/** The cell rectangle (row and column index ranges) of a box. */
function cellsOf(input: CanvasInput, i: number): [number, number, number, number] {
  const b = input.spec.boxes[i]!;
  const r = input.rowIndex.get(b.row) ?? 0;
  const c = input.colIndex.get(b.col) ?? 0;
  return [r, r + (b.rowSpan ?? 1) - 1, c, c + (b.colSpan ?? 1) - 1];
}

const SPEC_RULES: readonly Rule<CanvasInput>[] = [
  {
    code: 'canvas-overlap',
    severity: 'error',
    hint: 'Two boxes share a grid cell; move one to a free cell.',
    run(input, emit, tick) {
      // the lowest box index that owns each cell; boxes are visited in index order, so the first writer is the lowest
      const owner = new Map<number, number>();
      for (let j = 0; j < input.spec.boxes.length; j++) {
        if (tick()) return;
        const [r0, r1, c0, c1] = cellsOf(input, j);
        let lowest = Infinity;
        for (let r = r0; r <= r1; r++)
          for (let c = c0; c <= c1; c++) {
            const o = owner.get(r * 64 + c);
            if (o === undefined) owner.set(r * 64 + c, j);
            else if (o < lowest) lowest = o;
          }
        if (lowest !== Infinity) emit(`boxes[${j}]`, [`boxes[${lowest}]`]);
      }
    },
  },
  {
    code: 'canvas-zone-overlap',
    severity: 'warn',
    hint: 'Two zones partly overlap; nest one inside the other or separate them.',
    run(input, emit, tick) {
      const zones = (input.spec.zones ?? []).map((z) => ({
        r0: input.rowIndex.get(z.rows[0]) ?? 0,
        r1: input.rowIndex.get(z.rows[1]) ?? 0,
        c0: input.colIndex.get(z.cols[0]) ?? 0,
        c1: input.colIndex.get(z.cols[1]) ?? 0,
      }));
      type Z = (typeof zones)[number];
      const contains = (a: Z, b: Z): boolean =>
        a.r0 <= b.r0 && a.r1 >= b.r1 && a.c0 <= b.c0 && a.c1 >= b.c1;
      for (let j = 0; j < zones.length; j++) {
        if (tick()) return;
        const b = zones[j]!;
        for (let i = 0; i < j; i++) {
          const a = zones[i]!;
          const meets = a.r0 <= b.r1 && b.r0 <= a.r1 && a.c0 <= b.c1 && b.c0 <= a.c1;
          if (meets && !contains(a, b) && !contains(b, a)) {
            emit(`zones[${j}]`, [`zones[${i}]`]);
            break;
          }
        }
      }
    },
  },
  {
    code: 'canvas-legend-missing',
    severity: 'warn',
    hint: 'Colour or line style carries meaning here; add legend entries that say what each means.',
    run(input, emit) {
      if ((input.spec.legend ?? []).length > 0) return;
      if (input.colourUse.size + input.styleUse.size > 0) emit('legend');
    },
  },
  {
    code: 'canvas-colour-unexplained',
    severity: 'warn',
    hint: 'This colour or line style is not in the legend; add an entry for it.',
    run(input, emit, tick) {
      if ((input.spec.legend ?? []).length === 0) return;
      for (const [value, path] of input.colourUse) {
        if (tick()) return;
        if (!input.legendColours.has(value)) emit(path);
      }
      for (const [value, path] of input.styleUse) {
        if (tick()) return;
        if (!input.legendStyles.has(value)) emit(path);
      }
    },
  },
  {
    code: 'canvas-legend-unused',
    severity: 'info',
    hint: 'No element uses this legend entry; remove it or use it.',
    run(input, emit, tick) {
      const legend = input.spec.legend ?? [];
      if (legend.length === 0) return;
      const edgeStyles = new Set<string>();
      for (const e of input.spec.edges ?? []) if (e.style !== undefined) edgeStyles.add(e.style);
      const shapes = new Set<string>();
      let strong = false;
      for (const b of input.spec.boxes) {
        shapes.add(b.shape ?? 'rounded');
        if (b.strong === true) strong = true;
      }
      legend.forEach((l, i) => {
        if (tick()) return;
        const uses: boolean[] = [];
        if (l.color !== undefined) uses.push(input.colourUse.has(colourKey(l.color)));
        if (l.style !== undefined) uses.push(edgeStyles.has(l.style));
        if (l.shape !== undefined) uses.push(shapes.has(l.shape));
        if (l.strong === true) uses.push(strong);
        if (uses.length > 0 && !uses.includes(true)) emit(`legend[${i}]`);
      });
    },
  },
  {
    code: 'canvas-contrast',
    severity: 'error',
    hint: 'This coloured label is hard to read on the page; use a named colour or a darker or lighter one.',
    run(input, emit, tick) {
      (input.spec.edges ?? []).forEach((e, i) => {
        if (tick()) return;
        if (e.color === undefined || !e.color.startsWith('#') || e.label === undefined) return;
        if (contrastRatio(colourKey(e.color), PAGE[input.theme]) < LABEL_CONTRAST)
          emit(`edges[${i}].color`);
      });
    },
  },
  {
    code: 'canvas-line-contrast',
    severity: 'warn',
    hint: 'This line colour is faint on the page; use a named colour or a stronger one.',
    run(input, emit, tick) {
      (input.spec.edges ?? []).forEach((e, i) => {
        if (tick()) return;
        if (e.color === undefined || !e.color.startsWith('#')) return;
        if (contrastRatio(colourKey(e.color), PAGE[input.theme]) < LINE_CONTRAST)
          emit(`edges[${i}].color`);
      });
    },
  },
];

const LAYOUT_RULES: readonly Rule<CanvasInput>[] = [
  {
    code: 'canvas-text-clipped',
    severity: 'warn',
    hint: 'Text was cut to fit; shorten it, widen the box with a span, or move detail to a note box.',
    run(input, emit, tick) {
      const l = input.layout;
      if (l === undefined) return;
      l.boxes.forEach((b, i) => {
        if (tick()) return;
        if (b.clipped.includes('label')) emit(`boxes[${i}].label`);
        if (b.clipped.includes('body')) emit(`boxes[${i}].body`);
      });
      l.edges.forEach((e, i) => {
        if (tick()) return;
        if (e.label?.clipped === true) emit(`edges[${i}].label`);
      });
      l.rows.forEach((r, i) => {
        if (r.clipped) emit(`rows[${i}].label`);
      });
      l.columns.forEach((c, i) => {
        if (c.clipped) emit(`columns[${i}].label`);
      });
      const cuts = l.textCuts;
      if (cuts === undefined) return;
      if (cuts.title) emit('title');
      if (cuts.takeaway) emit('takeaway');
      cuts.legend.forEach((c, i) => {
        if (c) emit(`legend[${i}].label`);
      });
      cuts.zones.forEach((c, i) => {
        if (c) emit(`zones[${i}].label`);
      });
    },
  },
  {
    code: 'canvas-arrow-through-box',
    severity: 'error',
    hint: 'This arrow passes through a box; use route auto or move a box.',
    run(input, emit, tick) {
      input.layout?.edges.forEach((e, i) => {
        if (tick()) return;
        if (e.through.length > 0) emit(`edges[${i}]`, [`boxes[${e.through[0]}]`]);
      });
    },
  },
  {
    code: 'canvas-crossings',
    severity: 'warn',
    hint: 'Many arrows cross; reorder rows or columns, or move boxes.',
    run(input, emit) {
      const l = input.layout;
      if (l === undefined) return;
      if (l.crossings > Math.max(3, Math.floor((input.spec.edges ?? []).length / 5))) emit('edges');
    },
  },
  {
    code: 'canvas-label-overlap',
    severity: 'warn',
    hint: 'This arrow label overlaps a box or another label; shorten it or open space around the arrow.',
    run(input, emit, tick) {
      input.layout?.edges.forEach((e, i) => {
        if (tick()) return;
        if (e.label?.overlap === true) emit(`edges[${i}].label`);
      });
    },
  },
  {
    code: 'canvas-route-fallback',
    severity: 'info',
    hint: 'No route around the boxes was found; this arrow is drawn straight.',
    run(input, emit, tick) {
      input.layout?.edges.forEach((e, i) => {
        if (tick()) return;
        if (e.fallback === true) emit(`edges[${i}]`);
      });
    },
  },
  {
    code: 'canvas-route-overlap',
    severity: 'warn',
    hint: 'Two arrows run along the same line; give one of them another exit or entry side, or move a box.',
    run(input, emit, tick) {
      const edges = input.layout?.edges;
      if (edges === undefined) return;
      // C15: no two segments of different edges collinear over more than 1 px (stubs at one port of a diamond, circle or
      // bullseye are shared on purpose, D1)
      const shapeOf = new Map<string, string | undefined>();
      for (const b of input.spec.boxes) if (!shapeOf.has(b.id)) shapeOf.set(b.id, b.shape);
      const onePort = (id: string): boolean => {
        const shape = shapeOf.get(id) ?? 'rounded';
        return shape === 'diamond' || shape === 'circle' || shape === 'bullseye';
      };
      const shared = new Set<string>();
      (input.spec.edges ?? []).forEach((e, i) => {
        const pts = edges[i]?.points;
        const a = pts?.[0];
        const z = pts?.[pts.length - 1];
        if (a !== undefined && onePort(e.from)) shared.add(`${a[0]},${a[1]}`);
        if (z !== undefined && onePort(e.to)) shared.add(`${z[0]},${z[1]}`);
      });
      interface S {
        k: number;
        stub: boolean;
        axis: 0 | 1;
        at: number;
        lo: number;
        hi: number;
        a: string;
        b: string;
      }
      const segs: S[] = [];
      edges.forEach((e, k) => {
        const pts = e.points;
        if (pts === undefined) return;
        for (let i = 0; i + 1 < pts.length; i++) {
          const p = pts[i]!;
          const q = pts[i + 1]!;
          const h = p[1] === q[1] && p[0] !== q[0];
          const v = p[0] === q[0] && p[1] !== q[1];
          if (!h && !v) continue;
          const ax = h ? 0 : 1;
          const s: S = {
            k,
            stub: i === 0 || i === pts.length - 2,
            axis: ax,
            at: h ? p[1] : p[0],
            lo: Math.min(p[ax], q[ax]),
            hi: Math.max(p[ax], q[ax]),
            a: `${p[0]},${p[1]}`,
            b: `${q[0]},${q[1]}`,
          };
          segs.push(s);
        }
      });
      // C20: segments less than 8 px apart that do not overlap and leave less than 24 px between their ends read as one
      // line too (end to end), so each segment is compared with those on lines less than 8 px away
      segs.sort((x, y) => x.axis - y.axis || x.at - y.at || x.k - y.k || x.lo - y.lo);
      const done = new Set<number>();
      for (let i = 0; i < segs.length; i++)
        for (let j = i + 1; j < segs.length; j++) {
          const a = segs[i]!;
          const b = segs[j]!;
          if (b.axis !== a.axis || b.at - a.at >= 8) break;
          if (tick()) return;
          const ov = Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo);
          const same = a.at === b.at && ov > 1;
          const endToEnd = ov <= 1 && ov > -24;
          if (a.k === b.k || (!same && !endToEnd)) continue;
          if (
            a.stub &&
            b.stub &&
            ((shared.has(a.a) && (b.a === a.a || b.b === a.a)) ||
              (shared.has(a.b) && (b.a === a.b || b.b === a.b)))
          )
            continue;
          const hi = Math.max(a.k, b.k);
          if (done.has(hi)) continue;
          done.add(hi);
          emit(`edges[${hi}]`, [`edges[${Math.min(a.k, b.k)}]`]);
        }
    },
  },
  {
    code: 'canvas-port-crowded',
    severity: 'info',
    hint: 'Too many arrows meet one side of this box; spread them over other sides or boxes.',
    run(input, emit, tick) {
      input.layout?.boxes.forEach((b, i) => {
        if (tick()) return;
        if (b.crowded === true) emit(`boxes[${i}]`);
      });
    },
  },
];

/** The time slice the checks may use out of the call's remaining budget. */
export const CANVAS_CHECK_SLICE_MS = 250;

export interface CheckOptions {
  deadline: number;
  now?: () => number;
}

/** Spec-phase rules always; layout-phase rules only when a layout is given. Findings in emission order. */
export function canvasChecks(
  spec: CanvasSpec,
  theme: Theme,
  layout?: CheckLayout,
  opts?: CheckOptions,
): Finding[] {
  const now = opts?.now ?? Date.now;
  const deadline = opts?.deadline ?? now() + CANVAS_CHECK_SLICE_MS;
  const input = prepare(spec, theme, layout);
  const cap =
    2 * spec.boxes.length +
    (spec.edges ?? []).length +
    spec.rows.length +
    spec.columns.length +
    (spec.zones ?? []).length +
    (spec.legend ?? []).length +
    2;
  const rules = layout === undefined ? SPEC_RULES : [...SPEC_RULES, ...LAYOUT_RULES];
  return runChecks(rules, input, { deadline, now, cap });
}

/** Run every rule and return counts, the first `limit` items and the total. `now` is injectable for tests. */
export function canvasSummary(findings: readonly Finding[], limit: number): Summary {
  return summarize(findings, limit);
}

/** The counts of the spec that `validate_diagram` reports. */
export function canvasStats(spec: CanvasSpec): {
  boxes: number;
  edges: number;
  rows: number;
  columns: number;
  zones: number;
  legend: number;
} {
  return {
    boxes: spec.boxes.length,
    edges: (spec.edges ?? []).length,
    rows: spec.rows.length,
    columns: spec.columns.length,
    zones: (spec.zones ?? []).length,
    legend: (spec.legend ?? []).length,
  };
}
