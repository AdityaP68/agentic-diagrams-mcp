// Member rows for the code analyzers' pictures: class, table and compose-service boxes get compartments of rows, and
// association and foreign-key lines get their cardinality ends (spec: docs/knowledge/spec/member-rows.md sections 5 to 7).
// Pure, IR in and IR out: reads fixed attr positions only and builds every text from identifier-derived member names,
// cleaned type references, DDL column names and types, grammar-checked port numbers, fixed words and integers. The input
// graph is never changed; the saved IR is written before this runs.
import {
  checkDraw,
  type EdgeDraw,
  type GraphDraw,
  type NodeDraw,
  type RoleName,
} from '../ir/draw.ts';
import type { Graph, GraphEdge, GraphNode } from '../ir/schema.ts';

export type MembersAnalyzer = 'types' | 'schema' | 'infra';

export interface DressMembersOptions {
  /** Pictures with more boxes than this get corner numbers instead of rows. */
  threshold: number;
  /** Rows drawn per box over all its compartments; the rest is counted in `more`. */
  rowsPerNode: number;
  /**
   * The IR render path (`graph.draw.dress`, spec schema-to-dressed-er.md): the author's `draw` keys win per key, plus
   * cardinality numbers on schema fk edges and one role fill per top-level group. Absent on the analyzer path.
   */
  author?: { numbers: boolean; domains: boolean };
}

/** `render.rows`: numbers, booleans and fixed words only. */
export interface RowsInfo {
  shown: boolean;
  /** Selected nodes (boxes that have, or would have, rows). */
  nodes: number;
  /** Rows drawn. */
  rows: number;
  /** Members counted as `+N more` in the boxes. */
  more: number;
  skipped?: number;
  rejectedPorts?: number;
  unknownCards?: number;
  /** True when the corner-numbers note could not be added because the graph already has 30 notes. */
  noteDropped?: true;
  /** Domains (top-level groups) past the sixth that hold a node to fill: drawn without a fill. */
  domainsUnfilled?: number;
  /** Domain legend words not added because the legend words list would pass 24 items. */
  domainLabelsDropped?: number;
  reason?: 'collapsed' | 'over-40' | 'draw-cap' | 'no-facts';
}

type Compartment = NonNullable<NodeDraw['compartments']>[number];
type Row = Compartment['rows'][number];
type Vis = NonNullable<Row['vis']>;
type Key = NonNullable<Row['key']>;
type End = NonNullable<EdgeDraw['head']>;

const MAX_TEXT = 200;
const MAX_MORE = 1_000_000_000;
const MAX_BADGE = 9_999_999;
const LEFT_GUILLEMET = String.fromCodePoint(0xab);
const RIGHT_GUILLEMET = String.fromCodePoint(0xbb);
const STEREOTYPE: Record<string, string> = {
  interface: `${LEFT_GUILLEMET}interface${RIGHT_GUILLEMET}`,
  abstract: `${LEFT_GUILLEMET}abstract${RIGHT_GUILLEMET}`,
  enum: `${LEFT_GUILLEMET}enumeration${RIGHT_GUILLEMET}`,
};
const TYPE_KINDS = new Set(['class', 'abstract', 'interface', 'enum']);
const VIS_OF_CHAR = new Map<string, Vis>([
  ['+', 'public'],
  ['-', 'private'],
  ['#', 'protected'],
  ['~', 'package'],
]);
const CARDS = new Set(['1', '0..1', '0..*']);
const TAIL_END = new Map<string, End>([
  ['0..*', 'crow-zero-many'],
  ['0..1', 'crow-zero-one'],
]);
const HEAD_END = new Map<string, End>([
  ['1', 'crow-one'],
  ['0..1', 'crow-zero-one'],
]);

