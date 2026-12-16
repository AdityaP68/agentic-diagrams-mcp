// The shared painter: draws a model on a `Laid` tree into SVG (the writer of every ELK picture, and of Graphviz
// pictures in shape mode). Pure (no fs, no DiagramError); worker-safe.
import { MONO_FONT_STACK, SYSTEM_FONT_STACK, measureText } from '../font.ts';
import { cleanLabel } from '../labels.ts';
import { GROUP_FONT_SIZE, textBlock, type Model } from '../model.ts';
import {
  dashElk,
  BADGE_FONT,
  BADGE_HEIGHT,
  BADGE_PAD_X,
  STEP_FONT,
  STEP_RADIUS,
  edgeLook,
  type MarkerId,
} from '../draw/tokens.ts';
import { endClasses, endMarkers, headOf, tailOf } from '../draw/ends.ts';
import { paintCompartments } from '../draw/compartments.ts';
import { toneLetter } from '../draw/marks.ts';
import { detailPath, outlinePath, ringRadius, shapeBox, clipEnd } from '../draw/shapes.ts';
import type { EndName } from '../../ir/draw.ts';
import { defaultNodeShape, looksOf } from '../styles/looks.ts';
import { esc, n } from '../svg.ts';
import { FONT_SIZE, NODE_PAD_Y, toneDefs } from '../theme.ts';
import { placeEndLabels, routeOf, type EndLabelRequest, type Rect } from './end-labels.ts';
import type { Laid, LaidPt } from './laid.ts';

const LINE_H = Math.round(FONT_SIZE * 1.3);
const MARGIN = 16;
const TONE_MARK_RADIUS = 8;
const TONE_MARK_FONT = 11;
/** End labels (spec member-rows "End labels", placement: end-label-layer): the halo under the text. */
const END_LABEL_HALO = 3;
/** Corner radius cap of a node with compartments (its bottom corners follow it). */
const COMPARTMENT_RADIUS = 8;

