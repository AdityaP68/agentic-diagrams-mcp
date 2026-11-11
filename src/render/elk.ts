// ELK layered layout + our own deterministic SVG writer. Pure (no fs, no DiagramError); worker-safe.
import ELKModule from 'elkjs/lib/elk.bundled.js';
import { MONO_FONT_STACK, SYSTEM_FONT_STACK } from './font.ts';
import { cleanLabel } from './labels.ts';
import { GROUP_FONT_SIZE, isLarge, type Model, type Rankdir } from './model.ts';
import { components, mayPack, shelfPack, tooElongated } from './pack.ts';
import {
  dashElk,
  BADGE_FONT,
  BADGE_HEIGHT,
  BADGE_PAD_X,
  STEP_FONT,
  STEP_RADIUS,
  edgeLook,
  type MarkerId,
} from './draw/tokens.ts';
import { esc, n } from './svg.ts';
import { FONT_SIZE, NODE_PAD_Y, toneDefs } from './theme.ts';

interface ElkEngine {
  layout(graph: unknown): Promise<unknown>;
}
// CJS module: under native ESM the default import is module.exports (the class); some loaders add .default.
const ELK = ((ELKModule as unknown as { default?: unknown }).default ??
  ELKModule) as unknown as new () => ElkEngine;

interface ElkNode {
  id: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  children?: ElkNode[];
  edges?: ElkEdge[];
  labels?: { text: string; width: number; height: number; x?: number; y?: number }[];
  layoutOptions?: Record<string, string>;
}
interface ElkEdge {
  id: string;
  sources: string[];
  targets: string[];
  labels?: { text: string; width: number; height: number; x?: number; y?: number }[];
  sections?: {
    startPoint: { x: number; y: number };
    endPoint: { x: number; y: number };
    bendPoints?: { x: number; y: number }[];
  }[];
}

const DIRECTION: Record<Rankdir, string> = { TB: 'DOWN', LR: 'RIGHT', BT: 'UP', RL: 'LEFT' };
const LINE_H = Math.round(FONT_SIZE * 1.3);
const MARGIN = 16;

/** ELK applies a compound node's minimum size in layout space, i.e. transposed for vertical directions. */
function minSize(w: number, h: number, rankdir: Rankdir): string {
  return rankdir === 'TB' || rankdir === 'BT' ? `(${h},${w})` : `(${w},${h})`;
}

/** The ELK input graph (also saved next to the render as the engine source). */
export function buildElkGraph(m: Model, rankdir: Rankdir): ElkNode {
  const k = m.theme.tokens;
  const pad = k.layout.groupPad;
  const head = k.layout.groupHead;
  const kids = new Map<string | undefined, ElkNode[]>();
  const push = (parent: string | undefined, node: ElkNode) => {
    const list = kids.get(parent);
    if (list) list.push(node);
    else kids.set(parent, [node]);
  };
  m.nodes.forEach((nd, i) => push(nd.group, { id: `n${i}`, width: nd.width, height: nd.height }));
  const groupNodes = new Map<string, ElkNode>();
  m.groups.forEach((gr, i) => {
    const node: ElkNode = {
      id: `g${i}`,
      layoutOptions: {
        'elk.padding': `[top=${head},left=${pad},bottom=${pad},right=${pad}]`,
        // ELK does not size compound nodes to their label: reserve the label width explicitly
        'elk.nodeSize.constraints': 'MINIMUM_SIZE',
        'elk.nodeSize.minimum': minSize(Math.ceil(gr.label.width) + 2 * pad, head + pad, rankdir),
      },
      labels: [{ text: gr.label.lines[0] ?? '', width: gr.label.width, height: LINE_H }],
    };
    groupNodes.set(gr.id, node);
    push(gr.parent, node);
  });
  for (const [groupId, node] of groupNodes) {
    const c = kids.get(groupId);
    if (c) node.children = c;
  }
  return {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': DIRECTION[rankdir],
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.json.edgeCoords': 'ROOT',
      'elk.randomSeed': '1',
      'elk.spacing.nodeNode': String(k.layout.nodeGap),
      'elk.layered.spacing.nodeNodeBetweenLayers': '48',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      // flat graphs: an edge back to an earlier node (a feedback arrow) is the one that is reversed, so layers keep
      // input order. Not with groups: INCLUDE_CHILDREN numbers each nesting level from 0, so model order compares
      // across levels and turns forward edges into feedback edges (an acyclic grouped graph drew right to left).
      ...(m.groups.length === 0 ? { 'elk.layered.cycleBreaking.strategy': 'MODEL_ORDER' } : {}),
      'elk.edgeRouting': isLarge(m) ? 'POLYLINE' : 'ORTHOGONAL',
      'elk.layered.thoroughness': isLarge(m) ? '1' : '7',
    },
    children: kids.get(undefined) ?? [],
    edges: m.edges.map((e) => ({
      id: `e${e.index}`,
      sources: [`n${e.source}`],
      targets: [`n${e.target}`],
      ...(e.label
        ? {
            labels: [
              {
                text: e.label.lines.join(' '),
                width: Math.ceil(e.label.width) + 6,
                height: e.label.height + 2,
              },
            ],
          }
        : {}),
    })),
  };
}