// Port item: `[ipv4 ":"] [published] ":" target ["/" proto]`, `ipv4 ":" target` or `target`, then an optional protocol.
// Digits, dots, colons, one dash per range and the three protocol words only: no other text can match.
const PORT = '[0-9]{1,5}(?:-[0-9]{1,5})?';
const IPV4 = '[0-9]{1,3}(?:\\.[0-9]{1,3}){3}';
const PORT_ITEM = new RegExp(
  `^(?:(?:${IPV4}:)?(?:${PORT})?:${PORT}|${IPV4}:${PORT}|${PORT})(?:/(?:tcp|udp|sctp))?$`,
);
const MAX_PORT_ITEM = 40;

const isPort = (s: string): boolean => s.length <= MAX_PORT_ITEM && PORT_ITEM.test(s);
const count = (v: unknown): number =>
  typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 0;
const own = (attrs: Record<string, unknown>, key: string): unknown =>
  Object.hasOwn(attrs, key) ? attrs[key] : undefined;
/** The type text of a member: a string cut at the analyzer's own limit, `''` and `(none)` mean no type. */
function typeOf(v: unknown): string | undefined {
  if (typeof v !== 'string' || v === '' || v === '(none)') return undefined;
  const points = Array.from(v);
  return points.length > MAX_TEXT ? points.slice(0, MAX_TEXT).join('') : v;
}
const clampMore = (n: number): number => Math.min(n, MAX_MORE);

interface Plan {
  /** Compartments with their rows (at most `rowsPerNode` rows over all of them). */
  compartments: Compartment[];
  subtitle?: string;
  /** Rows drawn. */
  drawn: number;
  /** Members counted in `more`. */
  more: number;
  skipped: number;
  rejectedPorts: number;
}

/** Row cap over compartments in order: how many of each compartment's `size` rows fit. */
function takeCounts(sizes: number[], cap: number): number[] {
  let left = cap;
  return sizes.map((s) => {
    const k = Math.min(s, left);
    left -= k;
    return k;
  });
}

interface Member {
  key: string;
  /** Offset of the name in the key (after the `field:` or `method:` prefix and the visibility character). */
  at: number;
  vis: Vis;
}

function typesPlan(n: GraphNode, cap: number): Plan {
  const fields: Member[] = [];
  const methods: Member[] = [];
  const all: Member[] = [];
  let skipped = 0;
  for (const key of Object.keys(n.attrs)) {
    const isField = key.startsWith('field:');
    if (!isField && !key.startsWith('method:')) continue;
    const at = (isField ? 6 : 7) + 1;
    const vis = VIS_OF_CHAR.get(key.charAt(at - 1));
    if (vis === undefined || key.length <= at || Array.from(key.slice(at)).length > MAX_TEXT) {
      skipped++;
      continue;
    }
    const m: Member = { key, at, vis };
    (isField ? fields : methods).push(m);
    all.push(m);
  }
  // an interface or an enum has one compartment with every member in attr order
  const single = n.kind === 'interface' || n.kind === 'enum';
  const groups = single ? [all] : [fields, methods];
  const takes = takeCounts(
    groups.map((g) => g.length),
    cap,
  );
  const total = groups.reduce((s, g) => s + g.length, 0);
  const drawn = takes.reduce((s, k) => s + k, 0);
  const more = clampMore(total - drawn + count(own(n.attrs, 'membersTruncated')));
  const compartments: Compartment[] = groups.map((g, gi) => {
    const rows: Row[] = [];
    for (let i = 0; i < takes[gi]!; i++) {
      const m = g[i]!;
      const type = typeOf(n.attrs[m.key]);
      rows.push({ name: m.key.slice(m.at), ...(type !== undefined ? { type } : {}), vis: m.vis });
    }
    return { rows };
  });
  const last = compartments[compartments.length - 1]!;
  if (more > 0) last.more = more;
  const kept = single
    ? compartments.filter((c) => c.rows.length > 0 || c.more !== undefined)
    : compartments;
  const stereotype = n.kind !== undefined ? STEREOTYPE[n.kind] : undefined;
  return {
    compartments: kept,
    ...(stereotype !== undefined ? { subtitle: stereotype } : {}),
    drawn,
    more,
    skipped,
    rejectedPorts: 0,
  };
}

