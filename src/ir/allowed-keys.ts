// The hint of an unknown-key issue: the key names of the strict object at the issue path, read from OUR schema only,
// never from the input. Contract: docs/knowledge/spec/agent-friction.md section 1.
// Pure and worker-safe: no value imports, no enums, no parameter properties.

export const UNKNOWN_FIELD_FALLBACK = 'unknown field; see the syntax guide (diagram_catalog)';
const PREFIX = 'unknown field; allowed here: ';
const MAX_SEGMENTS = 32;
const MAX_WRAPPERS = 16;
const MAX_NAMES = 40;

/** The parts of a zod 4 `_zod.def` the walk reads. */
interface Def {
  type: string;
  shape?: Record<string, unknown>;
  element?: unknown;
  innerType?: unknown;
  in?: unknown;
}

const WRAPPERS: ReadonlySet<string> = new Set(['optional', 'nullable', 'default', 'readonly']);
const defOf = (schema: unknown): Def | undefined =>
  (schema as { _zod?: { def?: Def } } | undefined)?._zod?.def;

/** The def behind the wrappers that do not change the path (a pipe is read at its input). */
function unwrap(schema: unknown): Def | undefined {
  let def = defOf(schema);
  for (let i = 0; def && i < MAX_WRAPPERS; i++) {
    if (WRAPPERS.has(def.type)) def = defOf(def.innerType);
    else if (def.type === 'pipe') def = defOf(def.in);
    else return def;
  }
  return undefined;
}

const memo = new WeakMap<Def, string>();

function listOf(def: Def): string {
  let hint = memo.get(def);
  if (hint === undefined) {
    const names = Object.keys(def.shape!);
    const more = names.length - MAX_NAMES;
    hint = names.length
      ? PREFIX + names.slice(0, MAX_NAMES).join(', ') + (more > 0 ? `, ...(+${more})` : '')
      : UNKNOWN_FIELD_FALLBACK;
    memo.set(def, hint);
  }
  return hint;
}

/**
 * `path` is the path of the object that holds the unknown key. When the schema alone cannot say which object that is
 * (union, record, lazy, unknown, a path over 32 segments, anything unexpected) the fixed fallback is returned.
 */
export function unknownFieldHint(schema: unknown, path: ReadonlyArray<PropertyKey>): string {
  if (path.length > MAX_SEGMENTS) return UNKNOWN_FIELD_FALLBACK;
  try {
    let def = unwrap(schema);
    for (const seg of path) {
      if (def?.type === 'object' && typeof seg === 'string' && Object.hasOwn(def.shape!, seg))
        def = unwrap(def.shape![seg]);
      else if (def?.type === 'array' && typeof seg === 'number') def = unwrap(def.element);
      else return UNKNOWN_FIELD_FALLBACK;
    }
    return def?.type === 'object' ? listOf(def) : UNKNOWN_FIELD_FALLBACK;
  } catch {
    // a hint must never turn an input error into an internal one
    return UNKNOWN_FIELD_FALLBACK;
  }
}
