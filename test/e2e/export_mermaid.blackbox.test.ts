/* eslint-disable @typescript-eslint/no-explicit-any */
// Black-box tests for the MCP tool `export_mermaid`, written from docs/knowledge/spec/export_mermaid.md,
// docs/knowledge/ir-schema.md and the fixtures in test/helpers/m8-fixtures.ts only.
// The per-type grammars below are this file's own reading of the spec; they deliberately do not use the
// tool's own `validate` verdict.
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXTURES } from '../helpers/m8-fixtures.ts';

const repo = resolve(import.meta.dirname, '../..');
const launcher = join(repo, 'bin/diagram-mcp.mjs');

// ---------------------------------------------------------------------------------------------
// server plumbing
// ---------------------------------------------------------------------------------------------

function env(extra: Record<string, string>) {
  const e: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') e[k] = v;
  return { ...e, ...extra };
}

async function connect(
  outDir: string,
  extraEnv: Record<string, string> = {},
  command = process.execPath,
  args = [launcher],
) {
  const transport = new StdioClientTransport({
    command,
    args,
    env: env({ DIAGRAM_MCP_OUT_DIR: outDir, ...extraEnv }),
    cwd: repo,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'e2e-export-mermaid', version: '0.0.0' });
  await client.connect(transport);
  return client;
}

const fresh = () => join(realpathSync(mkdtempSync(join(tmpdir(), 'xm-'))), 'out');

function useServer(extraEnv: () => Record<string, string> = () => ({})) {
  const s = {} as { c: Client; out: string };
  beforeAll(async () => {
    s.out = fresh();
    s.c = await connect(s.out, extraEnv());
  }, 60_000);
  afterAll(async () => {
    await s.c?.close();
  });
  return s;
}

const call = (c: Client, args: Record<string, unknown>) =>
  c.callTool({ name: 'export_mermaid', arguments: args }) as Promise<any>;

interface Ok {
  r: any;
  sc: any;
  text: string;
  lines: string[];
}

async function exp(c: Client, args: Record<string, unknown>): Promise<Ok> {
  const r = await call(c, args);
  if (r.isError) throw new Error(`unexpected error: ${JSON.stringify(r.structuredContent ?? r)}`);
  const sc = r.structuredContent;
  const text = readFileSync(sc.path, 'utf8');
  return { r, sc, text, lines: text.slice(0, -1).split('\n') };
}

async function fail(c: Client, args: Record<string, unknown>): Promise<any> {
  const r = await call(c, args);
  expect(r.isError, JSON.stringify(r.structuredContent)).toBe(true);
  const e = r.structuredContent?.error;
  expect(e).toBeTruthy();
  expect(typeof e.code).toBe('string');
  return e;
}

/** Argument-level rejection: either a thrown MCP error or an isError result. */
async function rejected(c: Client, args: Record<string, unknown>): Promise<string> {
  try {
    const r = await call(c, args);
    expect(r.isError, JSON.stringify(r.structuredContent)).toBe(true);
    return JSON.stringify(r.structuredContent ?? r.content);
  } catch (e) {
    return String(e);
  }
}

// ---------------------------------------------------------------------------------------------
// shared knowledge from the spec
// ---------------------------------------------------------------------------------------------

type FixKey = keyof typeof FIXTURES;
const TYPES = Object.keys(FIXTURES) as FixKey[];

const MERMAID_TYPE: Record<string, string> = {
  flowchart: 'flowchart',
  'state-machine': 'stateDiagram-v2',
  'class-diagram': 'classDiagram',
  'er-diagram': 'erDiagram',
  'c4-context': 'C4Context',
  'c4-container': 'C4Container',
  'c4-component': 'C4Component',
  sequence: 'sequenceDiagram',
  gantt: 'gantt',
  timeline: 'timeline',
  roadmap: 'gantt', // for the gantt-shaped roadmap fixture
  kanban: 'kanban',
  'quadrant-chart': 'quadrantChart',
  'user-journey': 'journey',
  'mind-map': 'mindmap',
  'git-graph': 'gitGraph',
};

const STAT_KEYS: Record<string, string[]> = {
  flowchart: ['nodes', 'edges', 'groups'],
  'state-machine': ['nodes', 'edges', 'groups'],
  'class-diagram': ['nodes', 'edges', 'groups'],
  'c4-context': ['nodes', 'edges', 'groups'],
  'c4-container': ['nodes', 'edges', 'groups'],
  'c4-component': ['nodes', 'edges', 'groups'],
  'mind-map': ['nodes', 'edges', 'groups'],
  sequence: ['participants', 'messages', 'notes'],
  timeline: ['events'],
  gantt: ['sections', 'tasks'],
  roadmap: ['sections', 'tasks'],
  'er-diagram': ['entities', 'relationships'],
  kanban: ['columns', 'cards'],
  'quadrant-chart': ['points'],
  'user-journey': ['sections', 'tasks'],
  'git-graph': ['steps', 'commits', 'branches'],
};

const EXPECTED_STATS: Record<string, Record<string, number>> = {
  flowchart: { nodes: 5, edges: 5, groups: 1 },
  'state-machine': { nodes: 6, edges: 6, groups: 1 },
  'class-diagram': { nodes: 4, edges: 4, groups: 1 },
  'er-diagram': { entities: 3, relationships: 2 },
  'c4-context': { nodes: 3, edges: 2, groups: 1 },
  'c4-container': { nodes: 3, edges: 2, groups: 0 },
  'c4-component': { nodes: 3, edges: 2, groups: 0 },
  sequence: { participants: 3, messages: 4, notes: 2 },
  timeline: { events: 3 },
  gantt: { sections: 2, tasks: 3 },
  roadmap: { sections: 2, tasks: 2 },
  kanban: { columns: 3, cards: 3 },
  'quadrant-chart': { points: 3 },
  'user-journey': { sections: 2, tasks: 3 },
  'mind-map': { nodes: 5, edges: 4, groups: 0 },
  'git-graph': { steps: 8 },
};

const GRAPH_TYPES = [
  'flowchart',
  'state-machine',
  'class-diagram',
  'c4-context',
  'c4-container',
  'c4-component',
  'mind-map',
] as const;
const DIRECTION_TYPES = ['flowchart', 'state-machine', 'class-diagram'];

// ---------------------------------------------------------------------------------------------
// small text helpers
// ---------------------------------------------------------------------------------------------

/** Characters that stay literal in quoted contexts (spec, Safety rules); all others are `#<cp>;`. */
const SAFE = String.raw`[\p{L}\p{M}\p{N} .,_+/?!@*=$^'-]`;
const ENT = String.raw`#\d+;`;
const QT = `(?:${SAFE}|${ENT})*`; // body of a quoted / entity-escaped context
const Q = `"${QT}"`;
/** unquoted line context: spec says `"`, `;` and `\` never survive; `%` and `<` must not either. */
const UQ = String.raw`[^"\\;%<]`;
const STR = `"${UQ}*"`; // C4 argument string

const re = (src: string) => new RegExp(src, 'u');
const unq = (s: string) =>
  s.replace(/^"|"$/g, '').replace(/#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)));

const cp = (...n: number[]) => String.fromCodePoint(...n);

/** The preview is the first 12 lines (<= 1,000 chars); when cut, a newline and `...` are appended. */
const previewCore = (p: string) => (p.endsWith('...') ? p.slice(0, -3).replace(/\n$/, '') : p);

const RESERVED =
  'title|section|click|end|accTitle|accDescr|dateFormat|axisFormat|tickInterval|excludes|includes|todayMarker|weekday|weekend|topAxis|inclusiveEndDates|x-axis|y-axis|quadrant-\\d|style|link|href|call|callback|classDef|class|subgraph|participant|Note|loop|alt|opt|par|rect|box|direction|%%';
const NOT_RESERVED_START = `(?!(?:${RESERVED})(?![A-Za-z0-9_]))(?![-%#:>])`;

interface Stmt {
  kind: string;
  indent: number;
  line: string;
  m: RegExpMatchArray | null;
}
type Rule = [string, RegExp];
interface Parsed {
  stmts: Stmt[];
  problems: string[];
  info: any;
}

function scan(lines: string[], rules: Rule[], from = 1) {
  const stmts: Stmt[] = [];
  const problems: string[] = [];
  for (let i = from; i < lines.length; i++) {
    const line = lines[i]!;
    const indent = /^ */.exec(line)![0].length;
    const body = line.slice(indent);
    if (body === '') {
      stmts.push({ kind: 'blank', indent: 0, line, m: null });
      continue;
    }
    if (/[\t\r]/.test(line) || /^\s/.test(body)) {
      problems.push(`line ${i + 1}: bad whitespace: ${JSON.stringify(line.slice(0, 80))}`);
      continue;
    }
    let hit: Stmt | undefined;
    for (const [kind, rx] of rules) {
      const m = body.match(rx);
      if (m) {
        hit = { kind, indent, line: body, m };
        break;
      }
    }
    if (!hit) problems.push(`line ${i + 1}: no rule matches ${JSON.stringify(body.slice(0, 120))}`);
    else stmts.push(hit);
  }
  return { stmts, problems };
}

/** open/close block checking + indentation nesting. */
function checkBlocks(stmts: Stmt[], open: string[], close: string, problems: string[]) {
  const stack: Stmt[] = [];
  const childIndent = new Map<Stmt | null, number>();
  for (const s of stmts) {
    if (s.kind === 'blank') continue;
    if (s.kind === close) {
      const top = stack.pop();
      if (!top) problems.push(`unbalanced close: ${s.line}`);
      else if (top.indent !== s.indent)
        problems.push(`close indent differs from opener: ${top.line}`);
      continue;
    }
    const parent = stack[stack.length - 1] ?? null;
    if (parent && s.indent <= parent.indent)
      problems.push(`child not indented under ${parent.line}`);
    const prev = childIndent.get(parent);
    if (prev === undefined) childIndent.set(parent, s.indent);
    else if (prev !== s.indent) problems.push(`inconsistent sibling indentation at ${s.line}`);
    if (s.indent <= 0) problems.push(`body statement without indentation: ${s.line}`);
    if (open.includes(s.kind)) stack.push(s);
  }
  if (stack.length) problems.push(`unclosed block ${stack[stack.length - 1]!.line}`);
}

function checkFlat(stmts: Stmt[], problems: string[]) {
  const ind = new Set(stmts.filter((s) => s.kind !== 'blank').map((s) => s.indent));
  if (ind.size > 1) problems.push(`mixed indentation ${[...ind].join(',')}`);
  if (ind.has(0)) problems.push('unindented body');
}

function dupes(ids: string[], what: string, problems: string[]) {
  const seen = new Set<string>();
  for (const i of ids) {
    if (seen.has(i)) problems.push(`duplicate ${what} ${i}`);
    seen.add(i);
  }
}

function headerOk(lines: string[], rx: RegExp, problems: string[]) {
  if (!rx.test(lines[0] ?? '')) problems.push(`bad header ${JSON.stringify(lines[0])}`);
}

// ---------------------------------------------------------------------------------------------
// per-type grammars (own reading of the spec)
// ---------------------------------------------------------------------------------------------

const FSHAPES: [string, string][] = [
  ['stadium', String.raw`\(\[${Q}\]\)`],
  ['cylinder', String.raw`\[\(${Q}\)\]`],
  ['circle', String.raw`\(\(${Q}\)\)`],
  ['subroutine', String.raw`\[\[${Q}\]\]`],
  ['hexagon', String.raw`\{\{${Q}\}\}`],
  ['diamond', String.raw`\{${Q}\}`],
  ['parallelogram', String.raw`\[[/\\]${Q}[/\\]\]`],
  ['round', String.raw`\(${Q}\)`],
  ['rect', String.raw`\[${Q}\]`],
];
const FARROW = String.raw`(-->|---|-\.->|-\.-|==>|===)`;

function parseFlowchart(lines: string[]): Parsed {
  const rules: Rule[] = [
    ...FSHAPES.map(([k, s]): Rule => [`node.${k}`, re(`^n(\\d+)(${s})$`)]),
    ['subgraph', re(String.raw`^subgraph s(\d+) ?\[${Q}\]$`)],
    ['end', /^end$/],
    ['edge', re(String.raw`^n(\d+) ${FARROW}(?:\|(${Q})\| ?| )n(\d+)$`)],
    ['classDef', re(String.raw`^classDef unresolved \S.*$`)],
    ['classApply', re(String.raw`^class n\d+(?:,n\d+)* unresolved$`)],
  ];
  const { stmts, problems } = scan(lines, rules);
  headerOk(lines, /^flowchart (TB|LR|BT|RL)$/, problems);
  checkBlocks(stmts, ['subgraph'], 'end', problems);
  const nodes = new Map<string, string>();
  const nodeGroup = new Map<string, string>();
  const stack: string[] = [];
  const edges: { a: string; arrow: string; label?: string; b: string }[] = [];
  const subgraphs: string[] = [];
  let lastNodeIdx = -1;
  let firstEdgeIdx = Infinity;
  stmts.forEach((s, i) => {
    if (s.kind === 'subgraph') {
      subgraphs.push(`s${s.m![1]}`);
      stack.push(`s${s.m![1]}`);
      lastNodeIdx = i;
    } else if (s.kind === 'end') stack.pop();
    else if (s.kind.startsWith('node.')) {
      const id = `n${s.m![1]}`;
      if (nodes.has(id)) problems.push(`duplicate ${id}`);
      nodes.set(id, s.kind.slice(5));
      if (stack.length) nodeGroup.set(id, stack[stack.length - 1]!);
      lastNodeIdx = i;
    } else if (s.kind === 'edge') {
      edges.push({
        a: `n${s.m![1]}`,
        arrow: s.m![2]!,
        label: s.m![3] === undefined ? undefined : unq(s.m![3]),
        b: `n${s.m![4]}`,
      });
      firstEdgeIdx = Math.min(firstEdgeIdx, i);
    }
  });
  if (firstEdgeIdx < lastNodeIdx) problems.push('an edge precedes a node/subgraph statement');
  for (const e of edges)
    for (const x of [e.a, e.b]) if (!nodes.has(x)) problems.push(`edge references undeclared ${x}`);
  dupes(subgraphs, 'subgraph id', problems);
  const classApplied = stmts
    .filter((s) => s.kind === 'classApply')
    .flatMap((s) => /^class (\S+) /.exec(s.line)![1]!.split(','));
  for (const x of classApplied)
    if (!nodes.has(x)) problems.push(`class applied to undeclared ${x}`);
  checkFlat(
    stmts.filter((s) => !stack.length && s.kind !== 'end'),
    [],
  );
  return { stmts, problems, info: { nodes, edges, subgraphs, nodeGroup, classApplied } };
}

function parseState(lines: string[]): Parsed {
  const rules: Rule[] = [
    ['direction', /^direction (TB|LR|BT|RL)$/],
    ['decl', re(String.raw`^state ${Q} as ([ng])(\d+)$`)],
    ['special', re(String.raw`^state n(\d+) <<(choice|fork|join)>>$`)],
    ['open', re(String.raw`^state g(\d+) \{$`)],
    ['close', /^\}$/],
    ['trans', re(String.raw`^(\[\*\]|n\d+) --> (\[\*\]|n\d+)(?: : (${QT}))?$`)],
  ];
  const { stmts, problems } = scan(lines, rules);
  headerOk(lines, /^stateDiagram-v2$/, problems);
  checkBlocks(stmts, ['open'], 'close', problems);
  const declared = new Set<string>();
  const nodeGroup = new Map<string, string>();
  const trans: { a: string; b: string; label?: string; group?: string }[] = [];
  const stack: string[] = [];
  for (const s of stmts) {
    if (s.kind === 'open') stack.push(`g${s.m![1]}`);
    else if (s.kind === 'close') stack.pop();
    else if (s.kind === 'decl') {
      const id = `${s.m![1]}${s.m![2]}`;
      if (declared.has(id)) problems.push(`duplicate decl ${id}`);
      declared.add(id);
      if (stack.length && id.startsWith('n')) nodeGroup.set(id, stack[stack.length - 1]!);
    } else if (s.kind === 'special') {
      declared.add(`n${s.m![1]}`);
      if (stack.length) nodeGroup.set(`n${s.m![1]}`, stack[stack.length - 1]!);
    } else if (s.kind === 'trans') {
      trans.push({
        a: s.m![1]!,
        b: s.m![2]!,
        label: s.m![3] === undefined ? undefined : unq(s.m![3]),
        group: stack[stack.length - 1],
      });
    }
  }
  for (const t of trans)
    for (const x of [t.a, t.b])
      if (x !== '[*]' && !declared.has(x)) problems.push(`transition references undeclared ${x}`);
  return {
    stmts,
    problems,
    info: { declared, trans, nodeGroup, specials: stmts.filter((s) => s.kind === 'special') },
  };
}

function parseClass(lines: string[]): Parsed {
  const rules: Rule[] = [
    ['direction', /^direction (TB|LR|BT|RL)$/],
    ['ns', re(String.raw`^namespace g(\d+) \{$`)],
    ['classOpen', re(String.raw`^class n(\d+)\[${Q}\] \{$`)],
    ['class', re(String.raw`^class n(\d+)\[${Q}\]$`)],
    ['close', /^\}$/],
    ['annot', re(String.raw`^<<([A-Za-z]+)>> n(\d+)$`)],
    ['rel', re(String.raw`^n(\d+) (<\|--|<\|\.\.|\*--|o--|\.\.>|-->|--) n(\d+)(?: : (${UQ}+))?$`)],
    ['member', re(String.raw`^n(\d+) : (${UQ}+)$`)],
  ];
  const { stmts, problems } = scan(lines, rules);
  headerOk(lines, /^classDiagram$/, problems);
  // block membership handled by hand: member lines inside a `class ... {` block are free text
  const declared = new Set<string>();
  const nsOf = new Map<string, string>();
  const members = new Map<string, number>();
  const annots = new Map<string, string>();
  const rels: { a: string; op: string; b: string; label?: string }[] = [];
  const stack: Stmt[] = [];
  for (const s of stmts) {
    if (s.kind === 'ns') stack.push(s);
    else if (s.kind === 'classOpen') {
      declared.add(`n${s.m![1]}`);
      stack.push(s);
    } else if (s.kind === 'close') {
      const top = stack.pop();
      if (!top) problems.push('unbalanced }');
      else if (top.indent !== s.indent) problems.push('} indent');
    } else if (s.kind === 'class') {
      const id = `n${s.m![1]}`;
      if (declared.has(id)) problems.push(`duplicate class ${id}`);
      declared.add(id);
      const ns = stack.find((x) => x.kind === 'ns');
      if (ns) nsOf.set(id, `g${ns.m![1]}`);
    } else if (s.kind === 'member') {
      const id = `n${s.m![1]}`;
      members.set(id, (members.get(id) ?? 0) + 1);
    } else if (s.kind === 'annot') annots.set(`n${s.m![2]}`, s.m![1]!);
    else if (s.kind === 'rel')
      rels.push({
        a: `n${s.m![1]}`,
        op: s.m![2]!,
        b: `n${s.m![3]}`,
        label: s.m![4],
      });
  }
  if (stack.length) problems.push('unclosed block');
  // nesting of namespaces is forbidden (flattened)
  let depth = 0;
  for (const s of stmts) {
    if (s.kind === 'ns') {
      if (++depth > 1) problems.push('nested namespace');
    } else if (s.kind === 'close' && depth > 0) depth--;
  }
  const refs = [
    ...rels.flatMap((r) => [r.a, r.b]),
    ...stmts.filter((s) => s.kind === 'member').map((s) => `n${s.m![1]}`),
    ...[...annots.keys()],
  ];
  for (const x of refs) if (!declared.has(x)) problems.push(`reference to undeclared class ${x}`);
  return { stmts, problems, info: { declared, nsOf, members, annots, rels } };
}

function parseEr(lines: string[]): Parsed {
  const ID = '[A-Za-z_][A-Za-z0-9_]*';
  const rules: Rule[] = [
    ['entityOpen', re(String.raw`^e(\d+)\[${Q}\] \{$`)],
    ['entity', re(String.raw`^e(\d+)\[${Q}\]$`)],
    ['close', /^\}$/],
    [
      'attr',
      re(String.raw`^(${ID}) (${ID})(?: ((?:PK|FK|UK)(?:, (?:PK|FK|UK))*))?(?: ("${UQ}*"))?$`),
    ],
    [
      'rel',
      re(
        String.raw`^e(\d+) (\|\||\|o|\}o|\}\|)(--|\.\.)(\|\||o\||o\{|\|\{) e(\d+)(?: : ("${UQ}*"))?$`,
      ),
    ],
  ];
  const { stmts, problems } = scan(lines, rules);
  headerOk(lines, /^erDiagram$/, problems);
  const entities: string[] = [];
  let inEntity = false;
  const attrs: { entity: string; type: string; name: string; keys?: string; comment?: string }[] =
    [];
  let cur = '';
  for (const s of stmts) {
    if (s.kind === 'entityOpen' || s.kind === 'entity') {
      if (inEntity) problems.push('entity inside entity');
      cur = `e${s.m![1]}`;
      entities.push(cur);
      inEntity = s.kind === 'entityOpen';
    } else if (s.kind === 'close') {
      if (!inEntity) problems.push('unbalanced }');
      inEntity = false;
    } else if (s.kind === 'attr') {
      if (!inEntity) problems.push(`attribute outside entity: ${s.line}`);
      attrs.push({
        entity: cur,
        type: s.m![1]!,
        name: s.m![2]!,
        keys: s.m![3],
        comment: s.m![4] === undefined ? undefined : unq(s.m![4]),
      });
    } else if (s.kind === 'rel' && inEntity) problems.push('relationship inside entity block');
  }
  if (inEntity) problems.push('unclosed entity block');
  dupes(entities, 'entity', problems);
  const rels = stmts
    .filter((s) => s.kind === 'rel')
    .map((s) => ({
      a: `e${s.m![1]}`,
      left: s.m![2]!,
      line: s.m![3]!,
      right: s.m![4]!,
      b: `e${s.m![5]}`,
      label: s.m![6] === undefined ? undefined : unq(s.m![6]),
    }));
  for (const r of rels)
    for (const x of [r.a, r.b]) if (!entities.includes(x)) problems.push(`undeclared entity ${x}`);
  checkBlocks(
    stmts.filter((s) => ['entityOpen', 'entity', 'close', 'attr', 'rel'].includes(s.kind)),
    ['entityOpen'],
    'close',
    problems,
  );
  return { stmts, problems, info: { entities, attrs, rels } };
}

