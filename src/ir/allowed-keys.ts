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
  options?: unknown[];
  discriminator?: string;
  values?: unknown[];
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

/** Discriminated unions whose branch the hint may pick by the input's discriminator value (opt-in, see `keyedUnion`). */
const KEYED = new WeakSet<object>();
const MAX_OPTIONS = 32;

/**
 * Mark a discriminated union so that an unknown key inside one of its branches lists that branch's keys: the branch is
 * the one whose literal discriminator equals the input's own value there (compared with `===`, never echoed). Other
 * unions keep the fixed fallback.
 */
export function keyedUnion<T>(schema: T): T {
  const def = defOf(schema);
  if (def?.type === 'union' && typeof def.discriminator === 'string') KEYED.add(def);
  return schema;
}

const isObj = (v: unknown): v is object => typeof v === 'object' && v !== null;

/** The branch of a keyed union named by the input value `cur`, or undefined. */
function branch(def: Def, cur: unknown): Def | undefined {
  const key = def.discriminator!;
  if (!isObj(cur) || !Object.hasOwn(cur, key)) return undefined;
  const value = (cur as Record<string, unknown>)[key];
  const options = def.options ?? [];
  for (let i = 0; i < options.length && i < MAX_OPTIONS; i++) {
    const o = unwrap(options[i]);
    if (o?.type !== 'object' || !Object.hasOwn(o.shape!, key)) continue;
    const lit = unwrap(o.shape![key]);
    if (lit?.type === 'literal' && (lit.values ?? []).some((v) => v === value)) return o;
  }
  return undefined;
}
const resolve = (def: Def | undefined, cur: unknown): Def | undefined =>
  def && def.type === 'union' && KEYED.has(def) ? branch(def, cur) : def;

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
 * (union, record, lazy, unknown, a path over 32 segments, anything unexpected) the fixed fallback is returned; a union
 * marked with `keyedUnion` is resolved by the discriminator value found at that place in `input`.
 */
export function unknownFieldHint(
  schema: unknown,
  path: ReadonlyArray<PropertyKey>,
  input?: unknown,
): string {
  if (path.length > MAX_SEGMENTS) return UNKNOWN_FIELD_FALLBACK;
  try {
    let cur = input;
    let def = resolve(unwrap(schema), cur);
    for (const seg of path) {
      cur =
        isObj(cur) && Object.hasOwn(cur, seg)
          ? (cur as Record<PropertyKey, unknown>)[seg]
          : undefined;
      if (def?.type === 'object' && typeof seg === 'string' && Object.hasOwn(def.shape!, seg))
        def = resolve(unwrap(def.shape![seg]), cur);
      else if (def?.type === 'array' && typeof seg === 'number')
        def = resolve(unwrap(def.element), cur);
      else return UNKNOWN_FIELD_FALLBACK;
    }
    return def?.type === 'object' ? listOf(def) : UNKNOWN_FIELD_FALLBACK;
  } catch {
    // a hint must never turn an input error into an internal one
    return UNKNOWN_FIELD_FALLBACK;
  }
}
