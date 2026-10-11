#!/usr/bin/env node
// Generates the machine-derived part of the InfoSec evidence pack into docs/evidence/ (brief 9.8): SBOM (CycloneDX
// from npm, offline), pinned production dependencies with integrity and install-script flags, licenses, a static
// scan for network and process APIs (production packages and our own sources), and the modules actually loaded on
// the stdio path (module-load trace). Output has no timestamps or random ids: a clean tree regenerates byte for byte.
// The threat model, known limits, review log and exit criteria are written by hand (docs/evidence/*.md).
// Usage: npm run evidence   (needs the build: npm run build); --check regenerates into work/scratch/ and fails when
// the committed docs/evidence files are stale.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { ensureBuilt } from './lib-built.mjs';
import { buildWorkspace, runTour } from './tool-tour.mjs';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
ensureBuilt(root);
const check = process.argv.includes('--check');
const committed = join(root, 'docs', 'evidence');
const out = check ? join(root, 'work', 'scratch', 'evidence-check') : committed;
mkdirSync(out, { recursive: true });
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));

// ---- production packages from the lockfile ------------------------------------------------------------------
const prod = Object.entries(lock.packages)
  .filter(([p, v]) => p.startsWith('node_modules/') && !v.dev && !v.devOptional)
  .map(([p, v]) => ({ path: p, name: p.slice(p.lastIndexOf('node_modules/') + 13), ...v }))
  .sort((a, b) => cmp(a.path, b.path));

function licenseOf(pkgPath) {
  try {
    const j = JSON.parse(readFileSync(join(root, pkgPath, 'package.json'), 'utf8'));
    const l = j.license ?? j.licenses;
    return typeof l === 'string'
      ? l
      : Array.isArray(l)
        ? l.map((x) => x.type ?? x).join(' OR ')
        : (l?.type ?? 'UNKNOWN');
  } catch {
    return 'NOT INSTALLED';
  }
}
const withLicense = prod.map((p) => ({ ...p, license: p.license ?? licenseOf(p.path) }));

// ---- dependencies.md ------------------------------------------------------------------------------------------
writeFileSync(
  join(out, 'dependencies.md'),
  [
    '# Production dependencies (pinned)',
    '',
    `Generated from package-lock.json by scripts/evidence-pack.mjs. ${withLicense.length} packages in the production tree. Installs use \`npm ci --ignore-scripts\`; the lockfile pins every version and integrity hash. Vetting notes per package: docs/knowledge/dependencies.md.`,
    '',
    '| package | version | license | install script | integrity |',
    '| --- | --- | --- | --- | --- |',
    ...withLicense.map(
      (p) =>
        `| ${p.path.replace(/^node_modules\//, '')} | ${p.version} | ${p.license} | ${p.hasInstallScript ? 'YES (not run)' : 'no'} | ${p.integrity ?? '-'} |`,
    ),
    '',
  ].join('\n'),
);

// ---- licenses.md ------------------------------------------------------------------------------------------------
const byLicense = new Map();
for (const p of withLicense)
  byLicense.set(p.license, [...(byLicense.get(p.license) ?? []), `${p.name}@${p.version}`]);
writeFileSync(
  join(out, 'licenses.md'),
  [
    '# License report (production tree)',
    '',
    `${withLicense.length} packages. Copyleft-style entries are listed first; owner decisions on them are in docs/knowledge/dependencies.md (elkjs: EPL-2.0 chosen of its dual license; resvg-wasm: MPL-2.0, unmodified). Bundled font: DejaVu Sans (permissive, assets/fonts/LICENSE-DejaVu.txt).`,
    '',
    ...[...byLicense.entries()]
      .sort(
        (a, b) =>
          (/GPL|MPL|EPL|LGPL/.test(b[0]) ? 1 : 0) - (/GPL|MPL|EPL|LGPL/.test(a[0]) ? 1 : 0) ||
          b[1].length - a[1].length ||
          cmp(a[0], b[0]),
      )
      .flatMap(([l, names]) => [`## ${l} (${names.length})`, '', names.sort(cmp).join(', '), '']),
  ].join('\n'),
);

