// Vets npm packages WITHOUT touching the repo: installs them (--ignore-scripts) into a temp dir,
// then reports license, install scripts, transitive count and network-API usage with file hits.
// Usage: node scripts/vet-deps.mjs --out <report.md> <pkg@version> [...]
// Needs network (npm registry) by design: it is a dev-time tool and is never part of the runtime path.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

const argv = process.argv.slice(2);
const oi = argv.indexOf('--out');
const out = oi >= 0 ? argv[oi + 1] : undefined;
const pkgs = argv.filter((a, i) => !a.startsWith('--') && i !== oi + 1);
if (!pkgs.length) {
  console.error('usage: vet-deps.mjs --out <report.md> <pkg@version> ...');
  process.exit(1);
}

const dir = mkdtempSync(join(tmpdir(), 'vet-'));
writeFileSync(join(dir, 'package.json'), '{"name":"vet","version":"0.0.0","private":true}');
const r = spawnSync(
  'npm',
  ['install', '--ignore-scripts', '--save-exact', '--no-audit', '--no-fund', ...pkgs],
  {
    cwd: dir,
    encoding: 'utf8',
  },
);
if (r.status) {
  console.error(r.stderr);
  process.exit(1);
}

const lock = JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8')).packages;
const rows = Object.entries(lock)
  .filter(([k]) => k)
  .map(([k, v]) => ({
    name: k.replace(/^.*node_modules\//, ''),
    version: v.version,
    license: v.license ?? '?',
    script: !!v.hasInstallScript,
    dev: !!v.dev,
  }));

const NET =
  /(?:require\(|from\s+|import\()\s*['"](?:node:)?(http|https|http2|net|dns|tls|dgram|child_process)['"]|\bfetch\(|XMLHttpRequest|\bWebSocket\b|\bEventSource\b/;
const hits = new Map();
function walk(p) {
  for (const e of readdirSync(p)) {
    const f = join(p, e);
    const s = statSync(f);
    if (s.isDirectory()) walk(f);
    else if (/\.(c?js|mjs)$/.test(e) && !/\.min\./.test(e) && s.size < 2_000_000) {
      const lines = readFileSync(f, 'utf8').split('\n');
      lines.forEach((l, i) => {
        const m = NET.exec(l);
        if (!m) return;
        const pkg = relative(join(dir, 'node_modules'), f)
          .split('/')
          .slice(0, f.includes('/@') ? 2 : 1)
          .join('/');
        const arr = hits.get(pkg) ?? [];
        if (arr.length < 3)
          arr.push(`${relative(join(dir, 'node_modules'), f)}:${i + 1} ${m[0].trim()}`);
        hits.set(pkg, arr);
      });
    }
  }
}
walk(join(dir, 'node_modules'));

const md = [
  `# Dependency vetting report`,
  ``,
  `Requested: ${pkgs.join(', ')}`,
  `Transitive packages: ${rows.length}`,
  ``,
  `## Licenses`,
  ...[...new Set(rows.map((x) => x.license))]
    .sort()
    .map((l) => `- ${l}: ${rows.filter((x) => x.license === l).length}`),
  ``,
  `## Install scripts (installed with --ignore-scripts)`,
  ...(rows.filter((x) => x.script).map((x) => `- ${x.name}@${x.version}`) || []),
  ``,
  `## Packages containing network-API references (first 3 hits each)`,
  ...[...hits].sort().map(([p, a]) => `- ${p}\n${a.map((x) => `    - ${x}`).join('\n')}`),
  ``,
  `## All packages`,
  ...rows.map((x) => `- ${x.name}@${x.version} (${x.license})`),
  ``,
].join('\n');
if (out) writeFileSync(out, md);
else console.log(md);
console.log(
  `ok: ${rows.length} packages, ${hits.size} with network-API references${out ? `, report: ${out}` : ''}`,
);
