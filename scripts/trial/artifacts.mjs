// What a run left behind, read as a diagram: nodes and edges out of our Graph IR (JSON), Mermaid (flowchart, state,
// sequence, class, ER), DOT and Graphviz SVG. Used to score a diagram by its content (edges and nodes found against the
// truth) instead of by what the agent says about it. Everything here is bounded: the files are model output.
//
// A parsed edge has candidate names for both ends (id and label), because a diagram written by hand names things
// differently from one made by an analyzer; scoring matches names by path suffix, case-insensitively, and each parsed
// edge can account for at most one truth edge.

const MAX_EDGES = 100_000;
const MAX_LINE = 2_000;
const MAX_DOC = 3_000_000;
const MAX_NAME = 200;

/** Control characters are dropped, quotes and markup trimmed, length cut. */
function clean(s) {
  let out = '';
  for (const ch of String(s ?? '')) {
    const c = ch.codePointAt(0);
    if (c < 0x20 || c === 0x7f || (c >= 0x200b && c <= 0x200f) || (c >= 0x2028 && c <= 0x202e))
      continue;
    out += ch;
  }
  return out
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME);
}

const names = (...xs) => [...new Set(xs.map(clean).filter(Boolean))];

class Collector {
  constructor() {
    this.edges = [];
    this.nodes = new Set();
    this.truncated = false;
  }
  node(...ns) {
    for (const n of names(...ns)) if (this.nodes.size < MAX_EDGES) this.nodes.add(n);
  }
  edge(s, t, undirected = false) {
    if (this.edges.length >= MAX_EDGES) {
      this.truncated = true;
      return;
    }
    if (!s.length || !t.length) return;
    this.edges.push({ s, t, ...(undirected ? { undirected: true } : {}) });
    this.node(...s, ...t);
  }
}

// ---- Graph IR ---------------------------------------------------------------------------------------------------

function fromIr(text, out) {
  let v;
  try {
    v = JSON.parse(text);
  } catch {
    return;
  }
  if (v && typeof v === 'object' && Array.isArray(v.messages)) return fromSequenceSpec(v, out);
  // a saved data-structure drawing of a tree: nodes with the indexes of their children
  if (
    v?.model &&
    Array.isArray(v.model.nodes) &&
    v.model.nodes.some((n) => n && ('left' in n || 'right' in n))
  )
    return fromTree(v.model.nodes, out);
  // a saved custom-kind spec: { diagram, spec }
  if (v && typeof v === 'object' && v.spec && Array.isArray(v.spec.messages))
    return fromSequenceSpec(v.spec, out);
  if (!v || typeof v !== 'object' || !Array.isArray(v.nodes) || !Array.isArray(v.edges)) return;
  const labels = new Map();
  for (const n of v.nodes) {
    if (!n || typeof n !== 'object' || typeof n.id !== 'string') continue;
    labels.set(n.id, names(n.id, typeof n.label === 'string' ? n.label : ''));
    out.node(n.id, n.label);
  }
  for (const e of v.edges) {
    if (!e || typeof e !== 'object' || typeof e.source !== 'string' || typeof e.target !== 'string')
      continue;
    out.edge(labels.get(e.source) ?? names(e.source), labels.get(e.target) ?? names(e.target));
  }
}

/** A binary tree as drawn by render_data_structure: parent to child edges, named by key. */
function fromTree(nodes, out) {
  for (const n of nodes) {
    if (!n || typeof n !== 'object' || n.key === undefined || n.key === null) continue;
    out.node(String(n.key));
    for (const side of ['left', 'right']) {
      const child = Number.isInteger(n[side]) ? nodes[n[side]] : undefined;
      if (child && child.key !== undefined && child.key !== null)
        out.edge(names(String(n.key)), names(String(child.key)));
    }
  }
}