// ---- SBOM -------------------------------------------------------------------------------------------------------------
// Built from the lockfile's production set (everything not marked dev). `npm sbom --omit dev` is not used: it leaves
// out packages that development tools also use, although they ship at runtime (yaml, ignore, cross-spawn, ...).
const purl = (name, version) =>
  `pkg:npm/${name.startsWith('@') ? `%40${name.slice(1)}` : name}@${version}`;
const hashOf = (integrity) => {
  const m = /^(sha512|sha256|sha1)-(.+)$/.exec(integrity ?? '');
  if (!m) return [];
  const alg = { sha512: 'SHA-512', sha256: 'SHA-256', sha1: 'SHA-1' }[m[1]];
  return [{ alg, content: Buffer.from(m[2], 'base64').toString('hex') }];
};
const rootPkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const sbom = {
  $schema: 'http://cyclonedx.org/schema/bom-1.5.schema.json',
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  version: 1,
  metadata: {
    tools: [{ vendor: 'diagram-mcp', name: 'scripts/evidence-pack.mjs' }],
    component: {
      'bom-ref': 'diagram-mcp',
      type: 'application',
      name: 'diagram-mcp',
      version: rootPkg.version,
    },
  },
  components: withLicense.map((p) => ({
    'bom-ref': `${p.path.replace(/^node_modules\//, '')}@${p.version}`,
    type: 'library',
    name: p.name,
    version: p.version,
    scope: 'required',
    purl: purl(p.name, p.version),
    ...(p.integrity ? { hashes: hashOf(p.integrity) } : {}),
    licenses: [
      /^[A-Za-z0-9.+-]+$/.test(p.license)
        ? { license: { id: p.license } }
        : { expression: p.license },
    ],
  })),
  dependencies: [
    {
      ref: 'diagram-mcp',
      dependsOn: Object.keys(rootPkg.dependencies ?? {})
        .sort(cmp)
        .map((n) => `${n}@${lock.packages[`node_modules/${n}`]?.version}`),
    },
  ],
};
writeFileSync(join(out, 'sbom.cdx.json'), `${JSON.stringify(sbom, null, 2)}\n`);

