// Shared builders for the docs-site guard tests (plan: docs/plans/docs-guards.md). Black box: no implementation imports.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach } from 'vitest';
import type { TraceCall } from '../../scripts/trace/types.ts';
import { mkCall } from './trace-fixtures.ts';

export const REPO = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '');

export interface Tree {
  /** Parent of everything a test may touch; `canary/` inside it must never change. */
  base: string;
  /** The root passed to the guard. */
  root: string;
}

const made: string[] = [];

/** Call once per test file: removes every tree made with mkTree after each test. */
export function useTrees(): void {
  afterEach(() => {
    for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
  });
}

export function mkTree(): Tree {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'docs-guard-')));
  made.push(base);
  const root = join(base, 'root');
  mkdirSync(root);
  mkdirSync(join(base, 'canary'));
  writeFileSync(join(base, 'canary', 'keep.txt'), 'canary\n');
  return { base, root };
}

export const sha256 = (d: string | Buffer): string => createHash('sha256').update(d).digest('hex');

export function put(root: string, rel: string, content: string | Buffer = ''): string {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
  return p;
}

export function putMany(root: string, files: Record<string, string | Buffer>): void {
  for (const [rel, c] of Object.entries(files)) put(root, rel, c);
}

export function git(root: string, ...args: string[]): string {
  const r = spawnSync(
    'git',
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
    },
  );
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout.trim();
}

/** Init a repo on `branch`, write `files`, commit them; returns the HEAD sha. */
export function gitRepo(
  root: string,
  files: Record<string, string | Buffer> = {},
  branch = 'work',
): string {
  git(root, 'init', '-q', '-b', branch);
  put(root, '.gitkeep', '');
  putMany(root, files);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'init');
  return git(root, 'rev-parse', 'HEAD');
}

export function commitAll(root: string, msg = 'change'): string {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', msg);
  return git(root, 'rev-parse', 'HEAD');
}

/** path -> content hash | link target | 'dir'. Skips .git (git refreshes its own index). */
export function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string, rel: string): void => {
    for (const name of readdirSync(d).sort()) {
      if (name === '.git') continue;
      const p = join(d, name);
      const r = rel ? `${rel}/${name}` : name;
      const st = lstatSync(p);
      if (st.isSymbolicLink()) out[r] = `link:${readlinkSync(p)}`;
      else if (st.isDirectory()) {
        out[r] = 'dir';
        walk(p, r);
      } else out[r] = sha256(readFileSync(p));
    }
  };
  walk(dir, '');
  return out;
}

export interface Result {
  status: number | null;
  stdout: string;
  stderr: string;
  signal: string | null;
}

export interface RunOpts {
  /** Appended as `--root <root>` unless noRoot. */
  root: string;
  noRoot?: boolean;
  cwd?: string;
  env?: Record<string, string>;
  timeout?: number;
}

function spawnScript(script: string, args: string[], o: RunOpts): Result {
  const full = o.noRoot ? args : [...args, '--root', o.root];
  const r = spawnSync(process.execPath, [script, ...full], {
    cwd: o.cwd ?? o.root,
    encoding: 'utf8',
    timeout: o.timeout ?? 90_000,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ...o.env },
  });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', signal: r.signal };
}

export type Guard =
  'preflight' | 'budget' | 'scope' | 'leaks' | 'lock' | 'claims' | 'stale' | 'gate';

export const run = (name: Guard, args: string[], o: RunOpts): Result =>
  spawnScript(join(REPO, 'scripts', 'docs', `${name}.ts`), args, o);

export const runTrace = (args: string[], o: RunOpts): Result =>
  spawnScript(join(REPO, 'scripts', 'trace.ts'), args, o);

export const lines = (s: string): string[] => s.split('\n').filter((l) => l.length > 0);
export const lastLine = (s: string): string => lines(s).at(-1) ?? '';
export const both = (r: Result): string => `${r.stdout}\n${r.stderr}`;

/** The canary directory and everything outside root is unchanged compared with `before`. */
export const outsideUnchanged = (t: Tree, before: Record<string, string>): boolean => {
  const now = snapshot(t.base);
  const strip = (m: Record<string, string>) =>
    Object.fromEntries(Object.entries(m).filter(([k]) => k !== 'root' && !k.startsWith('root/')));
  return JSON.stringify(strip(now)) === JSON.stringify(strip(before));
};

// ---- claim tables ----

export type ClaimRow = [claim: string, source: string, identifier: string];

