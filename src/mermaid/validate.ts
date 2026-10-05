// Conservative STRUCTURAL validator for the Mermaid source this module emits. It is NOT Mermaid: there is no
// Mermaid parser here. It checks the output against a small, pinned syntax subset (see
// docs/knowledge/engine-notes/m8.md): exact header, one anchored statement grammar per line, indentation = nesting,
// balanced blocks, quoted text made only of safe characters or numeric entities, resolvable references,
// unique ids, no directives / click / %% / frontmatter / HTML.
import { DATE_LEAD, MERMAID_VERSION, RESERVED_LEAD } from './text.ts';

export type Family =
  | 'flowchart'
  | 'state'
  | 'class'
  | 'er'
  | 'c4Context'
  | 'c4Container'
  | 'c4Component'
  | 'sequence'
  | 'gantt'
  | 'timeline'
  | 'kanban'
  | 'quadrant'
  | 'journey'
  | 'mindmap'
  | 'gitgraph';

export interface Issue {
  line: number;
  message: string;
}
export interface Verdict {
  ok: boolean;
  checker: string;
  issues: Issue[];
}
export const CHECKER = `structural-subset (not Mermaid itself; syntax pinned to Mermaid ${MERMAID_VERSION})`;

const re = (src: string) => new RegExp(src, 'u');
// entity-escaped text: safe characters or numeric entities only
const TXT = String.raw`(?:[\p{L}\p{N}\p{M} .,_\-+/?!@*=$^']|#\d{1,7};)`;
const QT = `"${TXT}*"`;
// plain text characters (no escape available in those contexts)
const PCH = String.raw`[\p{L}\p{N}\p{M} .,_\-+/?!@*=$^'()]`;
const PLAIN = `${PCH}+`;
const ID_N = String.raw`n\d+`;
const DIRS = '(?:TB|LR|BT|RL)';

const HAZARD = [/%%/, /javascript:/i, /<script/i, /<iframe/i, /<img/i, /<svg/i];

function hiddenChar(c: number): boolean {
  return (
    c < 0x20 ||
    c === 0x7f ||
    (c >= 0x200b && c <= 0x200f) ||
    (c >= 0x2028 && c <= 0x202e) ||
    (c >= 0x2066 && c <= 0x2069) ||
    c === 0xfeff
  );
}

class Run {
  issues: Issue[] = [];
  add(line: number, message: string) {
    if (this.issues.length < 50) this.issues.push({ line, message });
  }
}

interface Row {
  n: number;
  indent: number;
  body: string;
}

const leadOk = (s: string, dates = false): boolean => {
  const first = /^[A-Za-z0-9_-]+/.exec(s)?.[0]?.toLowerCase() ?? '';
  return !RESERVED_LEAD.has(first) && !/^[-+=*!?@$^/]/.test(s) && !(dates && DATE_LEAD.test(s));
};

export function validateMermaid(family: Family, text: string): Verdict {
  const r = new Run();
  const lines = text.split('\n');
  if (lines.length < 2 || lines[lines.length - 1] !== '')
    r.add(lines.length, 'output must end with exactly one newline');
  lines.pop();
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    for (const ch of l)
      if (hiddenChar(ch.codePointAt(0)!)) r.add(i + 1, 'control or invisible character');
    if (/\t/.test(l)) r.add(i + 1, 'tab character');
    if (l === '') r.add(i + 1, 'blank line');
    else if (/\s$/.test(l)) r.add(i + 1, 'trailing whitespace');
    for (const h of HAZARD) if (h.test(l)) r.add(i + 1, `forbidden construct ${h}`);
  }
  if (r.issues.length === 0) {
    const rows: Row[] = lines.slice(1).map((l, i) => {
      const indent = l.length - l.trimStart().length;
      return { n: i + 2, indent, body: l.slice(indent) };
    });
    CHECKS[family](lines[0]!, rows, r);
  }
  return { ok: r.issues.length === 0, checker: CHECKER, issues: r.issues };
}

