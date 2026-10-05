// Text safety for Mermaid source. Mermaid is line-based, so every piece of user text goes through exactly one
// of the escapers below; user text is never emitted as an identifier, directive or link target.
import { DiagramError } from '../errors.ts';
import { cleanLabel } from '../render/labels.ts';

export const MERMAID_VERSION = '11.4';
export const EXPORT_VERSION = 1;
export const MAX_LABEL = 200;
export const MAX_OUTPUT_BYTES = 5_000_000;
export const MAX_OUTPUT_LINES = 100_000;
// Mermaid's own default render limits (maxTextSize, maxEdges): exceeding them is warned about, not truncated.
export const MERMAID_DEFAULT_TEXT = 50_000;
export const MERMAID_DEFAULT_EDGES = 500;

/** Collects de-duplicated, counted warnings in first-seen order (deterministic). */
export class Warnings {
  private readonly counts = new Map<string, { n: number; fmt: (n: number) => string }>();
  private readonly extra: string[] = [];
  readonly truncated = new Set<string>();

  hit(key: string, fmt: (n: number) => string, truncation?: string): void {
    const cur = this.counts.get(key);
    if (cur) cur.n++;
    else this.counts.set(key, { n: 1, fmt });
    if (truncation) this.truncated.add(truncation);
  }

  note(message: string): void {
    if (!this.extra.includes(message) && this.extra.length < 20) this.extra.push(message);
  }

  list(): string[] {
    const out = [...this.extra];
    for (const { n, fmt } of this.counts.values()) out.push(fmt(n));
    return out.slice(0, 50);
  }
}

/** Control/bidi cleanup, well-formed UTF-16, and the label cap (reported). */
export function prep(raw: string, w: Warnings, max = MAX_LABEL): string {
  const s = cleanLabel(raw).replace(/[\ud800-\udfff]/gu, '\ufffd');
  const cps = [...s];
  if (cps.length <= max) return s;
  w.hit('label-cap', (n) => `${n} text(s) truncated to ${max} characters`, 'labels');
  return `${cps.slice(0, max - 3).join('')}...`;
}

const ENT_KEEP = new Set([..." .,_-+/?!@*=$^'"]);
const WORD = /^[\p{L}\p{N}\p{M}]$/u;
const isWordChar = (ch: string) => {
  const c = ch.charCodeAt(0);
  if (c < 0x80)
    return (c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);
  return WORD.test(ch);
};

/**
 * Entity-escape for QUOTED contexts: only letters, digits, space and ` .,_-+/?!@*=$^'` pass through; every
 * other code point becomes a numeric entity (`#34;`), so quotes, brackets, `;`, `%%`, `:::`, `<`, `|` etc.
 * can never be interpreted as syntax.
 */
export function ent(raw: string, w: Warnings, empty = '#8230;', max = MAX_LABEL): string {
  let out = '';
  for (const ch of prep(raw, w, max)) {
    out += ENT_KEEP.has(ch) || isWordChar(ch) ? ch : `#${ch.codePointAt(0)};`;
  }
  return out === '' ? empty : out;
}

const BASE_PLAIN = [..." .,_-+/?!@*=$^'()"];
const REPLACE: Record<string, string> = { '"': "'", ';': ',', '\\': '/' };
const plainSets = new Map<string, Set<string>>();

export interface PlainOpts {
  allow?: string;
  deny?: string;
  max?: number;
}

/**
 * Substitution for UNQUOTED line-based contexts (no usable escape): characters outside the allowed set are
 * replaced (quote becomes apostrophe, `;` becomes `,`, others a space), never passed through. Counted.
 */