export function claimTable(rows: ClaimRow[], header = 'Claim | Source | Identifier'): string {
  return [
    `| ${header.split(' | ').join(' | ')} |`,
    '| --- | --- | --- |',
    ...rows.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');
}

export const pageText = (rows: ClaimRow[], extra = ''): string =>
  `# Page\n\nSome prose.\n\n${claimTable(rows)}\n\n${extra}\n`;

/** Five lines; line 3 carries a marker that must never appear in guard output. */
export const SRC_X = [
  '// header',
  'export function foo() {',
  '  return UNIQUE_BODY_MARKER_7731;',
  '}',
  'export const baz = 1; // foobar',
  '',
].join('\n');
export const BODY_MARKER = 'UNIQUE_BODY_MARKER_7731';

// ---- transcripts ----

function usageLine(id: string, output: number, side = false): string {
  return JSON.stringify({
    type: 'assistant',
    requestId: id,
    timestamp: '2026-11-04T10:00:00.000Z',
    isSidechain: side,
    message: {
      id: `msg_${id}`,
      content: [],
      usage: {
        input_tokens: 7,
        cache_creation_input_tokens: 11,
        cache_read_input_tokens: 13,
        output_tokens: output,
      },
    },
  });
}

/** Main transcript `<dir>/session.jsonl` and subagent transcripts beside it. Returns the main path. */
export function writeSession(
  dir: string,
  o: { main: number[]; subs?: Record<string, number[]> },
): string {
  mkdirSync(dir, { recursive: true });
  const main = join(dir, 'session.jsonl');
  writeFileSync(main, o.main.map((n, i) => usageLine(`m${i}`, n)).join('\n') + '\n');
  for (const [name, outs] of Object.entries(o.subs ?? {})) {
    put(
      join(dir, 'session', 'subagents'),
      `${name}.jsonl`,
      outs.map((n, i) => usageLine(`${name}${i}`, n, true)).join('\n') + '\n',
    );
  }
  return main;
}

// ---- calls.jsonl ----

export function callsJsonl(calls: Array<Partial<TraceCall>>): string {
  return calls.map((c, i) => JSON.stringify(mkCall({ ...c, seq: i }))).join('\n') + '\n';
}

// ---- tool surface ----

export interface Tool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: Record<string, unknown>;
}

export function mkTool(name: string, extra: Partial<Tool> = {}): Tool {
  return {
    name,
    description: `Tool ${name}. ${'Describes what the tool does in some detail. '.repeat(40)}`,
    inputSchema: { type: 'object', properties: { root: { type: 'string' } }, required: ['root'] },
    annotations: { readOnlyHint: true },
    ...extra,
  };
}

const canon = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(canon)
    : v !== null && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v as object)
            .sort()
            .map((k) => [k, canon((v as Record<string, unknown>)[k])]),
        )
      : v;

const pick = (t: Tool) => ({
  name: t.name,
  description: t.description,
  inputSchema: t.inputSchema,
  annotations: t.annotations,
});

export const surfaceHash = (tools: Tool[]): string =>
  sha256(
    JSON.stringify(
      canon([...tools].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)).map(pick)),
    ),
  );

export const surfaceTokens = (tools: Tool[]): number =>
  tools.reduce((n, t) => n + Math.round(JSON.stringify(pick(t)).length / 4), 0);

export const baselineFor = (tools: Tool[]) => ({
  version: 1,
  sha256: surfaceHash(tools),
  tokens: surfaceTokens(tools),
  tools: tools.length,
});

export const OK_CMD = 'node -e "process.exit(0)"';
export const FAIL_CMD = 'node -e "process.exit(1)"';

export const SCOPE_CONFIG = {
  version: 1,
  never: ['src/**', 'package-lock.json', 'fixtures/**/expected/**', 'docs/ledger/tasks.jsonl'],
  sectionRoot: 'docs/site/sections/{section}/',
  roles: {
    'page-writer': {
      write: ['docs/site/sections/{section}/**', 'docs/site/_work/page-writer/**'],
    },
    'fact-checker': { write: ['docs/site/_reports/**'] },
    orchestrator: { write: ['docs/site/manifest.json', 'docs/site/index.md'] },
    everything: { write: ['**'] },
  },
  tracks: {
    mcp: ['src/**', 'plugin/**'],
    workflow: ['docs/site/**', 'skills/**', 'scripts/docs/**'],
  },
};

/** A clean repo on branch `work` with tools, baseline, scope config, one tag. */
export function preflightRepo(
  t: Tree,
  tools: Tool[] = [mkTool('alpha'), mkTool('beta'), mkTool('gamma')],
): { tools: Tool[] } {
  gitRepo(t.root, {
    '.gitignore': 'docs/site/_trace/\nran.txt\n',
    'tools.json': JSON.stringify({ tools }),
    'docs/ledger/tool-surface.json': JSON.stringify(baselineFor(tools)),
    'scripts/docs/scope.json': JSON.stringify(SCOPE_CONFIG),
    'src/a.ts': 'export const a = 1;\n',
    'skills/x.md': '# skill\n',
  });
  git(t.root, 'tag', 'docs-round-1');
  return { tools };
}

export const preflightArgs = (extra: string[] = []): string[] => [
  '--tools-file',
  'tools.json',
  '--check-cmd',
  OK_CMD,
  '--load',
  '0.1',
  '--max-load',
  '4',
  ...extra,
];

// ---- hidden characters (built from code points; formatters rewrite escapes) ----

export const BIDI = String.fromCodePoint(0x202e);
export const ZWSP = String.fromCodePoint(0x200b);
export const LSEP = String.fromCodePoint(0x2028);
export const C0 = String.fromCodePoint(0x01);
export const DEL = String.fromCodePoint(0x7f);
export const HIDDEN_RE = new RegExp(
  `[${C0}${DEL}${BIDI}${ZWSP}${LSEP}${String.fromCodePoint(0x202a)}-${String.fromCodePoint(0x202e)}${String.fromCodePoint(0x2066)}-${String.fromCodePoint(0x2069)}]`,
);