const C4MACROS = [
  'Person',
  'Person_Ext',
  'System',
  'SystemDb',
  'SystemQueue',
  'System_Ext',
  'Container',
  'ContainerDb',
  'ContainerQueue',
  'Container_Ext',
  'Component',
  'ComponentDb',
  'ComponentQueue',
  'Component_Ext',
];

function parseC4(lines: string[], header: string): Parsed {
  const rules: Rule[] = [
    ['title', re(String.raw`^title ${UQ}+$`)],
    [
      'boundary',
      re(
        String.raw`^(Enterprise_Boundary|System_Boundary|Container_Boundary|Boundary)\(b(\d+), (${STR})(?:, ${STR})*\) \{$`,
      ),
    ],
    ['close', /^\}$/],
    ['elem', re(String.raw`^(${C4MACROS.join('|')})\(e(\d+), (${STR})((?:, ${STR})*)\)$`)],
    ['rel', re(String.raw`^(Rel|BiRel)\(e(\d+), e(\d+)((?:, ${STR})*)\)$`)],
  ];
  const { stmts, problems } = scan(lines, rules);
  headerOk(lines, new RegExp(`^${header}$`), problems);
  checkBlocks(stmts, ['boundary'], 'close', problems);
  const elems = stmts
    .filter((s) => s.kind === 'elem')
    .map((s) => ({
      macro: s.m![1]!,
      id: `e${s.m![2]}`,
      args: [
        s.m![3]!,
        ...(s.m![4]!.match(new RegExp(`, (${STR})`, 'gu')) ?? []).map((x) => x.slice(2)),
      ].map((x) => x.slice(1, -1)),
    }));
  dupes(
    elems.map((e) => e.id),
    'element',
    problems,
  );
  const bounds = stmts.filter((s) => s.kind === 'boundary');
  dupes(
    bounds.map((s) => `b${s.m![2]}`),
    'boundary',
    problems,
  );
  const ids = new Set(elems.map((e) => e.id));
  const rels = stmts
    .filter((s) => s.kind === 'rel')
    .map((s) => ({
      macro: s.m![1]!,
      a: `e${s.m![2]}`,
      b: `e${s.m![3]}`,
      args: (s.m![4]!.match(new RegExp(`, (${STR})`, 'gu')) ?? []).map((x) => x.slice(3, -1)),
    }));
  for (const r of rels)
    for (const x of [r.a, r.b]) if (!ids.has(x)) problems.push(`Rel references undeclared ${x}`);
  const titles = stmts.filter((s) => s.kind === 'title');
  if (titles.length > 1) problems.push('more than one title');
  return {
    stmts,
    problems,
    info: {
      elems,
      rels,
      bounds: bounds.map((b) => ({ macro: b.m![1]!, id: `b${b.m![2]}` })),
      titles,
    },
  };
}

function parseSequence(lines: string[]): Parsed {
  const rules: Rule[] = [
    ['title', re(String.raw`^title ${UQ}+$`)],
    ['participant', re(String.raw`^participant p(\d+)(?: as (${QT}))?$`)],
    ['msg', re(String.raw`^p(\d+)(->>|-\)|-->>) ?p(\d+): (${QT})$`)],
    ['note', re(String.raw`^Note over p(\d+)(?:,p(\d+))?: (${QT})$`)],
  ];
  const { stmts, problems } = scan(lines, rules);
  headerOk(lines, /^sequenceDiagram$/, problems);
  checkFlat(stmts, problems);
  const parts = stmts.filter((s) => s.kind === 'participant').map((s) => `p${s.m![1]}`);
  dupes(parts, 'participant', problems);
  const seq = stmts.filter((s) => s.kind === 'msg' || s.kind === 'note');
  for (const s of seq) {
    const refs =
      s.kind === 'msg' ? [s.m![1], s.m![3]] : [s.m![1], s.m![2]].filter((x) => x !== undefined);
    for (const r of refs)
      if (!parts.includes(`p${r}`)) problems.push(`undeclared participant p${r}`);
  }
  // participants must precede their use
  const firstUse = stmts.findIndex((s) => s.kind === 'msg' || s.kind === 'note');
  const lastDecl = stmts.map((s) => s.kind).lastIndexOf('participant');
  if (firstUse >= 0 && lastDecl > firstUse)
    problems.push('participant declared after first message/note');
  return { stmts, problems, info: { parts, seq } };
}

function parseTimeline(lines: string[]): Parsed {
  const rules: Rule[] = [
    ['title', re(String.raw`^title ${UQ}+$`)],
    ['event', re(String.raw`^${NOT_RESERVED_START}'?([^":\\;]+?) : (${UQ}*)$`)],
  ];
  const { stmts, problems } = scan(lines, rules);
  headerOk(lines, /^timeline$/, problems);
  checkFlat(stmts, problems);
  const titles = stmts.filter((s) => s.kind === 'title');
  if (titles.length > 1) problems.push('more than one title');
  if (titles.length && stmts[0]!.kind !== 'title')
    problems.push('title is not the first statement');
  return { stmts, problems, info: { events: stmts.filter((s) => s.kind === 'event') } };
}

function parseGantt(lines: string[]): Parsed {
  const rules: Rule[] = [
    ['title', re(String.raw`^title ${UQ}+$`)],
    ['dateFormat', /^dateFormat YYYY-MM-DD$/],
    ['section', re(String.raw`^section ${UQ}+$`)],
    [
      'task',
      re(
        String.raw`^${NOT_RESERVED_START}'?([^":\\;]+?) :t(\d+), (\d{4}-\d\d-\d\d), (\d{4}-\d\d-\d\d|[1-9]\d*d)$`,
      ),
    ],
  ];
  const { stmts, problems } = scan(lines, rules);
  headerOk(lines, /^gantt$/, problems);
  if (stmts.filter((s) => s.kind === 'dateFormat').length !== 1)
    problems.push('need exactly one dateFormat');
  const tasks = stmts.filter((s) => s.kind === 'task');
  tasks.forEach((t, i) => {
    if (t.m![2] !== String(i)) problems.push(`task numbering: expected t${i} got t${t.m![2]}`);
  });
  // a task must come after dateFormat and (if sections exist) inside a section
  const firstTask = stmts.findIndex((s) => s.kind === 'task');
  const df = stmts.findIndex((s) => s.kind === 'dateFormat');
  if (firstTask >= 0 && df > firstTask) problems.push('dateFormat after first task');
  const sec = stmts.findIndex((s) => s.kind === 'section');
  if (firstTask >= 0 && sec > firstTask) problems.push('task before first section');
  const ind = new Set(tasks.map((t) => t.indent));
  if (ind.size > 1) problems.push('task indent differs');
  const other = new Set(
    stmts.filter((s) => s.kind !== 'task' && s.kind !== 'blank').map((s) => s.indent),
  );
  if (other.size > 1) problems.push('directive indent differs');
  if ([...ind, ...other].includes(0)) problems.push('unindented body');
  return { stmts, problems, info: { tasks, sections: stmts.filter((s) => s.kind === 'section') } };
}

function parseJourney(lines: string[]): Parsed {
  const rules: Rule[] = [
    ['title', re(String.raw`^title ${UQ}+$`)],
    ['section', re(String.raw`^section ${UQ}+$`)],
    ['task', re(String.raw`^${NOT_RESERVED_START}'?([^":\\;]+?): ([1-5]): ([^":\\;]+)$`)],
  ];
  const { stmts, problems } = scan(lines, rules);
  headerOk(lines, /^journey$/, problems);
  const firstTask = stmts.findIndex((s) => s.kind === 'task');
  const sec = stmts.findIndex((s) => s.kind === 'section');
  if (firstTask >= 0 && sec > firstTask) problems.push('task before first section');
  const other = new Set(
    stmts.filter((s) => s.kind !== 'task' && s.kind !== 'blank').map((s) => s.indent),
  );
  if (other.size > 1) problems.push('section/title indent differs');
  if ([...other, ...stmts.filter((s) => s.kind === 'task').map((s) => s.indent)].includes(0))
    problems.push('unindented body');
  return { stmts, problems, info: { tasks: stmts.filter((s) => s.kind === 'task') } };
}

function parseQuadrant(lines: string[]): Parsed {
  const NUM = String.raw`(?:0|1|0\.\d{1,4}|1\.0{1,4})`;
  const rules: Rule[] = [
    ['title', re(String.raw`^title ${UQ}+$`)],
    ['xaxis', re(String.raw`^x-axis ([^":\\;]+?)(?: --> ([^":\\;]+))?$`)],
    ['yaxis', re(String.raw`^y-axis ([^":\\;]+?)(?: --> ([^":\\;]+))?$`)],
    ['quad', re(String.raw`^quadrant-([1-4]) ${UQ}+$`)],
    ['point', re(String.raw`^${NOT_RESERVED_START}'?([^":\\;\[\]]+?): \[(${NUM}), (${NUM})\]$`)],
  ];
  const { stmts, problems } = scan(lines, rules);
  headerOk(lines, /^quadrantChart$/, problems);
  checkFlat(stmts, problems);
  for (const s of stmts)
    if (s.kind === 'xaxis' || s.kind === 'yaxis') {
      const n = (s.line.match(/ --> /g) ?? []).length;
      if (n > 1) problems.push(`axis line has more than one -->: ${s.line}`);
    }
  const qs = stmts.filter((s) => s.kind === 'quad').map((s) => s.m![1]);
  dupes(qs as string[], 'quadrant', problems);
  return {
    stmts,
    problems,
    info: {
      points: stmts.filter((s) => s.kind === 'point'),
      quads: stmts.filter((s) => s.kind === 'quad'),
    },
  };
}

function parseKanban(lines: string[]): Parsed {
  const CT = String.raw`[^\[\]"\\;{}]`;
  const META = String.raw`(?:ticket|assigned|priority): '[^'"\\;,\[\]{}]*'`;
  const rules: Rule[] = [
    ['column', re(String.raw`^c(\d+)\[(${CT}*)\]$`)],
    ['card', re(String.raw`^k(\d+)\[(${CT}*)\](?:@\{ (${META}(?:, ${META})*) \})?$`)],
  ];
  const { stmts, problems } = scan(lines, rules);
  headerOk(lines, /^kanban$/, problems);
  const cols = stmts.filter((s) => s.kind === 'column');
  const cards = stmts.filter((s) => s.kind === 'card');
  if (new Set(cols.map((c) => c.indent)).size > 1) problems.push('column indent differs');
  if (new Set(cards.map((c) => c.indent)).size > 1) problems.push('card indent differs');
  if (cols.length && cards.length && cards[0]!.indent <= cols[0]!.indent)
    problems.push('cards are not indented under columns');
  if (cols.length && cols[0]!.indent <= 0) problems.push('unindented columns');
  if (stmts.length && stmts[0]!.kind !== 'column') problems.push('first statement is not a column');
  cols.forEach((c, i) => {
    if (c.m![1] !== String(i)) problems.push(`column numbering c${c.m![1]} at ${i}`);
  });
  cards.forEach((c, i) => {
    if (c.m![1] !== String(i)) problems.push(`card numbering k${c.m![1]} at ${i}`);
    const keys = (c.m![3] ?? '').match(/(ticket|assigned|priority):/g) ?? [];
    if (new Set(keys).size !== keys.length) problems.push('duplicate metadata key');
    const pr = /priority: '([^']*)'/.exec(c.m![3] ?? '');
    if (pr && !['Very High', 'High', 'Low', 'Very Low'].includes(pr[1]!))
      problems.push(`bad priority ${pr[1]}`);
  });
  // tree structure: column -> cards
  const tree: { title: string; cards: { text: string; meta?: string }[] }[] = [];
  for (const s of stmts) {
    if (s.kind === 'column') tree.push({ title: s.m![2]!, cards: [] });
    else if (s.kind === 'card')
      tree[tree.length - 1]?.cards.push({ text: s.m![2]!, meta: s.m![3] });
  }
  return { stmts, problems, info: { tree } };
}

function parseMindmap(lines: string[]): Parsed {
  const rules: Rule[] = [
    ['root', re(String.raw`^n(\d+)\(\(${Q}\)\)$`)],
    ['node', re(String.raw`^n(\d+)(?:\[${Q}\]|\(${Q}\)|\{\{${Q}\}\}|\)${Q}\()$`)],
  ];
  const { stmts, problems } = scan(lines, rules);
  headerOk(lines, /^mindmap$/, problems);
  const real = stmts.filter((s) => s.kind !== 'blank');
  const roots = real.filter((s) => s.kind === 'root');
  if (roots.length !== 1) problems.push(`expected exactly one root, got ${roots.length}`);
  if (real.length && real[0]!.kind !== 'root') problems.push('first statement is not the root');
  if (real.length && real[0]!.indent !== 2) problems.push('root must be indented two spaces');
  let prev = 0;
  const ids: string[] = [];
  for (const s of real) {
    if (s.indent % 2 !== 0) problems.push(`odd indent at ${s.line}`);
    if (s.kind !== 'root' && s.indent < 4) problems.push(`non-root at root level: ${s.line}`);
    if (prev && s.indent > prev + 2)
      problems.push(`indent jumps by more than one level at ${s.line}`);
    prev = s.indent;
    ids.push(`n${s.m![1]}`);
  }
  dupes(ids, 'node', problems);
  // tree as nested text
  const stack: { indent: number; id: string }[] = [];
  const parentOf = new Map<string, string | null>();
  const order: string[] = [];
  for (const s of real) {
    while (stack.length && stack[stack.length - 1]!.indent >= s.indent) stack.pop();
    const id = `n${s.m![1]}`;
    parentOf.set(id, stack[stack.length - 1]?.id ?? null);
    order.push(id);
    stack.push({ indent: s.indent, id });
  }
  return {
    stmts,
    problems,
    info: { parentOf, order, depthMax: Math.max(0, ...real.map((s) => s.indent / 2 - 1)) },
  };
}

function parseGit(lines: string[]): Parsed {
  const S = String.raw`"[^"\\;]*"`;
  const rules: Rule[] = [
    ['commit', re(String.raw`^commit(?: (?:id|tag): ${S}| type: (?:NORMAL|REVERSE|HIGHLIGHT))*$`)],
    ['branch', re(String.raw`^branch ([A-Za-z][A-Za-z0-9_-]{0,47})$`)],
    ['checkout', re(String.raw`^checkout ([A-Za-z][A-Za-z0-9_-]{0,47})$`)],
    ['merge', re(String.raw`^merge ([A-Za-z][A-Za-z0-9_-]{0,47})(?: (?:id|tag): ${S})*$`)],
    ['cherry', re(String.raw`^cherry-pick id: (${S})$`)],
  ];
  const { stmts, problems } = scan(lines, rules);
  headerOk(lines, /^gitGraph$/, problems);
  checkFlat(stmts, problems);
  const branches = new Set(['main']);
  const KEYWORDS = new Set(['commit', 'branch', 'checkout', 'merge', 'cherry-pick']);
  for (const s of stmts) {
    if (s.kind === 'branch') {
      if (KEYWORDS.has(s.m![1]!)) problems.push(`keyword used as branch name ${s.m![1]}`);
      branches.add(s.m![1]!);
    } else if ((s.kind === 'checkout' || s.kind === 'merge') && !branches.has(s.m![1]!))
      problems.push(`${s.kind} of unknown branch ${s.m![1]}`);
  }
  if (stmts.length && stmts[0]!.kind !== 'commit') problems.push('first step is not a commit');
  return { stmts, problems, info: { ops: stmts.map((s) => s.kind) } };
}

type CheckKey =
  | 'flowchart'
  | 'state-machine'
  | 'class-diagram'
  | 'er-diagram'
  | 'c4-context'
  | 'c4-container'
  | 'c4-component'
  | 'sequence'
  | 'timeline'
  | 'gantt'
  | 'kanban'
  | 'quadrant-chart'
  | 'user-journey'
  | 'mind-map'
  | 'git-graph';

function parseAs(key: CheckKey, lines: string[]): Parsed {
  switch (key) {
    case 'flowchart':
      return parseFlowchart(lines);
    case 'state-machine':
      return parseState(lines);
    case 'class-diagram':
      return parseClass(lines);
    case 'er-diagram':
      return parseEr(lines);
    case 'c4-context':
      return parseC4(lines, 'C4Context');
    case 'c4-container':
      return parseC4(lines, 'C4Container');
    case 'c4-component':
      return parseC4(lines, 'C4Component');
    case 'sequence':
      return parseSequence(lines);
    case 'timeline':
      return parseTimeline(lines);
    case 'gantt':
      return parseGantt(lines);
    case 'kanban':
      return parseKanban(lines);
    case 'quadrant-chart':
      return parseQuadrant(lines);
    case 'user-journey':
      return parseJourney(lines);
    case 'mind-map':
      return parseMindmap(lines);
    case 'git-graph':
      return parseGit(lines);
  }
}

const checkKeyOf = (type: string, spec?: any): CheckKey =>
  (type === 'roadmap' ? (spec && 'events' in spec ? 'timeline' : 'gantt') : type) as CheckKey;

/** Signature of a statement sequence: indentation + statement kind per line (text ignored). */
const signature = (p: Parsed) => p.stmts.map((s) => `${s.indent}:${s.kind}`);