function keyOf(flags: unknown): Key | undefined {
  if (typeof flags !== 'string') return undefined;
  const set = new Set(flags.split(','));
  const pk = set.has('PK');
  const fk = set.has('FK');
  const uq = set.has('UQ');
  if (pk && fk) return 'pk-fk';
  if (pk) return 'pk';
  if (uq && fk) return 'uq-fk';
  if (fk) return 'fk';
  if (uq) return 'uq';
  return undefined;
}

function schemaPlan(n: GraphNode, cap: number): Plan | undefined {
  const cols: string[] = [];
  for (const key of Object.keys(n.attrs))
    if (key.startsWith('col.') && key.length > 4 && Array.from(key.slice(4)).length <= MAX_TEXT)
      cols.push(key);
  if (cols.length === 0) return undefined;
  const rows: Row[] = [];
  for (let i = 0; i < cols.length && i < cap; i++) {
    const key = cols[i]!;
    const name = key.slice(4);
    const type = typeOf(n.attrs[key]);
    const mark = keyOf(own(n.attrs, `flags.${name}`));
    rows.push({
      name,
      ...(type !== undefined ? { type } : {}),
      ...(mark !== undefined ? { key: mark } : {}),
    });
  }
  // the analyzer's own column cut shows too: `columns` is the number of columns the table has
  const total = Math.max(count(own(n.attrs, 'columns')), cols.length);
  const more = clampMore(total - rows.length);
  return {
    compartments: [{ rows, ...(more > 0 ? { more } : {}) }],
    drawn: rows.length,
    more,
    skipped: 0,
    rejectedPorts: 0,
  };
}

function composePlan(n: GraphNode, cap: number): Plan {
  const ports = own(n.attrs, 'ports');
  const items = typeof ports === 'string' && ports !== '' ? ports.split(',') : [];
  const valid: string[] = [];
  let rejected = 0;
  for (const item of items) {
    if (isPort(item)) valid.push(item);
    else rejected++;
  }
  const left = count(own(n.attrs, 'portsTruncated'));
  const drawn = Math.min(valid.length, cap);
  const more = clampMore(valid.length - drawn + rejected + left);
  const none = items.length === 0 && left === 0;
  return {
    compartments: none
      ? []
      : [
          {
            title: 'ports',
            rows: valid.slice(0, drawn).map((name) => ({ name })),
            ...(more > 0 ? { more } : {}),
          },
        ],
    drawn,
    more,
    skipped: 0,
    rejectedPorts: rejected,
  };
}

function planOf(n: GraphNode, analyzer: MembersAnalyzer, cap: number): Plan | undefined {
  if (n.unresolved === true || n.kind === undefined) return undefined;
  if (analyzer === 'types') return TYPE_KINDS.has(n.kind) ? typesPlan(n, cap) : undefined;
  if (analyzer === 'schema') return n.kind === 'table' ? schemaPlan(n, cap) : undefined;
  return n.kind === 'service' && n.id.startsWith('compose:') ? composePlan(n, cap) : undefined;
}

interface EdgeCounts {
  unknownCards: number;
}