export async function layoutElk(
  m: Model,
  rankdir: Rankdir,
): Promise<{ svg: string; source: string }> {
  const input = buildElkGraph(m, rankdir);
  const source = JSON.stringify(input, null, 2) + '\n';
  const elk = new ELK();
  const laid = (await elk.layout(JSON.parse(source))) as ElkNode;
  if (!mayPack(m, 'elk') || !tooElongated(laid.width ?? 0, laid.height ?? 0))
    return { svg: drawSvg(m, laid), source };
  const parts = components(m);
  if (parts.length < 2) return { svg: drawSvg(m, laid), source };
  return packElk(m, input, parts, elk);
}

/**
 * Lays out every component alone (same options) and packs the results into rows. Ids stay those of the full graph,
 * so the SVG writer draws the combined root as usual. The source is the list of component graphs.
 */
async function packElk(
  m: Model,
  input: ElkNode,
  parts: string[][],
  elk: ElkEngine,
): Promise<{ svg: string; source: string }> {
  const partOf = new Map<string, number>();
  parts.forEach((units, pi) => units.forEach((u) => partOf.set(u, pi)));
  // the unit (top-level child) of every node, to send each edge to its component
  const unitOfNode = new Map<string, string>();
  const mark = (node: ElkNode, unit: string) => {
    for (const c of node.children ?? []) {
      unitOfNode.set(c.id, unit);
      mark(c, unit);
    }
  };
  const kids: ElkNode[][] = parts.map(() => []);
  const edges: ElkEdge[][] = parts.map(() => []);
  for (const c of input.children ?? []) {
    unitOfNode.set(c.id, c.id);
    mark(c, c.id);
    // a top-level group without nodes belongs to no component: draw it with the first one
    kids[partOf.get(c.id) ?? 0]!.push(c);
  }
  for (const e of input.edges ?? []) edges[partOf.get(unitOfNode.get(e.sources[0]!)!)!]!.push(e);
  const inputs: ElkNode[] = parts.map((_, pi) => ({
    id: 'root',
    layoutOptions: input.layoutOptions,
    children: kids[pi]!,
    edges: edges[pi]!,
  }));
  const source = JSON.stringify({ id: 'packed', components: inputs }, null, 2) + '\n';
  const laidParts: ElkNode[] = [];
  for (const one of JSON.parse(source).components as ElkNode[])
    laidParts.push((await elk.layout(one)) as ElkNode);
  const packed = shelfPack(
    laidParts.map((lp, pi) => ({
      width: lp.width ?? 0,
      height: lp.height ?? 0,
      single: parts[pi]!.length === 1 && parts[pi]![0]!.startsWith('n'),
      order: pi,
    })),
  );
  const root: ElkNode = {
    id: 'root',
    width: packed.width,
    height: packed.height,
    children: [],
    edges: [],
  };
  laidParts.forEach((lp, pi) => {
    const { x: dx, y: dy } = packed.offsets[pi]!;
    const at = <P extends { x?: number; y?: number }>(p: P): P => ({
      ...p,
      x: (p.x ?? 0) + dx,
      y: (p.y ?? 0) + dy,
    });
    for (const c of lp.children ?? []) root.children!.push(at(c));
    for (const e of lp.edges ?? [])
      root.edges!.push({
        ...e,
        ...(e.labels ? { labels: e.labels.map(at) } : {}),
        ...(e.sections
          ? {
              sections: e.sections.map((sec) => ({
                startPoint: at(sec.startPoint),
                endPoint: at(sec.endPoint),
                ...(sec.bendPoints ? { bendPoints: sec.bendPoints.map(at) } : {}),
              })),
            }
          : {}),
      });
  });
  // drawSvg writes edges in model order, as in the single layout
  root.edges!.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  return { svg: drawSvg(m, root), source };
}