export function plain(raw: string, w: Warnings, o: PlainOpts = {}): string {
  const key = `${o.allow ?? ''}\u0000${o.deny ?? ''}`;
  let keep = plainSets.get(key);
  if (!keep) {
    keep = new Set([...BASE_PLAIN, ...(o.allow ?? '')].filter((c) => !(o.deny ?? '').includes(c)));
    plainSets.set(key, keep);
  }
  let out = '';
  let changed = false;
  for (const ch of prep(raw, w, o.max ?? MAX_LABEL)) {
    if (keep.has(ch) || isWordChar(ch)) out += ch;
    else {
      const r = REPLACE[ch];
      out += r !== undefined && keep.has(r) ? r : ' ';
      changed = true;
    }
  }
  if (changed)
    w.hit(
      'plain-subst',
      (n) => `${n} text(s) had characters substituted (no escape in that context)`,
    );
  // never emit a URL scheme that could become a script link, even as inert text
  return out
    .replace(/(java|vb)script\s*:/gi, '$1script ')
    .replace(/ {2,}/g, ' ')
    .trim();
}

// First words that would turn a line-leading free-text line into a directive in some Mermaid diagram.
export const RESERVED_LEAD = new Set(
  [
    'title',
    'section',
    'acctitle',
    'accdescr',
    'accdescription',
    'topaxis',
    'inclusiveenddates',
    'dateformat',
    'axisformat',
    'tickinterval',
    'excludes',
    'includes',
    'todaymarker',
    'weekday',
    'weekend',
    'click',
    'call',
    'href',
    'link',
    'links',
    'style',
    'classdef',
    'class',
    'linkstyle',
    'direction',
    'subgraph',
    'end',
    'graph',
    'flowchart',
    'x-axis',
    'y-axis',
    'quadrant-1',
    'quadrant-2',
    'quadrant-3',
    'quadrant-4',
    'participant',
    'actor',
    'note',
    'loop',
    'alt',
    'opt',
    'par',
    'rect',
    'critical',
    'break',
    'activate',
    'deactivate',
    'autonumber',
    'create',
    'destroy',
    'box',
    'else',
    'and',
    'option',
    'branch',
    'checkout',
    'merge',
    'commit',
    'cherry-pick',
    'init',
    'theme',
    'config',
    'state',
    'namespace',
    'journey',
    'timeline',
    'gantt',
    'mindmap',
    'kanban',
    'gitgraph',
    'quadrantchart',
    'sequencediagram',
    'erdiagram',
    'classdiagram',
    'statediagram',
    'c4context',
    'c4container',
    'c4component',
  ].map((s) => s.toLowerCase()),
);

/** A leading ISO date would be lexed as a date token in gantt lines. */
export const DATE_LEAD = /^\d{4}-\d{2}-\d{2}/;

/** Guard for text at the START of a line: a reserved first word (or leading dash/plus) gets an apostrophe prefix. */
export function lead(text: string, w: Warnings, dates = false): string {
  const t = text === '' ? '(untitled)' : text;
  const first = /^[A-Za-z0-9_-]+/.exec(t)?.[0]?.toLowerCase() ?? '';
  if (RESERVED_LEAD.has(first) || /^[-+=*!?@$^/]/.test(t) || (dates && DATE_LEAD.test(t))) {
    w.hit(
      'lead-guard',
      (n) => `${n} line-leading text(s) prefixed with an apostrophe (reserved word or symbol)`,
    );
    return `'${t}`;
  }
  return t;
}

/** Line collector with a hard cap (LIMIT_EXCEEDED, never silent truncation). */
export class Lines {
  readonly lines: string[] = [];
  private bytes = 0;
  push(line: string): void {
    this.bytes += Buffer.byteLength(line) + 1;
    if (this.bytes > MAX_OUTPUT_BYTES)
      throw new DiagramError('LIMIT_EXCEEDED', `output bytes exceed ${MAX_OUTPUT_BYTES}`, {
        expected: `<= ${MAX_OUTPUT_BYTES} bytes`,
        got: `more than ${MAX_OUTPUT_BYTES}`,
        hint: 'split the diagram or reduce the number of elements',
      });
    if (this.lines.length >= MAX_OUTPUT_LINES)
      throw new DiagramError('LIMIT_EXCEEDED', `output exceeds ${MAX_OUTPUT_LINES} lines`, {
        expected: `<= ${MAX_OUTPUT_LINES} lines`,
        got: this.lines.length + 1,
        hint: 'split the diagram or reduce the number of elements',
      });
    this.lines.push(line);
  }
}

export const num = (n: number): string => String(Number(n.toFixed(4)));