/** The ends of one edge, or undefined when the analyzer draws it as it is. */
function edgeDress(
  e: GraphEdge,
  analyzer: MembersAnalyzer,
  c: EdgeCounts,
  numbers = false,
  crossSchema = false,
): Partial<EdgeDraw> | undefined {
  const card = (name: string): string | undefined => {
    const v = own(e.attrs, name);
    if (v === undefined) return undefined;
    if (typeof v === 'string' && CARDS.has(v)) return v;
    c.unknownCards++;
    return undefined;
  };
  if (analyzer === 'types') {
    switch (e.kind) {
      case 'extends':
        return { head: 'triangle-hollow' };
      case 'implements':
        return { head: 'triangle-hollow', style: 'dashed' };
      case 'uses':
        return { head: 'open', style: 'dashed' };
      case 'association': {
        const label = card('targetCard');
        return {
          head: 'open',
          ...(label !== undefined ? { endLabels: { ...e.draw?.endLabels, head: label } } : {}),
        };
      }
      default:
        return undefined;
    }
  }
  if (analyzer === 'schema' && e.kind === 'fk') {
    const source = card('sourceCard');
    const target = card('targetCard');
    // the cards as words next to the crow ends (IR render path, `dress.numbers`): vocabulary values only
    const words = numbers && (source !== undefined || target !== undefined);
    return {
      tail: (source !== undefined ? TAIL_END.get(source) : undefined) ?? 'none',
      head: (target !== undefined ? HEAD_END.get(target) : undefined) ?? 'none',
      ...(crossSchema ? { style: 'dashed' as const } : {}),
      ...(words
        ? {
            endLabels: {
              ...(target !== undefined ? { head: target } : {}),
              ...(source !== undefined ? { tail: source } : {}),
            },
          }
        : {}),
    };
  }
  return undefined;
}

/** The own `attrs.schema` of a table node when it is a non-empty string (read as a fact, compared only, never written). */
function schemaOf(n: GraphNode | undefined): string | undefined {
  if (n === undefined || n.kind !== 'table') return undefined;
  const v = own(n.attrs, 'schema');
  return typeof v === 'string' && v !== '' ? v : undefined;
}

const CROSS_LEGEND = {
  key: 'style:dashed',
  label: 'foreign key to another schema',
} as const;

const badgeOf = (members: number): string =>
  members > MAX_BADGE ? `${MAX_BADGE}+` : String(members);

/** RowsInfo of a collapsed types picture: merged boxes mix kinds, so nothing is dressed. */
export function collapsedRows(): RowsInfo {
  return { shown: false, nodes: 0, rows: 0, more: 0, reason: 'collapsed' };
}

type Mode = 'rows' | 'badges';

/** Role slots 1..6 of shapes-and-ends.md, one per domain in group order (schema-to-dressed-er.md F3). */
const DOMAIN_ROLES: readonly RoleName[] = [
  'person',
  'frontend',
  'service',
  'workflow',
  'messaging',
  'store',
];
const MAX_LEGEND_LABELS = 24;
const MAX_LEGEND_LABEL = 60;

type LegendLabels = NonNullable<GraphDraw['legendLabels']>;

interface Domains {
  /** Node index to its domain role. */
  fill: Map<number, RoleName>;
  /** The legend words list with the domain items added (undefined when nothing was added). */
  legendLabels: LegendLabels | undefined;
  unfilled: number;
  dropped: number;
  /** Group labels cut to 60 code points for the legend. */
  cut: number;
}

const authorColour = (n: GraphNode): boolean =>
  n.draw !== undefined && (n.draw.role !== undefined || n.draw.tone !== undefined);

/**
 * One role fill per top-level group holding a dressed node, when there are at least two such groups (F1-F6). Domains are
 * numbered in `graph.groups` order; a node keeps an author role or tone (F4) but its domain still takes its slot (K4).
 */
