// Painter of the canvas kind: turns the spec and its `Built` layout into one SVG string (bands, headers, zones, boxes, arrows
// with their ends, labels, the authored legend, the title). Pure and deterministic: no ids, no time, numbers through `n()`.
// Colours reach an attribute only as a fixed table value or as `#rrggbb` lowercased after the schema's own pattern check.
import {
  CANVAS_COLOURS,
  colourKey,
  isNamedColour,
  type CanvasEnd,
  type CanvasSpec,
  type Swatch,
} from '../../diagrams/canvas.ts';
import type { ShapeName } from '../../ir/draw.ts';
import { endGlyph } from '../draw/ends.ts';
import { detailPath, outlinePath } from '../draw/shapes.ts';
import { SYSTEM_FONT_STACK } from '../font.ts';
import { cleanLabel } from '../labels.ts';
import { contrastRatio } from '../styles/contrast.ts';
import { esc, n } from '../svg.ts';
import { THEMES } from '../theme.ts';
import { INSET, type Block, type Built } from './layout.ts';

const HEX = /^#[0-9a-f]{6}$/;

interface Ink {
  fill: string;
  stroke: string;
  text: string;
  /** stroke-opacity of the outline (a hex fill has an outline of the text colour, faint) */
  strokeOpacity: number;
}

/** The baseline of line `i` of a block whose top is `top`. */
const baseline = (top: number, lh: number, size: number, i: number): number =>
  top + i * lh + Math.round((lh + size * 0.7) / 2);

