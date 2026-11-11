// Deterministic IR -> Graphviz DOT. Ids are never emitted as DOT identifiers (n0, n1, ... instead), and every
// string goes through quote(), so labels cannot inject DOT syntax. Pure; worker-safe.
import { GV_DASH_CLASS } from './draw/gv-dash.ts';
import { STEP_FONT, edgeLook } from './draw/tokens.ts';
import { FONT_FAMILY, MONO_FONT_FAMILY } from './font.ts';
import { cleanLabel } from './labels.ts';
import { GROUP_FONT_SIZE, isLarge, type Model, type Rankdir } from './model.ts';
import { looksOf } from './styles/looks.ts';

export function quote(s: string): string {
  // & first: Graphviz decodes HTML entities in labels, which ELK would show literally
  return `"${s.replace(/&/g, '&amp;').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n')}"`;
}

/** Tooltip text: sanitized id; backslashes (Graphviz escape sequences like \N) are replaced by a look-alike. */
function tip(id: string): string {
  return quote(cleanLabel(id).replace(/\\/g, '\u2216').slice(0, 200));
}

const px = (v: number) => (v / 72).toFixed(4);

function labelOf(lines: string[]): string {
  // DOT line breaks are the two characters \n; lines contain no control characters (cleanLabel)
  return quote(lines.join('\n'));
}

/**
 * packColumns: lay out each component alone and pack them in an array of that many columns (for drawings that come
 * out too elongated). Graphviz drops clusters when packing with newrank, so packed drawings rank without it.
 */
