/* eslint-disable @typescript-eslint/no-explicit-any */
// An independent walk over zod 4 schemas for the agent-friction tests (contract: docs/knowledge/spec/agent-friction.md):
// the expected "allowed here" lists and the field names the guide texts may use are read from the schemas themselves.
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const FALLBACK = 'unknown field; see the syntax guide (diagram_catalog)';
export const PREFIX = 'unknown field; allowed here: ';

/** The exact hint of rule E1 for the names of a strict object, in declaration order. */
export const hintFor = (names: string[]): string =>
  PREFIX +
  names.slice(0, 40).join(', ') +
  (names.length > 40 ? `, ...(+${names.length - 40})` : '');

const WRAPPERS = new Set(['optional', 'nullable', 'default', 'prefault', 'readonly']);
function unwrap(schema: any): any {
  let s = schema;
  for (let i = 0; i < 16 && s?._zod; i++) {
    const d = s._zod.def;
    if (WRAPPERS.has(d.type)) s = d.innerType;
    else if (d.type === 'pipe') s = d.in;
    else break;
  }
  return s;
}

/** The keys of the strict object at `segments`; undefined when the schema alone cannot say (union, record, lazy). */
export function keysAt(schema: unknown, segments: (string | number)[] = []): string[] | undefined {
  let s = unwrap(schema);
  for (const seg of segments) {
    const d = s?._zod?.def;
    if (d?.type === 'object' && typeof seg === 'string' && Object.hasOwn(d.shape, seg))
      s = unwrap(d.shape[seg]);
    else if (d?.type === 'array' && typeof seg === 'number') s = unwrap(d.element);
    else return undefined;
  }
  const d = s?._zod?.def;
  return d?.type === 'object' ? Object.keys(d.shape) : undefined;
}

/** `a[0].b` as ['a', 0, 'b']; `(root)` as []. */
export const segmentsOf = (path: string): (string | number)[] =>
  path === '(root)'
    ? []
    : [...path.matchAll(/\[(\d+)\]|([^.[\]]+)/g)].map((m) =>
        m[1] !== undefined ? Number(m[1]) : m[2]!,
      );

export interface Vocabulary {
  keys: Set<string>;
  values: Set<string>;
}

/** Every object key and every enum or literal value reachable from `schema`. */
export function collect(
  schema: unknown,
  into: Vocabulary = { keys: new Set(), values: new Set() },
  seen = new Set<unknown>(),
): Vocabulary {
  const s = schema as any;
  if (!s?._zod || seen.has(s)) return into;
  seen.add(s);
  const d = s._zod.def;
  if (d.type === 'object')
    for (const [k, child] of Object.entries(d.shape)) {
      into.keys.add(k);
      collect(child, into, seen);
    }
  if (d.type === 'enum')
    for (const v of Object.values(d.entries as object)) into.values.add(String(v));
  if (d.type === 'literal') for (const v of d.values as unknown[]) into.values.add(String(v));
  for (const k of ['element', 'innerType', 'in', 'out', 'keyType', 'valueType', 'rest'])
    if (d[k]) collect(d[k], into, seen);
  for (const o of [...(d.options ?? []), ...(d.items ?? [])]) collect(o, into, seen);
  if (typeof d.getter === 'function') collect(d.getter(), into, seen);
  return into;
}

const diagrams = resolve(import.meta.dirname, '../../src/diagrams');
export const load = async (file: string): Promise<Record<string, any>> =>
  (await import(/* @vite-ignore */ pathToFileURL(file).href)) as Record<string, any>;

/** kind id to schema: each kit kind's `def.schema`, plus the exported lifecycle, canvas and process schemas. */
export async function kindSchemas(): Promise<Map<string, any>> {
  const out = new Map<string, any>();
  for (const f of readdirSync(diagrams).sort()) {
    if (!f.endsWith('.ts') || f === 'sequence-spec.ts' || f.includes('worker')) continue;
    const ns = await load(join(diagrams, f));
    for (const v of Object.values(ns))
      if (typeof v?.id === 'string' && v?.schema?._zod) out.set(v.id, v.schema);
    if (ns.LifecycleSchema?._zod) out.set('lifecycle', ns.LifecycleSchema);
    if (ns.CanvasSchema?._zod) out.set('canvas', ns.CanvasSchema);
    if (ns.ProcessSchema?._zod) out.set('process', ns.ProcessSchema);
  }
  return out;
}

/** Whatever zod schemas sequence-spec.ts exports, alone or inside a container such as SEQUENCE_SCHEMAS. */
export async function sequenceVocabulary(): Promise<Vocabulary> {
  const into: Vocabulary = { keys: new Set(), values: new Set() };
  const seen = new Set<unknown>();
  const visit = (v: any, depth: number): void => {
    if (v?._zod) collect(v, into, seen);
    else if (depth < 2 && v && typeof v === 'object')
      for (const c of v instanceof Map ? v.values() : Object.values(v)) visit(c, depth + 1);
  };
  visit(await load(join(diagrams, 'sequence-spec.ts')), -1);
  return into;
}