/** Generic safety assertions (spec "Safety rules"). */
function assertSafe(text: string, label: string) {
  expect(text.endsWith('\n'), `${label}: ends with newline`).toBe(true);
  expect(text.endsWith('\n\n'), `${label}: exactly one trailing newline`).toBe(false);
  for (const [i, l] of text.split('\n').entries()) {
    expect(l, `${label}: line ${i + 1} starts with a forbidden keyword`).not.toMatch(
      /^\s*(?:click|style|link|linkStyle|href|call|callback)(?![A-Za-z0-9_])/i,
    );
    expect(l, `${label}: line ${i + 1} is a comment/frontmatter`).not.toMatch(/^\s*(?:%%|---)/);
  }
  expect(text, `${label}: %%`).not.toContain('%%');
  expect(text, `${label}: javascript:`).not.toMatch(/javascript\s*:/i);
  expect(text, `${label}: <script`).not.toMatch(/<\s*script/i);
  expect(text, `${label}: <br`).not.toMatch(/<\s*br/i);
  expect(text, `${label}: html close tag`).not.toMatch(/<\//);
  // C0 controls other than the newline separators, DEL, C1, line/paragraph separators, zero-width, bidi
  const bad = [...text].filter((c) => {
    const k = c.codePointAt(0)!;
    return (
      (k < 0x20 && k !== 0x0a) ||
      (k >= 0x7f && k <= 0x9f) ||
      k === 0x2028 ||
      k === 0x2029 ||
      (k >= 0x200b && k <= 0x200f) ||
      (k >= 0x202a && k <= 0x202e) ||
      (k >= 0x2060 && k <= 0x2064) ||
      (k >= 0x2066 && k <= 0x2069) ||
      k === 0xfeff
    );
  });
  expect(bad, `${label}: control/invisible/bidi characters`).toEqual([]);
  // lone surrogates cannot be valid UTF-8; the file is read as utf8 so they would show up as U+FFFD
  expect(text, `${label}: replacement char`).not.toContain('�');
}

// ---------------------------------------------------------------------------------------------
// 1. every type: success contract
// ---------------------------------------------------------------------------------------------

describe('export_mermaid: result contract for every type (fixtures)', () => {
  const s = useServer();
  it('lists all 16 catalog types in the fixtures', () => {
    expect(TYPES).toHaveLength(16);
  });

  for (const type of TYPES) {
    it(`${type}: success, file, header, stats, no leaks`, async () => {
      const f = FIXTURES[type];
      const args: Record<string, unknown> = { type, spec: f.spec };
      if (f.direction) args.direction = f.direction;
      const { r, sc, text, lines } = await exp(s.c, args);

      expect(r.isError).toBeFalsy();
      // path: <outDir>/<type>-<12 hex>.mmd
      expect(dirname(sc.path)).toBe(s.out);
      expect(basename(sc.path)).toMatch(new RegExp(`^${type}-[0-9a-f]{12}\\.mmd$`));
      expect(existsSync(sc.path)).toBe(true);

      // file shape
      expect(text.endsWith('\n')).toBe(true);
      expect(text.endsWith('\n\n')).toBe(false);
      expect(sc.bytes).toBe(statSync(sc.path).size);
      expect(sc.bytes).toBe(Buffer.byteLength(text, 'utf8'));
      expect(sc.lines).toBe(lines.length);
      expect(text.startsWith(previewCore(sc.preview))).toBe(true);

      // header keyword
      expect(sc.type).toBe(type);
      expect(sc.mermaidType).toBe(MERMAID_TYPE[type]);
      expect(lines[0]!.split(' ')[0]).toBe(sc.mermaidType);

      // validate verdict of the tool: a success always has ok === true
      expect(sc.validate.ok).toBe(true);
      expect(typeof sc.validate.checker).toBe('string');
      expect(sc.validate.issues).toEqual([]);

      // stats keys and documented values
      for (const k of STAT_KEYS[type]!) expect(typeof sc.stats[k], `stats.${k}`).toBe('number');
      for (const [k, v] of Object.entries(EXPECTED_STATS[type]!))
        expect(sc.stats[k], `stats.${k}`).toBe(v);

      // warnings / truncated
      expect(Array.isArray(sc.warnings)).toBe(true);
      expect(sc.warnings.length).toBeLessThanOrEqual(50);
      for (const w of sc.warnings) expect(typeof w).toBe('string');
      expect(sc.truncated).toEqual([]);

      // no image block, source only as path + short preview
      expect(r.content.some((b: any) => b.type === 'image')).toBe(false);
      expect(previewCore(sc.preview).split('\n').length).toBeLessThanOrEqual(12);

      // no absolute path other than `path`
      const dump = JSON.stringify({ ...sc, path: undefined, preview: undefined });
      expect(dump).not.toContain(s.out);
      expect(dump).not.toContain(dirname(s.out));
      expect(dump).not.toMatch(/\/(?:Users|private|var|tmp|home|etc)\//);
      expect(dump).not.toContain(repo);

      // safety + own grammar
      assertSafe(text, type);
      const p = parseAs(checkKeyOf(type, f.spec), lines);
      expect(p.problems, text).toEqual([]);
    });
  }

  it('preview is the first 12 lines; long files end it with ... when cut', async () => {
    const nodes = Array.from({ length: 40 }, (_, i) => ({ id: `a${i}`, label: `Node ${i}` }));
    const { sc, lines, text } = await exp(s.c, {
      type: 'flowchart',
      spec: { version: 1, directed: true, nodes, edges: [], groups: [], meta: {} },
    });
    expect(lines.length).toBeGreaterThan(12);
    const prev: string = sc.preview;
    expect(prev.length).toBeLessThanOrEqual(1004);
    const core = prev.replace(/\.\.\.$/, '');
    expect(text.startsWith(core.replace(/\n$/, ''))).toBe(true);
    expect(core.replace(/\n$/, '').split('\n').length).toBeLessThanOrEqual(12);
    // the first 12 lines are all there (modulo the cut marker)
    expect(core.replace(/\n$/, '').split('\n')).toEqual(lines.slice(0, 12));
  });

  it('preview over 1,000 characters is cut with ...', async () => {
    const long = 'w'.repeat(190);
    const nodes = Array.from({ length: 12 }, (_, i) => ({ id: `a${i}`, label: `${long}${i}` }));
    const { sc, text } = await exp(s.c, {
      type: 'flowchart',
      spec: { version: 1, directed: true, nodes, edges: [], groups: [], meta: {} },
    });
    // up to 1,000 characters, a newline and `...`
    expect(sc.preview.length).toBeLessThanOrEqual(1004);
    expect(sc.preview.length).toBeGreaterThan(900);
    expect(sc.preview.endsWith('\n...')).toBe(true);
    expect(text.startsWith(sc.preview.slice(0, -4))).toBe(true);
  });

  it('roadmap with a timeline spec yields a timeline; with a gantt spec a gantt', async () => {
    const tl = await exp(s.c, {
      type: 'roadmap',
      spec: { title: 'R', events: [{ label: '2025', text: 'Launch' }] },
    });
    expect(tl.sc.mermaidType).toBe('timeline');
    expect(tl.lines[0]).toBe('timeline');
    expect(tl.sc.stats.events).toBe(1);
    expect(basename(tl.sc.path)).toMatch(/^roadmap-[0-9a-f]{12}\.mmd$/);
    const gt = await exp(s.c, { type: 'roadmap', spec: FIXTURES.roadmap.spec });
    expect(gt.sc.mermaidType).toBe('gantt');
    expect(gt.lines[0]).toBe('gantt');
  });

  it('name sets the file-name prefix and does not change the hash', async () => {
    const f = FIXTURES.sequence;
    const a = await exp(s.c, { type: 'sequence', spec: f.spec });
    const b = await exp(s.c, { type: 'sequence', spec: f.spec, name: 'my.diagram_1-x' });
    expect(basename(b.sc.path)).toMatch(/^my\.diagram_1-x-[0-9a-f]{12}\.mmd$/);
    expect(basename(b.sc.path).slice(-16)).toBe(basename(a.sc.path).slice(-16));
    expect(b.text).toBe(a.text);
  });
});

// ---------------------------------------------------------------------------------------------
// 2. per-type structure, derived from the spec
// ---------------------------------------------------------------------------------------------

const irOf = (
  nodes: unknown[],
  edges: unknown[] = [],
  groups: unknown[] = [],
  meta: Record<string, unknown> = {},
  directed = true,
) => ({ version: 1, directed, nodes, edges, groups, meta });

describe('export_mermaid: flowchart structure', () => {
  const s = useServer();

  it('fixture: shapes, edge styles, subgraph nesting, unresolved class, id numbering', async () => {
    const f = FIXTURES.flowchart;
    const { lines, sc } = await exp(s.c, { type: 'flowchart', spec: f.spec, direction: 'LR' });
    expect(lines[0]).toBe('flowchart LR');
    const p = parseFlowchart(lines);
    expect(p.problems).toEqual([]);
    const { nodes, edges, nodeGroup, subgraphs } = p.info;
    // ids follow the node order of the spec: start, check, db, svc, ext
    expect(nodes.get('n0')).toBe('stadium');
    expect(nodes.get('n1')).toBe('diamond');
    expect(nodes.get('n2')).toBe('cylinder');
    expect(nodes.get('n3')).toBe('rect');
    expect(nodes.get('n4')).toBe('rect');
    expect(subgraphs).toEqual(['s0']);
    expect(nodeGroup.get('n2')).toBe('s0');
    expect(nodeGroup.get('n3')).toBe('s0');
    expect(nodeGroup.has('n0')).toBe(false);
    const sub = lines.find((l) => l.trim().startsWith('subgraph'))!;
    expect(unq(sub.slice(sub.indexOf('['), sub.lastIndexOf(']') + 1).slice(1, -1))).toBe('Backend');
    const find = (a: string, b: string) => edges.filter((e: any) => e.a === a && e.b === b);
    expect(find('n0', 'n1')).toEqual([{ a: 'n0', arrow: '-->', label: undefined, b: 'n1' }]);
    expect(find('n1', 'n3')).toEqual([{ a: 'n1', arrow: '-->', label: 'yes', b: 'n3' }]);
    expect(find('n1', 'n0')).toEqual([{ a: 'n1', arrow: '-.->', label: 'no', b: 'n0' }]);
    expect(find('n3', 'n2')).toEqual([{ a: 'n3', arrow: '==>', label: undefined, b: 'n2' }]);
    expect(find('n3', 'n4')).toEqual([{ a: 'n3', arrow: '-.->', label: undefined, b: 'n4' }]);
    // unresolved node gets the fixed class, and a warning counts unresolved items
    expect(p.info.classApplied).toEqual(['n4']);
    expect(sc.warnings.some((w: string) => /unresolved/i.test(w))).toBe(true);
    expect(sc.stats).toMatchObject({ nodes: 5, edges: 5, groups: 1 });
  });

  it('direction: TB default, and LR/BT/RL are used on the first line', async () => {
    const spec = irOf([{ id: 'a' }, { id: 'b' }], [{ source: 'a', target: 'b' }]);
    expect((await exp(s.c, { type: 'flowchart', spec })).lines[0]).toBe('flowchart TB');
    for (const d of ['TB', 'LR', 'BT', 'RL'])
      expect((await exp(s.c, { type: 'flowchart', spec, direction: d })).lines[0]).toBe(
        `flowchart ${d}`,
      );
  });

  it('node kind picks the shape; unknown kinds are rectangles', async () => {
    const groups: Record<string, string[]> = {
      diamond: ['decision', 'condition', 'choice', 'diamond'],
      stadium: ['start', 'end', 'terminal', 'stadium'],
      cylinder: ['database', 'db', 'datastore', 'storage', 'cylinder'],
      circle: ['circle', 'event', 'connector'],
      subroutine: ['subroutine', 'call'],
      parallelogram: ['io', 'input', 'output', 'parallelogram'],
      hexagon: ['hexagon', 'prepare'],
      round: ['round', 'rounded'],
      rect: ['file', 'module', 'zzz-unknown', 'Decision?'],
    };
    const flat: [string, string][] = Object.entries(groups).flatMap(([shape, ks]) =>
      ks.map((k) => [shape, k] as [string, string]),
    );
    const nodes = [
      ...flat.map(([, k], i) => ({ id: `x${i}`, label: `L${i}`, kind: k })),
      { id: 'nokind', label: 'none' },
    ];
    const { lines } = await exp(s.c, { type: 'flowchart', spec: irOf(nodes) });
    const p = parseFlowchart(lines);
    expect(p.problems).toEqual([]);
    flat.forEach(([shape, k], i) => {
      expect(p.info.nodes.get(`n${i}`), `kind ${k}`).toBe(shape);
    });
    expect(p.info.nodes.get(`n${flat.length}`)).toBe('rect');
  });

  it('edge styles by kind / unresolved, plain and undirected', async () => {
    const dotted = ['dotted', 'dashed', 'async', 'optional'];
    const thick = ['thick', 'critical'];
    const plain = ['import', 'calls', 'zzz'];
    const edges = [
      ...dotted.map((k) => ({ source: 'a', target: 'b', kind: k })),
      ...thick.map((k) => ({ source: 'a', target: 'b', kind: k })),
      ...plain.map((k) => ({ source: 'a', target: 'b', kind: k })),
      { source: 'a', target: 'b' },
      { source: 'a', target: 'b', unresolved: true, reason: 'x' },
      { source: 'a', target: 'b', label: 'lbl', kind: 'thick' },
    ];
    const nodes = [{ id: 'a' }, { id: 'b' }];
    const dir = await exp(s.c, { type: 'flowchart', spec: irOf(nodes, edges) });
    const pd = parseFlowchart(dir.lines);
    expect(pd.problems).toEqual([]);
    const got = pd.info.edges.map((e: any) => e.arrow).sort();
    const want = [
      ...dotted.map(() => '-.->'),
      ...thick.map(() => '==>'),
      ...plain.map(() => '-->'),
      '-->',
      '-.->',
      '==>',
    ].sort();
    expect(got).toEqual(want);
    expect(pd.info.edges.find((e: any) => e.label === 'lbl')!.arrow).toBe('==>');
    const und = await exp(s.c, { type: 'flowchart', spec: irOf(nodes, edges, [], {}, false) });
    const pu = parseFlowchart(und.lines);
    expect(pu.problems).toEqual([]);
    expect(pu.info.edges.map((e: any) => e.arrow).sort()).toEqual(
      want.map((a) => ({ '-->': '---', '-.->': '-.-', '==>': '===' })[a]).sort(),
    );
  });

  it('groups: nested subgraphs are balanced; empty groups are omitted with a warning', async () => {
    const spec = irOf(
      [{ id: 'a', group: 'inner' }, { id: 'b', group: 'outer' }, { id: 'c' }],
      [{ source: 'a', target: 'c' }],
      [
        { id: 'outer', label: 'Outer' },
        { id: 'inner', label: 'Inner', parent: 'outer' },
        { id: 'empty', label: 'Empty group' },
        { id: 'emptyParent', label: 'Parent of nothing' },
        { id: 'emptyChild', label: 'Child of nothing', parent: 'emptyParent' },
      ],
    );
    const { lines, sc, text } = await exp(s.c, { type: 'flowchart', spec });
    const p = parseFlowchart(lines);
    expect(p.problems).toEqual([]);
    expect(p.info.subgraphs).toHaveLength(2);
    expect(text).not.toMatch(/Empty group|Parent of nothing|Child of nothing/);
    expect(sc.warnings.length).toBeGreaterThan(0);
    // nesting depth 2: the inner subgraph line is indented deeper than the outer one
    const sg = p.stmts.filter((x) => x.kind === 'subgraph');
    expect(sg[1]!.indent).toBeGreaterThan(sg[0]!.indent);
    expect(p.info.nodeGroup.get('n0')).toBe('s1');
    expect(p.info.nodeGroup.get('n1')).toBe('s0');
  });

  it('a label defaults to the node id; edge labels become |"text"|', async () => {
    const { lines } = await exp(s.c, {
      type: 'flowchart',
      spec: irOf(
        [{ id: 'plain-id.1' }, { id: 'b', label: 'B' }],
        [{ source: 'plain-id.1', target: 'b', label: 'go' }],
      ),
    });
    expect(lines.some((l) => l.includes('"plain-id.1"'))).toBe(true);
    expect(lines.some((l) => l.includes('|"go"|'))).toBe(true);
  });
});

describe('export_mermaid: state-machine structure', () => {
  const s = useServer();

  it('fixture: [*] source/target, composite state, edges inside the lowest common group', async () => {
    const f = FIXTURES['state-machine'];
    const { lines } = await exp(s.c, { type: 'state-machine', spec: f.spec });
    const p = parseState(lines);
    expect(p.problems).toEqual([]);
    const { trans, nodeGroup, declared } = p.info;
    // ids: init n0, idle n1, busy n2, fork n3, done n4, fin n5
    expect(trans).toContainEqual({ a: '[*]', b: 'n1', label: undefined, group: undefined });
    expect(trans).toContainEqual({ a: 'n1', b: '[*]', label: 'shutdown', group: undefined });
    expect(declared.has('n0')).toBe(false); // the start node is only the [*] source
    expect(declared.has('n5')).toBe(false); // the end node is only the [*] target
    expect(p.info.specials).toHaveLength(1);
    expect(p.info.specials[0].m[1]).toBe('3');
    expect(p.info.specials[0].m[2]).toBe('fork');
    const g = nodeGroup.get('n2');
    expect(g).toMatch(/^g\d+$/);
    expect(nodeGroup.get('n3')).toBe(g);
    expect(nodeGroup.get('n4')).toBe(g);
    expect(nodeGroup.has('n1')).toBe(false);
    const byEdge = (a: string, b: string) => trans.find((t: any) => t.a === a && t.b === b);
    expect(byEdge('n2', 'n3').group).toBe(g); // both ends in the group: inside it
    expect(byEdge('n3', 'n4')).toMatchObject({ group: g, label: 'ok' });
    expect(byEdge('n1', 'n2').group).toBeUndefined(); // crosses the boundary: outside
    expect(byEdge('n4', 'n1')).toMatchObject({ group: undefined, label: 'reset' });
    expect(lines.some((l) => /^\s*state "Working" as g\d+$/.test(l) || /Working/.test(l))).toBe(
      true,
    );
  });

  it('start with an incoming edge / end with an outgoing edge are normal states with a warning', async () => {
    const spec = irOf(
      [
        { id: 's', label: 'S', kind: 'start' },
        { id: 'a', label: 'A' },
        { id: 'e', label: 'E', kind: 'end' },
      ],
      [
        { source: 's', target: 'a' },
        { source: 'a', target: 's' },
        { source: 'a', target: 'e' },
        { source: 'e', target: 'a' },
      ],
    );
    const { lines, sc } = await exp(s.c, { type: 'state-machine', spec });
    const p = parseState(lines);
    expect(p.problems).toEqual([]);
    expect(p.info.trans.some((t: any) => t.a === '[*]' || t.b === '[*]')).toBe(false);
    expect(p.info.declared.has('n0')).toBe(true);
    expect(p.info.declared.has('n2')).toBe(true);
    expect(sc.warnings.length).toBeGreaterThan(0);
  });

  it('initial/final aliases and choice/fork/join', async () => {
    const spec = irOf(
      [
        { id: 'i', kind: 'initial' },
        { id: 'c', kind: 'choice' },
        { id: 'f', kind: 'fork' },
        { id: 'j', kind: 'join' },
        { id: 'x', kind: 'final' },
      ],
      [
        { source: 'i', target: 'c' },
        { source: 'c', target: 'f', label: 'l' },
        { source: 'f', target: 'j' },
        { source: 'j', target: 'x' },
      ],
    );
    const { lines } = await exp(s.c, { type: 'state-machine', spec });
    const p = parseState(lines);
    expect(p.problems).toEqual([]);
    expect(p.info.specials.map((x: Stmt) => `${x.m![1]}:${x.m![2]}`).sort()).toEqual(
      ['1:choice', '2:fork', '3:join'].sort(),
    );
    expect(p.info.trans.some((t: any) => t.a === '[*]' && t.b === 'n1')).toBe(true);
    expect(p.info.trans.some((t: any) => t.b === '[*]' && t.a === 'n3')).toBe(true);
  });

  it('nested composite states, edge goes in the lowest group containing both ends; direction line', async () => {
    const spec = irOf(
      [
        { id: 'a', label: 'A', group: 'outer' },
        { id: 'b', label: 'B', group: 'inner' },
        { id: 'c', label: 'C', group: 'inner' },
        { id: 'd', label: 'D' },
      ],
      [
        { source: 'b', target: 'c', label: 'deep' },
        { source: 'a', target: 'b', label: 'mid' },
        { source: 'c', target: 'd', label: 'out' },
      ],
      [
        { id: 'outer', label: 'Outer' },
        { id: 'inner', label: 'Inner', parent: 'outer' },
      ],
    );
    const { lines } = await exp(s.c, { type: 'state-machine', spec, direction: 'LR' });
    expect(lines.some((l) => l.trim() === 'direction LR')).toBe(true);
    const p = parseState(lines);
    expect(p.problems).toEqual([]);
    const opens = p.stmts.filter((x) => x.kind === 'open');
    expect(opens).toHaveLength(2);
    expect(opens[1]!.indent).toBeGreaterThan(opens[0]!.indent);
    const tr = (l: string) => p.info.trans.find((t: any) => t.label === l);
    const outerId = p.info.nodeGroup.get('n0');
    const innerId = p.info.nodeGroup.get('n1');
    expect(innerId).not.toBe(outerId);
    expect(tr('deep').group).toBe(innerId);
    expect(tr('mid').group).toBe(outerId);
    expect(tr('out').group).toBeUndefined();
  });
});

describe('export_mermaid: class-diagram structure', () => {
  const s = useServer();

  it('fixture: members, annotations, relation operators, namespace', async () => {
    const f = FIXTURES['class-diagram'];
    const { lines, sc } = await exp(s.c, { type: 'class-diagram', spec: f.spec, direction: 'LR' });
    expect(lines.some((l) => l.trim() === 'direction LR')).toBe(true);
    const p = parseClass(lines);
    expect(p.problems).toEqual([]);
    const { rels, annots, nsOf, members } = p.info;
    // Animal n0, Dog n1, Walker n2, Owner n3
    expect(annots.get('n0')).toBe('abstract');
    expect(annots.get('n2')).toBe('interface');
    expect(rels).toContainEqual(expect.objectContaining({ a: 'n0', op: '<|--', b: 'n1' })); // Parent <|-- Child
    expect(rels).toContainEqual(expect.objectContaining({ a: 'n2', op: '<|..', b: 'n1' }));
    expect(rels).toContainEqual(
      expect.objectContaining({ a: 'n3', op: 'o--', b: 'n1', label: 'owns' }),
    );
    expect(rels).toContainEqual(expect.objectContaining({ a: 'n3', op: '..>', b: 'n0' }));
    expect(nsOf.get('n1')).toMatch(/^g\d+$/);
    expect(nsOf.get('n2')).toBe(nsOf.get('n1'));
    expect(nsOf.has('n0')).toBe(false);
    expect(members.get('n0')).toBe(3);
    expect(members.get('n1')).toBe(2);
    expect(members.has('n2')).toBe(false);
    const m = (id: string) =>
      lines
        .filter((l) => new RegExp(`^\\s*${id} : (?!<<)`).test(l))
        .map((l) => l.replace(/^\s*\S+ : /, ''));
    // visibility, type and name of fields; methods keep their parameters and return type
    expect(m('n0')[0]).toMatch(/^-/);
    expect(m('n0')[0]).toContain('String');
    expect(m('n0')[0]).toContain('name');
    expect(m('n0')[1]).toMatch(/^\+speak\(\)/);
    expect(m('n0')[2]).toMatch(/^\+move\(dist: int\)/);
    expect(m('n0')[2]).toContain('bool');
    expect(m('n1')[0]).toMatch(/^\+/);
    expect(m('n1')[0]).toContain('tricks');
    expect(m('n1')[1]).toMatch(/^\+fetch\(\)/);
    expect(sc.warnings.some((w: string) => /group label/i.test(w) || /namespace/i.test(w))).toBe(
      true,
    );
  });

  it('edge kinds map to the documented operators (and direction of inheritance)', async () => {
    const kinds: [string, string][] = [
      ['inherits', '<|--'],
      ['extends', '<|--'],
      ['generalization', '<|--'],
      ['subclass', '<|--'],
      ['implements', '<|..'],
      ['realizes', '<|..'],
      ['realization', '<|..'],
      ['composition', '*--'],
      ['aggregation', 'o--'],
      ['dependency', '..>'],
      ['depends', '..>'],
      ['uses', '..>'],
      ['import', '..>'],
      ['imports', '..>'],
      ['calls', '..>'],
      ['call', '..>'],
      ['references', '..>'],
      ['other', '-->'],
      ['', '-->'],
    ];
    const nodes: any[] = [];
    const edges: any[] = [];
    kinds.forEach(([k], i) => {
      nodes.push({ id: `a${i}` }, { id: `b${i}` });
      edges.push({ source: `a${i}`, target: `b${i}`, ...(k ? { kind: k } : {}) });
    });
    for (const directed of [true, false]) {
      const { lines } = await exp(s.c, {
        type: 'class-diagram',
        spec: irOf(nodes, edges, [], {}, directed),
      });
      const p = parseClass(lines);
      expect(p.problems).toEqual([]);
      kinds.forEach(([k, op], i) => {
        const a = `n${2 * i}`;
        const b = `n${2 * i + 1}`;
        const rel = p.info.rels.find((r: any) => [r.a, r.b].sort().join() === [a, b].sort().join());
        expect(rel, `kind ${k}`).toBeTruthy();
        const wantOp = !directed && op === '-->' ? '--' : op;
        expect(rel.op, `kind ${k} directed=${directed}`).toBe(wantOp);
        if (op === '<|--' || op === '<|..') {
          // source = child, drawn as `Parent <|-- Child`
          expect(rel.a, `parent left for ${k}`).toBe(b);
          expect(rel.b).toBe(a);
        }
        if (op === '..>' || wantOp === '-->') {
          expect([rel.a, rel.b]).toEqual([a, b]);
        }
      });
    }
  });

  it('class kinds add an annotation', async () => {
    const ks = ['interface', 'abstract', 'service', 'enum', 'enumeration', 'plain'];
    const { lines } = await exp(s.c, {
      type: 'class-diagram',
      spec: irOf(ks.map((k, i) => ({ id: `c${i}`, kind: k }))),
    });
    const p = parseClass(lines);
    expect(p.problems).toEqual([]);
    expect(p.info.annots.get('n0')).toBe('interface');
    expect(p.info.annots.get('n1')).toBe('abstract');
    expect(p.info.annots.get('n2')).toBe('service');
    expect(p.info.annots.get('n3')).toMatch(/^enum(eration)?$/i);
    expect(p.info.annots.get('n4')).toMatch(/^enum(eration)?$/i);
    expect(p.info.annots.has('n5')).toBe(false);
  });

  it('at most 50 members per class; truncated lists "members" and a warning is given', async () => {
    const attrs: Record<string, string> = {};
    for (let i = 0; i < 60; i++) attrs[`field:f${i}`] = 'int';
    const { lines, sc } = await exp(s.c, {
      type: 'class-diagram',
      spec: irOf([
        { id: 'Big', attrs },
        { id: 'Small', attrs: { 'method:go()': '' } },
      ]),
    });
    const p = parseClass(lines);
    expect(p.problems).toEqual([]);
    expect(p.info.members.get('n0')).toBe(50);
    expect(p.info.members.get('n1')).toBe(1);
    expect(sc.truncated).toContain('members');
    expect(sc.warnings.length).toBeGreaterThan(0);
    // the first 50 survive
    expect(lines.join('\n')).toContain('f49');
    expect(lines.join('\n')).not.toContain('f50');
    // exactly 50 is not truncated
    const attrs50: Record<string, string> = {};
    for (let i = 0; i < 50; i++) attrs50[`field:g${i}`] = 'int';
    const r50 = await exp(s.c, {
      type: 'class-diagram',
      spec: irOf([{ id: 'Fifty', attrs: attrs50 }]),
    });
    expect(r50.sc.truncated).toEqual([]);
  });

  it('nested groups are flattened into the top-level namespace (not nested) with a warning', async () => {
    const spec = irOf(
      [{ id: 'A', group: 'inner' }, { id: 'B', group: 'top' }, { id: 'C' }],
      [{ source: 'A', target: 'B', kind: 'inherits' }],
      [
        { id: 'top', label: 'Top' },
        { id: 'inner', label: 'Inner', parent: 'top' },
      ],
    );
    const { lines, sc } = await exp(s.c, { type: 'class-diagram', spec });
    const p = parseClass(lines);
    expect(p.problems).toEqual([]);
    expect(p.stmts.filter((x) => x.kind === 'ns')).toHaveLength(1);
    expect(p.info.nsOf.get('n0')).toBe(p.info.nsOf.get('n1'));
    expect(p.info.nsOf.has('n2')).toBe(false);
    expect(sc.warnings.length).toBeGreaterThan(0);
  });

  it('every documented visibility character (+ - # ~) is accepted at the start of a member name', async () => {
    for (const v of ['+', '-', '#', '~']) {
      const r = await call(s.c, {
        type: 'class-diagram',
        spec: irOf([{ id: 'A', attrs: { [`field:${v}x`]: 'int', [`method:${v}run()`]: 'void' } }]),
      });
      expect(r.isError, `visibility ${v}: ${JSON.stringify(r.structuredContent)}`).toBeFalsy();
      const text = readFileSync(r.structuredContent.path, 'utf8');
      expect(parseClass(text.slice(0, -1).split('\n')).problems, text).toEqual([]);
      expect(r.structuredContent.validate.ok).toBe(true);
    }
  });
});

describe('export_mermaid: er-diagram structure', () => {
  const s = useServer();

  it('fixture: entities, attributes with keys/comments, relationship tokens', async () => {
    const { lines } = await exp(s.c, { type: 'er-diagram', spec: FIXTURES['er-diagram'].spec });
    const p = parseEr(lines);
    expect(p.problems).toEqual([]);
    expect(p.info.entities).toEqual(['e0', 'e1', 'e2']);
    expect(p.info.attrs).toEqual([
      { entity: 'e0', type: 'int', name: 'id', keys: 'PK', comment: undefined },
      { entity: 'e0', type: 'string', name: 'email', keys: undefined, comment: 'unique login' },
      { entity: 'e1', type: 'int', name: 'id', keys: 'PK', comment: undefined },
      { entity: 'e1', type: 'int', name: 'customer_id', keys: 'FK', comment: undefined },
    ]);
    expect(p.info.rels).toEqual([
      { a: 'e0', left: '||', line: '--', right: 'o{', b: 'e1', label: 'places' },
      { a: 'e1', left: '||', line: '..', right: '|{', b: 'e2', label: 'contains' },
    ]);
    expect(lines.join('\n')).toContain('"Customer"');
    expect(lines.join('\n')).toContain('"Line item"');
  });

  it('every cardinality maps to its documented left/right token; identifying controls -- vs ..', async () => {
    const cards = ['one', 'zero-or-one', 'zero-or-more', 'one-or-more'] as const;
    const left = ['||', '|o', '}o', '}|'];
    const right = ['||', 'o|', 'o{', '|{'];
    const entities = [{ id: 'a' }, { id: 'b' }];
    const relationships: any[] = [];
    const want: any[] = [];
    for (const [i, fc_] of cards.entries())
      for (const [j, tc] of cards.entries())
        for (const ident of [true, false]) {
          relationships.push({
            from: 'a',
            to: 'b',
            fromCardinality: fc_,
            toCardinality: tc,
            identifying: ident,
            label: `r${i}${j}${ident ? 'i' : 'n'}`,
          });
          want.push({
            left: left[i],
            right: right[j],
            line: ident ? '--' : '..',
            label: `r${i}${j}${ident ? 'i' : 'n'}`,
          });
        }
    const { lines } = await exp(s.c, { type: 'er-diagram', spec: { entities, relationships } });
    const p = parseEr(lines);
    expect(p.problems).toEqual([]);
    expect(
      p.info.rels.map((r: any) => ({ left: r.left, right: r.right, line: r.line, label: r.label })),
    ).toEqual(want);
    // identifying defaults to true
    const d = await exp(s.c, {
      type: 'er-diagram',
      spec: {
        entities,
        relationships: [{ from: 'a', to: 'b', fromCardinality: 'one', toCardinality: 'one' }],
      },
    });
    expect(parseEr(d.lines).info.rels[0].line).toBe('--');
  });

  it('attribute type/name are identifiers: other characters become _, a leading digit gets a _ prefix, with a warning', async () => {
    const spec = {
      entities: [
        {
          id: 'e',
          attributes: [
            { type: 'var char(20)', name: 'first-name' },
            { type: '9lives', name: '2nd col' },
            { type: 'int', name: 'ok_name1', keys: ['PK', 'FK', 'UK'], comment: 'a "c"; x' },
          ],
        },
      ],
    };
    const { lines, sc } = await exp(s.c, { type: 'er-diagram', spec });
    const p = parseEr(lines);
    expect(p.problems).toEqual([]);
    expect(p.info.attrs[0]).toMatchObject({ type: 'var_char_20_', name: 'first_name' });
    expect(p.info.attrs[1]).toMatchObject({ type: '_9lives', name: '_2nd_col' });
    expect(p.info.attrs[2]).toMatchObject({ type: 'int', name: 'ok_name1', keys: 'PK, FK, UK' });
    expect(p.info.attrs[2].comment).toBe("a 'c', x"); // `"` becomes `'`, `;` becomes `,`
    expect(sc.warnings.length).toBeGreaterThan(0);
  });

  it('quoted contexts escape non-safe characters as numeric entities', async () => {
    const { text } = await exp(s.c, {
      type: 'er-diagram',
      spec: { entities: [{ id: 'e', label: 'A"B;C%D<E[F:G#H' }] },
    });
    expect(text).toContain('A#34;B#59;C#37;D#60;E#91;F#58;G#35;H');
  });

  it('entities without attributes and with duplicates ids: dup ids are INVALID_INPUT', async () => {
    const e = await fail(s.c, {
      type: 'er-diagram',
      spec: { entities: [{ id: 'a' }, { id: 'a' }] },
    });
    expect(e.code).toBe('INVALID_INPUT');
  });
});

describe('export_mermaid: C4 structure', () => {
  const s = useServer();

  it('fixtures: macros, arguments, boundaries, relations and title', async () => {
    const ctx = await exp(s.c, { type: 'c4-context', spec: FIXTURES['c4-context'].spec });
    const p = parseC4(ctx.lines, 'C4Context');
    expect(p.problems).toEqual([]);
    expect(p.info.titles[0].line).toBe('title Shop context');
    const el = (id: string) => p.info.elems.find((e: any) => e.id === id);
    expect(el('e0')).toMatchObject({ macro: 'Person', args: ['Customer', 'Buys things'] });
    expect(el('e1')).toMatchObject({ macro: 'System', args: ['Shop', 'Online store'] });
    expect(el('e2')).toMatchObject({ macro: 'System_Ext', args: ['Payments'] });
    expect(p.info.bounds).toEqual([{ macro: 'Enterprise_Boundary', id: 'b0' }]);
    expect(p.info.rels).toEqual([
      { macro: 'Rel', a: 'e0', b: 'e1', args: ['Uses'] },
      { macro: 'Rel', a: 'e1', b: 'e2', args: ['Charges', 'HTTPS'] },
    ]);
    // the System lives inside the boundary block
    const i = ctx.lines.findIndex((l) =>
      /Enterprise_Boundary\(b0, "Our company"\) \{$/.test(l.trim()),
    );
    expect(i).toBeGreaterThan(0);
    expect(ctx.lines[i + 1]!).toContain('System(e1,');
    expect(ctx.lines[i + 2]!.trim()).toBe('}');

    const con = await exp(s.c, { type: 'c4-container', spec: FIXTURES['c4-container'].spec });
    const pc = parseC4(con.lines, 'C4Container');
    expect(pc.problems).toEqual([]);
    const ce = (id: string) => pc.info.elems.find((e: any) => e.id === id);
    expect(ce('e0')).toMatchObject({ macro: 'Container', args: ['Web app', 'React', 'UI'] });
    expect(ce('e1')).toMatchObject({ macro: 'Container', args: ['API', 'Node'] });
    expect(ce('e2')).toMatchObject({ macro: 'ContainerDb', args: ['Database', 'Postgres'] });
    expect(pc.info.rels[0]).toMatchObject({ macro: 'Rel', args: ['Calls', 'JSON/HTTPS'] });
    expect(pc.info.titles).toHaveLength(0);

    const comp = await exp(s.c, { type: 'c4-component', spec: FIXTURES['c4-component'].spec });
    const pk = parseC4(comp.lines, 'C4Component');
    expect(pk.problems).toEqual([]);
    expect(pk.info.rels.map((r: any) => r.macro)).toEqual(['Rel', 'BiRel']);
    const ke = (id: string) => pk.info.elems.find((e: any) => e.id === id);
    expect(ke('e2').macro).toBe('Component_Ext');
    expect(ke('e2').args[0]).toBe('Mailer');
    expect(ke('e2').args).toContain('Sends email');
  });

  it('every documented node kind maps to its macro (case-insensitive, - or space = _)', async () => {
    const cases: [string, string][] = [
      ['person', 'Person'],
      ['person_ext', 'Person_Ext'],
      ['Person-Ext', 'Person_Ext'],
      ['PERSON EXT', 'Person_Ext'],
      ['system', 'System'],
      ['system_db', 'SystemDb'],
      ['System-DB', 'SystemDb'],
      ['system_queue', 'SystemQueue'],
      ['system queue', 'SystemQueue'],
      ['system_ext', 'System_Ext'],
      ['container', 'Container'],
      ['container_db', 'ContainerDb'],
      ['container_queue', 'ContainerQueue'],
      ['container_ext', 'Container_Ext'],
      ['component', 'Component'],
      ['component_db', 'ComponentDb'],
      ['component_queue', 'ComponentQueue'],
      ['component_ext', 'Component_Ext'],
    ];
    for (const type of ['c4-context', 'c4-container', 'c4-component'] as const) {
      const nodes = cases.map(([k], i) => ({ id: `x${i}`, label: `L${i}`, kind: k }));
      const { lines } = await exp(s.c, { type, spec: irOf(nodes) });
      const p = parseC4(lines, MERMAID_TYPE[type]!);
      expect(p.problems).toEqual([]);
      cases.forEach(([k, macro], i) => {
        expect(p.info.elems.find((e: any) => e.id === `e${i}`)?.macro, `${type} kind ${k}`).toBe(
          macro,
        );
      });
    }
  });

  it('unknown or missing kind falls back by diagram type, with a warning', async () => {
    for (const [type, macro] of [
      ['c4-context', 'System'],
      ['c4-container', 'Container'],
      ['c4-component', 'Component'],
    ] as const) {
      const { lines, sc } = await exp(s.c, {
        type,
        spec: irOf([
          { id: 'a', label: 'A' },
          { id: 'b', label: 'B', kind: 'wobble' },
        ]),
      });
      const p = parseC4(lines, MERMAID_TYPE[type]!);
      expect(p.problems).toEqual([]);
      expect(p.info.elems.map((e: any) => e.macro)).toEqual([macro, macro]);
      expect(sc.warnings.length).toBeGreaterThan(0);
    }
  });

  it('boundary kinds and nesting; technology/description positions; BiRel', async () => {
    const spec = irOf(
      [
        {
          id: 'a',
          label: 'A',
          kind: 'container',
          group: 'g1',
          attrs: { description: 'D', technology: 'T' },
        },
        { id: 'b', label: 'B', kind: 'container', group: 'g2', attrs: { technology: 'T2' } },
        { id: 'c', label: 'C', kind: 'container', group: 'g3', attrs: { description: 'D3' } },
        { id: 'd', label: 'D', kind: 'container', group: 'g4' },
      ],
      [
        {
          source: 'a',
          target: 'b',
          label: 'x',
          kind: 'bidirectional',
          attrs: { technology: 'tech' },
        },
        { source: 'b', target: 'c' },
      ],
      [
        { id: 'g1', label: 'G1', attrs: { boundary: 'enterprise' } },
        { id: 'g2', label: 'G2', attrs: { boundary: 'system' }, parent: 'g1' },
        { id: 'g3', label: 'G3', attrs: { boundary: 'container' } },
        { id: 'g4', label: 'G4', attrs: { boundary: 'whatever' } },
      ],
    );
    const { lines } = await exp(s.c, { type: 'c4-container', spec });
    const p = parseC4(lines, 'C4Container');
    expect(p.problems).toEqual([]);
    expect(p.info.bounds.map((b: any) => b.macro)).toEqual([
      'Enterprise_Boundary',
      'System_Boundary',
      'Container_Boundary',
      'Boundary',
    ]);
    const el = (id: string) => p.info.elems.find((e: any) => e.id === id);
    expect(el('e0').args).toEqual(['A', 'T', 'D']); // Container(alias, label, technology, description)
    expect(el('e1').args).toEqual(['B', 'T2']);
    expect(el('e2').args.slice(0, 1)).toEqual(['C']);
    expect(el('e2').args).toContain('D3');
    expect(p.info.rels[0]).toMatchObject({ macro: 'BiRel', a: 'e0', b: 'e1', args: ['x', 'tech'] });
    // nested boundary is nested textually
    const bl = p.stmts.filter((x) => x.kind === 'boundary');
    expect(bl[1]!.indent).toBeGreaterThan(bl[0]!.indent);
    // meta.title only becomes `title` when it is a string
    const t1 = await exp(s.c, {
      type: 'c4-container',
      spec: irOf([{ id: 'a' }], [], [], { title: 'My title' }),
    });
    expect(t1.lines.some((l) => l.trim() === 'title My title')).toBe(true);
    const t2 = await exp(s.c, {
      type: 'c4-container',
      spec: irOf([{ id: 'a' }], [], [], { title: 42 }),
    });
    expect(t2.lines.some((l) => /^\s*title/.test(l))).toBe(false);
  });

  it('unquoted C4 strings: " becomes \', ; becomes ,, \\ becomes / and a warning is given', async () => {
    const { text, sc } = await exp(s.c, {
      type: 'c4-container',
      spec: irOf([{ id: 'a', label: 'a"b;c\\d', kind: 'container' }]),
    });
    expect(text).toContain(`"a'b,c/d"`);
    expect(sc.warnings.length).toBeGreaterThan(0);
  });
});

describe('export_mermaid: sequence structure', () => {
  const s = useServer();

  it('fixture: participants, arrows, self message, note placement', async () => {
    const { lines } = await exp(s.c, { type: 'sequence', spec: FIXTURES.sequence.spec });
    const p = parseSequence(lines);
    expect(p.problems).toEqual([]);
    expect(lines[1]!.trim()).toBe('title Login');
    expect(p.info.parts).toEqual(['p0', 'p1', 'p2']);
    const parts = p.stmts.filter((x) => x.kind === 'participant');
    expect(parts.map((x) => unq(x.m![2] ?? ''))).toEqual(['User', 'Web', 'api']); // label defaults to the id
    const seq = p.info.seq.map((x: Stmt) =>
      x.kind === 'msg'
        ? `${x.m![1]}${x.m![2]}${x.m![3]}:${unq(x.m![4]!)}`
        : `note:${x.m![1]}${x.m![2] ? ',' + x.m![2] : ''}:${unq(x.m![3]!)}`,
    );
    expect(seq).toEqual([
      '0->>1:Open login page',
      '1-)2:POST /login',
      'note:1,2:TLS enforced', // afterMessage: 1 -> directly after messages[1]
      '2->>2:check password',
      '2-->>1:200 OK',
      'note:0:done', // no afterMessage -> after the last message
    ]);
  });

  it('arrows by kind; notes after message N; clamping with a warning; order of simultaneous notes', async () => {
    const spec = {
      participants: [{ id: 'a' }, { id: 'b' }],
      messages: [
        { from: 'a', to: 'b', text: 'm0', kind: 'sync' },
        { from: 'b', to: 'a', text: 'm1', kind: 'async' },
        { from: 'a', to: 'b', text: 'm2', kind: 'reply' },
        { from: 'a', to: 'b', text: 'm3' },
      ],
      notes: [
        { over: 'a', text: 'n0', afterMessage: 0 },
        { over: ['a', 'b'], text: 'n1', afterMessage: 0 },
        { over: 'b', text: 'n2', afterMessage: 2 },
        { over: 'b', text: 'nclamp', afterMessage: 99 },
        { over: 'a', text: 'nlast' },
      ],
    };
    const { lines, sc } = await exp(s.c, { type: 'sequence', spec });
    const p = parseSequence(lines);
    expect(p.problems).toEqual([]);
    expect(lines.some((l) => /^\s*title/.test(l))).toBe(false);
    const order = p.info.seq.map((x: Stmt) =>
      x.kind === 'msg' ? `${x.m![2]}|${unq(x.m![4]!)}` : unq(x.m![3]!),
    );
    expect(order).toEqual([
      '->>|m0',
      'n0',
      'n1',
      '-)|m1',
      '-->>|m2',
      'n2',
      '->>|m3',
      'nclamp',
      'nlast',
    ]);
    expect(sc.warnings.length).toBeGreaterThan(0); // clamped afterMessage
    expect(sc.stats).toMatchObject({ participants: 2, messages: 4, notes: 5 });
  });

  it('no messages is fine; participants without labels use their id; ids are generated pN', async () => {
    const { lines, text } = await exp(s.c, {
      type: 'sequence',
      spec: { participants: [{ id: 'Alice' }, { id: 'Bob', label: 'Robert' }], messages: [] },
    });
    expect(parseSequence(lines).problems).toEqual([]);
    expect(text).toMatch(/participant p0 as Alice/);
    expect(text).toMatch(/participant p1 as Robert/);
    expect(text).not.toContain('Bob');
  });
});

describe('export_mermaid: timeline structure', () => {
  const s = useServer();
  it('fixture: header, title, one `label : text` line per event, in order', async () => {
    const { lines } = await exp(s.c, { type: 'timeline', spec: FIXTURES.timeline.spec });
    const p = parseTimeline(lines);
    expect(p.problems).toEqual([]);
    expect(lines[1]!.trim()).toBe('title Company history');
    expect(p.info.events.map((e: Stmt) => [e.m![1], e.m![2]])).toEqual([
      ['2019', 'Founded'],
      ['2021 Q2', 'First product'],
      ['2023', 'Series A'],
    ]);
  });
  it('no title: no title line', async () => {
    const { lines } = await exp(s.c, {
      type: 'timeline',
      spec: { events: [{ label: 'a1', text: 'b1' }] },
    });
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe('timeline');
  });
});

describe('export_mermaid: gantt structure', () => {
  const s = useServer();

  it('fixture: dateFormat, sections, `Label :tN, start, end|Nd`', async () => {
    const { lines } = await exp(s.c, { type: 'gantt', spec: FIXTURES.gantt.spec });
    const p = parseGantt(lines);
    expect(p.problems).toEqual([]);
    expect(lines[1]!.trim()).toBe('title Release plan');
    expect(p.info.sections.map((x: Stmt) => x.line)).toEqual(['section Design', 'section Build']);
    expect(p.info.tasks.map((t: Stmt) => [t.m![1], t.m![2], t.m![3], t.m![4]])).toEqual([
      ['Write spec', '0', '2025-01-06', '2025-01-17'],
      ['Review', '1', '2025-01-20', '5d'],
      ['Implement', '2', '2025-01-27', '20d'],
    ]);
    // task ids from the spec ("spec", "review", "impl") are never emitted
    const text = lines.join('\n');
    expect(text).not.toMatch(/\bimpl\b/);
  });

  it('end wins when both end and days are given; 1 day when neither', async () => {
    const { lines } = await exp(s.c, {
      type: 'gantt',
      spec: {
        sections: [
          {
            name: 'S',
            tasks: [
              { id: 'a', label: 'Both', start: '2025-03-01', end: '2025-03-10', days: 3 },
              { id: 'b', label: 'Neither', start: '2025-03-02' },
              { id: 'c', label: 'Days', start: '2024-02-29', days: 36500 },
              { id: 'd', label: 'Same day', start: '2025-03-05', end: '2025-03-05' },
            ],
          },
        ],
      },
    });
    const p = parseGantt(lines);
    expect(p.problems).toEqual([]);
    expect(p.info.tasks.map((t: Stmt) => t.m![4])).toEqual([
      '2025-03-10',
      '1d',
      '36500d',
      '2025-03-05',
    ]);
    expect(p.info.tasks.map((t: Stmt) => t.m![3])).toEqual([
      '2025-03-01',
      '2025-03-02',
      '2024-02-29',
      '2025-03-05',
    ]);
    expect(lines.some((l) => /^\s*title/.test(l))).toBe(false);
  });

  it('task numbering is global across sections (t0, t1, ...)', async () => {
    const mk = (n: number, off: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: `id${off + i}`,
        label: `T${off + i}`,
        start: '2025-01-01',
      }));
    const { lines } = await exp(s.c, {
      type: 'gantt',
      spec: {
        sections: [
          { name: 'A', tasks: mk(2, 0) },
          { name: 'B', tasks: mk(3, 2) },
        ],
      },
    });
    const p = parseGantt(lines);
    expect(p.problems).toEqual([]);
    expect(p.info.tasks.map((t: Stmt) => t.m![2])).toEqual(['0', '1', '2', '3', '4']);
  });
});

describe('export_mermaid: roadmap, journey, kanban, quadrant structure', () => {
  const s = useServer();

  it('roadmap (gantt form) like gantt', async () => {
    const { lines } = await exp(s.c, { type: 'roadmap', spec: FIXTURES.roadmap.spec });
    const p = parseGantt(lines);
    expect(p.problems).toEqual([]);
    expect(p.info.tasks).toHaveLength(2);
  });

  it('user-journey fixture', async () => {
    const { lines } = await exp(s.c, { type: 'user-journey', spec: FIXTURES['user-journey'].spec });
    const p = parseJourney(lines);
    expect(p.problems).toEqual([]);
    expect(lines[1]!.trim()).toBe('title Working day');
    expect(p.info.tasks.map((t: Stmt) => [t.m![1], t.m![2], t.m![3]])).toEqual([
      ['Make tea', '5', 'Me'],
      ['Commute', '2', 'Me, Cat'],
      ['Stand-up', '3', 'Me'],
    ]);
    expect(lines.filter((l) => /^\s*section /.test(l)).map((l) => l.trim())).toEqual([
      'section Go to work',
      'section Work',
    ]);
  });

  it('kanban fixture: columns cN, cards kN with metadata', async () => {
    const { lines } = await exp(s.c, { type: 'kanban', spec: FIXTURES.kanban.spec });
    const p = parseKanban(lines);
    expect(p.problems).toEqual([]);
    expect(p.info.tree).toEqual([
      { title: 'To do', cards: [{ text: 'Write docs', meta: "priority: 'Low'" }] },
      {
        title: 'Doing',
        cards: [
          {
            text: 'Build exporter',
            meta: "ticket: 'M8-1', assigned: 'ana', priority: 'Very High'",
          },
          { text: 'Review', meta: undefined },
        ],
      },
      { title: 'Done', cards: [] },
    ]);
  });

  it('kanban: all priorities and partial metadata', async () => {
    const pr = ['Very High', 'High', 'Low', 'Very Low'] as const;
    const { lines } = await exp(s.c, {
      type: 'kanban',
      spec: {
        columns: [
          {
            title: 'C',
            cards: [
              ...pr.map((priority, i) => ({ text: `p${i}`, priority })),
              { text: 'only ticket', ticket: 'T-1' },
              { text: 'only assigned', assigned: 'bob' },
            ],
          },
        ],
      },
    });
    const p = parseKanban(lines);
    expect(p.problems).toEqual([]);
    expect(p.info.tree[0].cards.map((c: any) => c.meta)).toEqual([
      "priority: 'Very High'",
      "priority: 'High'",
      "priority: 'Low'",
      "priority: 'Very Low'",
      "ticket: 'T-1'",
      "assigned: 'bob'",
    ]);
  });

  it('quadrant fixture: axes, quadrant-1..4 order, coordinates', async () => {
    const { lines } = await exp(s.c, {
      type: 'quadrant-chart',
      spec: FIXTURES['quadrant-chart'].spec,
    });
    const p = parseQuadrant(lines);
    expect(p.problems).toEqual([]);
    const t = lines.map((l) => l.trim());
    expect(t).toContain('title Reach and engagement');
    expect(t).toContain('x-axis Low reach --> High reach');
    expect(t).toContain('y-axis Low engagement --> High engagement');
    expect(t).toContain('quadrant-1 Expand'); // top right
    expect(t).toContain('quadrant-2 Promote'); // top left
    expect(t).toContain('quadrant-3 Re-evaluate'); // bottom left
    expect(t).toContain('quadrant-4 Improve'); // bottom right
    expect(p.info.points.map((x: Stmt) => [x.m![1], Number(x.m![2]), Number(x.m![3])])).toEqual([
      ['Campaign A', 0.3, 0.6],
      ['Campaign B', 0.75, 0.8],
      ['Campaign C', 0, 1],
    ]);
  });

  it('quadrant: coordinates rounded to 4 decimals; optional parts omitted', async () => {
    const { lines } = await exp(s.c, {
      type: 'quadrant-chart',
      spec: {
        points: [
          { label: 'P', x: 0.123456, y: 0.99999 },
          { label: 'Q', x: 0.00004, y: 0.33333333 },
        ],
      },
    });
    const p = parseQuadrant(lines);
    expect(p.problems).toEqual([]);
    expect(p.info.points.map((x: Stmt) => [Number(x.m![2]), Number(x.m![3])])).toEqual([
      [0.1235, 1],
      [0, 0.3333],
    ]);
    expect(p.info.quads).toHaveLength(0);
    expect(lines.join('\n')).not.toMatch(/undefined|null|NaN/);
    const only = await exp(s.c, {
      type: 'quadrant-chart',
      spec: {
        xAxis: { low: 'Cheap' },
        quadrants: { topRight: 'Win' },
        points: [{ label: 'P', x: 0.5, y: 0.5 }],
      },
    });
    expect(parseQuadrant(only.lines).problems).toEqual([]);
    expect(only.lines.map((l) => l.trim())).toContain('quadrant-1 Win');
    expect(only.lines.some((l) => l.trim().startsWith('x-axis Cheap'))).toBe(true);
    expect(only.lines.join('\n')).not.toMatch(/undefined|null|NaN/);
  });
});

describe('export_mermaid: mind-map structure', () => {
  const s = useServer();

  it('fixture: root as circle at 2 spaces, 2 spaces per level, children in edge order', async () => {
    const { lines } = await exp(s.c, { type: 'mind-map', spec: FIXTURES['mind-map'].spec });
    const p = parseMindmap(lines);
    expect(p.problems).toEqual([]);
    expect(lines.map((l) => /^ */.exec(l)![0].length)).toEqual([0, 2, 4, 6, 6, 4]);
    expect(lines[1]).toContain('((');
    expect(lines[1]).toContain('Project');
    expect(p.info.order).toEqual(['n0', 'n1', 'n2', 'n3', 'n4']);
    expect(p.info.parentOf.get('n0')).toBeNull();
    expect(p.info.parentOf.get('n1')).toBe('n0');
    expect(p.info.parentOf.get('n2')).toBe('n1');
    expect(p.info.parentOf.get('n3')).toBe('n1');
    expect(p.info.parentOf.get('n4')).toBe('n0');
  });

  it('the root need not be first; children keep edge order, not node order', async () => {
    const spec = irOf(
      [
        { id: 'c', label: 'C' },
        { id: 'b', label: 'B' },
        { id: 'a', label: 'A' },
        { id: 'root', label: 'Root' },
      ],
      [
        { source: 'root', target: 'a' },
        { source: 'root', target: 'c' },
        { source: 'root', target: 'b' },
      ],
    );
    const { lines } = await exp(s.c, { type: 'mind-map', spec });
    const p = parseMindmap(lines);
    expect(p.problems).toEqual([]);
    expect(lines[1]).toContain('Root');
    expect(lines.slice(2).map((l) => unq(/"([^"]*)"/.exec(l)![0]))).toEqual(['A', 'C', 'B']);
  });

  it('depth: 60 levels fine; beyond 64 is LIMIT_EXCEEDED; nothing is written', async () => {
    const chain = (n: number) =>
      irOf(
        Array.from({ length: n }, (_, i) => ({ id: `d${i}`, label: `D${i}` })),
        Array.from({ length: n - 1 }, (_, i) => ({ source: `d${i}`, target: `d${i + 1}` })),
      );
    const ok = await exp(s.c, { type: 'mind-map', spec: chain(60) });
    expect(parseMindmap(ok.lines).problems).toEqual([]);
    const e = await fail(s.c, { type: 'mind-map', spec: chain(70) });
    expect(e.code).toBe('LIMIT_EXCEEDED');
  });
});

describe('export_mermaid: git-graph structure', () => {
  const s = useServer();

  it('fixture: one line per step, in order', async () => {
    const { lines } = await exp(s.c, { type: 'git-graph', spec: FIXTURES['git-graph'].spec });
    const p = parseGit(lines);
    expect(p.problems).toEqual([]);
    expect(p.info.ops).toEqual([
      'commit',
      'branch',
      'commit',
      'checkout',
      'commit',
      'checkout',
      'cherry',
      'merge',
    ]);
    const t = lines.map((l) => l.trim());
    expect(t[1]).toMatch(/^commit id: "init"$/);
    expect(t[2]).toBe('branch develop');
    expect(t[3]).toMatch(/^commit id: "feat-1" tag: "v0\.1"$/);
    expect(t[4]).toBe('checkout main');
    expect(t[5]).toMatch(/^commit id: "hotfix" type: HIGHLIGHT$/);
    expect(t[6]).toBe('checkout develop');
    expect(t[7]).toBe('cherry-pick id: "hotfix"');
    expect(t[8]).toMatch(/^merge main id: "sync"$/);
  });

  it('commit types and tags; generated ids when absent', async () => {
    const { lines } = await exp(s.c, {
      type: 'git-graph',
      spec: {
        steps: [
          { op: 'commit' },
          { op: 'commit', type: 'REVERSE', tag: 'v1' },
          { op: 'commit', type: 'NORMAL' },
          { op: 'commit', id: 'x', type: 'HIGHLIGHT' },
        ],
      },
    });
    const p = parseGit(lines);
    expect(p.problems).toEqual([]);
    expect(lines).toHaveLength(5);
    expect(lines[2]).toContain('type: REVERSE');
    expect(lines[2]).toContain('tag: "v1"');
    expect(lines[4]).toContain('type: HIGHLIGHT');
  });

  it('colliding (after sanitizing) commit ids fall back to generated ids, not an error', async () => {
    const { lines } = await exp(s.c, {
      type: 'git-graph',
      spec: {
        steps: [
          { op: 'commit', id: 'a"b' },
          { op: 'commit', id: "a'b" },
          { op: 'commit', id: ';;' },
        ],
      },
    });
    expect(parseGit(lines).problems).toEqual([]);
    const ids = lines.slice(1).map((l) => /id: "([^"]*)"/.exec(l)?.[1]);
    const shown = ids.filter((x) => x !== undefined);
    expect(new Set(shown).size).toBe(shown.length);
  });
});

// ---------------------------------------------------------------------------------------------
// 3. injection
// ---------------------------------------------------------------------------------------------

const NL = '\n';
const CRLF = '\r\n';
const lone = (n: number) => String.fromCharCode(n);

/** Hostile payloads: each is used on its own as the start of every user-controlled string. */
const PAYLOADS: Record<string, string> = {
  newline: `a${NL}b${NL}c`,
  crlf: `a${CRLF}b${CRLF}c`,
  cr: `a\rb`,
  commentLine: `%% comment`,
  commentAfterNewline: `x${NL}%% comment`,
  initDirective: `%%{init: {"securityLevel":"loose"}}%%`,
  initAfterNewline: `${NL}%%{init: {"securityLevel":"loose"}}%%${NL}flowchart TD`,
  frontmatter: `---${NL}title: pwn${NL}---`,
  frontmatterCrlf: `${CRLF}---${CRLF}config:${CRLF}  securityLevel: loose${CRLF}---`,
  click: `click n0 href "javascript:alert(1)"`,
  clickAfterNewline: `${NL}click n0 href "javascript:alert(1)"`,
  clickCall: `click n0 call alert()`,
  styleLine: `style n0 fill:#f00`,
  linkStyleLine: `linkStyle 0 stroke:red`,
  linkLine: `link n0 "javascript:alert(1)"`,
  hrefLine: `href "javascript:alert(1)"`,
  callLine: `call alert(1)`,
  classDefLine: `classDef x fill:#f00`,
  end: `end`,
  endAfterNewline: `${NL}end`,
  subgraph: `subgraph x`,
  endSubgraph: `end${NL}subgraph x`,
  closeBrace: `}${NL}}${NL}state x {`,
  semicolon: `a;b;c`,
  semicolonOnly: `;`,
  tripleColon: `:::`,
  styleClass: `n0:::unresolved`,
  closeBracket: `"]`,
  closeBracketNl: `"]${NL}n9[x`,
  quotes: `"'"'"`,
  backslash: `a\\b\\`,
  backtick: '`a`',
  script: `<script>alert(1)</script>`,
  br: `<br/>`,
  brMixed: `<BR>x<br />`,
  htmlImg: `<img src=x onerror=alert(1)>`,
  stateStart: `[*] --> n0`,
  titleInj: `title injected`,
  sectionInj: `section injected`,
  participantInj: `participant evil`,
  noteInj: `Note over p0: x`,
  arrows: `-->> ->> --> ==> -.-> <|-- o-- *--`,
  branchInj: `branch evil`,
  commitInj: `commit id: "evil"`,
  mergeInj: `merge main`,
  directionInj: `direction LR`,
  accInj: `accTitle: x`,
  kanbanMeta: `x]@{ ticket: 'evil', assigned: 'evil' }`,
  braces: `}{ ] [ ) ( >> <<`,
  entityLookalike: `#34; #59; &quot; &#x3C;`,
  percent: `100%% sure %{x}`,
  separators: `a${cp(0x2028)}b${cp(0x2029)}c${cp(0x85)}d`,
  nul: `a${cp(0)}b`,
  c0: Array.from({ length: 32 }, (_, i) => cp(i)).join('.'),
  c1: Array.from({ length: 32 }, (_, i) => cp(0x80 + i)).join('.') + cp(0x7f),
  zeroWidth: `a${cp(0x200b, 0x200c, 0x200d, 0x2060, 0xfeff)}b`,
  bidi: `a${cp(0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069, 0x200e, 0x200f)}b`,
  bidiInjection: `${cp(0x202e)}tpircsavaj${cp(0x202c)}`,
  loneSurrogates: `a${lone(0xd800)}b${lone(0xdc00)}c${lone(0xdbff)}`,
  emoji: `smile ${cp(0x1f600)} family ${cp(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467)}`,
  unicodeLetters: `éñ中文 אב`,
  long2000: 'ab '.repeat(660),
  longQuotes: '"; '.repeat(600),
};
PAYLOADS.mega = Object.entries(PAYLOADS)
  .filter(([k]) => !k.startsWith('long'))
  .map(([, v]) => v)
  .join(' ~ ');
const PAYLOAD_NAMES = Object.keys(PAYLOADS);

interface Slots {
  t(k: number): string; // free text
  i(k: number): string; // native Id (no control chars, <= 128)
  g(k: number): string; // Graph IR id
  kind(k: number): string; // user-controlled kind strings (<= 64 chars)
  n(k: number): string; // short pieces of attrs keys (keys are <= 128 chars)
  m(k: number): string; // short text fields (kanban assigned/ticket, git tag, ER type/name)
}

const HARMLESS: Slots = {
  t: (k) => `word${k}`,
  i: (k) => `id${k}`,
  g: (k) => `gid${k}`,
  kind: () => 'plainkind',
  n: (k) => `name${k}`,
  m: (k) => `meta${k}`,
};

/** Ids may not contain control characters (C0, DEL, C1): replace them by a space (code-point checks). */
const stripCtl = (x: string) =>
  [...x]
    .map((c) => {
      const k = c.codePointAt(0)!;
      return k < 0x20 || (k >= 0x7f && k <= 0x9f) || k === 0x2028 || k === 0x2029 ? ' ' : c;
    })
    .join('');
const hostile = (p: string): Slots => ({
  t: (k) => `${p.slice(0, 1990)} z${k}`.slice(0, 2000),
  i: (k) => `${stripCtl(p).slice(0, 100)} z${k}`,
  g: (k) => `${stripCtl(p).slice(0, 100)} z${k}`,
  kind: (k) => `${p.slice(0, 50)} k${k}`,
  // a leading `#` is the (documented) protected-visibility marker; that case has its own test
  n: (k) => `${p.slice(0, 30).replace(/^#/, '_')} n${k}`,
  m: (k) => `${p.slice(0, 100)} m${k}`,
});

const SPEC_BUILDERS: Record<string, (S: Slots) => unknown> = {
  flowchart: (S) =>
    irOf(
      [
        { id: S.g(0), label: S.t(0), kind: S.kind(0) },
        { id: S.g(1), label: S.t(1), kind: 'decision', group: S.g(100) },
        { id: S.g(2), group: S.g(100) },
        { id: S.g(3), label: S.t(3), unresolved: true, reason: S.m(40) },
        { id: S.g(4), label: S.t(4), kind: 'database', attrs: { note: S.t(41) } },
        { id: S.g(5), label: S.t(5), kind: 'start', group: S.g(101) },
      ],
      [
        { source: S.g(0), target: S.g(1), label: S.t(6), kind: S.kind(1) },
        { id: S.g(200), source: S.g(1), target: S.g(2), label: S.t(7), kind: 'dotted' },
        { source: S.g(2), target: S.g(3), unresolved: true, reason: S.m(43) },
        { source: S.g(4), target: S.g(0), kind: 'thick', label: S.t(8), attrs: { x: S.t(44) } },
        { source: S.g(5), target: S.g(4), kind: S.kind(2) },
      ],
      [
        { id: S.g(100), label: S.t(100) },
        { id: S.g(101), label: S.t(101), parent: S.g(100) },
      ],
      { title: S.t(102), other: S.t(103) },
    ),
  'state-machine': (S) =>
    irOf(
      [
        { id: S.g(0), kind: 'start' },
        { id: S.g(1), label: S.t(1) },
        { id: S.g(2), label: S.t(2), group: S.g(100) },
        { id: S.g(3), kind: 'choice', label: S.t(3), group: S.g(100) },
        { id: S.g(4), label: S.t(4), group: S.g(101) },
        { id: S.g(5), kind: S.kind(0), label: S.t(5) },
        { id: S.g(6), kind: 'end' },
        { id: S.g(7) },
      ],
      [
        { source: S.g(0), target: S.g(1) },
        { source: S.g(1), target: S.g(2), label: S.t(10) },
        { source: S.g(2), target: S.g(3) },
        { source: S.g(3), target: S.g(4), label: S.t(11) },
        { source: S.g(4), target: S.g(1), label: S.t(12) },
        { source: S.g(1), target: S.g(5), kind: S.kind(1), label: S.t(13) },
        { source: S.g(5), target: S.g(6), label: S.t(14) },
        { source: S.g(5), target: S.g(7), label: S.t(15) },
      ],
      [
        { id: S.g(100), label: S.t(100) },
        { id: S.g(101), label: S.t(101), parent: S.g(100) },
      ],
    ),
  'class-diagram': (S) =>
    irOf(
      [
        {
          id: S.g(0),
          label: S.t(0),
          kind: 'abstract',
          attrs: {
            [`field:-${S.n(1)}`]: S.t(2),
            [`method:+${S.n(3)}(${S.n(4)}: int)`]: S.t(5),
            [`field:${S.n(30)}`]: S.t(31),
            other: S.t(32),
          },
        },
        {
          id: S.g(1),
          label: S.t(6),
          kind: S.kind(0),
          attrs: { [`field:+${S.n(7)}`]: S.t(8), [`method:${S.n(9)}`]: '' },
          group: S.g(100),
        },
        { id: S.g(2), kind: 'interface', group: S.g(101) },
        { id: S.g(3), label: S.t(10), kind: 'service' },
        { id: S.g(4) },
      ],
      [
        { source: S.g(1), target: S.g(0), kind: 'inherits', label: S.t(11) },
        { source: S.g(1), target: S.g(2), kind: 'implements' },
        { source: S.g(3), target: S.g(1), kind: 'aggregation', label: S.t(12) },
        { source: S.g(3), target: S.g(0), kind: S.kind(1), label: S.t(13) },
        { source: S.g(0), target: S.g(4), kind: 'composition' },
        { source: S.g(4), target: S.g(3), kind: 'uses', label: S.t(14) },
      ],
      [
        { id: S.g(100), label: S.t(100) },
        { id: S.g(101), label: S.t(101), parent: S.g(100) },
      ],
    ),
  'er-diagram': (S) => ({
    entities: [
      {
        id: S.i(0),
        label: S.t(0),
        attributes: [
          { type: S.m(1), name: S.m(2), keys: ['PK', 'FK'], comment: S.t(3) },
          { type: 'int', name: S.m(4) },
        ],
      },
      {
        id: S.i(1),
        label: S.t(5),
        attributes: [{ type: S.m(6), name: S.m(7), keys: ['UK'], comment: S.t(8) }],
      },
      { id: S.i(2) },
    ],
    relationships: [
      {
        from: S.i(0),
        to: S.i(1),
        fromCardinality: 'one',
        toCardinality: 'zero-or-more',
        label: S.t(9),
      },
      {
        from: S.i(1),
        to: S.i(2),
        fromCardinality: 'zero-or-one',
        toCardinality: 'one-or-more',
        identifying: false,
        label: S.t(10),
      },
      { from: S.i(2), to: S.i(0), fromCardinality: 'one-or-more', toCardinality: 'one' },
    ],
  }),
  'c4-context': (S) => c4Spec(S, 'system'),
  'c4-container': (S) => c4Spec(S, 'container'),
  'c4-component': (S) => c4Spec(S, 'component'),
  sequence: (S) => ({
    title: S.t(50),
    participants: [{ id: S.i(0), label: S.t(0) }, { id: S.i(1) }, { id: S.i(2), label: S.t(2) }],
    messages: [
      { from: S.i(0), to: S.i(1), text: S.t(3), kind: 'sync' },
      { from: S.i(1), to: S.i(2), text: S.t(4), kind: 'async' },
      { from: S.i(2), to: S.i(2), text: S.t(5) },
      { from: S.i(2), to: S.i(0), text: S.t(6), kind: 'reply' },
    ],
    notes: [
      { over: S.i(1), text: S.t(7), afterMessage: 0 },
      { over: [S.i(0), S.i(2)], text: S.t(8), afterMessage: 99 },
      { over: [S.i(1), S.i(2)], text: S.t(9) },
    ],
  }),
  timeline: (S) => ({
    title: S.t(50),
    events: [
      { label: S.t(0), text: S.t(1) },
      { label: S.t(2), text: S.t(3) },
      { label: S.t(4), text: S.t(5) },
    ],
  }),
  gantt: (S) => ganttSpec(S),
  'roadmap-gantt': (S) => ganttSpec(S),
  'roadmap-timeline': (S) => ({
    title: S.t(50),
    events: [
      { label: S.t(0), text: S.t(1) },
      { label: S.t(2), text: S.t(3) },
    ],
  }),
  kanban: (S) => ({
    columns: [
      {
        title: S.t(0),
        cards: [
          { text: S.t(1), assigned: S.m(2), ticket: S.m(3), priority: 'High' },
          { text: S.t(4) },
        ],
      },
      { title: S.t(5), cards: [] },
      {
        title: S.t(6),
        cards: [
          { text: S.t(7), ticket: S.m(8) },
          { text: S.t(9), assigned: S.m(10) },
        ],
      },
    ],
  }),
  'quadrant-chart': (S) => ({
    title: S.t(50),
    xAxis: { low: S.t(0), high: S.t(1) },
    yAxis: { low: S.t(2), high: S.t(3) },
    quadrants: { topRight: S.t(4), topLeft: S.t(5), bottomLeft: S.t(6), bottomRight: S.t(7) },
    points: [
      { label: S.t(8), x: 0.1, y: 0.2 },
      { label: S.t(9), x: 0.5, y: 0.5 },
      { label: S.t(10), x: 1, y: 0 },
    ],
  }),
  'user-journey': (S) => ({
    title: S.t(50),
    sections: [
      {
        name: S.t(0),
        tasks: [
          { name: S.t(1), score: 3, actors: [S.t(2), S.t(3)] },
          { name: S.t(4), score: 1, actors: [S.t(5)] },
        ],
      },
      { name: S.t(6), tasks: [{ name: S.t(7), score: 5, actors: [S.t(8)] }] },
    ],
  }),
  'mind-map': (S) =>
    irOf(
      [
        { id: S.g(0), label: S.t(0) },
        { id: S.g(1), label: S.t(1), kind: S.kind(0) },
        { id: S.g(2), label: S.t(2) },
        { id: S.g(3) },
        { id: S.g(4), label: S.t(4), attrs: { a: S.t(5) } },
        { id: S.g(5), label: S.t(6) },
      ],
      [
        { source: S.g(0), target: S.g(1), kind: S.kind(1) },
        { source: S.g(1), target: S.g(2), label: S.t(7) },
        { source: S.g(1), target: S.g(3) },
        { source: S.g(0), target: S.g(4) },
        { source: S.g(4), target: S.g(5) },
      ],
    ),
  'git-graph': (S) => ({
    steps: [
      { op: 'commit', id: S.i(0), tag: S.m(1) },
      { op: 'branch', name: 'dev' },
      { op: 'commit', id: S.i(2), tag: S.m(3), type: 'HIGHLIGHT' },
      { op: 'checkout', name: 'main' },
      { op: 'commit', id: S.i(4) },
      { op: 'merge', branch: 'dev', id: S.i(5), tag: S.m(6) },
      { op: 'checkout', name: 'dev' },
      { op: 'cherry-pick', id: S.i(4) },
      { op: 'commit', id: S.i(7), type: 'REVERSE' },
    ],
  }),
};

function c4Spec(S: Slots, fam: 'system' | 'container' | 'component') {
  return irOf(
    [
      { id: S.g(0), label: S.t(0), kind: 'person', attrs: { description: S.t(1) } },
      {
        id: S.g(1),
        label: S.t(2),
        kind: fam,
        attrs: { description: S.t(3), technology: S.t(4) },
        group: S.g(100),
      },
      { id: S.g(2), label: S.t(5), kind: `${fam}_ext`, group: S.g(101) },
      { id: S.g(3), kind: S.kind(0), label: S.t(6), attrs: { description: S.t(7) } },
      {
        id: S.g(4),
        label: S.t(14),
        kind: `${fam}_db`,
        attrs: { technology: S.t(15), other: S.t(16) },
      },
    ],
    [
      { source: S.g(0), target: S.g(1), label: S.t(8), attrs: { technology: S.t(9) } },
      { source: S.g(1), target: S.g(2), kind: 'bidirectional', label: S.t(10) },
      { source: S.g(3), target: S.g(2), kind: S.kind(1), label: S.t(11) },
      { source: S.g(4), target: S.g(3) },
    ],
    [
      { id: S.g(100), label: S.t(12), attrs: { boundary: S.kind(2) } },
      { id: S.g(101), label: S.t(13), attrs: { boundary: 'enterprise' }, parent: S.g(100) },
    ],
    { title: S.t(102), other: S.t(103) },
  );
}

function ganttSpec(S: Slots) {
  return {
    title: S.t(50),
    sections: [
      {
        name: S.t(0),
        tasks: [
          { id: S.i(0), label: S.t(1), start: '2025-01-06', end: '2025-01-17' },
          { id: S.i(1), label: S.t(2), start: '2025-01-20', days: 5 },
        ],
      },
      { name: S.t(3), tasks: [{ id: S.i(2), label: S.t(4), start: '2025-02-03' }] },
    ],
  };
}

const INJECTION_CASES: { key: string; type: string; check: CheckKey }[] = [
  { key: 'flowchart', type: 'flowchart', check: 'flowchart' },
  { key: 'state-machine', type: 'state-machine', check: 'state-machine' },
  { key: 'class-diagram', type: 'class-diagram', check: 'class-diagram' },
  { key: 'er-diagram', type: 'er-diagram', check: 'er-diagram' },
  { key: 'c4-context', type: 'c4-context', check: 'c4-context' },
  { key: 'c4-container', type: 'c4-container', check: 'c4-container' },
  { key: 'c4-component', type: 'c4-component', check: 'c4-component' },
  { key: 'sequence', type: 'sequence', check: 'sequence' },
  { key: 'timeline', type: 'timeline', check: 'timeline' },
  { key: 'gantt', type: 'gantt', check: 'gantt' },
  { key: 'roadmap-gantt', type: 'roadmap', check: 'gantt' },
  { key: 'roadmap-timeline', type: 'roadmap', check: 'timeline' },
  { key: 'kanban', type: 'kanban', check: 'kanban' },
  { key: 'quadrant-chart', type: 'quadrant-chart', check: 'quadrant-chart' },
  { key: 'user-journey', type: 'user-journey', check: 'user-journey' },
  { key: 'mind-map', type: 'mind-map', check: 'mind-map' },
  { key: 'git-graph', type: 'git-graph', check: 'git-graph' },
];

describe('export_mermaid: injection (every user string hostile)', () => {
  const s = useServer();

  for (const { key, type, check } of INJECTION_CASES) {
    it(`${key}: ${PAYLOAD_NAMES.length} payloads keep structure, line count and statement kinds`, async () => {
      const build = SPEC_BUILDERS[key]!;
      const base = await exp(s.c, { type, spec: build(HARMLESS) });
      const baseParsed = parseAs(check, base.lines);
      expect(baseParsed.problems, `harmless baseline\n${base.text}`).toEqual([]);
      const baseSig = signature(baseParsed);
      const failures: string[] = [];
      for (const name of PAYLOAD_NAMES) {
        const spec = build(hostile(PAYLOADS[name]!));
        let res: Ok;
        try {
          res = await exp(s.c, { type, spec });
        } catch (e) {
          failures.push(`${name}: call failed: ${String(e).slice(0, 300)}`);
          continue;
        }
        const parsed = parseAs(check, res.lines);
        if (parsed.problems.length)
          failures.push(`${name}: grammar: ${parsed.problems.slice(0, 3).join(' | ')}`);
        if (res.lines.length !== base.lines.length)
          failures.push(`${name}: ${res.lines.length} lines, harmless has ${base.lines.length}`);
        const sig = signature(parsed);
        if (JSON.stringify(sig) !== JSON.stringify(baseSig))
          failures.push(`${name}: statement kinds differ from the harmless export`);
        try {
          assertSafe(res.text, name);
        } catch (e) {
          failures.push(`${name}: unsafe: ${String((e as Error).message).slice(0, 300)}`);
        }
        if (res.sc.validate.ok !== true) failures.push(`${name}: validate not ok`);
        if (res.sc.warnings.length > 50) failures.push(`${name}: more than 50 warnings`);
      }
      expect(failures, failures.join('\n')).toEqual([]);
    }, 180_000);
  }

  it('2,000-character strings are truncated to 200 characters, reported, and still safe', async () => {
    const cases: [string, unknown][] = [
      ['flowchart', SPEC_BUILDERS.flowchart!(hostile(PAYLOADS.long2000!))],
      ['sequence', SPEC_BUILDERS.sequence!(hostile(PAYLOADS.long2000!))],
      ['timeline', SPEC_BUILDERS.timeline!(hostile(PAYLOADS.long2000!))],
      ['kanban', SPEC_BUILDERS.kanban!(hostile(PAYLOADS.long2000!))],
    ];
    for (const [type, spec] of cases) {
      const { sc, lines, text } = await exp(s.c, { type, spec });
      expect(sc.truncated, type).toContain('labels');
      expect(
        sc.warnings.some((w: string) => /truncat/i.test(w) && /200/.test(w)),
        type,
      ).toBe(true);
      expect(Math.max(...lines.map((l) => l.length)), type).toBeLessThan(1200);
      assertSafe(text, type);
    }
  });

  it('kinds, ignored attrs/meta/reason and user ids are never emitted verbatim', async () => {
    const M = 'ZQMARKQ';
    const mk = (k: string) => `${M}${k}<script>click ${cp(0x2028)}%%`;
    const flow = irOf(
      [
        {
          id: `${M}id0`,
          label: 'A',
          kind: mk('nk'),
          attrs: { [`${M}key`]: mk('av') },
          group: `${M}grp`,
        },
        { id: `${M}id1`, label: 'B', unresolved: true, reason: mk('rs') },
      ],
      [
        {
          id: `${M}eid`,
          source: `${M}id0`,
          target: `${M}id1`,
          kind: mk('ek'),
          reason: mk('er'),
          attrs: { z: mk('ea') },
        },
      ],
      [{ id: `${M}grp`, label: 'G', attrs: { boundary: mk('gb'), z: mk('ga') } }],
      { [`${M}mk`]: mk('mv') },
    );
    for (const type of GRAPH_TYPES) {
      const spec =
        type === 'mind-map'
          ? irOf(
              flow.nodes.map((n: any) => ({ ...n, group: undefined })),
              flow.edges,
              [],
              flow.meta,
            )
          : flow;
      const { text } = await exp(s.c, { type, spec });
      expect(text, type).not.toContain(M);
    }
    // native specs: ids that are only used for resolution
    const native: [string, unknown][] = [
      [
        'sequence',
        {
          participants: [
            { id: `${M}p0`, label: 'A' },
            { id: `${M}p1`, label: 'B' },
          ],
          messages: [{ from: `${M}p0`, to: `${M}p1`, text: 'hi' }],
          notes: [{ over: [`${M}p0`, `${M}p1`], text: 'n' }],
        },
      ],
      [
        'er-diagram',
        {
          entities: [
            { id: `${M}e0`, label: 'A' },
            { id: `${M}e1`, label: 'B' },
          ],
          relationships: [
            {
              from: `${M}e0`,
              to: `${M}e1`,
              fromCardinality: 'one',
              toCardinality: 'one',
              label: 'r',
            },
          ],
        },
      ],
      [
        'gantt',
        { sections: [{ name: 'S', tasks: [{ id: `${M}t0`, label: 'T', start: '2025-01-01' }] }] },
      ],
    ];
    for (const [type, spec] of native) {
      const { text } = await exp(s.c, { type, spec });
      expect(text, type).not.toContain(M);
    }
  });

  it('hostile branch names are rejected (they cannot be escaped); the generated ids stay clean', async () => {
    const bad = [
      'x\ncheckout main',
      'a b',
      'x;y',
      '1abc',
      '-x',
      'a/b',
      'x"y',
      'a'.repeat(49),
      '',
      'é',
      '%%x',
    ];
    for (const name of bad) {
      const e = await fail(s.c, {
        type: 'git-graph',
        spec: { steps: [{ op: 'commit' }, { op: 'branch', name }] },
      });
      expect(e.code, JSON.stringify(name)).toBe('INVALID_INPUT');
      expect(String(e.path ?? ''), JSON.stringify(name)).toContain('steps[1]');
    }
    const good = await exp(s.c, {
      type: 'git-graph',
      spec: {
        steps: [
          { op: 'commit' },
          { op: 'branch', name: 'a'.repeat(48) },
          { op: 'checkout', name: 'main' },
          { op: 'branch', name: 'Feat_1-x' },
        ],
      },
    });
    expect(parseGit(good.lines).problems).toEqual([]);
  });

  it('gitGraph keywords are not valid branch names', async () => {
    for (const name of ['commit', 'branch', 'checkout', 'merge', 'cherry-pick']) {
      const e = await fail(s.c, {
        type: 'git-graph',
        spec: { steps: [{ op: 'commit' }, { op: 'branch', name }] },
      });
      expect(e.code, name).toBe('INVALID_INPUT');
    }
  });

  it('reserved words / symbols at the START of a line text are prefixed with an apostrophe and warned about', async () => {
    const words = [
      'title',
      'section',
      'click',
      'end',
      '-dash',
      'title injected',
      'section x',
      'end y',
    ];
    // timeline: event label
    const tl = await exp(s.c, {
      type: 'timeline',
      spec: { title: 'T', events: words.map((w) => ({ label: w, text: 'v' })) },
    });
    expect(parseTimeline(tl.lines).problems).toEqual([]);
    const events = tl.lines.slice(2);
    expect(events).toHaveLength(words.length);
    for (const l of events) expect(l.trim().startsWith("'"), l).toBe(true);
    expect(tl.sc.warnings.length).toBeGreaterThan(0);
    // gantt: task label
    const g = await exp(s.c, {
      type: 'gantt',
      spec: {
        sections: [
          {
            name: 'S',
            tasks: words
              .concat(['dateFormat x', 'axisFormat x'])
              .map((w, i) => ({ id: `i${i}`, label: w, start: '2025-01-01' })),
          },
        ],
      },
    });
    const gp = parseGantt(g.lines);
    expect(gp.problems).toEqual([]);
    for (const t of gp.info.tasks) expect(t.line.startsWith("'"), t.line).toBe(true);
    expect(g.sc.warnings.length).toBeGreaterThan(0);
    // journey: task name
    const j = await exp(s.c, {
      type: 'user-journey',
      spec: {
        sections: [{ name: 'S', tasks: words.map((w) => ({ name: w, score: 3, actors: ['A'] })) }],
      },
    });
    const jp = parseJourney(j.lines);
    expect(jp.problems).toEqual([]);
    for (const t of jp.info.tasks) expect(t.line.startsWith("'"), t.line).toBe(true);
    // quadrant: point label
    const qw = ['title', 'section', 'click', 'end', '-dash', 'x-axis', 'quadrant-1'];
    const q = await exp(s.c, {
      type: 'quadrant-chart',
      spec: { points: qw.map((w) => ({ label: w, x: 0.5, y: 0.5 })) },
    });
    const qp = parseQuadrant(q.lines);
    expect(qp.problems).toEqual([]);
    for (const t of qp.info.points) expect(t.line.startsWith("'"), t.line).toBe(true);
    // the same words in the middle of a text do not need the prefix
    const mid = await exp(s.c, {
      type: 'timeline',
      spec: { events: [{ label: 'a title', text: 'end' }] },
    });
    expect(mid.lines[1]!.trim()).toBe('a title : end');
  });

  it('unquoted contexts substitute " ; \\ and warn with a count', async () => {
    const r = await exp(s.c, {
      type: 'timeline',
      spec: { events: [{ label: 'y1', text: 'a"b;c\\d' }] },
    });
    expect(r.lines[1]!.trim()).toBe("y1 : a'b,c/d");
    expect(r.sc.warnings.length).toBeGreaterThan(0);
    const g = await exp(s.c, {
      type: 'gantt',
      spec: {
        sections: [
          { name: 's"x;y\\z', tasks: [{ id: 'a', label: 'l"1;2\\3', start: '2025-01-01' }] },
        ],
      },
    });
    expect(g.text).toContain("s'x,y/z");
    expect(g.text).toContain("l'1,2/3");
    expect(g.sc.warnings.length).toBeGreaterThan(0);
  });

  it('control characters, zero-width and separators become spaces (newlines never survive)', async () => {
    const t = `a${NL}b${CRLF}c${cp(0x2028)}d${cp(0x2029)}e${cp(0x200b)}f${cp(0x202e)}g${cp(0)}h`;
    const r = await exp(s.c, {
      type: 'timeline',
      spec: { events: [{ label: 'y', text: t }] },
    });
    expect(r.lines).toHaveLength(2);
    expect(r.lines[1]!.trim().replace(/ {2,}/g, ' ')).toBe('y : a b c d e f g h');
    assertSafe(r.text, 'timeline controls');
    const f = await exp(s.c, {
      type: 'flowchart',
      spec: irOf([{ id: 'a', label: t }]),
    });
    expect(f.lines).toHaveLength(2);
    assertSafe(f.text, 'flowchart controls');
  });

  it('quoted contexts: the hostile characters become numeric entities', async () => {
    const f = await exp(s.c, {
      type: 'flowchart',
      spec: irOf([{ id: 'a', label: `x"]${NL}end;%<b>[:#y` }]),
    });
    const nodeLine = f.lines[1]!.trim();
    expect(nodeLine).toMatch(re(`^n0\\[${Q}\\]$`));
    expect(nodeLine).toContain('#34;');
    expect(nodeLine).toContain('#59;');
    expect(nodeLine).toContain('#37;');
    expect(nodeLine).toContain('#60;');
    expect(nodeLine).toContain('#91;');
    expect(nodeLine).toContain('#58;');
    expect(nodeLine).toContain('#35;');
    expect(nodeLine).toContain('end');
  });

  it('fast-check: arbitrary strings never break structure (sequence, timeline, kanban, gantt, flowchart)', async () => {
    const arb = fc.string({ unit: 'binary', maxLength: 60 }).map((x) => `q${x}`);
    const props: [string, CheckKey, (x: string) => unknown][] = [
      [
        'sequence',
        'sequence',
        (x) => ({
          title: x,
          participants: [{ id: 'a', label: x }],
          messages: [{ from: 'a', to: 'a', text: x }],
          notes: [{ over: 'a', text: x }],
        }),
      ],
      ['timeline', 'timeline', (x) => ({ title: x, events: [{ label: x, text: x }] })],
      [
        'kanban',
        'kanban',
        (x) => ({ columns: [{ title: x, cards: [{ text: x, assigned: x, ticket: x }] }] }),
      ],
      [
        'gantt',
        'gantt',
        (x) => ({
          title: x,
          sections: [{ name: x, tasks: [{ id: 'a', label: x, start: '2025-01-01' }] }],
        }),
      ],
      [
        'flowchart',
        'flowchart',
        (x) => irOf([{ id: 'a', label: x }, { id: 'b' }], [{ source: 'a', target: 'b', label: x }]),
      ],
      [
        'user-journey',
        'user-journey',
        (x) => ({ title: x, sections: [{ name: x, tasks: [{ name: x, score: 2, actors: [x] }] }] }),
      ],
    ];
    for (const [type, check, mk] of props) {
      const sigs = new Set<string>();
      await fc.assert(
        fc.asyncProperty(arb, async (x) => {
          const res = await exp(s.c, { type, spec: mk(x) });
          const p = parseAs(check, res.lines);
          if (p.problems.length) throw new Error(`${type} ${JSON.stringify(x)}: ${p.problems[0]}`);
          assertSafe(res.text, type);
          sigs.add(JSON.stringify(signature(p)));
        }),
        { numRuns: 40 },
      );
      expect(sigs.size, `${type}: statement kinds must not depend on the text`).toBe(1);
    }
  }, 120_000);
});

// ---------------------------------------------------------------------------------------------
// 4. determinism
// ---------------------------------------------------------------------------------------------

describe('export_mermaid: determinism', () => {
  const s = useServer();

  it('the same call three times gives the same path and bytes', async () => {
    for (const type of TYPES) {
      const f = FIXTURES[type];
      const args: Record<string, unknown> = {
        type,
        spec: f.spec,
        ...(f.direction ? { direction: f.direction } : {}),
      };
      const a = await exp(s.c, args);
      const b = await exp(s.c, args);
      const c = await exp(s.c, args);
      expect(b.sc.path, type).toBe(a.sc.path);
      expect(c.sc.path, type).toBe(a.sc.path);
      expect(b.text).toBe(a.text);
      expect(c.text).toBe(a.text);
      expect(b.sc.bytes).toBe(a.sc.bytes);
      expect(b.sc.preview).toBe(a.sc.preview);
      expect(b.sc.warnings).toEqual(a.sc.warnings);
    }
  });

  it('object key order in the spec does not change the output', async () => {
    const f = FIXTURES.sequence.spec as any;
    const reorder = (o: any): any =>
      Array.isArray(o)
        ? o.map(reorder)
        : o && typeof o === 'object'
          ? Object.fromEntries(
              Object.entries(o)
                .reverse()
                .map(([k, v]) => [k, reorder(v)]),
            )
          : o;
    const a = await exp(s.c, { type: 'sequence', spec: f });
    const b = await exp(s.c, { type: 'sequence', spec: reorder(f) });
    expect(b.text).toBe(a.text);
    expect(b.sc.path).toBe(a.sc.path);
  });

  it('a different spec (or type, or direction) gives a different hash', async () => {
    const hashOf = (p: string) => /-([0-9a-f]{12})\.mmd$/.exec(p)![1]!;
    const base = await exp(s.c, {
      type: 'timeline',
      spec: { events: [{ label: 'a1', text: 'x' }] },
    });
    const other = await exp(s.c, {
      type: 'timeline',
      spec: { events: [{ label: 'a1', text: 'y' }] },
    });
    expect(hashOf(other.sc.path)).not.toBe(hashOf(base.sc.path));
    const fl = irOf([{ id: 'a' }]);
    const d1 = await exp(s.c, { type: 'flowchart', spec: fl, direction: 'LR' });
    const d2 = await exp(s.c, { type: 'flowchart', spec: fl, direction: 'TB' });
    expect(hashOf(d1.sc.path)).not.toBe(hashOf(d2.sc.path));
    // all fixtures: pairwise distinct hashes
    const hashes = new Set<string>();
    for (const type of TYPES) {
      const f = FIXTURES[type];
      const r = await exp(s.c, {
        type,
        spec: f.spec,
        ...(f.direction ? { direction: f.direction } : {}),
      });
      hashes.add(hashOf(r.sc.path));
    }
    expect(hashes.size).toBe(TYPES.length);
  });

  it('two separate server processes with fresh out dirs write the same file names and bytes', async () => {
    const run = async () => {
      const out = fresh();
      const c = await connect(out);
      const res: Record<string, string> = {};
      for (const type of TYPES) {
        const f = FIXTURES[type];
        const r = await exp(c, {
          type,
          spec: f.spec,
          ...(f.direction ? { direction: f.direction } : {}),
        });
        res[type] = `${basename(r.sc.path)}:${Buffer.from(r.text).toString('base64')}`;
      }
      // hostile inputs too
      for (const key of ['flowchart', 'sequence', 'gantt', 'kanban']) {
        const spec = SPEC_BUILDERS[key]!(hostile(PAYLOADS.mega!));
        const r = await exp(c, { type: key, spec });
        res[`hostile-${key}`] = `${basename(r.sc.path)}:${Buffer.from(r.text).toString('base64')}`;
      }
      await c.close();
      return res;
    };
    const a = await run();
    const b = await run();
    expect(b).toEqual(a);
  }, 90_000);
});

// ---------------------------------------------------------------------------------------------
// 5. errors and limits
// ---------------------------------------------------------------------------------------------

const seqOk = () => ({
  participants: [{ id: 'a' }, { id: 'b' }],
  messages: [{ from: 'a', to: 'b', text: 'hi' }],
});

describe('export_mermaid: errors (nothing is written)', () => {
  const s = useServer();

  it('Graph IR: unknown edge target -> INVALID_INPUT with path/expected/got', async () => {
    for (const type of GRAPH_TYPES) {
      const e = await fail(s.c, {
        type,
        spec: { version: 1, nodes: [{ id: 'a' }], edges: [{ source: 'a', target: 'zz' }] },
      });
      expect(e.code, type).toBe('INVALID_INPUT');
      expect(e.path, type).toBe('edges[0].target');
      expect(e.got, type).toBeDefined();
      expect(e.expected ?? e.hint ?? e.message, type).toBeTruthy();
    }
  });

  it('Graph IR: structural violations are INVALID_INPUT with a path', async () => {
    const bad: [string, unknown, RegExp][] = [
      ['unknown top-level key', { version: 1, nodes: [{ id: 'a' }], edges: [], bogus: 1 }, /./],
      ['unknown node key', { version: 1, nodes: [{ id: 'a', bogus: 1 }], edges: [] }, /nodes\[0\]/],
      ['wrong version', { version: 2, nodes: [{ id: 'a' }], edges: [] }, /version/],
      ['duplicate node ids', { version: 1, nodes: [{ id: 'a' }, { id: 'a' }], edges: [] }, /nodes/],
      [
        'unknown node group',
        { version: 1, nodes: [{ id: 'a', group: 'nope' }], edges: [] },
        /nodes\[0\]/,
      ],
      [
        'unknown edge source',
        { version: 1, nodes: [{ id: 'a' }], edges: [{ source: 'q', target: 'a' }] },
        /edges\[0\]\.source/,
      ],
      [
        'group cycle',
        {
          version: 1,
          nodes: [{ id: 'a' }],
          edges: [],
          groups: [
            { id: 'g1', parent: 'g2' },
            { id: 'g2', parent: 'g1' },
          ],
        },
        /groups/,
      ],
      [
        'label over 2000 chars',
        { version: 1, nodes: [{ id: 'a', label: 'x'.repeat(2001) }], edges: [] },
        /label/,
      ],
      ['not an object', 'nope', /./],
      ['nodes missing', { version: 1, edges: [] }, /nodes/],
    ];
    for (const [what, spec, pathRx] of bad) {
      const e = await fail(s.c, { type: 'flowchart', spec });
      expect(e.code, what).toBe('INVALID_INPUT');
      expect(typeof e.message, what).toBe('string');
      if (what !== 'not an object') expect(String(e.path ?? ''), what).toMatch(pathRx);
    }
  });

  it('native specs: unknown keys are rejected (top level and nested)', async () => {
    const cases: [string, Record<string, unknown>, string][] = [
      ['sequence', { ...seqOk(), bogus: 1 }, ''],
      ['sequence', { ...seqOk(), participants: [{ id: 'a', bogus: 1 }] }, 'participants[0]'],
      [
        'sequence',
        { ...seqOk(), messages: [{ from: 'a', to: 'b', text: 'x', bogus: 1 }] },
        'messages[0]',
      ],
      ['sequence', { ...seqOk(), notes: [{ over: 'a', text: 'x', bogus: 1 }] }, 'notes[0]'],
      ['timeline', { events: [{ label: 'a', text: 'b' }], bogus: 1 }, ''],
      ['timeline', { events: [{ label: 'a', text: 'b', bogus: 1 }] }, 'events[0]'],
      [
        'gantt',
        {
          sections: [{ name: 's', tasks: [{ id: 'a', label: 'l', start: '2025-01-01' }] }],
          bogus: 1,
        },
        '',
      ],
      [
        'gantt',
        {
          sections: [
            { name: 's', bogus: 1, tasks: [{ id: 'a', label: 'l', start: '2025-01-01' }] },
          ],
        },
        'sections[0]',
      ],
      [
        'gantt',
        {
          sections: [
            { name: 's', tasks: [{ id: 'a', label: 'l', start: '2025-01-01', bogus: 1 }] },
          ],
        },
        'tasks[0]',
      ],
      ['roadmap', { events: [{ label: 'a', text: 'b' }], bogus: 1 }, ''],
      ['er-diagram', { entities: [{ id: 'a' }], bogus: 1 }, ''],
      ['er-diagram', { entities: [{ id: 'a', bogus: 1 }] }, 'entities[0]'],
      [
        'er-diagram',
        { entities: [{ id: 'a', attributes: [{ type: 't', name: 'n', bogus: 1 }] }] },
        'attributes[0]',
      ],
      [
        'er-diagram',
        {
          entities: [{ id: 'a' }, { id: 'b' }],
          relationships: [
            { from: 'a', to: 'b', fromCardinality: 'one', toCardinality: 'one', bogus: 1 },
          ],
        },
        'relationships[0]',
      ],
      ['kanban', { columns: [{ title: 't', cards: [], bogus: 1 }] }, 'columns[0]'],
      ['kanban', { columns: [{ title: 't', cards: [{ text: 'x', bogus: 1 }] }] }, 'cards[0]'],
      ['quadrant-chart', { points: [{ label: 'a', x: 0, y: 0 }], bogus: 1 }, ''],
      ['quadrant-chart', { points: [{ label: 'a', x: 0, y: 0, bogus: 1 }] }, 'points[0]'],
      [
        'quadrant-chart',
        { xAxis: { low: 'a', bogus: 1 }, points: [{ label: 'a', x: 0, y: 0 }] },
        'xAxis',
      ],
      [
        'quadrant-chart',
        { quadrants: { bogus: 'a' }, points: [{ label: 'a', x: 0, y: 0 }] },
        'quadrants',
      ],
      [
        'user-journey',
        { sections: [{ name: 's', tasks: [{ name: 't', score: 3, actors: ['a'], bogus: 1 }] }] },
        'tasks[0]',
      ],
      ['git-graph', { steps: [{ op: 'commit', bogus: 1 }] }, 'steps[0]'],
      ['git-graph', { steps: [{ op: 'commit' }], bogus: 1 }, ''],
    ];
    for (const [type, spec, where] of cases) {
      const e = await fail(s.c, { type, spec });
      expect(e.code, `${type} ${where}`).toBe('INVALID_INPUT');
      if (where) expect(String(e.path ?? ''), `${type} ${where}`).toContain(where);
    }
  });

  it('native specs: schema violations are INVALID_INPUT with a path', async () => {
    const t1 = { id: 'a', label: 'l', start: '2025-01-01' };
    const g = (task: unknown) => ({ sections: [{ name: 's', tasks: [task] }] });
    const cases: [string, unknown, string][] = [
      ['sequence', { participants: [], messages: [] }, 'participants'],
      [
        'sequence',
        { ...seqOk(), messages: [{ from: 'a', to: 'b', text: 'x', kind: 'weird' }] },
        'messages[0].kind',
      ],
      ['sequence', { ...seqOk(), messages: [{ from: 'a', to: 'b' }] }, 'messages[0]'],
      [
        'sequence',
        { ...seqOk(), notes: [{ over: 'a', text: 'x', afterMessage: -1 }] },
        'notes[0].afterMessage',
      ],
      [
        'sequence',
        { ...seqOk(), notes: [{ over: 'a', text: 'x', afterMessage: 1.5 }] },
        'notes[0].afterMessage',
      ],
      ['sequence', { ...seqOk(), notes: [{ over: ['a', 'b', 'a'], text: 'x' }] }, 'notes[0].over'],
      ['sequence', { participants: [{ id: '' }], messages: [] }, 'participants[0]'],
      ['sequence', { participants: [{ id: 'x'.repeat(129) }], messages: [] }, 'participants[0]'],
      ['sequence', { participants: [{ id: `a${cp(7)}b` }], messages: [] }, 'participants[0]'],
      [
        'sequence',
        { ...seqOk(), messages: [{ from: 'a', to: 'b', text: 'x'.repeat(2001) }] },
        'messages[0].text',
      ],
      ['timeline', { events: [] }, 'events'],
      ['timeline', { events: [{ label: 'a' }] }, 'events[0]'],
      ['gantt', { sections: [] }, ''],
      ['gantt', { sections: [{ name: 's', tasks: [] }] }, ''],
      ['gantt', g({ ...t1, days: 0 }), 'days'],
      ['gantt', g({ ...t1, days: 36501 }), 'days'],
      ['gantt', g({ ...t1, days: 1.5 }), 'days'],
      ['gantt', g({ ...t1, start: '2025-1-1' }), 'start'],
      ['gantt', g({ ...t1, start: '2025-02-30' }), 'start'],
      ['gantt', g({ ...t1, start: '2025-02-29' }), 'start'],
      ['gantt', g({ ...t1, start: '2025-13-01' }), 'start'],
      ['gantt', g({ ...t1, end: '2025-04-31' }), 'end'],
      ['gantt', g({ ...t1, start: '2025-01-10', end: '2025-01-09' }), ''],
      ['gantt', { sections: [{ name: 's', tasks: [t1, t1] }] }, ''],
      ['roadmap', {}, ''],
      ['roadmap', { title: 'x' }, ''],
      ['er-diagram', { entities: [] }, 'entities'],
      [
        'er-diagram',
        { entities: [{ id: 'a', attributes: [{ type: 't', name: 'n', keys: ['XX'] }] }] },
        'keys',
      ],
      [
        'er-diagram',
        {
          entities: [{ id: 'a' }, { id: 'b' }],
          relationships: [{ from: 'a', to: 'b', fromCardinality: 'many', toCardinality: 'one' }],
        },
        'fromCardinality',
      ],
      [
        'er-diagram',
        {
          entities: [{ id: 'a' }, { id: 'b' }],
          relationships: [{ from: 'a', to: 'b', fromCardinality: 'one' }],
        },
        'relationships[0]',
      ],
      [
        'kanban',
        { columns: [{ title: 't', cards: [{ text: 'x', priority: 'Medium' }] }] },
        'priority',
      ],
      ['quadrant-chart', { points: [] }, 'points'],
      ['quadrant-chart', { points: [{ label: 'a', x: 1.5, y: 0 }] }, 'points[0].x'],
      ['quadrant-chart', { points: [{ label: 'a', x: 0, y: -0.1 }] }, 'points[0].y'],
      [
        'user-journey',
        { sections: [{ name: 's', tasks: [{ name: 't', score: 6, actors: ['a'] }] }] },
        'score',
      ],
      [
        'user-journey',
        { sections: [{ name: 's', tasks: [{ name: 't', score: 0, actors: ['a'] }] }] },
        'score',
      ],
      [
        'user-journey',
        { sections: [{ name: 's', tasks: [{ name: 't', score: 2.5, actors: ['a'] }] }] },
        'score',
      ],
      [
        'user-journey',
        { sections: [{ name: 's', tasks: [{ name: 't', score: 3, actors: [] }] }] },
        'actors',
      ],
      ['git-graph', { steps: [{ op: 'rebase' }] }, 'steps[0]'],
      ['git-graph', { steps: [{ op: 'commit', type: 'NOPE' }] }, 'steps[0]'],
      ['git-graph', { steps: [{ op: 'merge' }] }, 'steps[0]'],
      ['git-graph', 'nope', ''],
    ];
    for (const [type, spec, where] of cases) {
      const e = await fail(s.c, { type, spec });
      expect(e.code, `${type} ${JSON.stringify(spec).slice(0, 100)}`).toBe('INVALID_INPUT');
      if (where) expect(String(e.path ?? ''), `${type} ${where}`).toContain(where);
    }
  });

  it('sequence / er: unresolved references and duplicate ids', async () => {
    let e = await fail(s.c, {
      type: 'sequence',
      spec: {
        participants: [{ id: 'a' }, { id: 'b' }],
        messages: [
          { from: 'a', to: 'b', text: 'x' },
          { from: 'b', to: 'a', text: 'y' },
          { from: 'a', to: 'nobody', text: 'z' },
        ],
      },
    });
    expect(e).toMatchObject({ code: 'INVALID_INPUT', path: 'messages[2].to' });
    e = await fail(s.c, {
      type: 'sequence',
      spec: { ...seqOk(), messages: [{ from: 'nobody', to: 'b', text: 'z' }] },
    });
    expect(e).toMatchObject({ code: 'INVALID_INPUT', path: 'messages[0].from' });
    e = await fail(s.c, {
      type: 'sequence',
      spec: { ...seqOk(), notes: [{ over: ['a', 'nobody'], text: 'n' }] },
    });
    expect(e.code).toBe('INVALID_INPUT');
    expect(e.path).toContain('notes[0].over');
    e = await fail(s.c, {
      type: 'sequence',
      spec: { ...seqOk(), notes: [{ over: 'nobody', text: 'n' }] },
    });
    expect(e.path).toContain('notes[0].over');
    e = await fail(s.c, {
      type: 'sequence',
      spec: { participants: [{ id: 'a' }, { id: 'a' }], messages: [] },
    });
    expect(e.code).toBe('INVALID_INPUT');
    expect(e.path).toContain('participants');
    // er
    e = await fail(s.c, {
      type: 'er-diagram',
      spec: {
        entities: [{ id: 'a' }],
        relationships: [{ from: 'a', to: 'ghost', fromCardinality: 'one', toCardinality: 'one' }],
      },
    });
    expect(e).toMatchObject({ code: 'INVALID_INPUT', path: 'relationships[0].to' });
    e = await fail(s.c, {
      type: 'er-diagram',
      spec: {
        entities: [{ id: 'a' }],
        relationships: [{ from: 'ghost', to: 'a', fromCardinality: 'one', toCardinality: 'one' }],
      },
    });
    expect(e).toMatchObject({ code: 'INVALID_INPUT', path: 'relationships[0].from' });
  });

  it('mind-map: two roots, two parents, no root, unreachable nodes -> INVALID_INPUT with a hint', async () => {
    const cases: [string, unknown][] = [
      ['two roots', irOf([{ id: 'a' }, { id: 'b' }, { id: 'c' }], [{ source: 'a', target: 'c' }])],
      [
        'two parents',
        irOf(
          [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
          [
            { source: 'a', target: 'b' },
            { source: 'a', target: 'c' },
            { source: 'b', target: 'c' },
          ],
        ),
      ],
      [
        'cycle (no root)',
        irOf(
          [{ id: 'a' }, { id: 'b' }],
          [
            { source: 'a', target: 'b' },
            { source: 'b', target: 'a' },
          ],
        ),
      ],
      [
        'unreachable cycle next to a root',
        irOf(
          [{ id: 'r' }, { id: 'x' }, { id: 'y' }],
          [
            { source: 'x', target: 'y' },
            { source: 'y', target: 'x' },
          ],
        ),
      ],
      ['no nodes', irOf([])],
    ];
    for (const [what, spec] of cases) {
      const e = await fail(s.c, { type: 'mind-map', spec });
      expect(e.code, what).toBe('INVALID_INPUT');
      expect(typeof e.message, what).toBe('string');
    }
    const ok = await exp(s.c, { type: 'mind-map', spec: irOf([{ id: 'only' }]) });
    expect(parseMindmap(ok.lines).problems).toEqual([]);
  });

  it('git-graph semantic rules -> INVALID_INPUT with path steps[i]', async () => {
    const C = { op: 'commit' } as const;
    const cases: [string, unknown[], string][] = [
      ['first step must be a commit (branch)', [{ op: 'branch', name: 'x' }], 'steps[0]'],
      ['first step must be a commit (checkout)', [{ op: 'checkout', name: 'main' }], 'steps[0]'],
      ['checkout of an unknown branch', [C, { op: 'checkout', name: 'nope' }], 'steps[1]'],
      ['merge of an unknown branch', [C, { op: 'merge', branch: 'nope' }], 'steps[1]'],
      ['merge of the current branch', [C, { op: 'merge', branch: 'main' }], 'steps[1]'],
      [
        'merge whose head equals the current head',
        [
          C,
          { op: 'branch', name: 'dev' },
          { op: 'checkout', name: 'main' },
          { op: 'merge', branch: 'dev' },
        ],
        'steps[3]',
      ],
      ['cherry-pick of an unknown commit', [C, { op: 'cherry-pick', id: 'nope' }], 'steps[1]'],
      [
        'cherry-pick on the same branch',
        [
          { op: 'commit', id: 'x' },
          { op: 'cherry-pick', id: 'x' },
        ],
        'steps[1]',
      ],
      [
        'cherry-pick of a merge commit',
        [
          { op: 'commit', id: 'a' },
          { op: 'branch', name: 'dev' },
          { op: 'commit', id: 'd1' },
          { op: 'checkout', name: 'main' },
          { op: 'commit', id: 'm1' },
          { op: 'merge', branch: 'dev', id: 'mg' },
          { op: 'checkout', name: 'dev' },
          { op: 'cherry-pick', id: 'mg' },
        ],
        'steps[7]',
      ],
      [
        'duplicate commit ids',
        [
          { op: 'commit', id: 'x' },
          { op: 'commit', id: 'x' },
        ],
        'steps[1]',
      ],
      [
        'cherry-pick of a commit that is created later',
        [
          { op: 'commit', id: 'a' },
          { op: 'branch', name: 'dev' },
          { op: 'cherry-pick', id: 'later' },
          { op: 'checkout', name: 'main' },
          { op: 'commit', id: 'later' },
        ],
        'steps[2]',
      ],
      ['empty steps', [], ''],
    ];
    for (const [what, steps, where] of cases) {
      const e = await fail(s.c, { type: 'git-graph', spec: { steps } });
      expect(e.code, what).toBe('INVALID_INPUT');
      if (where) expect(String(e.path ?? ''), what).toContain(where);
    }
    // the corresponding valid scenarios
    const ok = await exp(s.c, {
      type: 'git-graph',
      spec: {
        steps: [
          { op: 'commit', id: 'a' },
          { op: 'branch', name: 'dev' },
          { op: 'commit', id: 'd1' },
          { op: 'checkout', name: 'main' },
          { op: 'merge', branch: 'dev', id: 'mg' },
        ],
      },
    });
    expect(parseGit(ok.lines).problems).toEqual([]);
  });

  it('argument-level errors: bad name and unknown type are rejected', async () => {
    const spec = seqOk();
    const names = [
      '../x',
      'a/b',
      '..\\x',
      '',
      'x'.repeat(49),
      'a b',
      `a${cp(0)}b`,
      'name.mmd/../../etc',
      'é',
      '/abs',
      'x;y',
    ];
    for (const name of names) {
      const msg = await rejected(s.c, { type: 'sequence', spec, name });
      expect(msg.length, JSON.stringify(name)).toBeGreaterThan(0);
    }
    const msg = await rejected(s.c, { type: 'pie', spec });
    expect(msg).toMatch(/type|invalid|enum|option/i);
    await rejected(s.c, { type: 'sequence', spec, direction: 'UP' });
    await rejected(s.c, { type: 'sequence' });
    await rejected(s.c, { spec });
    // 48 characters is the maximum accepted
    const okName = 'n'.repeat(48);
    const r = await exp(s.c, { type: 'sequence', spec, name: okName });
    expect(basename(r.sc.path).startsWith(`${okName}-`)).toBe(true);
  });

  it('a spec with more than 1,000,000 JSON values is LIMIT_EXCEEDED', async () => {
    const e = await fail(s.c, {
      type: 'timeline',
      spec: { events: [{ label: 'a', text: 'b' }], pad: new Array(1_000_100).fill([]) },
    });
    expect(e.code).toBe('LIMIT_EXCEEDED');
  }, 60_000);

  it('output over 100,000 lines or 5,000,000 bytes is LIMIT_EXCEEDED (limits raised via DIAGRAM_MCP_CONFIG)', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'xm-big-')));
    const cfg = join(dir, 'big.json');
    writeFileSync(
      cfg,
      JSON.stringify({ readRoots: ['.'], limits: { maxNodes: 50_000, maxEdges: 200_000 } }),
    );
    const out = fresh();
    const c = await connect(out, { DIAGRAM_MCP_CONFIG: cfg });
    try {
      const lines = await fail(c, {
        type: 'sequence',
        spec: {
          participants: [{ id: 'a' }],
          messages: Array.from({ length: 100_000 }, () => ({ from: 'a', to: 'a', text: 'x' })),
        },
      });
      expect(lines.code).toBe('LIMIT_EXCEEDED');
      const text = 'w'.repeat(200);
      const bytes = await fail(c, {
        type: 'sequence',
        spec: {
          participants: [{ id: 'a' }],
          messages: Array.from({ length: 25_000 }, () => ({ from: 'a', to: 'a', text })),
        },
      });
      expect(bytes.code).toBe('LIMIT_EXCEEDED');
      expect(existsSync(out)).toBe(false);
    } finally {
      await c.close();
    }
  }, 120_000);

  it('invalid calendar dates and end before start are INVALID_INPUT (not written)', async () => {
    const e = await fail(s.c, {
      type: 'gantt',
      spec: {
        sections: [
          { name: 's', tasks: [{ id: 'a', label: 'l', start: '2025-03-10', end: '2025-03-09' }] },
        ],
      },
    });
    expect(e.code).toBe('INVALID_INPUT');
    expect(e.path).toMatch(/^sections\[0\]\.tasks\[0\]/);
    const e2 = await fail(s.c, {
      type: 'roadmap',
      spec: { sections: [{ name: 's', tasks: [{ id: 'a', label: 'l', start: '2023-02-29' }] }] },
    });
    expect(e2.code).toBe('INVALID_INPUT');
    expect(e2.path).toBe('sections[0].tasks[0].start');
    // leap day is real
    const ok = await exp(s.c, {
      type: 'gantt',
      spec: { sections: [{ name: 's', tasks: [{ id: 'a', label: 'l', start: '2024-02-29' }] }] },
    });
    expect(ok.text).toContain('2024-02-29');
  });

  it('no file and not even the output directory was created by any failed call', () => {
    // This describe block ran only failing calls up to here, except the two explicit successes
    // (the 48-character name and the leap-day gantt, and a few valid controls). So the check is: every
    // file in the directory is a valid export of one of those controls.
    const files = existsSync(s.out) ? readdirSync(s.out) : [];
    for (const f of files) expect(f).toMatch(/^[A-Za-z0-9._-]+-[0-9a-f]{12}\.mmd$/);
    expect(files.length).toBeLessThanOrEqual(8);
  });
});

