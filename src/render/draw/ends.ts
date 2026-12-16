// Line ends for the draw mode (contract: docs/knowledge/spec/shapes-and-ends.md, "Line ends"). One table of geometry per
// end serves both the SVG `<marker>` of a route and the inline sample of the legend, so they cannot differ. Pure and
// worker-safe: only enum values reach an id or a class token. The `switch` over the End vocabulary is the point of this
// file (fork scan: test/styles/no-style-fork).
import type { EndName } from '../../ir/draw.ts';
import { END_NAMES } from '../../ir/draw.ts';
import { n } from '../svg.ts';

/**
 * The paint key of an edge: plain, unresolved, highlighted, muted, warn tone, bad tone (the suffix of the legacy
 * `arrow-*` markers).
 */
export type EndKey = 'e' | 'u' | 'h' | 'm' | 'w' | 'b';

/** What an end contributes: its geometry in a view box, where the tip is, and how the parts are painted. */
type Paint = 'none' | 'line' | 'page';
type Part =
  | { t: 'path'; d: string; fill: Paint }
  | { t: 'circle'; cx: number; cy: number; r: number; fill: Paint };
interface Glyph {
  /** View box width (the height is always 10); the tip (the line end) is at x = `ref`, y = 5. */
  w: number;
  ref: number;
  parts: Part[];
}

/** Width of the strokes of an end, in marker units (like the legacy open arrowhead). */
const STROKE = 1.4;
/** Marker size per view box unit: the legacy arrowhead is 7 px for a 10-unit box. */
const SCALE = 0.7;
/** The crow's-foot ends are drawn larger (R7): 14.4 x 12 px markers, so the foot and the bar can be told apart. */
const CROW_SCALE = 1.2;
const scaleOf = (end: EndName): number => (end.startsWith('crow-') ? CROW_SCALE : SCALE);
const FOOT = (x: number): string => `M${x} 5L11 1M${x} 5L11 5M${x} 5L11 9`;

function glyphOf(end: EndName): Glyph | undefined {
  switch (end) {
    case 'none':
    case 'arrow':
      return undefined;
    case 'open':
      return { w: 10, ref: 9, parts: [{ t: 'path', d: 'M1 1L9 5L1 9', fill: 'none' }] };
    case 'triangle-hollow':
      return { w: 12, ref: 11, parts: [{ t: 'path', d: 'M1 1L11 5L1 9Z', fill: 'page' }] };
    case 'diamond':
      return { w: 12, ref: 11, parts: [{ t: 'path', d: 'M1 5L6 1L11 5L6 9Z', fill: 'page' }] };
    case 'diamond-filled':
      return { w: 12, ref: 11, parts: [{ t: 'path', d: 'M1 5L6 1L11 5L6 9Z', fill: 'line' }] };
    case 'circle':
      return { w: 10, ref: 9, parts: [{ t: 'circle', cx: 5, cy: 5, r: 4, fill: 'page' }] };
    case 'crow-one':
      return { w: 12, ref: 11, parts: [{ t: 'path', d: 'M7 1L7 9M10 1L10 9', fill: 'none' }] };
    case 'crow-zero-one':
      return {
        w: 12,
        ref: 11,
        parts: [
          { t: 'circle', cx: 4, cy: 5, r: 3, fill: 'page' },
          { t: 'path', d: 'M10 1L10 9', fill: 'none' },
        ],
      };
    case 'crow-one-many':
      return {
        w: 12,
        ref: 11,
        parts: [{ t: 'path', d: `M2 1L2 9${FOOT(5)}`, fill: 'none' }],
      };
    case 'crow-zero-many':
      return {
        w: 12,
        ref: 11,
        parts: [
          { t: 'circle', cx: 3, cy: 5, r: 2.5, fill: 'page' },
          { t: 'path', d: FOOT(6), fill: 'none' },
        ],
      };
  }
}

const KNOWN: ReadonlySet<string> = new Set<string>(END_NAMES);
const KEYS: ReadonlySet<string> = new Set<string>(['e', 'u', 'h', 'm', 'w', 'b']);

/** Whether an end is drawn as a `<marker>` of its own (`none` draws nothing, `arrow` is the legacy arrowhead). */
export const hasMarker = (end: EndName): boolean => glyphOf(end) !== undefined;