const header = (r: Run, got: string, want: string | RegExp) => {
  const ok = typeof want === 'string' ? got === want : want.test(got);
  if (!ok) r.add(1, `expected header ${String(want)}, got "${got.slice(0, 40)}"`);
};

// ---------------------------------------------------------------- flowchart

const SHAPE_PAIRS = [
  ['\\["', '"\\]'],
  ['\\("', '"\\)'],
  ['\\(\\["', '"\\]\\)'],
  ['\\[\\("', '"\\)\\]'],
  ['\\(\\("', '"\\)\\)'],
  ['\\{"', '"\\}'],
  ['\\{\\{"', '"\\}\\}'],
  ['\\[\\["', '"\\]\\]'],
  ['\\[/"', '"/\\]'],
];
const FLOW_CLASSDEF = 'classDef unresolved stroke-dasharray:5 5,stroke:#b45309,color:#92400e';
const FLOW_NODE = re(`^(${ID_N})(?:${SHAPE_PAIRS.map(([o, c]) => `${o}${TXT}*${c}`).join('|')})$`);

function checkFlowchart(h: string, rows: Row[], r: Run) {
  header(r, h, re(`^flowchart ${DIRS}$`));
  const nodes = new Set<string>();
  const groups = new Set<string>();
  const used: [number, string][] = [];
  let depth = 0;
  for (const { n, indent, body } of rows) {
    let m: RegExpExecArray | null;
    const want = (d: number) => {
      if (indent !== 4 * (1 + d)) r.add(n, `indent ${indent} does not match nesting depth ${d}`);
    };
    if ((m = re(`^subgraph (s\\d+)\\["${TXT}*"\\]$`).exec(body))) {
      want(depth);
      if (groups.has(m[1]!)) r.add(n, `duplicate subgraph ${m[1]}`);
      groups.add(m[1]!);
      depth++;
    } else if (body === 'end') {
      if (depth === 0) r.add(n, '"end" without subgraph');
      else depth--;
      want(depth);
    } else if ((m = FLOW_NODE.exec(body))) {
      want(depth);
      if (nodes.has(m[1]!)) r.add(n, `duplicate node ${m[1]}`);
      nodes.add(m[1]!);
    } else if (
      (m = re(`^(${ID_N}) (?:-->|-\\.->|==>|---|-\\.-|===)(?:\\|${QT}\\|)? (${ID_N})$`).exec(body))
    ) {
      want(0);
      if (depth !== 0) r.add(n, 'edge inside a subgraph');
      used.push([n, m[1]!], [n, m[2]!]);
    } else if (body === FLOW_CLASSDEF) want(0);
    else if ((m = re(`^class (${ID_N}(?:,${ID_N})*) unresolved$`).exec(body))) {
      want(0);
      for (const id of m[1]!.split(',')) used.push([n, id]);
    } else r.add(n, 'unrecognized statement');
  }
  if (depth !== 0) r.add(rows.length + 1, 'unclosed subgraph');
  for (const [n, id] of used) if (!nodes.has(id)) r.add(n, `reference to undeclared node ${id}`);
}

// ---------------------------------------------------------------- state