// ---- static scan ---------------------------------------------------------------------------------------------------------
const PATTERNS = [
  ['http/https/http2', /(?:require\(\s*|from\s+|import\(\s*)['"](?:node:)?https?2?['"]/],
  [
    'net/tls/dgram/dns',
    /(?:require\(\s*|from\s+|import\(\s*)['"](?:node:)?(?:net|tls|dgram|dns)(?:\/promises)?['"]/,
  ],
  [
    'fetch/XHR/WebSocket',
    /(?<![.\w])(?:fetch\s*\(|XMLHttpRequest|new\s+WebSocket\b|EventSource\b)/,
  ],
  ['child_process', /(?:require\(\s*|from\s+|import\(\s*)['"](?:node:)?child_process['"]/],
  ['worker_threads', /(?:require\(\s*|from\s+|import\(\s*)['"](?:node:)?worker_threads['"]/],
];
function* files(dir, exts) {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => cmp(a.name, b.name))) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      yield* files(p, exts);
    } else if (exts.some((x) => e.name.endsWith(x))) yield p;
  }
}
const skippedBig = [];
function scan(dirs, exts) {
  const hits = new Map();
  for (const d of dirs)
    for (const f of files(d, exts)) {
      if (statSync(f).size > 3_000_000) {
        skippedBig.push(relative(root, f));
        continue;
      }
      let text = readFileSync(f, 'utf8');
      // our TypeScript comments may name the APIs they forbid: scan code only (other files are scanned as is)
      if (f.endsWith('.ts')) text = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      for (const [label, re] of PATTERNS) {
        const m = re.exec(text);
        if (m) {
          const key = `${label}`;
          const list = hits.get(key) ?? [];
          // file only: line numbers of our own sources would make the pack stale on every edit
          list.push(relative(root, f));
          hits.set(key, list);
        }
      }
    }
  return hits;
}
const section = (title, hits) => [
  `## ${title}`,
  '',
  ...(hits.size === 0
    ? ['No matches.', '']
    : [...hits.entries()]
        .sort((a, b) => cmp(a[0], b[0]))
        .flatMap(([label, list]) => [
          `- **${label}**: ${list.length} file(s); first: ${list
            .slice(0, 3)
            .map((x) => `\`${x}\``)
            .join(', ')}`,
          '',
        ])),
];
const prodDirs = prod.map((p) => join(root, p.path)).filter(existsSync);
const prodHits = new Map();
for (const p of prod) {
  const dir = join(root, p.path);
  if (!existsSync(dir)) continue;
  for (const [label, list] of scan([dir], ['.js', '.mjs', '.cjs']))
    prodHits.set(`${label} in ${p.name}`, list);
}
writeFileSync(
  join(out, 'static-grep.md'),
  [
    '# Static scan for network and process APIs',
    '',
    'Pattern scan (not a proof) of JavaScript in the production dependency tree and in our own sources. A match means the code mentions the API; whether it is loaded at runtime is shown by the module-load trace in network-denial.md. Our runtime guard (scripts/no-network.cjs) blocks net, tls, dgram, dns, http(s), fetch, WebSocket and EventSource at the process level before any dependency loads.',
    '',
    ...section(
      'Our sources (src/, bin/)',
      scan([join(root, 'src'), join(root, 'bin')], ['.ts', '.mjs']),
    ),
    ...section(`Production packages (${prodDirs.length} scanned)`, prodHits),
    `Files over 3 MB are not scanned: ${
      skippedBig.length === 0
        ? 'none'
        : skippedBig
            .sort(cmp)
            .map((f) => `\`${f}\``)
            .join(', ')
    }.`,
    '',
  ].join('\n'),
);

// ---- modules loaded on the stdio path ------------------------------------------------------------------------------
const log = join(root, 'work', 'scratch', `evidence-modules-${process.pid}.log`);
mkdirSync(dirname(log), { recursive: true });
const env = {};
for (const [k, v] of Object.entries(process.env))
  if (v !== undefined && k !== 'NODE_OPTIONS') env[k] = v;
const work = join(root, 'work', 'scratch', `evidence-work-${process.pid}`);
mkdirSync(work, { recursive: true });
buildWorkspace(work);
const client = new Client({ name: 'evidence', version: '0.0.0' });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [
      '--require',
      join(root, 'test/helpers/trace-modules.cjs'),
      join(root, 'bin/diagram-mcp.mjs'),
    ],
    env: {
      ...env,
      DIAGRAM_MCP_MODULE_LOG: log,
      DIAGRAM_MCP_OUT_DIR: join(work, 'out'),
      DIAGRAM_MCP_READ_ROOTS: work,
    },
    cwd: root,
    stderr: 'pipe',
  }),
);
const listed = (await client.listTools()).tools.map((t) => t.name);
const tour = await runTour(client, work);
const driven = new Set(tour.map((t) => t.tool));
const undriven = listed.filter((n) => !driven.has(n));
const failedCalls = tour.filter((t) => !t.ok);
if (undriven.length || failedCalls.length) {
  process.stderr.write(
    `tour incomplete: undriven ${undriven.join(', ') || '-'}; failed ${failedCalls.map((f) => f.tool).join(', ') || '-'}\n`,
  );
  process.exit(1);
}
await client.close();
const lines = readFileSync(log, 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => l.split('\t'));
const norm = (x) => x.replace(/^node:/, '');
// modules loaded by the guard itself (it requires the builtins it replaces) are listed separately: they are not
// used for I/O, they are patched
const byGuard = new Set(
  lines.filter(([parent]) => parent.endsWith('/no-network.cjs')).map(([, x]) => norm(x)),
);
const specs = new Set(
  lines.filter(([parent]) => !parent.endsWith('/no-network.cjs')).map(([, x]) => norm(x)),
);
rmSync(log, { force: true });
rmSync(work, { recursive: true, force: true });
const BANNED = [
  'http',
  'https',
  'http2',
  'net',
  'tls',
  'dns',
  'dgram',
  'express',
  'hono',
  '@hono/node-server',
  'cors',
  'eventsource',
  'jose',
  'express-rate-limit',
  'raw-body',
  'pkce-challenge',
];
const loadedBanned = BANNED.filter((b) => [...specs].some((s) => s === b || s.startsWith(`${b}/`)));
const loadedPkgs = [
  ...new Set(
    [...specs]
      .filter((s) => !s.startsWith('.') && !s.startsWith('/') && !s.startsWith('file:'))
      .map((s) => (s.startsWith('@') ? s.split('/').slice(0, 2).join('/') : s.split('/')[0])),
  ),
].sort(cmp);
writeFileSync(
  join(out, 'network-denial.md'),
  [
    '# Network denial: what is proven and how',
    '',
    '1. **In-process guard** (scripts/no-network.cjs): installed by bin/diagram-mcp.mjs before any dependency loads, and by every worker; makes net, tls, dgram, dns, http(s), fetch, WebSocket and EventSource fail with ENETBLOCKED. Tests: test/harness/no-network.test.ts (including loopback, dns Resolver, unix sockets handled).',
    '2. **OS level, macOS**: the e2e suites run the real server under `sandbox-exec -p "(version 1)(allow default)(deny network*)"` (test/e2e/server.e2e.test.ts, m4, m7b, plugin). Linux: the same under `unshare -n` (test is skipped on macOS; run `npm run net:linux` on Linux, see docs/evidence/exit-criteria.md).',
    '3. **Empirical capture**: `npm run net:capture` drives every tool while sampling the server process for open internet sockets (lsof) and fails on any.',
    '4. **Module-load trace** (this file, generated): every module resolved in the server process and its workers while a tour calls ALL tools (scripts/tool-tour.mjs; the generator fails if a listed tool is not driven or a call fails). Not covered: anything loaded after the server closes, and native bindings reached without a module specifier.',
    '',
    `Banned modules loaded by anything other than the guard: ${loadedBanned.length === 0 ? '**none**' : `**${loadedBanned.join(', ')}**`} (checked: ${BANNED.join(', ')}).`,
    '',
    `The guard itself (scripts/no-network.cjs) requires ${[...byGuard]
      .filter((m) => BANNED.includes(m))
      .sort(cmp)
      .join(
        ', ',
      )} in the main thread and in every worker, in order to replace their entry points; that is why they are excluded above.`,
    '',
    `Packages loaded (${loadedPkgs.length}): ${loadedPkgs.join(', ')}.`,
    '',
    'The MCP SDK ships HTTP, SSE and auth transports (express, hono, eventsource, jose, ...) as dependencies; they are present on disk and in the SBOM but never loaded on the stdio path, which the trace above and the test in test/e2e/server.e2e.test.ts verify.',
    '',
  ].join('\n'),
);
if (loadedBanned.length) {
  process.stderr.write(`banned modules loaded: ${loadedBanned.join(', ')}\n`);
  process.exit(1);
}
if (check) {
  const stale = [];
  for (const f of [
    'dependencies.md',
    'licenses.md',
    'sbom.cdx.json',
    'static-grep.md',
    'network-denial.md',
  ]) {
    const a = existsSync(join(committed, f)) ? readFileSync(join(committed, f), 'utf8') : undefined;
    if (a !== readFileSync(join(out, f), 'utf8')) stale.push(f);
  }
  rmSync(out, { recursive: true, force: true });
  if (stale.length) {
    process.stderr.write(`stale evidence files: ${stale.join(', ')} (run npm run evidence)\n`);
    process.exit(1);
  }
  process.stdout.write('evidence files are current\n');
} else process.stdout.write(`evidence written to ${relative(root, out)}\n`);