function domainsOf(graph: Graph, dressed: number[]): Domains | undefined {
  const parentOf = new Map<string, string | undefined>();
  for (const g of graph.groups) parentOf.set(g.id, g.parent);
  // top-level ancestor of each group, memoized; every walk is bounded by the group count (the IR has no cycles)
  const topOf = new Map<string, string>();
  const top = (id: string): string => {
    const known = topOf.get(id);
    if (known !== undefined) return known;
    let cur = id;
    for (let steps = 0; steps <= graph.groups.length; steps++) {
      const p = parentOf.get(cur);
      if (p === undefined || !parentOf.has(p)) break;
      cur = p;
    }
    topOf.set(id, cur);
    return cur;
  };
  const members = new Map<string, number[]>();
  for (const i of dressed) {
    const n = graph.nodes[i]!;
    if (n.group === undefined || !parentOf.has(n.group)) continue;
    const t = top(n.group);
    const list = members.get(t);
    if (list) list.push(i);
    else members.set(t, [i]);
  }
  const order = graph.groups.filter((g) => g.parent === undefined && members.has(g.id));
  if (order.length < 2) return undefined;

  const fill = new Map<number, RoleName>();
  const author = graph.draw?.legendLabels ?? [];
  const authorKeys = new Set<string>(author.map((l) => l.key));
  const labels: LegendLabels = author.slice();
  let unfilled = 0;
  let dropped = 0;
  let cut = 0;
  order.forEach((g, slot) => {
    const nodes = members.get(g.id)!;
    const role = DOMAIN_ROLES[slot];
    if (role === undefined) {
      if (nodes.some((i) => !authorColour(graph.nodes[i]!))) unfilled++;
      return;
    }
    for (const i of nodes) if (!authorColour(graph.nodes[i]!)) fill.set(i, role);
    const key = `role:${role}` as const;
    if (authorKeys.has(key)) return;
    if (labels.length >= MAX_LEGEND_LABELS) {
      dropped++;
      return;
    }
    const name = g.label !== undefined && g.label !== '' ? g.label : g.id;
    const points = Array.from(name);
    if (points.length > MAX_LEGEND_LABEL) cut++;
    labels.push({
      key,
      label: points.length > MAX_LEGEND_LABEL ? points.slice(0, MAX_LEGEND_LABEL).join('') : name,
    });
  });
  return {
    fill,
    legendLabels: labels.length > author.length ? labels : undefined,
    unfilled,
    dropped,
    cut,
  };
}

/** Rows and `more` of the author's own compartments (M2: counted as drawn, never re-capped). */
function authorCounts(n: GraphNode): { drawn: number; more: number } | undefined {
  const comps = n.draw?.compartments;
  if (comps === undefined) return undefined;
  let drawn = 0;
  let more = 0;
  for (const k of comps) {
    drawn += k.rows.length;
    more += k.more ?? 0;
  }
  return { drawn, more: clampMore(more) };
}

