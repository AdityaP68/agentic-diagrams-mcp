// docs:preflight (R9, R10, R13, R16): refuse to start a round unless the state is clean and comparable.
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  Cannot,
  codeUnit,
  guarded,
  isObj,
  matcher,
  normRel,
  parseArgs,
  readJson,
  rootOf,
} from './lib.ts';
import { changedSince, git, loadScope } from './scope.ts';
import { liveTools, surfaceHash, surfaceTokens, type Tool } from './surface.ts';

const num = (v: string | undefined, what: string): number | undefined => {
  if (v === undefined) return undefined;
  if (!/^\d+(\.\d+)?$/.test(v)) throw new Cannot('R13', `bad ${what}`);
  return Number(v);
};

const natural = (a: string, b: string): number => {
  const pa = a.split(/(\d+)/);
  const pb = b.split(/(\d+)/);
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    const x = pa[i]!;
    const y = pb[i]!;
    if (x === y) continue;
    if (i % 2 === 1) return Number(x) - Number(y) || codeUnit(x, y);
    return codeUnit(x, y);
  }
  return pa.length - pb.length;
};

async function main(): Promise<void> {
  const a = parseArgs(
    process.argv.slice(2),
    'R9',
    [
      '--root',
      '--baseline',
      '--tools-file',
      '--round-tag-glob',
      '--max-load',
      '--load',
      '--check-cmd',
      '--header-out',
    ],
    ['--write-baseline', '--force'],
  );
  const root = rootOf(a);
  const rel = (v: string | undefined, d: string): string => {
    const r = normRel(v ?? d, root);
    if (r === null) throw new Cannot('R9', 'path outside the root');
    return r;
  };
  const baselineRel = rel(a.values.get('--baseline'), 'docs/ledger/tool-surface.json');
  const headerRel = rel(a.values.get('--header-out'), 'docs/site/_trace/round-header.json');
  const load = num(a.values.get('--load'), '--load');
  const maxLoad = num(a.values.get('--max-load'), '--max-load');
  const lines: string[] = [];

  let tools: Tool[];
  const tf = a.values.get('--tools-file');
  if (tf) {
    const j = readJson(resolve(root, tf), 'R9');
    if (
      !isObj(j) ||
      !Array.isArray(j.tools) ||
      j.tools.some((t) => !isObj(t) || typeof t.name !== 'string')
    )
      throw new Cannot('R9', 'malformed tools file');
    tools = j.tools as Tool[];
  } else {
    if (!existsSync(resolve(root, 'bin/diagram-mcp.mjs')))
      throw new Cannot('R9', 'built server missing: run npm run build');
    tools = await liveTools(root);
  }
  const hash = surfaceHash(tools);
  const tokens = surfaceTokens(tools);

  if (a.flags.has('--write-baseline')) {
    const dest = resolve(root, baselineRel);
    if (existsSync(dest) && !a.flags.has('--force')) {
      process.stdout.write(`R9 baseline exists; use --force to replace\ndocs:preflight FAIL (1)\n`);
      process.exit(1);
    }
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(
      dest,
      JSON.stringify({ version: 1, sha256: hash, tokens, tools: tools.length }, null, 2) + '\n',
    );
    process.stdout.write(
      `sha256: ${hash}\ntokens: ${tokens}\ntools: ${tools.length}\ndocs:preflight ok\n`,
    );
    process.exit(0);
  }

  // R16: branch and tree
  let branch = '';
  try {
    branch = git(root, ['symbolic-ref', '--short', 'HEAD']).trim();
  } catch {
    lines.push('R16 detached HEAD or no branch');
  }
  if (branch === 'main' || branch === 'master')
    lines.push(`R16 on ${branch}: start rounds on a branch`);
  const dirty = git(root, ['status', '--porcelain', '--', '.', `:(exclude)${headerRel}`]).trim();
  if (dirty) lines.push('R16 working tree is not clean');

  // R9: surface
  const base = readJson(resolve(root, baselineRel), 'R9');
  if (
    !isObj(base) ||
    base.version !== 1 ||
    typeof base.sha256 !== 'string' ||
    typeof base.tokens !== 'number'
  )
    throw new Cannot('R9', 'malformed baseline');
  if (base.sha256 !== hash) lines.push('R9 tool surface hash differs from the frozen baseline');
  if (Math.abs(tokens - base.tokens) > base.tokens * 0.01)
    lines.push(`R9 tool cost ${tokens} differs from baseline ${base.tokens} by more than 1%`);

  // R10: one track per round
  const glob = a.values.get('--round-tag-glob') ?? 'docs-round-*';
  const tags = git(root, ['tag', '--list', glob]).split('\n').filter(Boolean).sort(natural);
  if (tags.length) {
    const cfg = loadScope(resolve(root, 'scripts/docs/scope.json'));
    const mcp = matcher(cfg.tracks.mcp);
    const wf = matcher(cfg.tracks.workflow);
    const files = changedSince(root, tags[tags.length - 1]!);
    const hasMcp = files.some(mcp);
    const hasWf = files.some(wf);
    if (hasMcp && hasWf)
      lines.push('R10 both tracks (mcp and workflow) changed since the last round');
  } else process.stdout.write('no previous round\n');

  // R13: machine and load
  const load1 = load ?? loadavg()[0]!;
  const limit = maxLoad ?? cpus().length * 0.75;
  const header = {
    arch: process.arch,
    cpus: cpus().length,
    load1,
    loadLimit: limit,
    node: process.version,
    platform: process.platform,
  };
  const hdr = resolve(root, headerRel);
  mkdirSync(dirname(hdr), { recursive: true });
  writeFileSync(hdr, JSON.stringify(header, null, 2) + '\n');
  if (load1 > limit) lines.push(`R13 load average ${load1} above limit ${limit}`);

  // R16: the check
  if (lines.length === 0) {
    try {
      execSync(a.values.get('--check-cmd') ?? 'npm run -s check', {
        cwd: root,
        stdio: 'ignore',
        timeout: 1_800_000,
      });
    } catch {
      lines.push('R16 check command failed');
    }
  }
  process.stdout.write(
    lines.map((l) => l + '\n').join('') +
      (lines.length
        ? `docs:preflight FAIL (${lines.length})\n`
        : `sha256: ${hash}\ntokens: ${tokens}\ndocs:preflight ok\n`),
  );
  process.exit(lines.length ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  guarded('preflight', 'R9', () => {
    main().catch((e: unknown) => {
      const r = e instanceof Cannot ? e.rule : 'R9';
      process.stderr.write(
        `${r} cannot run: ${e instanceof Cannot ? e.message : 'internal error'}\ndocs:preflight cannot run\n`,
      );
      process.exit(2);
    });
  });
