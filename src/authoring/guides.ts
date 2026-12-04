// diagram_catalog: the syntax notes shipped in docs/knowledge/syntax, found through a fixed table (catalog id to
// file name), never through a path or name taken from the caller. Pure apart from reading those package files.
import { readFileSync } from 'node:fs';
import { CATALOG } from '../catalog.ts';
import { PLANNED, SUPPORT, type Inline } from '../catalog-tools.ts';
import { KIND_IDS } from '../diagrams/index.ts';
import { DS_KINDS, TRACE_KINDS } from '../ds/schema.ts';
import { DiagramError } from '../errors.ts';
import { MERMAID_TYPES } from '../mermaid/index.ts';

const SYNTAX_DIR = new URL('../../docs/knowledge/syntax/', import.meta.url);
const MAX_NOTE_BYTES = 64 * 1024;
const MAX_EXAMPLE_BYTES = 20 * 1024;
const NAME = /^[a-z0-9-]+$/;

/** The `kind` to give validate_diagram for this catalog type, when there is a validator for it. */
export function validateKindOf(id: string, variant?: 'mermaid'): string | undefined {
  const s = Object.hasOwn(SUPPORT, id) ? SUPPORT[id] : undefined;
  if (!s) return undefined;
  if (variant === 'mermaid')
    return (MERMAID_TYPES as readonly string[]).includes(id) ? `mermaid:${id}` : undefined;
  if ((KIND_IDS as readonly string[]).includes(id)) return id;
  if ((DS_KINDS as readonly string[]).includes(id)) return id === 'graph' ? 'ds:graph' : id;
  if ((TRACE_KINDS as readonly string[]).includes(id)) return id;
  if (s.guide === 'graph-ir') return 'graph';
  if (s.tools[0] === 'export_mermaid') return `mermaid:${id}`;
  if (s.tools.includes('render_graph') && (MERMAID_TYPES as readonly string[]).includes(id))
    return 'graph';
  return undefined;
}

function readNote(file: string): string {
  if (!NAME.test(file)) throw new DiagramError('INTERNAL', 'bad guide name in the catalog table');
  const buf = readFileSync(new URL(`${file}.md`, SYNTAX_DIR));
  return buf.length > MAX_NOTE_BYTES
    ? `${buf.subarray(0, MAX_NOTE_BYTES).toString('utf8')}\n\n(note truncated)`
    : buf.toString('utf8');
}

function parseSmall(text: string): unknown {
  if (text.length > MAX_EXAMPLE_BYTES) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * An example input for a type: the first fenced json block of its note, else the first `{...}` in backticks of the
 * table row that names the type (the data-structure and trace notes list one params example per kind).
 */
export function exampleOf(markdown: string, id?: string): unknown {
  const block = /```json\n([\s\S]*?)\n```/.exec(markdown);
  if (block) return parseSmall(block[1]!);
  if (!id) return undefined;
  for (const line of markdown.split('\n')) {
    if (!line.startsWith('|')) continue;
    const cells = line.split('|');
    if (!cells[1]?.includes(`\`${id}\``)) continue;
    const m = /`(\{[^`]*\})`/.exec(cells[2] ?? '');
    return m ? parseSmall(m[1]!) : undefined;
  }
  return undefined;
}

export interface Guide {
  type: string;
  title: string;
  tools: string[];
  guide: string;
  variant?: 'mermaid';
  variants: string[];
  validateKind?: string;
  inline?: Inline;
  noInline?: string;
  markdown: string;
  example?: unknown;
}

export function guideFor(type: string, variant?: 'mermaid'): Guide {
  const entry = CATALOG.find((c) => c.id === type);
  if (!entry)
    throw new DiagramError('INVALID_INPUT', `unknown diagram type "${type.slice(0, 80)}"`, {
      path: 'type',
      expected: 'a catalog id from diagram_catalog',
      hint: `for example ${CATALOG.slice(0, 8)
        .map((c) => c.id)
        .join(', ')}`,
    });
  const planned = PLANNED[type];
  const support = SUPPORT[type];
  if (!support)
    throw new DiagramError('NOT_IMPLEMENTED', `${type} is not supported yet`, {
      path: 'type',
      hint: `${planned?.reason ?? 'no renderer'}; planned for: ${planned?.plannedFor ?? 'no plan yet'}`,
    });
  const mermaidNote = (MERMAID_TYPES as readonly string[]).includes(type)
    ? `mermaid-${type}`
    : undefined;
  const variants = mermaidNote ? ['mermaid'] : [];
  if (variant === 'mermaid' && !mermaidNote)
    throw new DiagramError('INVALID_INPUT', `${type} has no Mermaid form`, {
      path: 'variant',
      expected: 'omit variant',
    });
  const file = variant === 'mermaid' ? mermaidNote! : support.guide;
  const markdown = readNote(file);
  const example = exampleOf(markdown, type);
  const validateKind = validateKindOf(type, variant);
  return {
    type,
    title: entry.title,
    tools: variant === 'mermaid' ? ['export_mermaid'] : support.tools,
    guide: file,
    ...(variant ? { variant } : {}),
    variants,
    ...(validateKind ? { validateKind } : {}),
    ...(support.inline ? { inline: support.inline } : {}),
    ...(support.noInline ? { noInline: support.noInline } : {}),
    markdown,
    ...(example !== undefined ? { example } : {}),
  };
}

/** Guide files with the catalog types each one covers (no type given). */
export function guideIndex(): { guide: string; tools: string[]; types: string[] }[] {
  const by = new Map<string, { tools: Set<string>; types: string[] }>();
  for (const c of CATALOG) {
    const s = SUPPORT[c.id];
    if (!s) continue;
    const g = by.get(s.guide) ?? { tools: new Set<string>(), types: [] };
    for (const t of s.tools) g.tools.add(t);
    g.types.push(c.id);
    by.set(s.guide, g);
  }
  return [...by.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([guide, g]) => ({ guide, tools: [...g.tools].sort(), types: g.types }));
}