function checkState(h: string, rows: Row[], r: Run) {
  header(r, h, 'stateDiagram-v2');
  const decl = new Set<string>();
  const groupDecl = new Set<string>();
  const opened = new Set<string>();
  const used: [number, string][] = [];
  let depth = 0;
  rows.forEach(({ n, indent, body }, k) => {
    let m: RegExpExecArray | null;
    const want = (d: number) => {
      if (indent !== 4 * (1 + d)) r.add(n, `indent ${indent} does not match nesting depth ${d}`);
    };
    if (re(`^direction ${DIRS}$`).test(body)) {
      if (k !== 0) r.add(n, 'direction must be the first statement');
      want(0);
    } else if ((m = re(`^state "${TXT}*" as ([ng]\\d+)$`).exec(body))) {
      want(depth);
      if (decl.has(m[1]!) || groupDecl.has(m[1]!)) r.add(n, `duplicate declaration ${m[1]}`);
      (m[1]!.startsWith('g') ? groupDecl : decl).add(m[1]!);
    } else if ((m = re(`^state (${ID_N}) <<(?:choice|fork|join)>>$`).exec(body))) {
      want(depth);
      if (decl.has(m[1]!)) r.add(n, `duplicate declaration ${m[1]}`);
      decl.add(m[1]!);
    } else if ((m = /^state (g\d+) \{$/.exec(body))) {
      want(depth);
      if (!groupDecl.has(m[1]!) || opened.has(m[1]!))
        r.add(n, `composite ${m[1]} not declared once with a description`);
      opened.add(m[1]!);
      depth++;
    } else if (body === '}') {
      if (depth === 0) r.add(n, 'unbalanced }');
      else depth--;
      want(depth);
    } else if (
      (m = re(`^(\\[\\*\\]|${ID_N}) --> (\\[\\*\\]|${ID_N})(?: : ${TXT}+)?$`).exec(body))
    ) {
      want(depth);
      for (const id of [m[1]!, m[2]!]) if (id !== '[*]') used.push([n, id]);
    } else r.add(n, 'unrecognized statement');
  });
  if (depth !== 0) r.add(rows.length + 1, 'unclosed composite state');
  for (const [n, id] of used) if (!decl.has(id)) r.add(n, `transition uses undeclared state ${id}`);
}

// ---------------------------------------------------------------- class

const MEMBER = String.raw`[\p{L}\p{N}\p{M} .,_\-+/?!@*=$^'()\[\]:~]+`;
function checkClass(h: string, rows: Row[], r: Run) {
  header(r, h, 'classDiagram');
  const classes = new Set<string>();
  const nsSeen = new Set<string>();
  const used: [number, string][] = [];
  let inNs = false;
  rows.forEach(({ n, indent, body }, k) => {
    let m: RegExpExecArray | null;
    const want = (d: number) => {
      if (indent !== 4 * (1 + d)) r.add(n, `indent ${indent} does not match nesting depth ${d}`);
    };
    if (re(`^direction ${DIRS}$`).test(body)) {
      if (k !== 0) r.add(n, 'direction must be the first statement');
      want(0);
    } else if ((m = /^namespace (g\d+) \{$/.exec(body))) {
      want(0);
      if (inNs) r.add(n, 'nested namespace');
      if (nsSeen.has(m[1]!)) r.add(n, `duplicate namespace ${m[1]}`);
      nsSeen.add(m[1]!);
      inNs = true;
    } else if (body === '}') {
      if (!inNs) r.add(n, 'unbalanced }');
      inNs = false;
      want(0);
    } else if ((m = re(`^class (${ID_N})\\["${TXT}*"\\]$`).exec(body))) {
      want(inNs ? 1 : 0);
      if (classes.has(m[1]!)) r.add(n, `duplicate class ${m[1]}`);
      classes.add(m[1]!);
    } else if ((m = re(`^<<(?:interface|abstract|enumeration|service)>> (${ID_N})$`).exec(body))) {
      want(0);
      used.push([n, m[1]!]);
    } else if ((m = re(`^(${ID_N}) : [+\\-#~]?${MEMBER}$`).exec(body))) {
      want(0);
      used.push([n, m[1]!]);
    } else if (
      (m = re(
        `^(${ID_N}) (?:<\\|--|<\\|\\.\\.|\\*--|o--|\\.\\.>|-->|--) (${ID_N})(?: : ${PLAIN})?$`,
      ).exec(body))
    ) {
      want(0);
      used.push([n, m[1]!], [n, m[2]!]);
    } else r.add(n, 'unrecognized statement');
  });
  if (inNs) r.add(rows.length + 1, 'unclosed namespace');
  for (const [n, id] of used) if (!classes.has(id)) r.add(n, `reference to undeclared class ${id}`);
}

// ---------------------------------------------------------------- ER

const ER_IDENT = '[A-Za-z_][A-Za-z0-9_]{0,63}';
function checkEr(h: string, rows: Row[], r: Run) {
  header(r, h, 'erDiagram');
  const ents = new Set<string>();
  const used: [number, string][] = [];
  let open = false;
  for (const { n, indent, body } of rows) {
    let m: RegExpExecArray | null;
    const want = (d: number) => {
      if (indent !== 4 * (1 + d)) r.add(n, `indent ${indent} does not match nesting depth ${d}`);
    };
    if ((m = re(`^(e\\d+)\\["${TXT}*"\\](?: (\\{))?$`).exec(body))) {
      want(0);
      if (open) r.add(n, 'entity inside entity block');
      if (ents.has(m[1]!)) r.add(n, `duplicate entity ${m[1]}`);
      ents.add(m[1]!);
      open = m[2] === '{';
    } else if (body === '}') {
      if (!open) r.add(n, 'unbalanced }');
      open = false;
      want(0);
    } else if (
      open &&
      re(`^${ER_IDENT} ${ER_IDENT}(?: (?:PK|FK|UK)(?:, (?:PK|FK|UK))*)?(?: "${PCH}+")?$`).test(body)
    ) {
      want(1);
    } else if (
      !open &&
      (m = re(
        `^(e\\d+) (?:\\|\\||\\|o|\\}o|\\}\\|)(?:--|\\.\\.)(?:\\|\\||o\\||o\\{|\\|\\{) (e\\d+) : "${PCH}*"$`,
      ).exec(body))
    ) {
      want(0);
      used.push([n, m[1]!], [n, m[2]!]);
    } else r.add(n, 'unrecognized statement');
  }
  if (open) r.add(rows.length + 1, 'unclosed entity block');
  for (const [n, id] of used)
    if (!ents.has(id)) r.add(n, `relationship uses undeclared entity ${id}`);
}

// ---------------------------------------------------------------- C4

const C4_MACRO =
  'Person|Person_Ext|System|SystemDb|SystemQueue|System_Ext|Container|ContainerDb|ContainerQueue|Container_Ext|Component|ComponentDb|ComponentQueue|Component_Ext';
const C4Q = String.raw`"[\p{L}\p{N}\p{M} .,_\-+/?!@*=$^'():\[\]]*"`;
const checkC4 = (level: string) => (h: string, rows: Row[], r: Run) => {
  header(r, h, level);
  const els = new Set<string>();
  const bounds = new Set<string>();
  const used: [number, string][] = [];
  let depth = 0;
  for (const { n, indent, body } of rows) {
    let m: RegExpExecArray | null;
    const want = (d: number) => {
      if (indent !== 4 * (1 + d)) r.add(n, `indent ${indent} does not match nesting depth ${d}`);
    };
    if (re(`^title ${PLAIN}$`).test(body)) want(0);
    else if ((m = re(`^(?:${C4_MACRO})\\((e\\d+), ${C4Q}(?:, ${C4Q}){0,2}\\)$`).exec(body))) {
      want(depth);
      if (els.has(m[1]!)) r.add(n, `duplicate element ${m[1]}`);
      els.add(m[1]!);
    } else if (
      (m = re(
        `^(?:Boundary|Enterprise_Boundary|System_Boundary|Container_Boundary)\\((b\\d+), ${C4Q}\\) \\{$`,
      ).exec(body))
    ) {
      want(depth);
      if (bounds.has(m[1]!)) r.add(n, `duplicate boundary ${m[1]}`);
      bounds.add(m[1]!);
      depth++;
    } else if (body === '}') {
      if (depth === 0) r.add(n, 'unbalanced }');
      else depth--;
      want(depth);
    } else if ((m = re(`^(?:Rel|BiRel)\\((e\\d+), (e\\d+), ${C4Q}(?:, ${C4Q})?\\)$`).exec(body))) {
      want(0);
      used.push([n, m[1]!], [n, m[2]!]);
    } else r.add(n, 'unrecognized statement');
  }
  if (depth !== 0) r.add(rows.length + 1, 'unclosed boundary');
  for (const [n, id] of used)
    if (!els.has(id)) r.add(n, `relationship uses undeclared element ${id}`);
};

// ---------------------------------------------------------------- mind map

function checkMindmap(h: string, rows: Row[], r: Run) {
  header(r, h, 'mindmap');
  if (rows.length === 0) return r.add(2, 'empty mind map');
  const ids = new Set<string>();
  let prev = 0;
  rows.forEach(({ n, indent, body }, k) => {
    const m = re(`^(${ID_N})(?:\\(\\("${TXT}*"\\)\\)|\\["${TXT}*"\\])$`).exec(body);
    if (!m) return r.add(n, 'unrecognized statement');
    if (ids.has(m[1]!)) r.add(n, `duplicate node ${m[1]}`);
    ids.add(m[1]!);
    if (indent % 2 !== 0 || indent < 2) r.add(n, 'indent must be an even number >= 2');
    if (k === 0) {
      if (indent !== 2 || !body.includes('(("'))
        r.add(n, 'first node must be the root at indent 2, drawn as a circle');
    } else {
      if (indent < 4) r.add(n, 'only the first line may be at the root indent');
      if (indent > prev + 2) r.add(n, 'indent increases by more than one level');
      if (body.includes('(("')) r.add(n, 'only the root is a circle');
    }
    prev = indent;
  });
}

// ---------------------------------------------------------------- sequence

function checkSequence(h: string, rows: Row[], r: Run) {
  header(r, h, 'sequenceDiagram');
  const parts = new Set<string>();
  const used: [number, string][] = [];
  for (const { n, indent, body } of rows) {
    let m: RegExpExecArray | null;
    if (indent !== 4) r.add(n, 'indent must be 4');
    if (re(`^title ${PLAIN}$`).test(body)) continue;
    if ((m = re(`^participant (p\\d+) as ${TXT}+$`).exec(body))) {
      if (parts.has(m[1]!)) r.add(n, `duplicate participant ${m[1]}`);
      parts.add(m[1]!);
    } else if ((m = re(`^(p\\d+)(?:->>|-\\)|-->>)(p\\d+): ${TXT}+$`).exec(body))) {
      used.push([n, m[1]!], [n, m[2]!]);
    } else if ((m = re(`^Note over (p\\d+)(?:,(p\\d+))?: ${TXT}+$`).exec(body))) {
      used.push([n, m[1]!]);
      if (m[2]) used.push([n, m[2]]);
    } else r.add(n, 'unrecognized statement');
  }
  if (parts.size === 0) r.add(1, 'no participants');
  for (const [n, id] of used)
    if (!parts.has(id)) r.add(n, `reference to undeclared participant ${id}`);
}

// ---------------------------------------------------------------- gantt / timeline / quadrant / journey

const DATE = String.raw`(\d{4})-(\d{2})-(\d{2})`;
const realDate = (y: string, m: string, d: string) =>
  new Date(Date.UTC(+y, +m - 1, +d)).toISOString().slice(0, 10) === `${y}-${m}-${d}`;

function checkGantt(h: string, rows: Row[], r: Run) {
  header(r, h, 'gantt');
  const ids = new Set<string>();
  let section = false;
  let tasks = 0;
  for (const { n, indent, body } of rows) {
    let m: RegExpExecArray | null;
    if (re(`^title ${PLAIN}$`).test(body) || body === 'dateFormat YYYY-MM-DD') {
      if (indent !== 4) r.add(n, 'indent must be 4');
    } else if (re(`^section ${PLAIN}$`).test(body)) {
      if (indent !== 4) r.add(n, 'indent must be 4');
      section = true;
    } else if ((m = re(`^(${PLAIN}) :(t\\d+), ${DATE}, (?:${DATE}|(\\d+)d)$`).exec(body))) {
      if (indent !== 8) r.add(n, 'indent must be 8');
      if (!section) r.add(n, 'task before any section');
      if (!leadOk(m[1]!, true)) r.add(n, 'task label starts with a reserved word or a date');
      if (ids.has(m[2]!)) r.add(n, `duplicate task id ${m[2]}`);
      ids.add(m[2]!);
      if (!realDate(m[3]!, m[4]!, m[5]!)) r.add(n, 'start is not a real date');
      if (m[6] !== undefined) {
        if (!realDate(m[6], m[7]!, m[8]!)) r.add(n, 'end is not a real date');
        else if (`${m[6]}-${m[7]}-${m[8]}` < `${m[3]}-${m[4]}-${m[5]}`)
          r.add(n, 'end before start');
      }
      tasks++;
    } else r.add(n, 'unrecognized statement');
  }
  if (tasks === 0) r.add(1, 'no tasks');
}

function checkTimeline(h: string, rows: Row[], r: Run) {
  header(r, h, 'timeline');
  let events = 0;
  for (const { n, indent, body } of rows) {
    let m: RegExpExecArray | null;
    if (indent !== 4) r.add(n, 'indent must be 4');
    if (re(`^title ${PLAIN}$`).test(body)) continue;
    if ((m = re(`^(${PLAIN}) : ${PLAIN}$`).exec(body))) {
      if (!leadOk(m[1]!)) r.add(n, 'event label starts with a reserved word');
      events++;
    } else r.add(n, 'unrecognized statement');
  }
  if (events === 0) r.add(1, 'no events');
}

const COORD = '(?:0|1|0\\.\\d{1,4})';
function checkQuadrant(h: string, rows: Row[], r: Run) {
  header(r, h, 'quadrantChart');
  let points = 0;
  for (const { n, indent, body } of rows) {
    if (indent !== 4) r.add(n, 'indent must be 4');
    if (re(`^title ${PLAIN}$`).test(body)) continue;
    if (re(`^[xy]-axis ${PLAIN}(?: --> ${PLAIN})?$`).test(body)) continue;
    if (re(`^quadrant-[1-4] ${PLAIN}$`).test(body)) continue;
    const m = re(`^(${PLAIN}): \\[${COORD}, ${COORD}\\]$`).exec(body);
    if (m) {
      if (!leadOk(m[1]!)) r.add(n, 'point label starts with a reserved word');
      points++;
    } else r.add(n, 'unrecognized statement');
  }
  if (points === 0) r.add(1, 'no points');
}

function checkJourney(h: string, rows: Row[], r: Run) {
  header(r, h, 'journey');
  let section = false;
  const ACTOR = String.raw`[\p{L}\p{N}\p{M} .\-_+/?!@*=$^'()]+`;
  for (const { n, indent, body } of rows) {
    let m: RegExpExecArray | null;
    if (re(`^title ${PLAIN}$`).test(body)) {
      if (indent !== 4) r.add(n, 'indent must be 4');
    } else if (re(`^section ${PLAIN}$`).test(body)) {
      if (indent !== 4) r.add(n, 'indent must be 4');
      section = true;
    } else if ((m = re(`^(${PLAIN}): [1-5]: ${ACTOR}(?:, ${ACTOR})*$`).exec(body))) {
      if (indent !== 8) r.add(n, 'indent must be 8');
      if (!section) r.add(n, 'task before any section');
      if (!leadOk(m[1]!)) r.add(n, 'task name starts with a reserved word');
    } else r.add(n, 'unrecognized statement');
  }
}

// ---------------------------------------------------------------- kanban

function checkKanban(h: string, rows: Row[], r: Run) {
  header(r, h, 'kanban');
  const T = String.raw`[\p{L}\p{N}\p{M} .,_\-+/?!@*=$^']+`;
  const NOQ = String.raw`[\p{L}\p{N}\p{M} .\-_+/?!*=$^()]+`;
  const META = `(?:ticket: '${NOQ}'|assigned: '${NOQ}'|priority: '(?:Very High|High|Low|Very Low)')`;
  const ids = new Set<string>();
  let col = false;
  for (const { n, indent, body } of rows) {
    let m: RegExpExecArray | null;
    if ((m = re(`^(c\\d+)\\[(${T.replace('@', '')})\\]$`).exec(body))) {
      if (indent !== 4) r.add(n, 'column indent must be 4');
      if (ids.has(m[1]!)) r.add(n, `duplicate id ${m[1]}`);
      ids.add(m[1]!);
      col = true;
    } else if (
      (m = re(`^(k\\d+)\\[(${T.replace('@', '')})\\](?:@\\{ ${META}(?:, ${META})* \\})?$`).exec(
        body,
      ))
    ) {
      if (indent !== 8) r.add(n, 'card indent must be 8');
      if (!col) r.add(n, 'card before any column');
      if (ids.has(m[1]!)) r.add(n, `duplicate id ${m[1]}`);
      ids.add(m[1]!);
    } else r.add(n, 'unrecognized statement');
  }
  if (!col) r.add(1, 'no columns');
}

// ---------------------------------------------------------------- git graph

function checkGit(h: string, rows: Row[], r: Run) {
  header(r, h, 'gitGraph');
  const GID = String.raw`[\p{L}\p{N}\p{M} .,_\-+/?!@*=$^':]+`;
  const GTAG = String.raw`[\p{L}\p{N}\p{M} .,_\-+/?!@*=$^'():]+`;
  const NAME = '[A-Za-z][A-Za-z0-9_-]{0,47}';
  const branches = new Set(['main']);
  const commitIds = new Set<string>();
  let commits = 0;
  rows.forEach(({ n, indent, body }, k) => {
    let m: RegExpExecArray | null;
    if (indent !== 4) r.add(n, 'indent must be 4');
    if (
      (m = re(`^commit id: "(${GID})"(?: tag: "${GTAG}")?(?: type: (?:REVERSE|HIGHLIGHT))?$`).exec(
        body,
      ))
    ) {
      if (commitIds.has(m[1]!)) r.add(n, `duplicate commit id "${m[1]}"`);
      commitIds.add(m[1]!);
      commits++;
    } else {
      if (k === 0) r.add(n, 'first statement must be a commit');
      if ((m = re(`^branch (${NAME})$`).exec(body))) {
        if (branches.has(m[1]!)) r.add(n, `branch ${m[1]} already exists`);
        branches.add(m[1]!);
      } else if ((m = re(`^checkout (${NAME})$`).exec(body))) {
        if (!branches.has(m[1]!)) r.add(n, `unknown branch ${m[1]}`);
      } else if ((m = re(`^merge (${NAME}) id: "(${GID})"(?: tag: "${GTAG}")?$`).exec(body))) {
        if (!branches.has(m[1]!)) r.add(n, `unknown branch ${m[1]}`);
        if (commitIds.has(m[2]!)) r.add(n, `duplicate commit id "${m[2]}"`);
        commitIds.add(m[2]!);
        commits++;
      } else if ((m = re(`^cherry-pick id: "(${GID})"$`).exec(body))) {
        if (!commitIds.has(m[1]!)) r.add(n, `cherry-pick of unknown commit "${m[1]}"`);
        commits++;
      } else r.add(n, 'unrecognized statement');
    }
  });
  if (commits === 0) r.add(1, 'no commits');
}

const CHECKS: Record<Family, (h: string, rows: Row[], r: Run) => void> = {
  flowchart: checkFlowchart,
  state: checkState,
  class: checkClass,
  er: checkEr,
  c4Context: checkC4('C4Context'),
  c4Container: checkC4('C4Container'),
  c4Component: checkC4('C4Component'),
  sequence: checkSequence,
  gantt: checkGantt,
  timeline: checkTimeline,
  kanban: checkKanban,
  quadrant: checkQuadrant,
  journey: checkJourney,
  mindmap: checkMindmap,
  gitgraph: checkGit,
};
