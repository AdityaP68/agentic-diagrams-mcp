// The pin of the built-in style hashes, keyed by RENDER_VERSION: `{ "<version>": { "<style id>": "<sha256>" } }`.
// A version's entry can be added but never changed, so a token edit cannot be "renewed" without a version bump.
export type Pins = Record<string, Record<string, string>>;
export type PinOutcome = { ok: true; write?: string } | { ok: false; why: string };

const sameHashes = (a: Record<string, string>, b: Record<string, string>): boolean => {
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k]);
};

/**
 * What to do with the pin file. `existing` is the parsed file (undefined when missing). With `canWrite` (a snapshot
 * update) an absent version entry is added; an entry that exists is never rewritten, whatever `canWrite` says.
 */
export function pinOutcome(
  existing: Pins | undefined,
  version: number,
  hashes: Record<string, string>,
  canWrite: boolean,
): PinOutcome {
  const key = String(version);
  const entry = existing && Object.hasOwn(existing, key) ? existing[key] : undefined;
  if (entry) {
    if (sameHashes(entry, hashes)) return { ok: true };
    return {
      ok: false,
      why: `a built-in style changed but RENDER_VERSION is still ${version}: bump it (the pin of a version is never rewritten)`,
    };
  }
  if (!canWrite)
    return {
      ok: false,
      why: `no pin for RENDER_VERSION ${version}; run npm run snapshots:update -- --reason "<why>"`,
    };
  const merged: Pins = { ...(existing ?? {}), [key]: hashes };
  const sorted = Object.fromEntries(
    Object.keys(merged)
      .sort((a, b) => Number(a) - Number(b))
      .map((k) => [k, merged[k]!]),
  );
  return { ok: true, write: `${JSON.stringify(sorted, null, 2)}\n` };
}
