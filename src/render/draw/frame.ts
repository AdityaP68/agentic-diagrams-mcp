// The frame step: title, takeaway, legend and notes around an engine's finished SVG (spec: docs/knowledge/spec/draw.md,
// "Frame"). One implementation for both engines; it reads only the engine's root tag and nests the rest untouched.
// Every text goes cleanLabel -> layoutLabel -> esc. Pure; worker-safe.
import { SYSTEM_FONT_STACK } from '../font.ts';
import type { LabelBox } from '../labels.ts';
import { layoutLabel } from '../labels.ts';
import type { Model } from '../model.ts';
import { esc, n } from '../svg.ts';
import { toneDefs } from '../theme.ts';
import { endGlyph } from './ends.ts';
import type { LegendEntry } from './legend.ts';
import { cutCodePoints, layoutDraw } from './text.ts';
import { EMPHASIS_BUMP, THICK_WIDTH, baseWidth, dashElk } from './tokens.ts';

const MARGIN = 16;
const MIN_WIDTH = 400;
const TITLE_SIZE = 20;
const TITLE_LINE = 26;
const TAKEAWAY_SIZE = 14;
const SMALL_SIZE = 12;
const NOTE_LINE = 16;
const NOTE_GAP = 4;
const ROW_H = 22;
const SAMPLE_W = 28;
const SAMPLE_H = 14;
const ENTRY_GAP = 16;
const LABEL_MAX = 200;
const TARGET_MAX = 40;

export interface Framed {
  svg: string;
  /** Texts cut with an ellipsis, or empty after cleaning (they are not drawn). */
  cuts: number;
}

const px = (v: string, unit: string | undefined): number =>
  unit === 'pt' ? (Number(v) * 4) / 3 : Number(v);

function sizeOf(attrs: string, name: 'width' | 'height'): number {
  const m = new RegExp(`\\s${name}="([\\d.]+)(pt|px)?"`).exec(attrs);
  if (!m) throw new Error(`frame: engine SVG root has no ${name}`);
  return Number(n(px(m[1]!, m[2])));
}

/** Lines of text as `<text>` elements starting at `y` (the first baseline is `y + size`). */
function textLines(
  box: LabelBox,
  x: number,
  y: number,
  size: number,
  lineH: number,
  fill: string,
  weight = '',
): string {
  return box.lines
    .map(
      (ln, i) =>
        `<text x="${n(x)}" y="${n(y + i * lineH + size)}" font-size="${size}"${weight} fill="${fill}">${esc(ln)}</text>`,
    )
    .join('');
}

function sample(e: LegendEntry, m: Model, x: number, cy: number): string {
  const t = m.theme;
  const s = e.sample;
  if (s.t === 'line') {
    const stroke =
      s.stroke === 'unresolved'
        ? t.unresolvedStroke
        : s.stroke === 'highlight'
          ? m.highlight
          : s.stroke === 'muted'
            ? t.clusterStroke
            : t.edge;
    const width = s.thick
      ? THICK_WIDTH
      : s.stroke === 'highlight'
        ? baseWidth(t) + EMPHASIS_BUMP
        : baseWidth(t);
    const dash = dashElk(t, s.dash);
    return `<line x1="${x}" y1="${n(cy)}" x2="${x + SAMPLE_W}" y2="${n(cy)}" stroke="${stroke}" stroke-width="${n(width)}"${dash ? ` stroke-dasharray="${dash}"` : ''}${s.dash === 'dotted' ? ' stroke-linecap="round"' : ''}/>`;
  }
  if (s.t === 'swatch')
    return `<rect x="${x}" y="${n(cy - SAMPLE_H / 2)}" width="${SAMPLE_W}" height="${SAMPLE_H}" rx="2" fill="${s.fill}" stroke="${t.nodeStroke}" stroke-width="1"/>`;
  if (s.t === 'tone')
    return `<rect x="${x}" y="${n(cy - SAMPLE_H / 2)}" width="${SAMPLE_W}" height="${SAMPLE_H}" rx="2" fill="${s.fill}" stroke="${t.nodeStroke}" stroke-width="1"/><text x="${x + SAMPLE_W / 2}" y="${n(cy + 3.5)}" text-anchor="middle" font-size="10" fill="${s.text}">${esc(s.mark)}</text>`;
  if (s.t === 'end') {
    const w = baseWidth(t);
    return `<line x1="${x}" y1="${n(cy)}" x2="${x + SAMPLE_W}" y2="${n(cy)}" stroke="${t.edge}" stroke-width="${n(w)}"/>${endGlyph(s.end, x + SAMPLE_W, cy, t.edge, t.bg, w)}`;
  }
  if (s.t === 'step')
    return `<circle cx="${x + SAMPLE_W / 2}" cy="${n(cy)}" r="7" fill="${t.bg}" stroke="${m.highlight}" stroke-width="1.5"/><text x="${x + SAMPLE_W / 2}" y="${n(cy + 3.5)}" text-anchor="middle" font-size="10" fill="${t.text}">1</text>`;
  return '';
}