export function dressMembers(
  graph: Graph,
  analyzer: MembersAnalyzer,
  opts: DressMembersOptions,
): { graph: Graph; rows: RowsInfo; labelsCut?: number } {
  const author = opts.author;
  const plans = new Map<number, Plan>();
  let skipped = 0;
  let rejectedPorts = 0;
  graph.nodes.forEach((n, i) => {
    const p = planOf(n, analyzer, opts.rowsPerNode);
    if (!p) return;
    // M2: a node with its own compartments keeps them; its rows count as drawn
    const own = author ? authorCounts(n) : undefined;
    plans.set(i, own ? { ...p, drawn: own.drawn, more: own.more } : p);
    // the author's rows replace the facts: what the facts skipped or rejected is not drawn either way
    if (own) return;
    skipped += p.skipped;
    rejectedPorts += p.rejectedPorts;
  });

  const counts: EdgeCounts = { unknownCards: 0 };
  const numbers = author?.numbers === true;
  // cross-schema fk lines (spec dress-cross-database-dashes.md X1-X4): the facts of the two end tables only. One Map from
  // node id to its lowercased schema (the first node wins on a duplicate id), built once; one pass over the edges
  const schemaById = new Map<string, string | undefined>();
  if (author && analyzer === 'schema')
    for (const n of graph.nodes)
      if (!schemaById.has(n.id)) schemaById.set(n.id, schemaOf(n)?.toLowerCase());
  let crossCount = 0;
  const edgePatch = graph.edges.map((e) => {
    let cross = false;
    if (schemaById.size > 0 && e.kind === 'fk' && e.unresolved !== true) {
      const a = schemaById.get(e.source);
      const b = schemaById.get(e.target);
      cross = a !== undefined && b !== undefined && a !== b;
      // the author's own `style` wins and is not counted for the legend
      if (cross && e.draw?.style === undefined) crossCount++;
    }
    return edgeDress(e, analyzer, counts, numbers, cross);
  });
  const edgesDressed = edgePatch.some((p) => p !== undefined);

  const domains = author?.domains === true ? domainsOf(graph, Array.from(plans.keys())) : undefined;
  const baseDraw: GraphDraw | undefined =
    domains?.legendLabels !== undefined
      ? { ...graph.draw, legendLabels: domains.legendLabels }
      : graph.draw;
  // the legend words of the dashes, after the domain items; an author item wins, a full list drops it (L1, L2)
  const withCrossLegend: GraphDraw | undefined = (() => {
    const labels = baseDraw?.legendLabels ?? [];
    if (
      crossCount === 0 ||
      baseDraw === undefined ||
      labels.length >= MAX_LEGEND_LABELS ||
      labels.some((l) => l.key === CROSS_LEGEND.key)
    )
      return baseDraw;
    return { ...baseDraw, legendLabels: [...labels, CROSS_LEGEND] };
  })();

  /** The author's keys win per key on the IR render path; the analyzer path keeps its dressed-wins merge. */
  const nodeDraw = (n: GraphNode, patch: NodeDraw): NodeDraw =>
    author ? { ...patch, ...n.draw } : { ...n.draw, ...patch };
  const edgeDraw = (e: GraphEdge, patch: Partial<EdgeDraw>): EdgeDraw => {
    if (!author) return { ...e.draw, ...patch };
    const a = e.draw;
    const ends =
      patch.endLabels !== undefined || a?.endLabels !== undefined
        ? { ...patch.endLabels, ...a?.endLabels }
        : undefined;
    return {
      ...patch,
      ...a,
      ...(ends !== undefined ? { endLabels: ends } : {}),
    };
  };

  let noteDropped = false;
  const build = (mode: Mode, withEdges: boolean): Graph => {
    noteDropped = false;
    if (plans.size === 0 && !(withEdges && edgesDressed)) return graph;
    let badged = 0;
    const nodes = graph.nodes.map((n, i) => {
      const p = plans.get(i);
      if (!p) return n;
      const role = domains?.fill.get(i);
      const fill: NodeDraw = role !== undefined ? { role, shape: 'box' } : {};
      let patch: NodeDraw;
      if (mode === 'rows') {
        patch = {
          ...(p.subtitle !== undefined ? { subtitle: p.subtitle } : {}),
          ...(p.compartments.length > 0 ? { compartments: p.compartments } : {}),
          ...fill,
        };
        // nothing to draw (a compose service without ports): the node stays as it is, no draw key
        if (p.subtitle === undefined && p.compartments.length === 0 && role === undefined) return n;
      } else {
        // K11: a node whose rows come from the author shows them, so it gets no corner number
        const ownRows = author !== undefined && n.draw?.compartments !== undefined;
        const members = ownRows ? 0 : p.drawn + p.more;
        if (members === 0 && role === undefined) return n;
        const hasBadge = author !== undefined && n.draw?.badge !== undefined;
        patch = {
          ...(members > 0 ? { badge: badgeOf(members) } : {}),
          ...fill,
        };
        if (members > 0 && !hasBadge) badged++;
      }
      return { ...n, draw: nodeDraw(n, patch) };
    });
    const edges = withEdges
      ? graph.edges.map((e, i) => {
          const patch = edgePatch[i];
          return patch ? { ...e, draw: edgeDraw(e, patch) } : e;
        })
      : graph.edges;
    const drawBase = withEdges ? withCrossLegend : baseDraw;
    let out: Graph = {
      ...graph,
      nodes,
      edges,
      ...(drawBase !== undefined ? { draw: drawBase } : {}),
    };
    if (badged > 0) {
      const notes = graph.draw?.notes ?? [];
      if (notes.length >= 30) noteDropped = true;
      else
        out = {
          ...out,
          draw: {
            ...drawBase,
            notes: [
              ...notes,
              {
                text: `Corner numbers count members; rows are drawn up to ${opts.threshold} boxes.`,
              },
            ],
          },
        };
    }
    return out;
  };

  const overCap = (g: Graph): boolean => {
    let over = false;
    checkDraw(g, new Set(g.nodes.map((n) => n.id)), () => {
      over = true;
    });
    return over;
  };
  const info = (
    shown: boolean,
    reason: RowsInfo['reason'] | undefined,
    withRows: boolean,
    dropped = false,
    withDomains = true,
  ): RowsInfo => {
    let rows = 0;
    let more = 0;
    if (withRows)
      for (const p of plans.values()) {
        rows += p.drawn;
        more += p.more;
      }
    return {
      shown,
      nodes: plans.size,
      rows,
      more,
      ...(skipped > 0 ? { skipped } : {}),
      ...(rejectedPorts > 0 ? { rejectedPorts } : {}),
      ...(counts.unknownCards > 0 ? { unknownCards: counts.unknownCards } : {}),
      ...(dropped ? { noteDropped: true as const } : {}),
      ...(withDomains && domains && domains.unfilled > 0
        ? { domainsUnfilled: domains.unfilled }
        : {}),
      ...(withDomains && domains && domains.dropped > 0
        ? { domainLabelsDropped: domains.dropped }
        : {}),
      ...(reason ? { reason } : {}),
    };
  };
  const cut = domains && domains.cut > 0 ? { labelsCut: domains.cut } : {};

  if (plans.size === 0) return { graph: build('rows', true), rows: info(false, undefined, false) };
  let over40 = false;
  if (graph.nodes.length > opts.threshold) over40 = true;
  else {
    const shown = build('rows', true);
    if (!overCap(shown)) return { graph: shown, rows: info(true, undefined, true), ...cut };
  }
  // corner numbers for every node (over the threshold, or when the rows would break a draw cap); if that breaks a draw
  // cap too (a user graph near the caps), no edge ends either, and if even that does, the graph as it came
  const badges = build('badges', true);
  if (!overCap(badges)) {
    return {
      graph: badges,
      rows: info(false, over40 ? 'over-40' : 'draw-cap', false, noteDropped),
      ...cut,
    };
  }
  const bare = build('badges', false);
  const fits = !overCap(bare);
  return {
    graph: fits ? bare : graph,
    // the graph as it came has no domain fills: their counts are not reported (nor is the label cut)
    rows: info(false, 'draw-cap', false, fits && noteDropped, fits),
    ...(fits ? cut : {}),
  };
}

