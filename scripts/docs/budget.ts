// docs:budget (R3): token budget breaker and work checkpoints.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { usageForSession } from '../ledger.ts';
import {
  Cannot,
  NAME_RE,
  codeUnit,
  guarded,
  isInside,
  parseArgs,
  realOrNull,
  rootOf,
  type Parsed,
} from './lib.ts';

const WORK = 'docs/site/_work';

function name(v: string | undefined, what: string): string {
  if (v === undefined || !NAME_RE.test(v)) throw new Cannot('R3', `bad ${what} name`);
  return v;
}

function workCommand(a: Parsed, root: string): never {
  const [sub, agentRaw, sectionRaw] = a.positional.slice(1);
  const agent = name(agentRaw, 'agent');
  const dir = resolve(root, WORK, agent);
  const real = realOrNull(dir) ?? dir;
  if (!isInside(realOrNull(root) ?? root, real))
    throw new Cannot('R3', 'work folder resolves outside the root');
  if (sub === 'done' || sub === 'has') {
    const file = resolve(dir, `${name(sectionRaw, 'section')}.done`);
    if (sub === 'has') process.exit(existsSync(file) ? 0 : 3);
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, '');
    process.exit(0);
  }
  if (sub === 'list') {
    const names = existsSync(dir)
      ? readdirSync(dir)
          .filter((f) => f.endsWith('.done'))
          .map((f) => f.slice(0, -5))
      : [];
    process.stdout.write(
      names
        .sort(codeUnit)
        .map((n) => n + '\n')
        .join(''),
    );
    process.exit(0);
  }
  if (sub === 'kill') {
    mkdirSync(resolve(root, WORK), { recursive: true });
    appendFileSync(resolve(root, WORK, 'kills.jsonl'), JSON.stringify({ agent }) + '\n');
    process.exit(0);
  }
  throw new Cannot('R3', 'unknown work command');
}

function killed(root: string): string[] {
  const file = resolve(root, WORK, 'kills.jsonl');
  if (!existsSync(file)) return [];
  const counts = new Map<string, number>();
  for (const l of readFileSync(file, 'utf8')
    .split('\n')
    .filter((x) => x.trim())) {
    let j: unknown;
    try {
      j = JSON.parse(l);
    } catch {
      throw new Cannot('R3', 'malformed kills file');
    }
    const agent = (j as { agent?: unknown } | null)?.agent;
    if (typeof agent !== 'string') throw new Cannot('R3', 'malformed kills file');
    counts.set(agent, (counts.get(agent) ?? 0) + 1);
  }
  return [...counts]
    .filter(([, n]) => n >= 2)
    .map(([k]) => k)
    .sort(codeUnit);
}

const int = (v: string | undefined, what: string, min: number): number => {
  if (v === undefined || !/^\d+$/.test(v) || Number(v) < min || !Number.isSafeInteger(Number(v)))
    throw new Cannot('R3', `bad ${what}`);
  return Number(v);
};

function main(): void {
  guarded('budget', 'R3', () => {
    const a = parseArgs(process.argv.slice(2), 'R3', [
      '--root',
      '--phase',
      '--limit',
      '--transcript',
      '--since',
      '--used',
      '--reported',
      '--progress',
    ]);
    const root = rootOf(a);
    if (a.positional[0] === 'work') workCommand(a, root);
    if (a.positional.length) throw new Cannot('R3', 'unexpected argument');
    const phase = a.values.get('--phase');
    if (!phase || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(phase))
      throw new Cannot('R3', 'bad or missing --phase');
    const limit = int(a.values.get('--limit'), '--limit', 1);
    const hasT = a.values.has('--transcript');
    const hasU = a.values.has('--used');
    if (hasT === hasU) throw new Cannot('R3', 'give exactly one of --transcript and --used');
    let used: number;
    if (hasU) used = int(a.values.get('--used'), '--used', 0);
    else {
      const t = resolve(root, a.values.get('--transcript')!);
      if (!existsSync(t)) throw new Cannot('R3', 'transcript not found');
      const u = usageForSession(t, a.values.get('--since'));
      used = u.main.output + u.sub.output;
    }
    if (a.values.has('--reported')) used += int(a.values.get('--reported'), '--reported', 0);
    let projected: number | null = null;
    if (a.values.has('--progress')) {
      const m = /^(\d+)\/(\d+)$/.exec(a.values.get('--progress')!);
      if (!m || Number(m[1]) < 1 || Number(m[1]) > Number(m[2]))
        throw new Cannot('R3', 'bad --progress');
      projected = Math.round((used * Number(m[2])) / Number(m[1]));
    }
    const dead = killed(root);
    const ratio = used / limit;
    const out = [
      `phase: ${phase}`,
      `used: ${used}`,
      `limit: ${limit}`,
      `ratio: ${ratio.toFixed(2)}`,
      `remaining: ${Math.max(0, limit - used)}`,
    ];
    if (projected !== null) out.push(`projected: ${projected}`);
    let code = 0;
    if (ratio >= 1.4) {
      out.push(`R3 stop: ${ratio.toFixed(2)}x of the limit`);
      code = 20;
    } else if (ratio >= 1.0) {
      out.push(`R3 warn: ${ratio.toFixed(2)}x of the limit; state the reason before spawning more`);
      code = 10;
    }
    if (dead.length) {
      out.push(`R3 stop: agent killed twice: ${dead.join(', ')}`);
      code = 20;
    }
    process.stdout.write(out.join('\n') + '\n');
    process.exit(code);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
