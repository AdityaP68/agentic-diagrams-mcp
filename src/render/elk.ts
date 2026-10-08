// ELK layered layout + our own deterministic SVG writer. Pure (no fs, no DiagramError); worker-safe.
import ELKModule from 'elkjs/lib/elk.bundled.js';
import { MONO_FONT_STACK, SYSTEM_FONT_STACK } from './font.ts';
import { cleanLabel } from './labels.ts';
import { GROUP_FONT_SIZE, HIGHLIGHT_WIDTH, isLarge, type Model, type Rankdir } from './model.ts';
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
const GROUP_PAD = 14;
const GROUP_HEAD = 26;
const MARGIN = 16;

/** ELK applies a compound node's minimum size in layout space, i.e. transposed for vertical directions. */
function minSize(w: number, h: number, rankdir: Rankdir): string {
  return rankdir === 'TB' || rankdir === 'BT' ? `(${h},${w})` : `(${w},${h})`;
}

/** The ELK input graph (also saved next to the render as the engine source). */
export function buildElkGraph(m: Model, rankdir: Rankdir): ElkNode {
  const line = m.theme.line;
  // the line style keeps to a 4 px grid: group padding 16, title band 28, gaps in multiples of 8
  const pad = line ? 16 : GROUP_PAD;
  const head = line ? 28 : GROUP_HEAD;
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
      'elk.spacing.nodeNode': line ? '24' : '28',
      'elk.layered.spacing.nodeNodeBetweenLayers': '48',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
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
  const laid = (await new ELK().layout(JSON.parse(source))) as ElkNode;
  return { svg: drawSvg(m, laid), source };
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

function drawSvg(m: Model, root: ElkNode): string {
  const t = m.theme;
  const line = t.line;
  const lineH = Math.round(m.fontSize * 1.3);
  const nodeFont = line ? ` font-family="${MONO_FONT_STACK}"` : '';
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
        const box = line
          ? `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="2" fill="url(#tone-dots)" stroke="${t.clusterStroke}" stroke-width="1"/>`
          : `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="8" fill="${t.clusterFill}" stroke="${t.clusterStroke}"/>`;
        const title = line
          ? `<rect x="${n(x + 6)}" y="${n(y + 4)}" width="${n(gr.label.width + 8)}" height="18" fill="${t.bg}"/><text x="${n(x + 10)}" y="${n(y + 28 - 10)}" font-size="${GROUP_FONT_SIZE}" font-weight="700" fill="${t.text}">${esc(gr.label.lines[0] ?? '')}</text>`
          : `<text x="${n(x + 10)}" y="${n(y + GROUP_HEAD - 9)}" font-size="${GROUP_FONT_SIZE}" fill="${t.mutedText}">${esc(gr.label.lines[0] ?? '')}</text>`;
        groups.push(`<g class="group"><title>${esc(cleanLabel(gr.id))}</title>${box}${title}</g>`);
        walk(c, x, y);
      } else {
        const nd = m.nodes[Number(c.id.slice(1))]!;
        const top = y + (h - nd.label.lines.length * lineH) / 2;
        const text = nd.label.lines
          .map(
            (ln, li) =>
              `<text x="${n(x + w / 2)}" y="${n(top + li * lineH + m.fontSize)}" text-anchor="middle" font-size="${m.fontSize}"${nodeFont} fill="${t.text}">${esc(ln)}</text>`,
          )
          .join('');
        const dash = nd.unresolved ? ' stroke-dasharray="5 3"' : '';
        const rx = line ? Math.min(h / 2, 18) : NODE_PAD_Y;
        const box = nd.highlight
          ? line
            ? `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(rx)}" fill="${nd.fill}" stroke="${m.highlight}" stroke-width="${HIGHLIGHT_WIDTH}"${dash}/>`
            : `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${NODE_PAD_Y}" fill="${nd.fill}" stroke="${m.highlight}" stroke-width="${HIGHLIGHT_WIDTH}"${dash}/>` +
              `<rect x="${n(x + 4)}" y="${n(y + 4)}" width="${n(Math.max(0, w - 8))}" height="${n(Math.max(0, h - 8))}" rx="${Math.max(0, NODE_PAD_Y - 3)}" fill="none" stroke="${m.highlight}" stroke-width="1"/>`
          : `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(rx)}" fill="${nd.fill}" stroke="${nd.stroke}" stroke-width="${line ? 1 : 1.2}"${dash}/>`;
        nodes.push(`<g class="node"><title>${esc(cleanLabel(nd.id))}</title>${box}${text}</g>`);
      }
    }
  };
  walk(root, 0, 0);

  const edgeLineH = Math.round(m.edgeFontSize * 1.3);
  const edges: string[] = [];
  for (const e of root.edges ?? []) {
    const me = m.edges[Number(e.id.slice(1))]!;
    const s = e.sections?.[0];
    if (!s) continue;
    const pts = [s.startPoint, ...(s.bendPoints ?? []), s.endPoint];
    const d = line
      ? roundedPath(pts, 6)
      : pts.map((p, i) => `${i ? 'L' : 'M'}${n(p.x)} ${n(p.y)}`).join(' ');
    const color = me.highlight ? m.highlight : me.unresolved ? t.unresolvedStroke : t.edge;
    const style = me.highlight
      ? ` stroke-width="${HIGHLIGHT_WIDTH}" stroke-dasharray="${me.unresolved ? '5 3' : '2 4'}" stroke-linecap="round"`
      : ` stroke-width="${line ? 1 : 1.2}"${me.unresolved ? ' stroke-dasharray="5 3"' : ''}`;
    const markerId = me.highlight ? 'h' : me.unresolved ? 'u' : 'e';
    let g = `<g class="edge"><path d="${d}" fill="none" stroke="${color}"${style}${m.directed ? ` marker-end="url(#arrow-${markerId})"` : ''}/>`;
    const lab = e.labels?.[0];
    if (lab && me.label) {
      const lx = lab.x ?? 0;
      const ly = lab.y ?? 0;
      g += `<rect x="${n(lx)}" y="${n(ly)}" width="${n(lab.width)}" height="${n(lab.height)}" fill="${t.bg}" opacity="${line ? 1 : 0.9}"/>`;
      me.label.lines.forEach((ln, li) => {
        g += `<text x="${n(lx + lab.width / 2)}" y="${n(ly + (li + 1) * edgeLineH - 3)}" text-anchor="middle" font-size="${m.edgeFontSize}"${nodeFont} fill="${t.mutedText}">${esc(ln)}</text>`;
      });
    }
    edges.push(g + '</g>');
  }

  const w = Math.ceil((root.width ?? 0) + 2 * MARGIN);
  const h = Math.ceil((root.height ?? 0) + 2 * MARGIN);
  const marker = (id: string, color: string) =>
    line
      ? `<marker id="arrow-${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1L9 5L1 9" fill="none" stroke="${color}" stroke-width="1.4"/></marker>`
      : `<marker id="arrow-${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${color}"/></marker>`;
  const defs = m.directed
    ? `${marker('e', t.edge)}${marker('u', t.unresolvedStroke)}${m.edges.some((e) => e.highlight) ? marker('h', m.highlight) : ''}`
    : '';
  const body = `${groups.join('')}${edges.join('')}${nodes.join('')}`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="${esc(SYSTEM_FONT_STACK)}">` +
    (defs ? `<defs>${defs}</defs>` : '') +
    toneDefs(t, body) +
    `<rect width="${w}" height="${h}" fill="${t.bg}"/>` +
    `<g transform="translate(${MARGIN} ${MARGIN})">${body}</g></svg>\n`
  );
}