export function paintCanvas(
  spec: CanvasSpec,
  built: Built,
  theme: 'light' | 'dark',
): { svg: string; drawn: number } {
  const t = THEMES[theme];
  const { layout } = built;
  const W = layout.width;
  const H = layout.height;
  const out: string[] = [];

  const swatch = (c: string | undefined): Swatch | undefined =>
    c !== undefined && isNamedColour(c) ? CANVAS_COLOURS[c][theme] : undefined;
  /** Black or white, whichever reads better on a fill. */
  const textOn = (fill: string): string =>
    contrastRatio('#000000', fill) >= contrastRatio('#ffffff', fill) ? '#000000' : '#ffffff';
  const inkOf = (c: string | undefined): Ink => {
    const s = swatch(c);
    if (s) return { fill: s.fill, stroke: s.stroke, text: s.text, strokeOpacity: 1 };
    if (c !== undefined) {
      const hex = colourKey(c);
      if (HEX.test(hex)) {
        const text = textOn(hex);
        return { fill: hex, stroke: text, text, strokeOpacity: 0.5 };
      }
    }
    return { fill: t.kindFills[0]!, stroke: t.nodeStroke, text: t.text, strokeOpacity: 1 };
  };
  /** The colour of an edge line and of its label. */
  const lineColour = (c: string | undefined): string => {
    const s = swatch(c);
    if (s) return s.stroke;
    if (c !== undefined && HEX.test(colourKey(c))) return colourKey(c);
    return t.edge;
  };
  const dashOf = (style: string | undefined): string =>
    style === 'dashed'
      ? ' stroke-dasharray="7 5"'
      : style === 'dotted'
        ? ' stroke-dasharray="1.5 5"'
        : '';
  const widthOf = (style: string | undefined): number => (style === 'thick' ? 3.2 : 1.8);

  const text = (
    s: string,
    x: number,
    y: number,
    size: number,
    fill: string,
    anchor: 'start' | 'middle' = 'start',
  ): string =>
    `<text x="${n(x)}" y="${n(y)}" font-size="${n(size)}"${anchor === 'start' ? '' : ` text-anchor="${anchor}"`} fill="${fill}">${esc(cleanLabel(s))}</text>`;
  const lines = (
    blk: Block,
    x: number,
    top: number,
    fill: string,
    anchor: 'start' | 'middle' = 'start',
  ): string => {
    const parts = blk.lines.map((l, i) =>
      text(l, x, baseline(top, blk.lh, blk.size, i), blk.size, fill, anchor),
    );
    // the full text of a shortened block stays available as a tooltip
    return blk.clipped
      ? `<g><title>${esc(cleanLabel(blk.full))}</title>${parts.join('')}</g>`
      : parts.join('');
  };

  // ---- title, takeaway
  out.push(lines(built.title.block, built.title.x, built.title.y, t.text));
  if (built.takeaway)
    out.push(lines(built.takeaway.block, built.takeaway.x, built.takeaway.y, t.mutedText));

  // ---- legend
  const radius = { radius: t.tokens.radius };
  const sampleBox = (shape: string, x: number, cy: number, ink: Ink, strong: boolean): string => {
    const r = { x, y: cy - 8, w: 28, h: 16 };
    const d = outlinePath(shape as ShapeName, r, radius);
    const det = detailPath(shape as ShapeName, r);
    return (
      `<path d="${d}" fill="${ink.fill}" stroke="${ink.stroke}" stroke-opacity="${n(ink.strokeOpacity)}" stroke-width="${strong ? 3 : 1.5}"/>` +
      (det
        ? `<path d="${det}" fill="none" stroke="${ink.stroke}" stroke-opacity="${n(ink.strokeOpacity)}" stroke-width="1"/>`
        : '')
    );
  };
  spec.legend?.forEach((l, i) => {
    const p = built.legend[i]!;
    const cy = p.y + 10;
    if (l.shape === undefined && l.strong === undefined && l.style !== undefined)
      out.push(
        `<line x1="${n(p.x)}" y1="${n(cy)}" x2="${n(p.x + 28)}" y2="${n(cy)}" stroke="${lineColour(l.color)}" stroke-width="${widthOf(l.style)}"${dashOf(l.style)}${l.style === 'dotted' ? ' stroke-linecap="round"' : ''}/>`,
      );
    else out.push(sampleBox(l.shape ?? 'rounded', p.x, cy, inkOf(l.color), l.strong === true));
    out.push(lines(p.block, p.x + 36, p.y, t.text));
  });

  // ---- column headers
  const gridTop = built.ys[0]!;
  const gridBottom = built.ys[built.ys.length - 1]!;
  const gridRight = built.xs[built.xs.length - 1]!;
  const anyColLabel = built.colLabels.some((c) => c !== undefined);
  layout.columns.forEach((c, i) => {
    const blk = built.colLabels[i];
    if (blk === undefined) return;
    const h = built.colHeaderH - 4;
    out.push(
      `<rect x="${n(c.x)}" y="${n(built.colHeaderTop)}" width="${n(c.w)}" height="${n(h)}" rx="4" fill="${t.clusterFill}" stroke="${t.clusterStroke}" stroke-width="1"/>`,
    );
    const top = built.colHeaderTop + Math.round((h - blk.lines.length * blk.lh) / 2);
    out.push(lines(blk, c.x + Math.floor(c.w / 2), top, t.text, 'middle'));
  });

  // ---- row bands and headers
  spec.rows.forEach((r, i) => {
    const blk = built.rowLabels[i];
    if (blk === undefined && r.color === undefined) return;
    const y0 = built.ys[i]!;
    const h = built.ys[i + 1]! - y0;
    const s = swatch(r.color);
    out.push(
      `<rect x="${n(built.bandLeft)}" y="${n(y0)}" width="${n(gridRight - built.bandLeft)}" height="${n(h)}" fill="${s ? s.fill : t.clusterFill}" fill-opacity="${s ? '0.45' : '0.6'}" stroke="${s ? s.stroke : t.clusterStroke}" stroke-opacity="0.6" stroke-width="1"/>`,
    );
    if (blk !== undefined) {
      out.push(
        `<rect x="${n(built.bandLeft)}" y="${n(y0)}" width="${n(built.headerW)}" height="${n(h)}" fill="${s ? s.fill : t.clusterFill}" stroke="${s ? s.stroke : t.clusterStroke}" stroke-width="1"/>`,
      );
      const top = y0 + Math.round((h - blk.lines.length * blk.lh) / 2);
      out.push(
        lines(
          blk,
          built.bandLeft + Math.floor(built.headerW / 2),
          top,
          s ? s.text : t.text,
          'middle',
        ),
      );
    }
  });
  if (anyColLabel)
    for (let i = 1; i < built.xs.length - 1; i++)
      out.push(
        `<line x1="${n(built.xs[i]!)}" y1="${n(gridTop)}" x2="${n(built.xs[i]!)}" y2="${n(gridBottom)}" stroke="${t.clusterStroke}" stroke-opacity="0.5" stroke-width="1" stroke-dasharray="2 5"/>`,
      );

  // ---- zones
  spec.zones?.forEach((z, i) => {
    const r = layout.zones[i]!;
    const s = swatch(z.color);
    out.push(
      `<rect x="${n(r.x)}" y="${n(r.y)}" width="${n(r.w)}" height="${n(r.h)}" rx="10" fill="${s ? s.fill : t.clusterFill}" fill-opacity="${s ? '0.4' : '0.5'}" stroke="${s ? s.stroke : t.clusterStroke}" stroke-width="1.5" stroke-dasharray="6 4"/>`,
    );
    const blk = built.zoneLabels[i];
    if (blk) out.push(lines(blk, r.x + INSET, r.y + 1, s ? s.text : t.text));
  });

  // ---- boxes
  spec.boxes.forEach((b, i) => {
    const r = layout.boxes[i]!;
    const bt = built.boxText[i]!;
    const ink = inkOf(b.color);
    const shape = (b.shape ?? 'rounded') as ShapeName;
    const rect = { x: r.x, y: r.y, w: r.w, h: r.h };
    const dash = b.dashed === true ? ' stroke-dasharray="6 4"' : '';
    out.push(
      `<path d="${outlinePath(shape, rect, radius)}" fill="${ink.fill}" stroke="${ink.stroke}" stroke-opacity="${n(ink.strokeOpacity)}" stroke-width="${b.strong === true ? 3 : 1.5}"${dash}/>`,
    );
    const det = detailPath(shape, rect);
    if (det)
      out.push(
        `<path d="${det}" fill="none" stroke="${ink.stroke}" stroke-opacity="${n(ink.strokeOpacity)}" stroke-width="1"/>`,
      );
    const top = r.text.y;
    const cx = r.x + Math.floor(r.w / 2);
    out.push(lines(bt.label, cx, top, ink.text, 'middle'));
    if (bt.body)
      out.push(
        lines(bt.body, cx, top + bt.label.lines.length * bt.label.lh + 4, ink.text, 'middle'),
      );
  });

  // ---- arrows
  const endOf = (e: CanvasEnd | undefined, dflt: CanvasEnd): CanvasEnd => e ?? dflt;
  const endSvg = (
    end: CanvasEnd,
    tip: [number, number],
    from: [number, number],
    colour: string,
    w: number,
  ): string => {
    if (end === 'none') return '';
    const ang = (Math.atan2(tip[1] - from[1], tip[0] - from[0]) * 180) / Math.PI;
    const rot = `rotate(${n(ang)} ${n(tip[0])} ${n(tip[1])})`;
    if (end === 'arrow') {
      const k = w > 2 ? 1.25 : 1;
      const L = 10 * k;
      const Wd = 5 * k;
      return `<polygon transform="${rot}" points="${n(tip[0])},${n(tip[1])} ${n(tip[0] - L)},${n(tip[1] - Wd)} ${n(tip[0] - L)},${n(tip[1] + Wd)}" fill="${colour}" stroke="${colour}" stroke-width="1" stroke-linejoin="round"/>`;
    }
    return `<g transform="${rot}">${endGlyph(end === 'crow-many' ? 'crow-one-many' : end, tip[0], tip[1], colour, t.bg, w)}</g>`;
  };
  (spec.edges ?? []).forEach((e, i) => {
    const pts = layout.edges[i]!.points;
    const colour = lineColour(e.color);
    const w = widthOf(e.style);
    out.push(
      `<polyline points="${pts.map((p) => `${n(p[0])},${n(p[1])}`).join(' ')}" fill="none" stroke="${colour}" stroke-width="${w}"${dashOf(e.style)}${e.style === 'dotted' ? ' stroke-linecap="round"' : ''} stroke-linejoin="round"/>`,
    );
    const last = pts[pts.length - 1]!;
    const prev = pts[pts.length - 2]!;
    out.push(endSvg(endOf(e.head, 'arrow'), last, prev, colour, w));
    out.push(endSvg(endOf(e.tail, 'none'), pts[0]!, pts[1]!, colour, w));
  });
  // edge labels last, on a page-coloured backing so the line behind them does not cut the letters
  (spec.edges ?? []).forEach((e, i) => {
    const lab = layout.edges[i]!.label;
    const blk = built.edgeLabels[i];
    if (lab === undefined || blk === undefined) return;
    out.push(
      `<rect x="${n(lab.x)}" y="${n(lab.y)}" width="${n(lab.w)}" height="${n(lab.h)}" rx="3" fill="${t.bg}" fill-opacity="0.92"/>`,
    );
    const fill = e.color === undefined ? t.text : lineColour(e.color);
    out.push(lines(blk, lab.x + Math.floor(lab.w / 2), lab.y + 2, fill, 'middle'));
  });

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${esc(SYSTEM_FONT_STACK)}" role="img">` +
    `<title>${esc(cleanLabel(spec.title) || 'diagram')}</title>` +
    `<rect width="${W}" height="${H}" fill="${t.bg}"/>${out.join('')}</svg>\n`;
  if (/="[^"]*(?:NaN|Infinity)/.test(svg)) throw new Error('non-finite coordinate in diagram');
  return { svg, drawn: spec.boxes.length + (spec.edges ?? []).length };
}