/** Our `sequence` spec: participants (id, label) and messages (from, to). */
function fromSequenceSpec(v, out) {
  const label = new Map();
  for (const p of Array.isArray(v.participants) ? v.participants : [])
    if (p && typeof p.id === 'string') {
      label.set(p.id, names(typeof p.label === 'string' ? p.label : '', p.id));
      out.node(p.label, p.id);
    }
  for (const m of v.messages) {
    if (!m || typeof m.from !== 'string' || typeof m.to !== 'string') continue;
    out.edge(label.get(m.from) ?? names(m.from), label.get(m.to) ?? names(m.to));
  }
}

// ---- Mermaid ----------------------------------------------------------------------------------------------------

/** The text of the mermaid fences of a markdown file, or the whole text of a Mermaid file. */
export function mermaidBlocks(text, path) {
  if (/\.(mmd|mermaid)$/i.test(path)) return [text];
  const blocks = [...text.matchAll(/```mermaid[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1]);
  if (blocks.length) return blocks;
  return /^\s*(flowchart|graph|sequenceDiagram|classDiagram|erDiagram|stateDiagram)/m.test(text) &&
    !/\.(json|svg|dot|gv)$/i.test(path)
    ? [text]
    : [];
}

/** An identifier: word characters, with single hyphens inside (api-gateway) but not the start of an arrow (A-->B). */
function readId(s) {
  const m = /^\s*(\[\*\]|\w+)/.exec(s);
  if (!m) return undefined;
  let id = m[1];
  let end = m[0].length;
  if (id !== '[*]')
    while (s[end] === '-' && /[A-Za-z0-9]/.test(s[end + 1] ?? '')) {
      const w = /^-\w+/.exec(s.slice(end));
      if (!w) break;
      id += w[0];
      end += w[0].length;
    }
  return { id, end };
}

/** One node token (id with an optional bracketed label) at the start of `s`; undefined when there is none. */
function nodeToken(s) {
  const r = readId(s);
  if (!r) return undefined;
  let i = r.end;
  let label;
  if (/[[({>]/.test(s[i] ?? '')) {
    let depth = 0;
    let quote = '';
    const start = i;
    for (; i < s.length; i++) {
      const ch = s[i];
      if (quote) {
        if (ch === quote) quote = '';
      } else if (ch === '"') quote = '"';
      else if ('[({'.includes(ch)) depth++;
      else if (')]}'.includes(ch)) {
        depth--;
        if (depth <= 0) {
          i++;
          break;
        }
      }
    }
    label = clean(s.slice(start, i).replace(/^[[({>/\\]+|[\])}/\\]+$/g, ''));
  }
  return { id: r.id, label, rest: s.slice(i) };
}

/** `A & B & C` is a group of nodes that all take part in the same arrow. */
function nodeGroup(s) {
  const nodes = [];
  let rest = s;
  for (let guard = 0; guard < 20; guard++) {
    const t = nodeToken(rest);
    if (!t) break;
    nodes.push(t);
    rest = t.rest;
    const amp = /^\s*&\s*/.exec(rest);
    if (!amp) break;
    rest = rest.slice(amp[0].length);
  }
  return nodes.length ? { nodes, rest } : undefined;
}

// `A --> B`, `A -.-> B`, `A ==> B`, `A --- B`, `A -->|text| B`, `A -- text --> B`, `A <--> B`, `A <-- B`
const FLOW_ARROW =
  /^\s*(<?)(?:(?:--|==)\s+(?:(?!-->|==>|---|===).)+?\s+(?:-->|==>|---|===)|-{2,}|={2,}|-\.+-?)([>xo]?)\s*(?:\|[^|]*\|)?\s*/;
const SKIP =
  /^\s*(?:(?:subgraph|direction|classDef|linkStyle|accTitle|accDescr)\b|(?:class|style|click)\s)/i;

function mermaidLines(block) {
  let t = block;
  const fm = /^\s*---\n[\s\S]*?\n---\s*\n/.exec(t);
  if (fm) t = t.slice(fm[0].length);
  return t
    .split('\n')
    .map((l) => l.slice(0, MAX_LINE + 1))
    .filter((l) => l.length <= MAX_LINE && l.trim() && !l.trim().startsWith('%%'));
}

function flowLines(lines, out, isState) {
  const label = new Map();
  const raw = [];
  for (const line of lines) {
    if (SKIP.test(line) || /^\s*end\s*$/i.test(line)) continue;
    const alias = /^\s*state\s+"([^"]+)"\s+as\s+(\w+)/.exec(line);
    if (alias) {
      label.set(alias[2], clean(alias[1]));
      continue;
    }
    if (/^\s*state\s/.test(line)) continue;
    const desc = isState ? /^\s*(\w+)\s*:\s*(.+)$/.exec(line) : undefined;
    if (desc && !FLOW_ARROW.test(line.slice(desc[0].indexOf(':')))) {
      label.set(desc[1], clean(desc[2]));
      continue;
    }
    let prev = nodeGroup(line);
    if (!prev) continue;
    for (const t of prev.nodes) if (t.label) label.set(t.id, t.label);
    for (let guard = 0; guard < 50; guard++) {
      const a = FLOW_ARROW.exec(prev.rest);
      if (!a) break;
      const next = nodeGroup(prev.rest.slice(a[0].length));
      if (!next) break;
      for (const t of next.nodes) if (t.label) label.set(t.id, t.label);
      const back = a[1] === '<';
      const forward = a[0].includes('>') || !back;
      for (const p of prev.nodes)
        for (const n of next.nodes) {
          if (forward) raw.push([p.id, n.id]);
          if (back) raw.push([n.id, p.id]);
        }
      prev = next;
    }
  }
  const nm = (id) => names(label.get(id), id === '[*]' ? '' : id);
  for (const [a, b] of raw) out.edge(nm(a), nm(b));
  for (const id of label.keys()) out.node(label.get(id), id);
}

function sequenceLines(lines, out) {
  const alias = new Map();
  const arrow = /^\s*(.+?)\s*(--?>>|--?>|--?x|--?\)|-\))\s*[+-]?\s*([^:]+?)\s*(?::.*)?$/;
  const nm = (id) => names(alias.get(id.trim()), id.trim());
  for (const line of lines) {
    const p = /^\s*(?:participant|actor)\s+(\S+)(?:\s+as\s+(.+))?$/i.exec(line);
    if (p) {
      if (p[2]) alias.set(p[1], p[2]);
      out.node(p[2], p[1]);
      continue;
    }
    const m = arrow.exec(line);
    if (m && !/^\s*(note|loop|alt|opt|par|rect|activate|deactivate|autonumber|title)\b/i.test(line))
      out.edge(nm(m[1]), nm(m[3]));
  }
}

const ER_REL = /^\s*([A-Za-z_][\w-]*)\s+[|}o{]{1,2}(?:--|\.\.)[|o{]{1,2}\s+([A-Za-z_][\w-]*)/;
const CLASS_REL =
  /^\s*([A-Za-z_][\w.]*)\s*(?:"[^"]*"\s*)?(<\|--|<\|\.\.|<--|<\.\.|\*--|o--|--\|>|\.\.\|>|--\*|--o|-->|\.\.>|--|\.\.)\s*(?:"[^"]*"\s*)?([A-Za-z_][\w.]*)/;
const REVERSED = new Set(['<|--', '<|..', '<--', '<..']);

function classLines(lines, out) {
  // `class n0["Flask"]` declares a label for an id (our own exports do this)
  const label = new Map();
  for (const line of lines) {
    const d = /^\s*class\s+(\w+)\s*(?:\["([^"]*)"\]|\[([^\]]*)\])/.exec(line);
    if (d) label.set(d[1], clean(d[2] ?? d[3]));
  }
  const nm = (id) => names(label.get(id), id);
  for (const line of lines) {
    const m = CLASS_REL.exec(line);
    if (!m) continue;
    const [a, b] = REVERSED.has(m[2]) ? [m[3], m[1]] : [m[1], m[3]];
    out.edge(nm(a), nm(b), m[2] === '--' || m[2] === '..');
  }
  for (const [id, l] of label) out.node(l, id);
}

function erLines(lines, out) {
  for (const line of lines) {
    const m = ER_REL.exec(line);
    // direction in an ER diagram is the cardinality, not a reference: compared without direction
    if (m) out.edge(names(m[1]), names(m[2]), true);
  }
}

function fromMermaid(block, out) {
  const lines = mermaidLines(block);
  const header = (lines[0] ?? '').trim();
  const rest = lines.slice(1);
  if (/^sequenceDiagram/.test(header)) sequenceLines(rest, out);
  else if (/^classDiagram/.test(header)) classLines(rest, out);
  else if (/^erDiagram/.test(header)) erLines(rest, out);
  else if (/^stateDiagram/.test(header)) flowLines(rest, out, true);
  else flowLines(/^(flowchart|graph)/.test(header) ? rest : lines, out, false);
}

// ---- DOT and Graphviz SVG ----------------------------------------------------------------------------------------

function dotId(s) {
  const t = s.trim().replace(/:[\w]+$/, '');
  const q = /^"((?:[^"\\]|\\.)*)"/.exec(t);
  if (q) return q[1];
  const m = /^([\w.\-/]+)/.exec(t);
  return m ? m[1] : '';
}

/** Comments out, found with indexOf: an unclosed comment ends the text instead of costing a rescan per opener. */
function stripDotComments(src) {
  let out = '';
  let i = 0;
  for (;;) {
    const j = src.indexOf('/*', i);
    if (j < 0) {
      out += src.slice(i);
      break;
    }
    out += src.slice(i, j);
    const k = src.indexOf('*/', j + 2);
    if (k < 0) break;
    i = k + 2;
  }
  return out.replace(/^\s*(\/\/|#).*$/gm, '');
}

function fromDot(text, out) {
  const labels = new Map();
  const src = stripDotComments(text).replace(/^\s*(?:strict\s+)?(?:di)?graph\b[^{]{0,200}\{/i, '');
  for (const stmtRaw of src.split(/[;\n]/)) {
    const stmt = stmtRaw.slice(0, MAX_LINE);
    const attr = /^\s*("(?:[^"\\]|\\.)*"|[\w.\-/]+)\s*\[(.*)\]\s*$/.exec(stmt);
    if (attr && !/->|--/.test(attr[1])) {
      const l = /label\s*=\s*("(?:[^"\\]|\\.)*"|[\w.\-/]+)/.exec(attr[2]);
      const id = dotId(attr[1]);
      if (l && id) labels.set(id, clean(l[1]));
      if (id) out.node(id, l?.[1]);
      continue;
    }
    if (!/->|--/.test(stmt)) continue;
    const body = stmt.replace(/\[[^\]]*\]\s*$/, '');
    const parts = body.split(/->|--/).map((p) => {
      const set = /^\s*\{([^}]*)\}\s*$/.exec(p);
      return (set ? set[1].split(/[\s,]+/) : [p]).map(dotId).filter(Boolean);
    });
    for (let i = 0; i + 1 < parts.length; i++)
      for (const a of parts[i])
        for (const b of parts[i + 1]) out.edge(names(labels.get(a), a), names(labels.get(b), b));
  }
}

const decode = (s) =>
  s
    .replaceAll('&#45;', '-')
    .replaceAll('&gt;', '>')
    .replaceAll('&lt;', '<')
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"');

function fromSvg(text, out) {
  // Graphviz marks its groups: only <g class="edge"> titles are edges and <g class="node"> titles are nodes (the
  // tooltips of a chart are neither). Each title is looked at with the 300 characters before it: no backtracking
  for (const m of text.matchAll(/<title>([^<]{1,400})<\/title>/g)) {
    const before = text.slice(Math.max(0, m.index - 300), m.index);
    const g = /class="(edge|node)"[^>]*>\s*$/.exec(before);
    if (!g) continue;
    const t = decode(m[1]);
    if (g[1] === 'node') {
      out.node(t);
      continue;
    }
    const e = /^(.+?)\s*(?:->|--)\s*(.+)$/.exec(t);
    if (e) out.edge(names(e[1]), names(e[2]));
  }
}

/**
 * Nodes and edges of the diagrams in `docs` ([{ path, text }]). `truncated` is true when the edge cap was reached.
 * The same diagram usually exists in several forms (our saved Graph IR, its DOT or Mermaid export, the SVG with the
 * renderer's own ids): they are read in this order of trust and the first form that gives edges is the diagram, so an
 * edge is never counted once per form. Files whose names do not suggest a diagram are not guessed at, except Mermaid
 * inside markdown.
 */
export function parseDiagramFiles(docs) {
  const tiers = [
    [/\.json$/i, fromIr],
    [/\.(dot|gv)$/i, (t, o) => fromDot(t, o)],
    [
      /\.(mmd|mermaid|md|txt)$/i,
      (t, o, path) => {
        for (const b of mermaidBlocks(t, path)) fromMermaid(b, o);
      },
    ],
    [/\.svg$/i, fromSvg],
  ];
  let out = new Collector();
  for (const [pattern, read] of tiers) {
    const tier = new Collector();
    for (const d of docs) {
      if (!pattern.test(d.path)) continue;
      try {
        read(String(d.text ?? '').slice(0, MAX_DOC), tier, d.path);
      } catch {
        // a file that cannot be read as a diagram contributes nothing
      }
    }
    // a tier that found edges is the diagram; nodes seen by earlier tiers are kept for the node coverage
    for (const n of out.nodes) tier.nodes.add(n);
    out = tier;
    if (out.edges.length) break;
  }
  return { edges: out.edges, nodes: out.nodes, truncated: out.truncated };
}

// ---- scoring ----------------------------------------------------------------------------------------------------

const EXT = /\.(js|mjs|cjs|jsx|ts|tsx|py|java|md)$/;
const canon = (s) =>
  clean(s)
    .toLowerCase()
    .replace(/^table:|^fk:/, '')
    .replace(/^\.\//, '')
    .replace(EXT, '')
    .replace(/[^a-z0-9/_. -]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
/** A truth name such as `flask.app:Flask` keeps its module as a path (flask/app/flask): same class name, other module. */
const canonTruth = (s) =>
  canon(
    String(s).replace(/^([^:]+):([^:]+)$/, (_, mod, name) => `${mod.replaceAll('.', '/')}/${name}`),
  );
const last = (s) => s.split('/').pop();
const first = (s) => s.split(' ')[0];
const keysOf = (s) => [...new Set([last(s), first(s)])];
/** Same path tail, or a diagram label that is the truth's single-word id followed by words ("T2 Finish payment" for T2). */
const compatible = (p, t) =>
  p === t ||
  t.endsWith(`/${p}`) ||
  p.endsWith(`/${t}`) ||
  (!t.includes(' ') && !t.includes('/') && p.startsWith(`${t} `));

const push = (m, k, v) => (m.get(k) ?? m.set(k, []).get(k)).push(v);

/** Truth items that name an edge: `a->b`, `Class-Annotation->Class` and `fk:child.col->parent` (undirected). */
export function truthEdges(items) {
  const out = [];
  for (const raw of items) {
    const item = String(raw);
    const fk = /^fk:(\w+)\.\w+->(\w+)$/.exec(item);
    if (fk) {
      out.push({ a: canonTruth(fk[1]), b: canonTruth(fk[2]), undirected: true });
      continue;
    }
    // relation items such as `Owner-OneToMany->Pet`
    const rel = /^([\w.:]+)-[A-Za-z]+->([\w.:]+)$/.exec(item);
    if (rel) {
      out.push({ a: canonTruth(rel[1]), b: canonTruth(rel[2]), undirected: false });
      continue;
    }
    const i = item.indexOf('->');
    if (i > 0)
      out.push({
        a: canonTruth(item.slice(0, i)),
        b: canonTruth(item.slice(i + 2)),
        undirected: false,
      });
  }
  return out;
}

function truthNodes(items) {
  const out = new Set();
  for (const raw of items) {
    const item = String(raw);
    const fk = /^fk:(\w+)\.\w+->(\w+)$/.exec(item);
    if (fk) {
      out.add(canonTruth(fk[1]));
      out.add(canonTruth(fk[2]));
    } else if (item.includes('->'))
      for (const p of item.replace(/-[A-Za-z]+->/, '->').split('->')) out.add(canonTruth(p));
    else out.add(canonTruth(item));
  }
  out.delete('');
  return out;
}

/**
 * Score the diagrams of a run against the truth items. Edge scores exist only when the truth names edges; node
 * coverage is the share of the truth's entities found among the names in the diagrams. Matching is one to one: a
 * parsed edge accounts for at most one truth edge, an exact name beating a suffix match.
 * @returns {{ nodeCoverage: number, edgesFound: number, edgePrecision?: number, edgeRecall?: number, edgeF1?: number }}
 */
export function scoreArtifacts(truthItems, parsed) {
  const tEdges = truthEdges(truthItems);
  const tNodes = truthNodes(truthItems);

  const pNames = new Map();
  for (const n of parsed.nodes) {
    const c = canon(n);
    if (c) for (const k of keysOf(c)) push(pNames, k, c);
  }
  const has = (t) => keysOf(t).some((k) => (pNames.get(k) ?? []).some((p) => compatible(p, t)));
  const nodeCoverage = tNodes.size ? [...tNodes].filter(has).length / tNodes.size : 1;

  // parsed edges, one per distinct (first source name, first target name)
  const seen = new Map();
  for (const e of parsed.edges) {
    const s = e.s.map(canon).filter(Boolean);
    const t = e.t.map(canon).filter(Boolean);
    if (!s.length || !t.length) continue;
    const key = e.undirected ? [s[0], t[0]].sort().join('>') : `${s[0]}>${t[0]}`;
    if (!seen.has(key)) seen.set(key, { s, t, undirected: !!e.undirected });
  }
  const pEdges = [...seen.values()];
  const result = { nodeCoverage, edgesFound: pEdges.length };
  if (!tEdges.length) return result;

  // every parsed edge is reachable through the keys of either end
  const byEnd = new Map();
  pEdges.forEach((e, i) => {
    for (const n of [...e.s, ...e.t]) for (const k of keysOf(n)) push(byEnd, k, i);
  });
  const exact = (e, a, b) => e.s.includes(a) && e.t.includes(b);
  const fits = (e, a, b, undirected) =>
    (e.s.some((s) => compatible(s, a)) && e.t.some((t) => compatible(t, b))) ||
    ((undirected || e.undirected) &&
      e.s.some((s) => compatible(s, b)) &&
      e.t.some((t) => compatible(t, a)));
  const candidates = tEdges.map((te) => {
    const cand = new Set(keysOf(te.a).flatMap((k) => byEnd.get(k) ?? []));
    return [...cand]
      .filter((pi) => fits(pEdges[pi], te.a, te.b, te.undirected))
      .sort((x, y) => x - y);
  });
  const used = new Set();
  const hit = new Set();
  // exact names first, then suffix matches; a parsed edge is used once
  for (const pass of ['exact', 'fit']) {
    tEdges.forEach((te, ti) => {
      if (hit.has(ti)) return;
      const pi = candidates[ti].find(
        (c) =>
          !used.has(c) &&
          (pass === 'fit' ||
            exact(pEdges[c], te.a, te.b) ||
            ((te.undirected || pEdges[c].undirected) && exact(pEdges[c], te.b, te.a))),
      );
      if (pi !== undefined) {
        used.add(pi);
        hit.add(ti);
      }
    });
  }
  const edgePrecision = pEdges.length ? used.size / pEdges.length : 0;
  const edgeRecall = hit.size / tEdges.length;
  const edgeF1 =
    edgePrecision + edgeRecall
      ? (2 * edgePrecision * edgeRecall) / (edgePrecision + edgeRecall)
      : 0;
  return { ...result, edgePrecision, edgeRecall, edgeF1 };
}