export function toDot(m: Model, rankdir: Rankdir, packColumns = 0): string {
  const t = m.theme;
  const k = t.tokens;
  // outline nodes draw in Graphviz as unfilled rounded boxes in ink; an open arrow is the `vee` head (no pills or dots)
  const looks = looksOf(k);
  const outline = looks.outlineNodes;
  const nodeFont = k.type.node.family === 'mono' ? MONO_FONT_FAMILY : FONT_FAMILY;
  const out: string[] = [];
  const kw = m.directed ? 'digraph' : 'graph';
  const op = m.directed ? '->' : '--';
  out.push(`${kw} G {`);
  out.push(
    `  graph [rankdir=${rankdir}, bgcolor=${quote(t.bg)}, pad=0.3, nodesep=0.4, ranksep=0.6, ${packColumns > 0 ? `pack=true, packmode="array_${packColumns}"` : 'newrank=true'}${isLarge(m) ? ', mclimit=0.2, nslimit=4, nslimit1=4, splines=line' : ''}, fontname=${quote(FONT_FAMILY)}, fontsize=${GROUP_FONT_SIZE}, fontcolor=${quote(t.mutedText)}${m.caption ? `, label=${labelOf(m.caption.lines)}, labelloc=t, labeljust=l` : ''}];`,
  );
  out.push(
    `  node [shape=box, style=${outline ? '"rounded"' : '"rounded,filled"'}, fixedsize=true, fontname=${quote(nodeFont)}, fontsize=${m.fontSize}, fontcolor=${quote(t.text)}, color=${quote(t.nodeStroke)}, penwidth=${k.stroke.node}];`,
  );
  out.push(
    `  edge [color=${quote(t.edge)}, arrowsize=0.8${looks.openArrow ? `, arrowhead=vee, penwidth=${k.stroke.edge}` : ''}, fontname=${quote(nodeFont)}, fontsize=${m.edgeFontSize}, fontcolor=${quote(t.mutedText)}];`,
  );

  const childGroups = new Map<string | undefined, number[]>();
  const groupNodes = new Map<string | undefined, number[]>();
  const add = (map: Map<string | undefined, number[]>, k: string | undefined, i: number) => {
    const list = map.get(k);
    if (list) list.push(i);
    else map.set(k, [i]);
  };
  m.groups.forEach((gr, i) => add(childGroups, gr.parent, i));
  m.nodes.forEach((n, i) => add(groupNodes, n.group, i));

  const nodeStmt = (i: number, indent: string) => {
    const n = m.nodes[i]!;
    const attrs = [
      `label=${labelOf([...n.label.lines, ...(n.subtitle?.lines ?? []), ...(n.description?.lines ?? [])])}`,
      `width=${px(n.width)}`,
      `height=${px(n.height)}`,
      `fillcolor=${quote(n.fill)}`,
      `color=${quote(n.highlight ? (n.hlStroke ?? m.highlight) : n.stroke)}`,
      `tooltip=${tip(n.id)}`,
    ];
    if (n.textFill) attrs.push(`fontcolor=${quote(n.textFill)}`);
    // the badge is an external label next to the box
    if (n.badge && n.badge.lines.length)
      attrs.push(`xlabel=${quote(n.badge.lines[0]!)}`, `forcelabels=true`);
    if (n.unresolved)
      attrs.push(outline ? 'style="rounded,dashed"' : 'style="rounded,filled,dashed"');
    if (n.highlight)
      attrs.push(`penwidth=${t.tokens.stroke.highlight}`, ...(outline ? [] : ['peripheries=2']));
    return `${indent}n${i} [${attrs.join(', ')}];`;
  };

  const emitGroup = (gi: number, indent: string) => {
    const gr = m.groups[gi]!;
    out.push(`${indent}subgraph ${quote(`cluster_${gi}`)} {`);
    out.push(
      `${indent}  label=${labelOf(gr.label.lines)}; labeljust=l; style=${looks.bandGroups ? '"solid"' : '"rounded,filled"'}; fillcolor=${quote(t.clusterFill)}; color=${quote(t.clusterStroke)}; margin=14;`,
    );
    for (const c of childGroups.get(gr.id) ?? []) emitGroup(c, `${indent}  `);
    for (const ni of groupNodes.get(gr.id) ?? []) out.push(nodeStmt(ni, `${indent}  `));
    out.push(`${indent}}`);
  };

  for (const gi of childGroups.get(undefined) ?? []) emitGroup(gi, '  ');
  for (const ni of groupNodes.get(undefined) ?? []) out.push(nodeStmt(ni, '  '));

  for (const e of m.edges) {
    const attrs: string[] = [];
    if (e.label) attrs.push(`label=${labelOf(e.label.lines)}`);
    if (m.draw) {
      const look = edgeLook(m, e);
      // Graphviz has one dash: dashed edges are marked here and rewritten to the draw pattern afterwards
      const resolvedDashed = !e.unresolved && look.dash === 'dashed';
      const classes = [...look.classes, ...(resolvedDashed ? [GV_DASH_CLASS] : [])];
      if (classes.length) attrs.push(`class=${quote(classes.join(' '))}`);
      if (look.color !== t.edge) attrs.push(`color=${quote(look.color)}`);
      if (look.dash === 'dashed' || look.dash === 'unresolved') attrs.push('style=dashed');
      else if (look.dash === 'dotted') attrs.push('style=dotted');
      if (look.heavy) attrs.push(`penwidth=${look.width}`);
      if (e.step !== undefined)
        attrs.push(
          `taillabel=${quote(String(e.step))}`,
          `labelfontcolor=${quote(m.highlight)}`,
          `labelfontsize=${STEP_FONT + 1}`,
        );
    } else if (e.highlight)
      attrs.push(
        `style=${e.unresolved ? 'dashed' : 'dotted'}`,
        `color=${quote(m.highlight)}`,
        `penwidth=${t.tokens.stroke.highlight}`,
      );
    else if (e.unresolved) attrs.push(`style=dashed`, `color=${quote(t.unresolvedStroke)}`);
    if (!m.directed) attrs.push('dir=none');
    out.push(`  n${e.source} ${op} n${e.target}${attrs.length ? ` [${attrs.join(', ')}]` : ''};`);
  }
  out.push('}');
  return out.join('\n') + '\n';
}
