// What a guard pins of package.json when npm script lines may be added: every dependency table and the lifecycle scripts
// (a script named like an install or publish hook runs without being asked for). Plain TypeScript, node: builtins only.

const TABLES = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
  'overrides',
  'bin',
] as const;
/** Script names npm runs by itself: install, and any pre/post hook (prepare, postinstall, prebuild, ...). */
const HOOK = /^(install|pre.*|post.*)$/;

/** The parts of package.json text that must not change when only new, unhooked script lines are added. */
export function packageFacts(text: string): Record<string, unknown> {
  const json = JSON.parse(text) as Record<string, unknown>;
  const scripts = (json.scripts ?? {}) as Record<string, unknown>;
  const hooks = Object.keys(scripts)
    .filter((k) => HOOK.test(k))
    .sort()
    .map((k) => [k, scripts[k]]);
  return {
    ...Object.fromEntries(TABLES.map((t) => [t, json[t] ?? null])),
    hooks,
  };
}