// ---- seeded secrets (assembled so this file itself is not a leak) ----

export const SECRETS: Record<string, string> = {
  'private key header': '-----BEGIN RSA PRIVATE ' + 'KEY-----',
  'aws key': 'AKIA' + 'IOSFODNN7EXAMPLE',
  'github token': 'ghp_' + 'abcdefghijklmnopqrstuvwxyz0123456789',
  'github pat': 'github_pat_' + '11ABCDEFG0abcdefghijkl_mnopqrstuvwxyz',
  'anthropic key': 'sk-ant-' + 'api03-abcdefghijklmnopqrstuv',
  'openai key': 'sk-' + 'abcdefghijklmnopqrstuvwxyz012345',
  'slack token': 'xoxb-' + '123456789012-abcdefABCDEF',
  jwt: 'eyJhbGciOiJIUzI1NiJ9' + '.eyJzdWIiOiIxMjM0NTY3ODkwIn0' + '.abcDEF123_-xyzABC',
  bearer: 'Bearer ' + 'abcdefghijklmnopqrstuvwx',
  assignment: 'pass' + 'word: hunter2hunter2',
  email: 'alice.smith' + '@example.com',
  'unix home': '/Users/' + 'jdoe/project',
  'linux home': '/home/' + 'jdoe/project',
  'windows home': 'C:\\Users\\' + 'jdoe\\project',
  'high entropy': 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMN',
};

// ---- gate environment ----

export interface GateInput {
  version: number;
  phase: string;
  metrics: Array<Record<string, unknown>>;
  findings: Array<Record<string, unknown>>;
  cost: { estimate: number; used: number };
  banks: string[];
  manifest: string;
  isolationReport: string;
  diagrams: string[];
  overrides: Array<Record<string, unknown>>;
  [k: string]: unknown;
}

export const PAGE = 'docs/site/sections/a/p.md';

export function lockBank(root: string, rel: string): void {
  const data = readFileSync(join(root, rel));
  put(root, `${rel}.sha256`, `${sha256(data)}  ${basename(rel)}\n`);
}

export function writeManifest(
  root: string,
  pages: string[],
  rel = 'docs/site/manifest.json',
): void {
  const entries = pages.map((p) => {
    const text = readFileSync(join(root, p), 'utf8');
    const cited = new Set<string>();
    for (const m of text.matchAll(/`?([\w./-]+):\d+(?:-\d+)?`?/g)) cited.add(m[1]!);
    return {
      page: p,
      cited: [...cited]
        .sort()
        .map((c) => ({ path: c, sha256: sha256(readFileSync(join(root, c))) })),
    };
  });
  entries.sort((a, b) => (a.page < b.page ? -1 : 1));
  put(root, rel, JSON.stringify({ version: 1, pages: entries }, null, 2) + '\n');
}

/** A tree where every gate check passes; returns a PASS-able input. */
export function gateEnv(root: string): GateInput {
  gitRepo(root, {});
  putMany(root, {
    'src/x.ts': SRC_X,
    [PAGE]: pageText([
      ['foo exists', '`src/x.ts:2`', '`foo`'],
      ['baz exists', '`src/x.ts:5`', '`baz`'],
    ]),
    'docs/site/questions.json': JSON.stringify([{ q: 'What?' }]) + '\n',
    'docs/site/_trace/isolation.txt': 'ok\ndocs:isolation ok\n',
    // plain text stand-in: the leak scan refuses non-UTF-8 files
    'docs/site/img/a.png': 'PNGFAKE\n',
  });
  lockBank(root, 'docs/site/questions.json');
  writeManifest(root, [PAGE]);
  return {
    version: 1,
    phase: 'p1',
    metrics: [
      {
        id: 'M1',
        name: 'accuracy',
        value: 0.98,
        n: 30,
        op: '>=',
        target: 0.97,
        previous: 0.9,
        noise: 0.03,
      },
    ],
    findings: [{ id: 'F1', severity: 'LOW', owner: 'mcp', title: 'minor', status: 'open' }],
    cost: { estimate: 250000, used: 100000 },
    banks: ['docs/site/questions.json'],
    manifest: 'docs/site/manifest.json',
    isolationReport: 'docs/site/_trace/isolation.txt',
    diagrams: ['docs/site/img/a.png'],
    overrides: [],
  };
}

export function writeGateInput(root: string, input: unknown, rel = 'gate-input.json'): string {
  put(root, rel, typeof input === 'string' ? input : JSON.stringify(input, null, 2));
  return rel;
}

export const gateRun = (t: Tree, input: unknown, extra: string[] = []): Result => {
  const rel = writeGateInput(t.root, input);
  return run('gate', ['--phase', 'p1', '--input', rel, ...extra], { root: t.root });
};

export const exists = (root: string, rel: string): boolean => existsSync(join(root, rel));
export const readText = (root: string, rel: string): string =>
  readFileSync(join(root, rel), 'utf8');
