// The one input correction the server makes: agents carry `from` / `to` over from the sequence-diagram spec and write
// graph edges with them. An edge that has `from` and `to` and neither `source` nor `target` is read as
// `source` / `target`. Nothing else is rewritten (the IR stays strict, every other typo stays visible), the input is
// never mutated, and the correction is reported to the caller so it can be recorded.

export interface AliasResult {
  value: unknown;
  /** Fixed codes of the corrections applied (empty when the input was returned as it is). */
  fixups: string[];
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const aliased = (e: unknown): boolean =>
  isRecord(e) &&
  Object.hasOwn(e, 'from') &&
  Object.hasOwn(e, 'to') &&
  !Object.hasOwn(e, 'source') &&
  !Object.hasOwn(e, 'target');

/** Linear in the number of edges; the caller has already bounded that number. */
export function applyEdgeAliases(source: unknown): AliasResult {
  if (!isRecord(source) || !Array.isArray(source.edges) || !source.edges.some(aliased))
    return { value: source, fixups: [] };
  const edges = source.edges.map((e: unknown) => {
    if (!aliased(e)) return e;
    // fromEntries defines own data properties: a hostile `__proto__` key stays a plain key
    return Object.fromEntries(
      Object.entries(e as Record<string, unknown>).map(([k, v]) => [
        k === 'from' ? 'source' : k === 'to' ? 'target' : k,
        v,
      ]),
    );
  });
  return { value: { ...source, edges }, fixups: ['edge-from-to'] };
}
