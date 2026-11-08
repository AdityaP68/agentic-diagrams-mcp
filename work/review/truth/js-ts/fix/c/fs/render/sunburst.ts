// Sunburst: radial partition, root in the middle. Pure; worker-safe.
import { measureText } from '../../render/font.ts';
import { cleanLabel, layoutLabel } from '../../render/labels.ts';
import { esc, n } from '../../render/svg.ts';
import { THEMES } from '../../render/theme.ts';
import type { FsNode } from '../walk.ts';
import {
  annotation,
  branchFill,
  frame,
  tipText,
  valueOf,
  type FsRenderOpts,
  type FsRenderResult,
  type LabelMeta,
} from './common.ts';

const SIZE = 960;
const C = SIZE / 2;
const CENTER_R = 70;
const RING_MAX = 5;
const OUTER = C - 14;
const FONT = 11;
/** Arcs narrower than this (radians) are not drawn; they remain part of the parent's angle. */
const MIN_ANGLE = 0.004;
const TAU = Math.PI * 2;

const pt = (r: number, a: number) => `${n(C + r * Math.sin(a))} ${n(C - r * Math.cos(a))}`;

function arcPath(r0: number, r1: number, a0: number, a1: number): string {
  if (a1 - a0 >= TAU - 1e-6) {
    // full ring: two half arcs
    const h = Math.PI;
    return `M${pt(r1, 0)}A${r1} ${r1} 0 1 1 ${pt(r1, h)}A${r1} ${r1} 0 1 1 ${pt(r1, 0)}M${pt(r0, 0)}A${r0} ${r0} 0 1 0 ${pt(r0, h)}A${r0} ${r0} 0 1 0 ${pt(r0, 0)}Z`;
  }
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${pt(r1, a0)}A${r1} ${r1} 0 ${large} 1 ${pt(r1, a1)}L${pt(r0, a1)}A${r0} ${r0} 0 ${large} 0 ${pt(r0, a0)}Z`;
}

export function renderSunburst(root: FsNode, o: FsRenderOpts): FsRenderResult {
  const t = THEMES[o.theme];
  const labels: LabelMeta[] = [];
  let drawn = 0;
  let body = '';
  const ring = (OUTER - CENTER_R) / RING_MAX;

  const total = valueOf(root, o.metric);
  if (total <= 0) {
    body = `<text x="20" y="40" font-size="14" fill="${t.mutedText}">${esc(cleanLabel(root.name))}: nothing to draw for this metric</text>`;
    return { svg: frame(SIZE, 80, t, body), width: SIZE, height: 80, drawn: 0, labels };
  }

  const place = (
    node: FsNode,
    a0: number,
    a1: number,
    depth: number,
    path: string,
    branch: number,
  ) => {
    const r0 = CENTER_R + (depth - 1) * ring;
    const r1 = r0 + ring;
    const fill = branchFill(t, branch);
    drawn++;
    body += `<g class="arc"><title>${esc(tipText(path, node, o.metric))}</title><path d="${arcPath(r0, r1, a0, a1)}" fill="${fill}" fill-rule="evenodd" stroke="${t.line ? t.nodeStroke : t.bg}" stroke-width="1"${node.collapsed ? ' stroke-dasharray="3 2"' : ''}/>`;
    const mid = (a0 + a1) / 2;
    const rm = (r0 + r1) / 2;
    const arcLen = (a1 - a0) * rm;
    if (ring >= 16) {
      const avail = arcLen - 8;
      if (avail >= 28) {
        const text = layoutLabel(node.name, { fontSize: FONT, maxWidth: avail, maxLines: 1 })
          .lines[0]!;
        if (text !== '' && text !== '…') {
          labels.push({ text, width: measureText(text, FONT), avail });
          // tangential text: rotate(a) follows the arc clockwise from 12 o'clock; flip on the lower half to stay upright
          const deg = ((((mid * 180) / Math.PI) % 360) + 360) % 360;
          const rot = deg > 90 && deg < 270 ? deg + 180 : deg;
          const [px, py] = pt(rm, mid).split(' ');
          body += `<text transform="translate(${px} ${py}) rotate(${n(rot)})" text-anchor="middle" font-size="${FONT}" fill="${t.text}" dy="4">${esc(text)}</text>`;
        }
      }
    }
    body += '</g>';
    if (node.kind !== 'dir' || !node.children || node.collapsed || depth >= RING_MAX) return;
    const kids = node.children
      .map((c) => ({ c, v: valueOf(c, o.metric) }))
      .filter((k) => k.v > 0)
      .sort((a, b) => b.v - a.v || (a.c.name < b.c.name ? -1 : a.c.name > b.c.name ? 1 : 0));
    const sum = kids.reduce((s, k) => s + k.v, 0);
    let a = a0;
    kids.forEach((k, idx) => {
      const span = ((a1 - a0) * k.v) / sum;
      if (span >= MIN_ANGLE)
        place(
          k.c,
          a,
          a + span,
          depth + 1,
          path === '' ? k.c.name : `${path}/${k.c.name}`,
          depth === 0 ? idx : branch,
        );
      a += span;
    });
  };

  const kids = (root.children ?? [])
    .map((c) => ({ c, v: valueOf(c, o.metric) }))
    .filter((k) => k.v > 0)
    .sort((a, b) => b.v - a.v || (a.c.name < b.c.name ? -1 : a.c.name > b.c.name ? 1 : 0));
  const sum = kids.reduce((s, k) => s + k.v, 0);
  let a = 0;
  kids.forEach((k, idx) => {
    const span = (TAU * k.v) / sum;
    if (span >= MIN_ANGLE) place(k.c, a, a + span, 1, k.c.name, idx);
    a += span;
  });

  // center disc: root name and total
  const title = layoutLabel(root.name, { fontSize: 13, maxWidth: CENTER_R * 1.6, maxLines: 2 });
  const sub = layoutLabel(annotation(root, o.metric), {
    fontSize: FONT,
    maxWidth: CENTER_R * 1.7,
    maxLines: 2,
  });
  body += `<g class="center"><circle cx="${C}" cy="${C}" r="${CENTER_R - 4}" fill="${t.clusterFill}" stroke="${t.clusterStroke}"/>`;
  title.lines.forEach((l, i) => {
    labels.push({ text: l, width: measureText(l, 13), avail: CENTER_R * 1.6 });
    body += `<text x="${C}" y="${n(C - 10 + i * 16 - (title.lines.length - 1) * 8)}" text-anchor="middle" font-size="13" fill="${t.text}">${esc(l)}</text>`;
  });
  sub.lines.forEach((l, i) => {
    labels.push({ text: l, width: measureText(l, FONT), avail: CENTER_R * 1.7 });
    body += `<text x="${C}" y="${n(C + 14 + i * 14 + (title.lines.length - 1) * 8)}" text-anchor="middle" font-size="${FONT}" fill="${t.mutedText}">${esc(l)}</text>`;
  });
  body += '</g>';
  return { svg: frame(SIZE, SIZE, t, body), width: SIZE, height: SIZE, drawn, labels };
}