/**
 * Wrap the engine picture in the frame. When nothing drawable is left (every text empty after cleaning, no legend)
 * the engine picture is returned as it is; the cuts are still counted.
 */
export function frameSvg(engineSvg: string, m: Model): Framed {
  const d = m.draw;
  if (!d) return { svg: engineSvg, cuts: 0 };
  const t = m.theme;
  const body = engineSvg.trim();
  const root = /^<svg\b([^>]*)>/.exec(body);
  if (!root) throw new Error('frame: engine output does not start with an <svg> root tag');
  const attrs = root[1]!;
  const bw = sizeOf(attrs, 'width');
  const bh = sizeOf(attrs, 'height');
  const W = Math.max(Math.ceil(bw), MIN_WIDTH);
  const textW = W - 2 * MARGIN;
  let cuts = 0;
  const lay = (
    raw: string | undefined,
    size: number,
    lines: number,
    width: number,
    lineH?: number,
  ) => {
    if (raw === undefined) return undefined;
    const box = layoutDraw(raw, {
      fontSize: size,
      maxWidth: width,
      maxLines: lines,
      ...(lineH ? { lineHeight: lineH } : {}),
    });
    if (box.truncated) cuts++;
    return box.lines.length ? box : undefined;
  };

  // the bold title is measured a little wider than it is drawn
  const title = lay(d.title, TITLE_SIZE + 1, 2, textW, TITLE_LINE);
  const takeaway = lay(d.takeaway, TAKEAWAY_SIZE, 3, textW);
  const taH = takeaway ? takeaway.lines.length * Math.round(TAKEAWAY_SIZE * 1.3) : 0;
  const titleH = title ? title.lines.length * TITLE_LINE : 0;
  const band = title || takeaway ? MARGIN + titleH + (title && takeaway ? 6 : 0) + taH + 12 : 0;

  // legend entries: flow left to right, wrap at the text width
  const entries = d.legend.map((e) => {
    // the vis entry is fixed words only and lists every glyph drawn: it gets the whole line, never cut at LABEL_MAX;
    // so do the author's words (at most 60 code points), which say what an entry means
    const wide = e.key === 'vis' || e.authored === true;
    const label = lay(e.label, SMALL_SIZE, 1, wide ? textW : LABEL_MAX);
    const w = (e.sample.t === 'none' ? 0 : SAMPLE_W + 6) + (label ? label.width : 0);
    return { e, label, w };
  });
  const rows: { e: LegendEntry; label: LabelBox | undefined; w: number; x: number; row: number }[] =
    [];
  let cx = MARGIN;
  let row = 0;
  for (const it of entries) {
    if (cx > MARGIN && cx + it.w > MARGIN + textW) {
      row++;
      cx = MARGIN;
    }
    rows.push({ ...it, x: cx, row });
    cx += it.w + ENTRY_GAP;
  }
  const legendH = rows.length ? (row + 1) * ROW_H : 0;

  // notes
  const notes: { box: LabelBox }[] = [];
  d.notes.forEach((note) => {
    const targetCut =
      note.target !== undefined ? cutCodePoints(note.target, TARGET_MAX) : undefined;
    if (targetCut?.cut) cuts++;
    // a note's text is checked on its own: a target label must not hide an empty note
    const probe = layoutDraw(note.text, { fontSize: SMALL_SIZE, maxWidth: textW, maxLines: 1 });
    if (probe.lines.length === 0) {
      cuts++;
      return;
    }
    const head = `${notes.length + 1}. ${targetCut && targetCut.text ? `${targetCut.text}: ` : ''}`;
    const box = layoutLabel(`${head}${note.text}`, {
      fontSize: SMALL_SIZE,
      maxWidth: textW,
      maxLines: 3,
    });
    if (box.truncated) cuts++;
    notes.push({ box });
  });
  const notesH = notes.reduce(
    (s, x, i) => s + x.box.lines.length * NOTE_LINE + (i ? NOTE_GAP : 0),
    0,
  );

  if (!title && !takeaway && rows.length === 0 && notes.length === 0)
    return { svg: engineSvg, cuts };

  // vertical layout
  const bodyTop = band;
  let cursor = bodyTop + Math.ceil(bh);
  const legendTop = cursor + 12;
  if (rows.length) cursor = legendTop + legendH;
  const notesTop = cursor + 12;
  if (notes.length) cursor = notesTop + notesH;
  const H = Math.ceil(cursor + MARGIN);

  const parts: string[] = [];
  if (title)
    parts.push(
      `<g class="frame-title">${textLines(title, MARGIN, MARGIN, TITLE_SIZE, TITLE_LINE, t.text, ' font-weight="700"')}</g>`,
    );
  if (takeaway)
    parts.push(
      `<g class="frame-takeaway">${textLines(takeaway, MARGIN, MARGIN + titleH + (title ? 6 : 0), TAKEAWAY_SIZE, Math.round(TAKEAWAY_SIZE * 1.3), t.text)}</g>`,
    );
  const rest = attrs.replace(/\s(?:width|height)="[^"]*"/g, '');
  const nested = body.replace(
    /^<svg\b[^>]*>/,
    `<svg class="frame-body" x="0" y="${n(bodyTop)}" width="${n(bw)}" height="${n(bh)}"${rest}>`,
  );
  parts.push(nested);
  if (rows.length) {
    const g = rows
      .map((r) => {
        const y = legendTop + r.row * ROW_H;
        const cy = y + ROW_H / 2;
        const s = sample(r.e, m, r.x, cy);
        const tx = r.x + (r.e.sample.t === 'none' ? 0 : SAMPLE_W + 6);
        const text = r.label
          ? textLines(r.label, tx, cy - SMALL_SIZE / 2 - 2, SMALL_SIZE, 16, t.mutedText)
          : '';
        return `<g class="legend-entry" data-key="${esc(r.e.key)}">${s}${text}</g>`;
      })
      .join('');
    parts.push(`<g class="frame-legend">${g}</g>`);
  }
  if (notes.length) {
    let y = notesTop;
    const g = notes
      .map((nt, i) => {
        if (i) y += NOTE_GAP;
        const out = textLines(nt.box, MARGIN, y, SMALL_SIZE, NOTE_LINE, t.text);
        y += nt.box.lines.length * NOTE_LINE;
        return out;
      })
      .join('');
    parts.push(`<g class="frame-notes">${g}</g>`);
  }

  // line-theme swatches are tone patterns: define only the ones the picture does not define already
  const frameOnly = parts.filter((p) => !p.startsWith('<svg')).join('');
  const defs = toneDefs(t, frameOnly).replace(
    /<pattern id="([^"]+)"[\s\S]*?<\/pattern>/g,
    (all, id: string) => (body.includes(`id="${id}"`) ? '' : all),
  );
  const defsOut = defs.includes('<pattern') ? defs : '';
  return {
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${esc(SYSTEM_FONT_STACK)}">` +
      `<rect width="${W}" height="${H}" fill="${t.bg}"/>` +
      defsOut +
      parts.join('') +
      `</svg>\n`,
    cuts,
  };
}