/** A polyline with rounded corners: every bend becomes a small quadratic curve (the line style's circuit look). */
function roundedPath(pts: { x: number; y: number }[], radius: number): string {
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

function drawSvg(m: Model, root: ElkNode): string {
  const t = m.theme;
  const k = t.tokens;
  const outline = k.shape.node === 'pill';
  const dotted = k.shape.group === 'dotted';
  const head = k.layout.groupHead;
  const lineH = Math.round(m.fontSize * 1.3);
  const nodeFont = k.type.node.family === 'mono' ? ` font-family="${MONO_FONT_STACK}"` : '';
  const abs = new Map<string, { x: number; y: number; w: number; h: number }>();
  const groups: string[] = [];
  const nodes: string[] = [];

  const walk = (node: ElkNode, ox: number, oy: number) => {
    for (const c of node.children ?? []) {
      const x = ox + (c.x ?? 0);
      const y = oy + (c.y ?? 0);
      const w = c.width ?? 0;
      const h = c.height ?? 0;
      abs.set(c.id, { x, y, w, h });
      if (c.id.startsWith('g')) {
        const gr = m.groups[Number(c.id.slice(1))]!;
        const box = dotted
          ? `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${k.radius.zone}" fill="${t.clusterFill}" stroke="${t.clusterStroke}" stroke-width="${k.stroke.zone}"/>`
          : `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${k.radius.zone}" fill="${t.clusterFill}" stroke="${t.clusterStroke}"/>`;
        const title = dotted
          ? `<rect x="${n(x + 6)}" y="${n(y + 4)}" width="${n(gr.label.width + 8)}" height="18" fill="${t.bg}"/><text x="${n(x + 10)}" y="${n(y + head - 10)}" font-size="${GROUP_FONT_SIZE}" font-weight="700" fill="${t.text}">${esc(gr.label.lines[0] ?? '')}</text>`
          : `<text x="${n(x + 10)}" y="${n(y + head - 9)}" font-size="${GROUP_FONT_SIZE}" fill="${t.mutedText}">${esc(gr.label.lines[0] ?? '')}</text>`;
        groups.push(`<g class="group"><title>${esc(cleanLabel(gr.id))}</title>${box}${title}</g>`);
        walk(c, x, y);
      } else {
        const nd = m.nodes[Number(c.id.slice(1))]!;
        // draw mode: subtitle and description lines under the name (smaller, muted), the block centred as a whole
        const extras: { ln: string; size: number }[] = [
          ...(nd.subtitle?.lines ?? []),
          ...(nd.description?.lines ?? []),
        ].map((ln) => ({ ln, size: m.fontSize - 2 }));
        const rows = [...nd.label.lines.map((ln) => ({ ln, size: m.fontSize })), ...extras];
        const top = y + (h - rows.length * lineH) / 2;
        const text = rows
          .map(
            (r, li) =>
              `<text x="${n(x + w / 2)}" y="${n(top + li * lineH + r.size)}" text-anchor="middle" font-size="${r.size}"${nodeFont} fill="${li < nd.label.lines.length ? (nd.textFill ?? t.text) : t.mutedText}">${esc(r.ln)}</text>`,
          )
          .join('');
        const dash = nd.unresolved ? ` stroke-dasharray="${k.stroke.unresolvedDash}"` : '';
        const rx = outline ? Math.min(h / 2, k.radius.node) : k.radius.node;
        const hl = nd.hlStroke ?? m.highlight;
        // an unresolved node that is highlighted keeps its own outline; the amber one is the second outline
        const second = `<rect x="${n(x + 4)}" y="${n(y + 4)}" width="${n(Math.max(0, w - 8))}" height="${n(Math.max(0, h - 8))}" rx="${Math.max(0, NODE_PAD_Y - 3)}" fill="none" stroke="${m.highlight}" stroke-width="1"/>`;
        const boxPlain = nd.highlight
          ? outline
            ? `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(rx)}" fill="${nd.fill}" stroke="${hl}" stroke-width="${k.stroke.highlight}"${dash}/>` +
              (nd.hlStroke !== undefined && nd.unresolved ? second : '')
            : `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${k.radius.node}" fill="${nd.fill}" stroke="${hl}" stroke-width="${k.stroke.highlight}"${dash}/>` +
              second
          : `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(rx)}" fill="${nd.fill}" stroke="${nd.stroke}" stroke-width="${k.stroke.node}"${dash}/>`;
        let badge = '';
        const hasBadge = nd.badge !== undefined && nd.badge.lines.length > 0;
        // with a badge the main rect lists stroke-width first, so no `width` follows its size (a reader that
        // takes the last `width=` of the tag would otherwise see the stroke's)
        const box = hasBadge
          ? boxPlain.replace(/^(<rect\b)([^>]*?)( stroke-width="[^"]*")([^>]*>)/, '$1$3$2$4')
          : boxPlain;
        if (nd.badge && nd.badge.lines.length) {
          const bw = Math.ceil(nd.badge.width) + 2 * BADGE_PAD_X;
          const bx = x + w + 6 - bw;
          const by = y - 8;
          badge =
            `<g class="draw_badge"><rect x="${n(bx)}" y="${n(by)}" width="${n(bw)}" height="${BADGE_HEIGHT}" rx="${BADGE_HEIGHT / 2}" fill="${t.bg}" stroke="${t.nodeStroke}" stroke-width="1"/>` +
            `<text x="${n(bx + bw / 2)}" y="${n(by + BADGE_HEIGHT / 2 + BADGE_FONT * 0.35)}" text-anchor="middle" font-size="${BADGE_FONT}"${nodeFont} fill="${t.text}">${esc(nd.badge.lines[0]!)}</text></g>`;
        }
        nodes.push(
          `<g class="node"><title>${esc(cleanLabel(nd.id))}</title>${box}${text}${badge}</g>`,
        );
      }
    }
  };
  walk(root, 0, 0);

  const edgeLineH = Math.round(m.edgeFontSize * 1.3);
  const edges: string[] = [];
  const used = new Set<MarkerId>();
  for (const e of root.edges ?? []) {
    const me = m.edges[Number(e.id.slice(1))]!;
    const s = e.sections?.[0];
    if (!s) continue;
    const pts = [s.startPoint, ...(s.bendPoints ?? []), s.endPoint];
    const d =
      k.shape.edgeCorner === 'round'
        ? roundedPath(pts, k.radius.edgeCorner)
        : pts.map((p, i) => `${i ? 'L' : 'M'}${n(p.x)} ${n(p.y)}`).join(' ');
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
      if (look.classes.length) cls = `edge ${look.classes.join(' ')}`;
    } else {
      color = me.highlight ? m.highlight : me.unresolved ? t.unresolvedStroke : t.edge;
      style = me.highlight
        ? ` stroke-width="${k.stroke.highlight}" stroke-dasharray="${me.unresolved ? k.stroke.unresolvedDash : '2 4'}" stroke-linecap="round"`
        : ` stroke-width="${k.stroke.edge}"${me.unresolved ? ` stroke-dasharray="${k.stroke.unresolvedDash}"` : ''}`;
      markerId = me.highlight ? 'h' : me.unresolved ? 'u' : 'e';
    }
    used.add(markerId);
    let g = `<g class="${cls}"><path d="${d}" fill="none" stroke="${color}"${style}${m.directed ? ` marker-end="url(#arrow-${markerId})"` : ''}/>`;
    const lab = e.labels?.[0];
    if (lab && me.label) {
      const lx = lab.x ?? 0;
      const ly = lab.y ?? 0;
      g += `<rect x="${n(lx)}" y="${n(ly)}" width="${n(lab.width)}" height="${n(lab.height)}" fill="${t.bg}" opacity="${k.halo.opacity}"/>`;
      me.label.lines.forEach((ln, li) => {
        g += `<text x="${n(lx + lab.width / 2)}" y="${n(ly + (li + 1) * edgeLineH - 3)}" text-anchor="middle" font-size="${m.edgeFontSize}"${nodeFont} fill="${t.mutedText}">${esc(ln)}</text>`;
      });
    }
    if (me.step !== undefined) {
      const at =
        lab && me.label
          ? { x: (lab.x ?? 0) - STEP_RADIUS - 2, y: (lab.y ?? 0) + lab.height / 2 }
          : midpoint(pts);
      g +=
        `<g class="draw_step"><circle cx="${n(at.x)}" cy="${n(at.y)}" r="${STEP_RADIUS}" fill="${m.highlight}"/>` +
        `<text x="${n(at.x)}" y="${n(at.y + STEP_FONT * 0.35)}" text-anchor="middle" font-size="${STEP_FONT}"${nodeFont} fill="${t.bg}">${me.step}</text></g>`;
    }
    edges.push(g + '</g>');
  }

  // the shared group-label prefix sits in a band above the drawing
  const cap = m.caption;
  const capH = cap ? LINE_H + 8 : 0;
  const w = Math.ceil(Math.max((root.width ?? 0) + 2 * MARGIN, cap ? cap.width + 2 * MARGIN : 0));
  const h = Math.ceil((root.height ?? 0) + 2 * MARGIN + capH);
  const marker = (id: string, color: string) =>
    outline
      ? `<marker id="arrow-${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1L9 5L1 9" fill="none" stroke="${color}" stroke-width="1.4"/></marker>`
      : `<marker id="arrow-${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${color}"/></marker>`;
  const defs = m.directed
    ? m.draw
      ? `${marker('e', t.edge)}${marker('u', t.unresolvedStroke)}${used.has('h') ? marker('h', m.highlight) : ''}${used.has('m') ? marker('m', t.clusterStroke) : ''}`
      : `${marker('e', t.edge)}${marker('u', t.unresolvedStroke)}${m.edges.some((e) => e.highlight) ? marker('h', m.highlight) : ''}`
    : '';
  const body = `${groups.join('')}${edges.join('')}${nodes.join('')}`;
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