/** The marker id of an end and paint key: `end-<End>-<k>`. Both are enum values, so the id is safe. */
export function endMarkerId(end: EndName, key: EndKey): string {
  if (!KNOWN.has(end) || !KEYS.has(key)) throw new Error('unknown end or paint key');
  return `end-${end}-${key}`;
}

/** The class tokens of an edge group for the ends given (`draw_head_<End>`, `draw_tail_<End>`), head first. */
export function endClasses(head: EndName | undefined, tail: EndName | undefined): string[] {
  const out: string[] = [];
  if (head !== undefined && KNOWN.has(head)) out.push(`draw_head_${head}`);
  if (tail !== undefined && KNOWN.has(tail)) out.push(`draw_tail_${tail}`);
  return out;
}

/**
 * The end an edge has at its head: the one given, else `arrow` in a directed graph and `none` in an undirected one.
 * The end at its tail: the one given, else `none`.
 */
export const headOf = (given: EndName | undefined, directed: boolean): EndName =>
  given ?? (directed ? 'arrow' : 'none');
export const tailOf = (given: EndName | undefined): EndName => given ?? 'none';

const partSvg = (p: Part, line: string, page: string): string => {
  const fill = p.fill === 'none' ? 'none' : p.fill === 'line' ? line : page;
  const stroke = `stroke="${line}" stroke-width="${STROKE}" stroke-linejoin="round"`;
  return p.t === 'path'
    ? `<path d="${p.d}" fill="${fill}" ${stroke}/>`
    : `<circle cx="${n(p.cx)}" cy="${n(p.cy)}" r="${n(p.r)}" fill="${fill}" ${stroke}/>`;
};

/**
 * The `<marker>` elements of the ends that were used, each id once, sorted by id in code-unit order. Written after the
 * legacy `arrow-*` markers; an end nobody used writes nothing. `paint` is the line colour of each paint key and
 * `page` the page colour (the fill of `triangle-hollow`, `diamond` and `circle`).
 */
export interface EndMarkers {
  /** Registers a use and returns the marker id, or undefined for `none` and `arrow`. */
  use(end: EndName, key: EndKey): string | undefined;
  defs(paint: Readonly<Record<EndKey, string>>, page: string): string;
}
export function endMarkers(): EndMarkers {
  const used = new Map<string, { end: EndName; key: EndKey }>();
  return {
    use(end, key) {
      if (!hasMarker(end)) return undefined;
      const id = endMarkerId(end, key);
      if (!used.has(id)) used.set(id, { end, key });
      return id;
    },
    defs(paint, page) {
      const ids = [...used.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      let out = '';
      for (const id of ids) {
        const { end, key } = used.get(id)!;
        const g = glyphOf(end)!;
        const line = paint[key];
        out +=
          `<marker id="${id}" viewBox="0 0 ${g.w} 10" refX="${g.ref}" refY="5" ` +
          `markerWidth="${n(g.w * scaleOf(end))}" markerHeight="${n(10 * scaleOf(end))}" orient="auto-start-reverse">` +
          `${g.parts.map((p) => partSvg(p, line, page)).join('')}</marker>`;
      }
      return out;
    },
  };
}

/**
 * An end drawn inline (the legend sample): the tip at (`tipX`, `cy`), scaled like a marker on a line of `width`. Empty
 * for `none` and `arrow`.
 */
export function endGlyph(
  end: EndName,
  tipX: number,
  cy: number,
  line: string,
  page: string,
  width: number,
): string {
  const g = glyphOf(end);
  if (!g) return '';
  const s = scaleOf(end) * width;
  return (
    `<g transform="translate(${n(tipX - g.ref * s)} ${n(cy - 5 * s)}) scale(${n(s)})">` +
    `${g.parts.map((p) => partSvg(p, line, page)).join('')}</g>`
  );
}

/** The fixed words of the legend entry of an end (`none` and `arrow` have no entry). */
export const END_WORDS: ReadonlyMap<EndName, string> = new Map<EndName, string>([
  ['open', 'open arrow'],
  ['triangle-hollow', 'inheritance'],
  ['diamond', 'aggregation'],
  ['diamond-filled', 'composition'],
  ['circle', 'circle'],
  ['crow-one', 'exactly one'],
  ['crow-zero-one', 'zero or one'],
  ['crow-one-many', 'one or more'],
  ['crow-zero-many', 'zero or more'],
]);