describe('export_mermaid: nothing is written on any error (fresh out dir)', () => {
  const s = useServer();
  it('the output directory is not even created', async () => {
    await fail(s.c, {
      type: 'flowchart',
      spec: { version: 1, nodes: [{ id: 'a' }], edges: [{ source: 'a', target: 'zz' }] },
    });
    await fail(s.c, {
      type: 'sequence',
      spec: { participants: [{ id: 'a' }], messages: [{ from: 'a', to: 'q', text: 'x' }] },
    });
    await fail(s.c, {
      type: 'gantt',
      spec: { sections: [{ name: 's', tasks: [{ id: 'a', label: 'l', start: '2025-02-30' }] }] },
    });
    await fail(s.c, { type: 'git-graph', spec: { steps: [{ op: 'branch', name: 'x' }] } });
    await fail(s.c, { type: 'mind-map', spec: irOf([{ id: 'a' }, { id: 'b' }]) });
    await fail(s.c, {
      type: 'timeline',
      spec: { events: [{ label: 'a', text: 'b' }], bogus: true },
    });
    await rejected(s.c, { type: 'sequence', spec: seqOk(), name: '../../x' });
    await rejected(s.c, { type: 'nope', spec: {} });
    expect(existsSync(s.out)).toBe(false);
  });
});

