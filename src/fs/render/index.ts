// Filesystem render dispatcher. Pure; worker-safe.
import type { FsNode } from '../walk.ts';
import type { FsKind, FsRenderOpts, FsRenderResult } from './common.ts';
import { renderSunburst } from './sunburst.ts';
import { renderTree } from './tree.ts';
import { renderTreemap } from './treemap.ts';

export type { FsKind, FsRenderOpts, FsRenderResult } from './common.ts';

export function renderFs(root: FsNode, kind: FsKind, o: FsRenderOpts): FsRenderResult {
  switch (kind) {
    case 'tree':
      return renderTree(root, o);
    case 'treemap':
      return renderTreemap(root, o);
    case 'sunburst':
      return renderSunburst(root, o);
  }
}