const FACT_ANALYZERS = new Map<string, MembersAnalyzer>([
  ['schema', 'schema'],
  ['infra', 'infra'],
  ['types', 'types'],
]);

/**
 * The IR render path (`render_graph`, `transform_graph` with a render): dress a graph that asks for it with
 * `graph.draw.dress`, reading the analyzer from `provenance.analyzer` (schema-to-dressed-er.md W1). Without `dress` the
 * graph is returned as it is and no `rows` are reported; another analyzer, or none, reports `no-facts`.
 */
export function dressRequested(graph: Graph): {
  graph: Graph;
  rows?: RowsInfo;
  labelsCut: number;
} {
  const dress = graph.draw?.dress;
  if (dress === undefined) return { graph, labelsCut: 0 };
  const analyzer = FACT_ANALYZERS.get(graph.provenance?.analyzer ?? '');
  if (analyzer === undefined)
    return {
      graph,
      rows: { shown: false, nodes: 0, rows: 0, more: 0, reason: 'no-facts' },
      labelsCut: 0,
    };
  const r = dressMembers(graph, analyzer, {
    threshold: 40,
    rowsPerNode: 40,
    author: {
      numbers: dress.numbers === true,
      domains: dress.domains !== false,
    },
  });
  return { graph: r.graph, rows: r.rows, labelsCut: r.labelsCut ?? 0 };
}