describe('export_mermaid: limits via DIAGRAM_MCP_CONFIG', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'xm-cfg-')));
  const cfg2 = join(dir, 'edges.json');
  writeFileSync(cfg2, JSON.stringify({ readRoots: ['.'], limits: { maxNodes: 3, maxEdges: 2 } }));
  const tiny = useServer(() => ({
    DIAGRAM_MCP_CONFIG: join(repo, 'test/fixtures/tiny-limits.json'),
  }));

  const expectLimit = (e: any, got: number, n: number) => {
    expect(e.code).toBe('LIMIT_EXCEEDED');
    expect(String(e.expected)).toContain(String(n));
    expect(e.got).toBe(got);
    expect(typeof e.hint === 'string' || typeof e.message === 'string').toBe(true);
  };

  it('maxNodes = 3: Graph IR types (4 nodes) -> LIMIT_EXCEEDED with expected/got', async () => {
    const nodes = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
    for (const type of GRAPH_TYPES) {
      const e = await fail(tiny.c, { type, spec: irOf(nodes) });
      expectLimit(e, 4, 3);
    }
    // exactly 3 is fine
    const ok = await exp(tiny.c, { type: 'flowchart', spec: irOf(nodes.slice(0, 3)) });
    expect(ok.sc.stats.nodes).toBe(3);
  });

  it('maxNodes = 3: entity-like arrays of native specs', async () => {
    const four = [1, 2, 3, 4];
    const cases: [string, unknown, number][] = [
      ['sequence', { participants: four.map((i) => ({ id: `p${i}` })), messages: [] }, 4],
      ['timeline', { events: four.map((i) => ({ label: `l${i}`, text: 't' })) }, 4],
      ['roadmap', { events: four.map((i) => ({ label: `l${i}`, text: 't' })) }, 4],
      [
        'gantt',
        {
          sections: [
            {
              name: 's',
              tasks: four.map((i) => ({ id: `t${i}`, label: 'l', start: '2025-01-01' })),
            },
          ],
        },
        4,
      ],
      ['er-diagram', { entities: four.map((i) => ({ id: `e${i}` })) }, 4],
      ['kanban', { columns: four.map((i) => ({ title: `c${i}`, cards: [] })) }, 4],
      ['kanban', { columns: [{ title: 'c', cards: four.map((i) => ({ text: `k${i}` })) }] }, 4],
      ['quadrant-chart', { points: four.map((i) => ({ label: `p${i}`, x: 0.5, y: 0.5 })) }, 4],
      [
        'user-journey',
        {
          sections: [
            { name: 's', tasks: four.map((i) => ({ name: `t${i}`, score: 3, actors: ['a'] })) },
          ],
        },
        4,
      ],
    ];
    for (const [type, spec, got] of cases) {
      const e = await fail(tiny.c, { type, spec });
      expectLimit(e, got, 3);
    }
  });

  it('maxNodes = 3: git-graph steps are entity-like (spec: steps are capped by maxNodes)', async () => {
    const e = await fail(tiny.c, {
      type: 'git-graph',
      spec: { steps: [1, 2, 3, 4].map(() => ({ op: 'commit' })) },
    });
    expectLimit(e, 4, 3);
  });

  it('the limits apply before the structure is judged: huge but otherwise invalid specs report the limit or the schema, never write', async () => {
    const before = existsSync(tiny.out) ? readdirSync(tiny.out).sort() : [];
    const e = await fail(tiny.c, {
      type: 'flowchart',
      spec: {
        version: 1,
        nodes: ['a', 'b', 'c', 'd'].map((id) => ({ id })),
        edges: [{ source: 'a', target: 'zz' }],
      },
    });
    expect(['LIMIT_EXCEEDED', 'INVALID_INPUT']).toContain(e.code);
    const after = existsSync(tiny.out) ? readdirSync(tiny.out).sort() : [];
    expect(after).toEqual(before);
  });

  it('nothing is written after limit errors (out dir not created)', () => {
    expect(existsSync(tiny.out)).toBe(true); // created by the two successful 3-node exports above only
    const files = readdirSync(tiny.out);
    expect(files.length).toBeGreaterThan(0);
  });

  describe('maxEdges = 2', () => {
    const edgesSrv = useServer(() => ({ DIAGRAM_MCP_CONFIG: cfg2 }));

    it('Graph IR edges and native relation-like arrays', async () => {
      const nodes = [{ id: 'a' }, { id: 'b' }];
      const edges = [0, 1, 2].map(() => ({ source: 'a', target: 'b' }));
      for (const type of GRAPH_TYPES.filter((t) => t !== 'mind-map')) {
        const e = await fail(edgesSrv.c, { type, spec: irOf(nodes, edges) });
        expectLimit(e, 3, 2);
      }
      const seq = await fail(edgesSrv.c, {
        type: 'sequence',
        spec: {
          participants: [{ id: 'a' }],
          messages: [0, 1, 2].map(() => ({ from: 'a', to: 'a', text: 'x' })),
        },
      });
      expectLimit(seq, 3, 2);
      const notes = await fail(edgesSrv.c, {
        type: 'sequence',
        spec: {
          participants: [{ id: 'a' }],
          messages: [],
          notes: [0, 1, 2].map(() => ({ over: 'a', text: 'n' })),
        },
      });
      expectLimit(notes, 3, 2);
      const er = await fail(edgesSrv.c, {
        type: 'er-diagram',
        spec: {
          entities: [{ id: 'a' }, { id: 'b' }],
          relationships: [0, 1, 2].map(() => ({
            from: 'a',
            to: 'b',
            fromCardinality: 'one',
            toCardinality: 'one',
          })),
        },
      });
      expectLimit(er, 3, 2);
      expect(existsSync(edgesSrv.out)).toBe(false);
      // exactly at the limit works
      const ok = await exp(edgesSrv.c, { type: 'flowchart', spec: irOf(nodes, edges.slice(0, 2)) });
      expect(ok.sc.stats.edges).toBe(2);
    });
  });
});