/** A polyline with rounded corners: every bend becomes a small quadratic curve (the line style's circuit look). */
export function roundedPath(pts: { x: number; y: number }[], radius: number): string {
  if (pts.length < 3) return pts.map((p, i) => `${i ? 'L' : 'M'}${n(p.x)} ${n(p.y)}`).join(' ');
  let d = `M${n(pts[0]!.x)} ${n(pts[0]!.y)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const c = pts[i + 1]!;
    const la = Math.hypot(b.x - a.x, b.y - a.y);
    const lc = Math.hypot(c.x - b.x, c.y - b.y);
    const r = Math.min(radius, la / 2, lc / 2);
    if (r < 0.5) {
      d += ` L${n(b.x)} ${n(b.y)}`;
      continue;
    }
    const p1 = { x: b.x + ((a.x - b.x) / la) * r, y: b.y + ((a.y - b.y) / la) * r };
    const p2 = { x: b.x + ((c.x - b.x) / lc) * r, y: b.y + ((c.y - b.y) / lc) * r };
    d += ` L${n(p1.x)} ${n(p1.y)} Q${n(b.x)} ${n(b.y)} ${n(p2.x)} ${n(p2.y)}`;
  }
  const last = pts[pts.length - 1]!;
  return `${d} L${n(last.x)} ${n(last.y)}`;
}

/** The point halfway along a polyline (by length). */
function midpoint(pts: { x: number; y: number }[]): { x: number; y: number } {
  let total = 0;
  for (let i = 1; i < pts.length; i++)
    total += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
  let left = total / 2;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len >= left && len > 0)
      return { x: a.x + ((b.x - a.x) * left) / len, y: a.y + ((b.y - a.y) * left) / len };
    left -= len;
  }
  return pts[pts.length - 1]!;
}

/** Points of a cubic Bezier spline (3n + 1 points) as a polyline, for the middle of a route. */
function flattenBezier(pts: LaidPt[]): LaidPt[] {
  const out: LaidPt[] = [pts[0]!];
  for (let i = 0; i + 3 < pts.length; i += 3) {
    const [a, b, c, d] = [pts[i]!, pts[i + 1]!, pts[i + 2]!, pts[i + 3]!];
    for (let s = 1; s <= 8; s++) {
      const t = s / 8;
      const u = 1 - t;
      out.push({
        x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x,
        y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y,
      });
    }
  }
  return out;
}

/** Cubic Bezier path data: one `C` with six numbers per segment. */
function bezierPath(pts: LaidPt[]): string {
  let d = `M${n(pts[0]!.x)} ${n(pts[0]!.y)}`;
  for (let i = 1; i + 2 < pts.length; i += 3)
    d += `C${n(pts[i]!.x)} ${n(pts[i]!.y)} ${n(pts[i + 1]!.x)} ${n(pts[i + 1]!.y)} ${n(pts[i + 2]!.x)} ${n(pts[i + 2]!.y)}`;
  return d;
}

export function drawSvg(m: Model, laid: Laid): string {
  const t = m.theme;
  const k = t.tokens;
  const looks = looksOf(k);
  const outline = looks.outlineNodes;
  const dotted = looks.bandGroups;
  const pillNodes = defaultNodeShape(k) === 'pill';
  const head = k.layout.groupHead;
  const lineH = Math.round(m.fontSize * 1.3);
  const nodeFont = k.type.node.family === 'mono' ? ` font-family="${MONO_FONT_STACK}"` : '';
  const shaped = m.shapeMode === true;
  const groups: string[] = [];
  const nodes: string[] = [];
  const boxOf = new Map<number, { x: number; y: number; w: number; h: number }>();
  // obstacles of the end label layer (spec end-label-layer G3, G4): boxes, badges and tone marks; mid labels and steps
  const boxObs: Rect[] = [];
  const labelObs: Rect[] = [];
  const endReqs: { req: EndLabelRequest; end: 'head' | 'tail'; text: string; ink: string }[] = [];

  for (const c of laid.groups) {
    const { x, y, w, h } = c;
    const gr = m.groups[c.index]!;
    const box = dotted
      ? `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${k.radius.zone}" fill="${t.clusterFill}" stroke="${t.clusterStroke}" stroke-width="${k.stroke.zone}"/>`
      : `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${k.radius.zone}" fill="${t.clusterFill}" stroke="${t.clusterStroke}"/>`;
    const title = dotted
      ? `<rect x="${n(x + 6)}" y="${n(y + 4)}" width="${n(gr.label.width + 8)}" height="18" fill="${t.bg}"/><text x="${n(x + 10)}" y="${n(y + head - 10)}" font-size="${GROUP_FONT_SIZE}" font-weight="700" fill="${t.text}">${esc(gr.label.lines[0] ?? '')}</text>`
      : `<text x="${n(x + 10)}" y="${n(y + head - 9)}" font-size="${GROUP_FONT_SIZE}" fill="${t.mutedText}">${esc(gr.label.lines[0] ?? '')}</text>`;
    groups.push(`<g class="group"><title>${esc(cleanLabel(gr.id))}</title>${box}${title}</g>`);
  }

  for (const c of laid.nodes) {
    const { x, y, w, h } = c;
    boxOf.set(c.index, c);
    boxObs.push({ x0: x, y0: y, x1: x + w, y1: y + h });
    const nd = m.nodes[c.index]!;
    // draw mode: subtitle and description lines under the name (smaller, muted), the block centred as a whole
    const extras: { ln: string; size: number }[] = [
      ...(nd.subtitle?.lines ?? []),
      ...(nd.description?.lines ?? []),
    ].map((ln) => ({ ln, size: m.fontSize - 2 }));
    const rows = [...nd.label.lines.map((ln) => ({ ln, size: m.fontSize })), ...extras];
    // shape mode: the text sits in the room the shape leaves for it; otherwise in the middle of the box
    // with compartments the header band is as wide as the whole box: the text is centred in it
    const inner0 = shaped ? shapeBox(nd.shape!, textBlock(nd), k).inner : { x: 0, y: 0, w, h };
    const inner = nd.compartments ? { ...inner0, x: 0, w } : inner0;
    const top = y + inner.y + (inner.h - rows.length * lineH) / 2;
    const text = rows
      .map(
        (r, li) =>
          `<text x="${n(x + inner.x + inner.w / 2)}" y="${n(top + li * lineH + r.size)}" text-anchor="middle" font-size="${r.size}"${nodeFont} fill="${li < nd.label.lines.length ? (nd.textFill ?? t.text) : (nd.subFill ?? t.mutedText)}">${esc(r.ln)}</text>`,
      )
      .join('');
    const dash = nd.unresolved ? ` stroke-dasharray="${k.stroke.unresolvedDash}"` : '';
    const rx = pillNodes ? Math.min(h / 2, k.radius.node) : k.radius.node;
    const hl = nd.hlStroke ?? m.highlight;
    let box: string;
    if (shaped) {
      const radius = Math.min(k.radius.node, COMPARTMENT_RADIUS);
      const tk = nd.compartments ? { ...k, radius: { ...k.radius, node: radius } } : k;
      box = shapeBody(
        m,
        nd,
        { x, y, w, h },
        rows.every((r) => r.ln === ''),
        dash,
        tk,
      );
      if (nd.compartments) {
        const stroke = nd.highlight ? hl : nd.stroke;
        const sw = nd.highlight ? Math.max(k.stroke.highlight, k.stroke.node) : k.stroke.node;
        box += paintCompartments(
          nd.compartments,
          { x, y, w, h },
          nd.headH ?? 0,
          { page: t.bg, ink: t.text, muted: t.mutedText, outline: t.nodeStroke },
          { strokeWidth: sw, radius: nd.shape === 'box' ? 0 : radius, fontAttr: nodeFont },
        );
        // the outline again on top, so the bodies do not cover the inner half of its stroke
        box += `<path d="${outlinePath(nd.shape!, { x, y, w, h }, tk)}" fill="none" stroke="${stroke}" stroke-width="${n(sw)}"${dash}/>`;
      }
    } else {
      // an unresolved node that is highlighted keeps its own outline; the amber one is the second outline
      const second = `<rect x="${n(x + 4)}" y="${n(y + 4)}" width="${n(Math.max(0, w - 8))}" height="${n(Math.max(0, h - 8))}" rx="${Math.max(0, NODE_PAD_Y - 3)}" fill="none" stroke="${m.highlight}" stroke-width="1"/>`;
      const boxPlain = nd.highlight
        ? outline
          ? `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(rx)}" fill="${nd.fill}" stroke="${hl}" stroke-width="${k.stroke.highlight}"${dash}/>` +
            (nd.hlStroke !== undefined && nd.unresolved ? second : '')
          : `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${k.radius.node}" fill="${nd.fill}" stroke="${hl}" stroke-width="${k.stroke.highlight}"${dash}/>` +
            second
        : `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(rx)}" fill="${nd.fill}" stroke="${nd.stroke}" stroke-width="${k.stroke.node}"${dash}/>`;
      const hasBadge = nd.badge !== undefined && nd.badge.lines.length > 0;
      // with a badge the main rect lists stroke-width first, so no `width` follows its size (a reader that
      // takes the last `width=` of the tag would otherwise see the stroke's)
      box = hasBadge
        ? boxPlain.replace(/^(<rect\b)([^>]*?)( stroke-width="[^"]*")([^>]*>)/, '$1$3$2$4')
        : boxPlain;
    }
    let badge = '';
    if (nd.badge && nd.badge.lines.length) {
      const bw = Math.ceil(nd.badge.width) + 2 * BADGE_PAD_X;
      const bx = x + w + 6 - bw;
      const by = y - 8;
      boxObs.push({ x0: bx, y0: by, x1: bx + bw, y1: by + BADGE_HEIGHT });
      badge =
        `<g class="draw_badge"><rect x="${n(bx)}" y="${n(by)}" width="${n(bw)}" height="${BADGE_HEIGHT}" rx="${BADGE_HEIGHT / 2}" fill="${t.bg}" stroke="${t.nodeStroke}" stroke-width="1"/>` +
        `<text x="${n(bx + bw / 2)}" y="${n(by + BADGE_HEIGHT / 2 + BADGE_FONT * 0.35)}" text-anchor="middle" font-size="${BADGE_FONT}"${nodeFont} fill="${t.text}">${esc(nd.badge.lines[0]!)}</text></g>`;
    }
    // the tone mark backs the colour with a letter (also when the fill does not show the tone)
    const letter = shaped && nd.tone !== undefined ? toneLetter(nd.tone) : undefined;
    if (letter !== undefined)
      boxObs.push({
        x0: x - TONE_MARK_RADIUS,
        y0: y - TONE_MARK_RADIUS,
        x1: x + TONE_MARK_RADIUS,
        y1: y + TONE_MARK_RADIUS,
      });
    const mark =
      letter !== undefined
        ? `<g class="draw_tone" data-tone="${nd.tone}"><circle cx="${n(x)}" cy="${n(y)}" r="${TONE_MARK_RADIUS}" fill="${t.bg}" stroke="${t.nodeStroke}" stroke-width="1"/>` +
          `<text x="${n(x)}" y="${n(y + TONE_MARK_FONT * 0.35)}" text-anchor="middle" font-size="${TONE_MARK_FONT}"${nodeFont} fill="${t.text}">${esc(letter)}</text></g>`
        : '';
    nodes.push(
      `<g class="node"><title>${esc(cleanLabel(nd.id))}</title>${box}${text}${mark}${badge}</g>`,
    );
  }

  const edgeLineH = Math.round(m.edgeFontSize * 1.3);
  const edges: string[] = [];
  const used = new Set<MarkerId>();
  const ends = endMarkers();
  for (const e of laid.edges) {
    const me = m.edges[e.index]!;
    let pts = e.pts;
    let headEnd: EndName = 'arrow';
    let tailEnd: EndName = 'none';
    if (shaped) {
      headEnd = headOf(me.head, m.directed);
      tailEnd = tailOf(me.tail);
      // ELK routes end at the bounding box: move each end to the outline of the node's shape
      if (e.kind === 'poly' && pts.length >= 2) {
        const clip = (nodeIndex: number, from: LaidPt, to: LaidPt): LaidPt => {
          const b = boxOf.get(nodeIndex);
          const shape = m.nodes[nodeIndex]?.shape;
          const r = m.nodes[nodeIndex]?.compartments
            ? Math.min(k.radius.node, COMPARTMENT_RADIUS)
            : k.radius.node;
          return b && shape ? clipEnd(shape, b, from, to, { radius: r }) : to;
        };
        pts = [...pts];
        pts[0] = clip(me.source, pts[1]!, pts[0]!);
        pts[pts.length - 1] = clip(me.target, pts[pts.length - 2]!, pts[pts.length - 1]!);
      }
    }
    // `radius.edgeCorner` 0 writes the same string as the straight path (classic)
    const d = e.kind === 'bezier' ? bezierPath(pts) : roundedPath(pts, k.radius.edgeCorner);
    let color: string;
    let style: string;
    let markerId: MarkerId;
    let cls = 'edge';
    if (m.draw) {
      const look = edgeLook(m, me);
      color = look.color;
      const dash = look.dash === 'none' ? '' : ` stroke-dasharray="${dashElk(t, look.dash)}"`;
      style = ` stroke-width="${n(look.width)}"${dash}${look.linecap === 'round' ? ' stroke-linecap="round"' : ''}`;
      markerId = look.marker;
      const classes = [...look.classes, ...(shaped ? endClasses(me.head, me.tail) : [])];
      if (classes.length) cls = `edge ${classes.join(' ')}`;
    } else {
      color = me.highlight ? m.highlight : me.unresolved ? t.unresolvedStroke : t.edge;
      style = me.highlight
        ? ` stroke-width="${k.stroke.highlight}" stroke-dasharray="${me.unresolved ? k.stroke.unresolvedDash : '2 4'}" stroke-linecap="round"`
        : ` stroke-width="${k.stroke.edge}"${me.unresolved ? ` stroke-dasharray="${k.stroke.unresolvedDash}"` : ''}`;
      markerId = me.highlight ? 'h' : me.unresolved ? 'u' : 'e';
    }
    let refs = '';
    if (!shaped) {
      used.add(markerId);
      if (m.directed) refs = ` marker-end="url(#arrow-${markerId})"`;
    } else {
      // `arrow` is the legacy arrowhead; every other end is a marker of its own; `none` draws nothing
      const ref = (end: EndName): string | undefined => {
        if (end === 'none') return undefined;
        if (end === 'arrow') {
          used.add(markerId);
          return `arrow-${markerId}`;
        }
        return ends.use(end, markerId);
      };
      const he = ref(headEnd);
      const ta = ref(tailEnd);
      if (he) refs += ` marker-end="url(#${he})"`;
      if (ta) refs += ` marker-start="url(#${ta})"`;
    }
    let g = `<g class="${cls}"><path d="${d}" fill="none" stroke="${color}"${style}${refs}/>`;
    const lab = e.label;
    if (lab && me.label) {
      labelObs.push({ x0: lab.x, y0: lab.y, x1: lab.x + lab.width, y1: lab.y + lab.height });
      g += `<rect x="${n(lab.x)}" y="${n(lab.y)}" width="${n(lab.width)}" height="${n(lab.height)}" fill="${t.bg}" opacity="${k.halo.opacity}"/>`;
      me.label.lines.forEach((ln, li) => {
        g += `<text x="${n(lab.x + lab.width / 2)}" y="${n(lab.y + (li + 1) * edgeLineH - 3)}" text-anchor="middle" font-size="${m.edgeFontSize}"${nodeFont} fill="${t.mutedText}">${esc(ln)}</text>`;
      });
    }
    if (me.endLabels) {
      const route = routeOf(e.kind === 'bezier' ? flattenBezier(pts) : pts);
      const ink = me.unresolved ? t.unresolvedStroke : t.text;
      for (const end of ['head', 'tail'] as const) {
        const text = me.endLabels[end];
        if (text === undefined) continue;
        const width = measureText(text, m.edgeFontSize, k.type.node.family === 'mono');
        endReqs.push({ req: { route, fromEnd: end === 'head', width }, end, text, ink });
      }
    }
    if (me.step !== undefined) {
      const at =
        lab && me.label
          ? { x: lab.x - STEP_RADIUS - 2, y: lab.y + lab.height / 2 }
          : midpoint(e.kind === 'bezier' ? flattenBezier(pts) : pts);
      labelObs.push({
        x0: at.x - STEP_RADIUS,
        y0: at.y - STEP_RADIUS,
        x1: at.x + STEP_RADIUS,
        y1: at.y + STEP_RADIUS,
      });
      g +=
        `<g class="draw_step"><circle cx="${n(at.x)}" cy="${n(at.y)}" r="${STEP_RADIUS}" fill="${m.highlight}"/>` +
        `<text x="${n(at.x)}" y="${n(at.y + STEP_FONT * 0.35)}" text-anchor="middle" font-size="${STEP_FONT}"${nodeFont} fill="${t.bg}">${me.step}</text></g>`;
    }
    edges.push(g + '</g>');
  }

  // the shared group-label prefix sits in a band above the drawing
  const cap = m.caption;
  const capH = cap ? LINE_H + 8 : 0;
  const w = Math.ceil(Math.max(laid.width + 2 * MARGIN, cap ? cap.width + 2 * MARGIN : 0));
  const h = Math.ceil(laid.height + 2 * MARGIN + capH);
  const marker = (id: string, color: string) =>
    looks.openArrow
      ? `<marker id="arrow-${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1L9 5L1 9" fill="none" stroke="${color}" stroke-width="1.4"/></marker>`
      : `<marker id="arrow-${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${color}"/></marker>`;
  const legacy = (ids: readonly MarkerId[]): string =>
    ids
      .map((id) =>
        marker(
          id,
          id === 'e'
            ? t.edge
            : id === 'u'
              ? t.unresolvedStroke
              : id === 'h'
                ? m.highlight
                : id === 'm'
                  ? t.clusterStroke
                  : id === 'w'
                    ? t.tokens.kit.hlStroke
                    : t.tokens.kit.redStroke,
        ),
      )
      .join('');
  let defs: string;
  if (shaped) {
    // shape mode writes the legacy arrowheads only where an edge uses one (a directed picture then has the same set
    // as without ends: `e` and `u`, `h` and `m` when used), then the other ends sorted by id
    const ids: MarkerId[] =
      m.directed && used.size > 0
        ? ['e', 'u', ...(['h', 'm', 'w', 'b'] as const).filter((id) => used.has(id))]
        : (['e', 'u', 'h', 'm', 'w', 'b'] as const).filter((id) => used.has(id));
    defs =
      legacy(ids) +
      ends.defs(
        {
          e: t.edge,
          u: t.unresolvedStroke,
          h: m.highlight,
          m: t.clusterStroke,
          w: t.tokens.kit.hlStroke,
          b: t.tokens.kit.redStroke,
        },
        t.bg,
      );
  } else
    defs = m.directed
      ? m.draw
        ? `${marker('e', t.edge)}${marker('u', t.unresolvedStroke)}${used.has('h') ? marker('h', m.highlight) : ''}${used.has('m') ? marker('m', t.clusterStroke) : ''}${used.has('w') ? marker('w', t.tokens.kit.hlStroke) : ''}${used.has('b') ? marker('b', t.tokens.kit.redStroke) : ''}`
        : `${marker('e', t.edge)}${marker('u', t.unresolvedStroke)}${m.edges.some((e) => e.highlight) ? marker('h', m.highlight) : ''}`
      : '';
  // end labels: painted after the nodes in one layer, each at the first spot clear of boxes and labels
  let layer = '';
  if (endReqs.length > 0) {
    // the page in the body's own frame: the painter's viewport less the translate of the body group
    const page: Rect = { x0: -MARGIN, y0: -(MARGIN + capH), x1: w - MARGIN, y1: h - MARGIN - capH };
    const spots = placeEndLabels(
      endReqs.map((r) => r.req),
      boxObs,
      labelObs,
      page,
      m.edgeFontSize,
    );
    layer = endReqs
      .map((r, i) => {
        const s = spots[i]!;
        const crowded = s.crowded ? ` data-crowded="${s.crowded}"` : '';
        return `<g class="end-label" data-end="${r.end}"${crowded}><text x="${n(s.x)}" y="${n(s.y)}" dy="0.35em" text-anchor="middle" font-size="${m.edgeFontSize}"${nodeFont} fill="${r.ink}" stroke="${t.bg}" stroke-width="${END_LABEL_HALO}" stroke-linejoin="round" paint-order="stroke">${esc(r.text)}</text></g>`;
      })
      .join('');
    layer = `<g class="end-label-layer">${layer}</g>`;
  }
  const body = `${groups.join('')}${edges.join('')}${nodes.join('')}${layer}`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="${esc(SYSTEM_FONT_STACK)}">` +
    (defs ? `<defs>${defs}</defs>` : '') +
    toneDefs(t, body) +
    `<rect width="${w}" height="${h}" fill="${t.bg}"/>` +
    (cap
      ? `<text class="caption" x="${MARGIN}" y="${MARGIN + GROUP_FONT_SIZE}" font-size="${GROUP_FONT_SIZE}" fill="${t.mutedText}">${esc(cap.lines[0] ?? '')}</text>`
      : '') +
    `<g transform="translate(${MARGIN} ${MARGIN + capH})">${body}</g></svg>\n`
  );
}

/** The outline, the inner lines and the second highlight outline of a node in shape mode. */
function shapeBody(
  m: Model,
  nd: Model['nodes'][number],
  box: { x: number; y: number; w: number; h: number },
  empty: boolean,
  dash: string,
  k: Model['theme']['tokens'] = m.theme.tokens,
): string {
  const outline = looksOf(k).outlineNodes;
  const shape = nd.shape!;
  const round = shape === 'circle' || shape === 'circle-thick' || shape === 'bullseye';
  const hl = nd.hlStroke ?? m.highlight;
  const thick = shape === 'circle-thick' ? 2 * k.stroke.node : k.stroke.node;
  const stroke = nd.highlight ? hl : nd.stroke;
  const width = nd.highlight ? Math.max(k.stroke.highlight, thick) : thick;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const r = Math.min(box.w, box.h) / 2;
  // a circle with no text is a start dot: solid in the ink colour
  const fill = shape === 'circle' && empty ? m.theme.text : nd.fill;
  const main = round
    ? `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${fill}" stroke="${stroke}" stroke-width="${n(width)}"${dash}/>`
    : `<path d="${outlinePath(shape, box, k)}" fill="${nd.fill}" stroke="${stroke}" stroke-width="${n(width)}"${dash}/>`;
  let out = main;
  if (shape === 'bullseye') {
    out += empty
      ? `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r / 2)}" fill="${stroke}" stroke="${stroke}" stroke-width="1"/>`
      : `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(ringRadius(box.w, box.h))}" fill="none" stroke="${stroke}" stroke-width="${n(k.stroke.node)}"${dash}/>`;
  } else {
    const detail = detailPath(shape, box);
    if (detail)
      out += `<path d="${detail}" fill="none" stroke="${stroke}" stroke-width="${n(k.stroke.node)}"${dash}/>`;
  }
  if (nd.highlight && (!outline || (nd.hlStroke !== undefined && nd.unresolved)))
    out += `<path d="${outlinePath(shape, { x: box.x + 4, y: box.y + 4, w: Math.max(0, box.w - 8), h: Math.max(0, box.h - 8) }, k)}" fill="none" stroke="${m.highlight}" stroke-width="1"/>`;
  return out;
}
