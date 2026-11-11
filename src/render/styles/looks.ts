// What the explicit look tokens of a style mean to a painter, as booleans and numbers. Painters never compare a token
// with a string themselves (the fork scan in test/styles/no-style-fork.test.ts): they ask here. Pure and worker-safe.
// Contract: docs/knowledge/spec/shapes-and-ends.md ("Style tokens").
import type { Tokens } from './spec.ts';

export interface Looks {
  /** `node.fill` is `outline`: nodes are not filled (Graphviz style `rounded`, no second highlight outline). */
  outlineNodes: boolean;
  /** `arrow` is `open`: arrowheads are open chevrons (Graphviz `arrowhead=vee`). */
  openArrow: boolean;
  /** `group.title` is `band`: a page-coloured band with bold ink text and a `stroke.zone` box stroke. */
  bandGroups: boolean;
  /** `tile.stroke` is `outline`: tiles and arcs of the folder pictures are separated by the node outline colour. */
  outlineTiles: boolean;
}

export function looksOf(k: Pick<Tokens, 'node' | 'arrow' | 'group' | 'tile'>): Looks {
  const fill = k.node.fill;
  const arrow = k.arrow;
  const title = k.group.title;
  const stroke = k.tile.stroke;
  return {
    outlineNodes: fill === 'outline',
    openArrow: arrow === 'open',
    bandGroups: title === 'band',
    outlineTiles: stroke === 'outline',
  };
}

/** The default node shape (spec "Effective shape"): `shape.node` `rect` is `rounded`, `pill` is `pill`. */
export function defaultNodeShape(k: Pick<Tokens, 'shape'>): 'rounded' | 'pill' {
  return k.shape.node === 'pill' ? 'pill' : 'rounded';
}