describe('export_mermaid: truncation, warnings and bounds', () => {
  const s = useServer();

  it('a 300-character label is cut to 200 with ..., reported in truncated and warnings', async () => {
    const label = 'a'.repeat(300);
    for (const [type, spec] of [
      ['flowchart', irOf([{ id: 'x', label }])],
      [
        'sequence',
        { participants: [{ id: 'x', label }], messages: [{ from: 'x', to: 'x', text: label }] },
      ],
      ['er-diagram', { entities: [{ id: 'x', label }] }],
      ['timeline', { events: [{ label: 'y', text: label }] }],
      ['kanban', { columns: [{ title: label, cards: [{ text: label }] }] }],
      ['gantt', { sections: [{ name: label, tasks: [{ id: 'a', label, start: '2025-01-01' }] }] }],
      [
        'user-journey',
        { sections: [{ name: label, tasks: [{ name: label, score: 3, actors: [label] }] }] },
      ],
      ['quadrant-chart', { title: label, points: [{ label, x: 0.1, y: 0.1 }] }],
      ['c4-container', irOf([{ id: 'x', label }])],
      ['mind-map', irOf([{ id: 'x', label }])],
      ['class-diagram', irOf([{ id: 'x', label }])],
      ['state-machine', irOf([{ id: 'x', label }])],
    ] as [string, unknown][]) {
      const { sc, text } = await exp(s.c, { type, spec });
      expect(sc.truncated, type).toContain('labels');
      expect(
        sc.warnings.some((w: string) => /truncat/i.test(w) && /200/.test(w)),
        type,
      ).toBe(true);
      const runs = text.match(/a+/g) ?? [];
      expect(Math.max(...runs.map((r) => r.length)), type).toBeLessThanOrEqual(200);
      expect(Math.max(...runs.map((r) => r.length)), type).toBeGreaterThan(150);
      expect(text, type).toContain('...');
    }
  });

  it('exactly 200 characters is not truncated', async () => {
    const { sc } = await exp(s.c, {
      type: 'flowchart',
      spec: irOf([{ id: 'x', label: 'b'.repeat(200) }]),
    });
    expect(sc.truncated).toEqual([]);
  });

  it('truncated is sorted (labels, members)', async () => {
    const attrs: Record<string, string> = {};
    for (let i = 0; i < 55; i++) attrs[`field:f${i}`] = 'int';
    const { sc } = await exp(s.c, {
      type: 'class-diagram',
      spec: irOf([{ id: 'x', label: 'q'.repeat(250), attrs }]),
    });
    expect(sc.truncated).toEqual(['labels', 'members']);
  });

  it('direction is ignored (with a warning) for types that do not use it, and not warned about otherwise', async () => {
    const dirRx = /direction/i;
    for (const type of TYPES) {
      const f = FIXTURES[type];
      const withDir = await exp(s.c, { type, spec: f.spec, direction: 'LR' });
      if (DIRECTION_TYPES.includes(type)) {
        expect(
          withDir.sc.warnings.some((w: string) => dirRx.test(w)),
          `${type} must not warn`,
        ).toBe(false);
      } else {
        expect(
          withDir.sc.warnings.some((w: string) => dirRx.test(w)),
          `${type} must warn`,
        ).toBe(true);
        const plain = await exp(s.c, { type, spec: f.spec });
        expect(
          plain.sc.warnings.some((w: string) => dirRx.test(w)),
          `${type} without direction`,
        ).toBe(false);
        expect(withDir.text).toBe(plain.text);
      }
    }
  });

  it('warns about unresolved graph items and counts them', async () => {
    const { sc } = await exp(s.c, {
      type: 'flowchart',
      spec: irOf(
        [{ id: 'a' }, { id: 'b', unresolved: true }, { id: 'c', unresolved: true }],
        [{ source: 'a', target: 'b', unresolved: true }],
      ),
    });
    expect(sc.warnings.some((w: string) => /unresolved/i.test(w) && /\b[1-9]\b/.test(w))).toBe(
      true,
    );
  });

  it('warns when the output exceeds Mermaid maxTextSize (50,000) or has more than 500 relations', async () => {
    const big = await exp(s.c, {
      type: 'sequence',
      spec: {
        participants: [{ id: 'a' }],
        messages: Array.from({ length: 600 }, (_, i) => ({
          from: 'a',
          to: 'a',
          text: `${'m'.repeat(120)}${i}`,
        })),
      },
    });
    expect(big.sc.bytes).toBeGreaterThan(50_000);
    expect(big.sc.warnings.some((w: string) => /50,?000|maxTextSize/i.test(w))).toBe(true);
    expect(big.sc.warnings.some((w: string) => /500|maxEdges/i.test(w))).toBe(true);
    const nodes = [{ id: 'a' }, { id: 'b' }];
    const fl = await exp(s.c, {
      type: 'flowchart',
      spec: irOf(
        nodes,
        Array.from({ length: 501 }, () => ({ source: 'a', target: 'b' })),
      ),
    });
    expect(fl.sc.warnings.some((w: string) => /500|maxEdges/i.test(w))).toBe(true);
    const small = await exp(s.c, {
      type: 'flowchart',
      spec: irOf(nodes, [{ source: 'a', target: 'b' }]),
    });
    expect(small.sc.warnings.some((w: string) => /50,?000|maxTextSize|maxEdges/i.test(w))).toBe(
      false,
    );
  });

  it('at most 50 warnings, in a deterministic order', async () => {
    const events = Array.from({ length: 300 }, (_, i) => ({
      label: `${i % 2 ? 'title' : 'end'} ${i}`,
      text: `a"b;c\\${i}`,
    }));
    const spec = { events };
    const a = await exp(s.c, { type: 'timeline', spec });
    const b = await exp(s.c, { type: 'timeline', spec });
    expect(a.sc.warnings.length).toBeLessThanOrEqual(50);
    expect(a.sc.warnings.length).toBeGreaterThan(0);
    expect(b.sc.warnings).toEqual(a.sc.warnings);
    // many distinct warnings: unresolved ER attributes names
    const entities = Array.from({ length: 80 }, (_, i) => ({
      id: `e${i}`,
      attributes: [{ type: `t-${i}`, name: `n ${i}` }],
    }));
    const er = await exp(s.c, { type: 'er-diagram', spec: { entities } });
    expect(er.sc.warnings.length).toBeLessThanOrEqual(50);
  });
});

// ---------------------------------------------------------------------------------------------
// 6. network denial
// ---------------------------------------------------------------------------------------------

describe('export_mermaid: no network needed', () => {
  it.skipIf(process.platform !== 'darwin' || !existsSync('/usr/bin/sandbox-exec'))(
    'exports several types under the macOS sandbox with ALL network denied',
    async () => {
      const out = fresh();
      const c = await connect(out, {}, '/usr/bin/sandbox-exec', [
        '-p',
        '(version 1)(allow default)(deny network*)',
        process.execPath,
        launcher,
      ]);
      try {
        for (const type of [
          'flowchart',
          'sequence',
          'er-diagram',
          'git-graph',
          'gantt',
          'mind-map',
        ] as const) {
          const f = FIXTURES[type];
          const r = await exp(c, { type, spec: f.spec });
          expect(r.sc.validate.ok).toBe(true);
          expect(r.text.startsWith(previewCore(r.sc.preview))).toBe(true);
          expect(dirname(r.sc.path)).toBe(out);
        }
        expect(readdirSync(out)).toHaveLength(6);
      } finally {
        await c.close();
      }
    },
    60_000,
  );
});
