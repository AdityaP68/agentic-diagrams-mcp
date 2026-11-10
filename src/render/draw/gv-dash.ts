// Graphviz has one dash pattern (5,2) and no way to set another. Edges that are dashed in the draw block are marked
// with a class token in the DOT, and the SVG is rewritten here: the token is removed and the dashes become the draw
// pattern (`10,5`). Unresolved edges keep Graphviz's own pattern. Pure; worker-safe.
import type { Model } from '../model.ts';
import { DASH_GV, GV_NATIVE_DASH } from './tokens.ts';

export const GV_DASH_CLASS = 'gvdash';

const EDGE_GROUP = new RegExp(
  `<g id="[^"]*" class="([^"]*\\b${GV_DASH_CLASS}\\b[^"]*)">[\\s\\S]*?</g>`,
  'g',
);

export function fixGraphvizDash(svg: string, m: Pick<Model, 'draw'>): string {
  if (!m.draw || !svg.includes(GV_DASH_CLASS)) return svg;
  return svg.replace(EDGE_GROUP, (all, cls: string) => {
    const tokens = cls.split(/\s+/).filter((t) => t !== GV_DASH_CLASS);
    return all
      .replace(`class="${cls}"`, `class="${tokens.join(' ')}"`)
      .split(`stroke-dasharray="${GV_NATIVE_DASH}"`)
      .join(`stroke-dasharray="${DASH_GV.dashed}"`);
  });
}
