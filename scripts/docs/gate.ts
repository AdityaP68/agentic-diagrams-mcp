// docs:gate (R10, R12, R15 + flags of every guard): builds the one-page gate packet; no packet, no gate.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  Cannot,
  clean,
  codeUnit,
  guarded,
  isObj,
  normRel,
  parseArgs,
  readBounded,
  readJson,
  rootOf,
  sha256,
} from './lib.ts';
import { checkRow, parseClaims } from './claimsLib.ts';
import { loadAllow } from './leaks.ts';
import { scanPaths } from './leaksLib.ts';
import { lockState } from './lock.ts';
import { readManifest, staleLines } from './stale.ts';

const OPS = new Set(['>=', '<=', '>', '<', '==']);
const SEV = new Set(['HIGH', 'MEDIUM', 'LOW']);
const MAX_LINES = 100;
const MAX_BYTES = 8000;
const R = 'R15';

const fail = (rule: string, msg: string): never => {
  throw new Cannot(rule, msg);
};
const str = (v: unknown, what: string, rule = R): string =>
  typeof v === 'string' && v !== '' ? v : fail(rule, `${what} must be a non-empty string`);
const num = (v: unknown, what: string, rule = R): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fail(rule, `${what} must be a number`);

interface Metric {
  id: string;
  name: string;
  value: number;
  n: number;
  op: string;
  target: number;
  previous?: number;
  noise?: number;
}
interface Finding {
  id: string;
  severity: string;
  owner: string;
  title: string;
  status: string;
}

function relPath(v: unknown, root: string, what: string): string {
  const r = typeof v === 'string' && !v.split(/[\\/]/).includes('..') ? normRel(v, root) : null;
  return r ?? fail(R, `${what} outside the root or invalid`);
}

function main(): void {
  guarded('gate', R, () => {
    const a = parseArgs(process.argv.slice(2), R, [
      '--root',
      '--phase',
      '--input',
      '--out',
      '--seed',
      '--require',
    ]);
    const root = rootOf(a);
    const phase = a.values.get('--phase');
    if (!phase || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(phase))
      throw new Cannot(R, 'bad or missing --phase');
    const inputRel = a.values.get('--input');
    if (!inputRel) throw new Cannot(R, '--input is required');
    const outRel = relPath(a.values.get('--out') ?? `docs/site/_gate/${phase}.md`, root, '--out');
    const seed = a.values.get('--seed') ?? phase;
    const j = readJson(resolve(root, inputRel), R);
    if (!isObj(j) || j.version !== 1) throw new Cannot(R, 'unknown input version');

    const metrics: Metric[] = (Array.isArray(j.metrics) ? j.metrics : []).map((m: unknown) => {
      if (!isObj(m)) return fail(R, 'bad metric');
      if (typeof m.n !== 'number' || !Number.isInteger(m.n) || m.n < 0)
        fail('R12', `metric ${clean(String(m.id))} has no valid n`);
      const op = str(m.op, 'metric op');
      if (!OPS.has(op)) fail(R, 'bad metric op');
      return {
        id: str(m.id, 'metric id'),
        name: str(m.name, 'metric name'),
        value: num(m.value, 'metric value'),
        n: m.n as number,
        op,
        target: num(m.target, 'metric target'),
        previous: m.previous === undefined ? undefined : num(m.previous, 'previous'),
        noise: m.noise === undefined ? undefined : num(m.noise, 'noise'),
      };
    });
    if (metrics.length === 0) fail('R12', 'no metrics: an empty gate input proves nothing');
    const required = a.values.get('--require');
    if (required !== undefined) {
      const ids = required.split(',');
      if (ids.some((x) => !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(x)))
        fail('R12', 'bad --require list');
      const have = new Set(metrics.map((m) => m.id));
      const missing = ids.filter((x) => !have.has(x));
      if (missing.length) fail('R12', `required metric missing: ${clean(missing.join(','), 120)}`);
    }
    const findings: Finding[] = (Array.isArray(j.findings) ? j.findings : []).map((f: unknown) => {
      if (!isObj(f)) return fail(R, 'bad finding');
      if (f.owner !== 'mcp' && f.owner !== 'workflow')
        fail('R10', `finding ${clean(String(f.id))} has no owner tag`);
      const severity = str(f.severity, 'severity');
      if (!SEV.has(severity)) fail(R, 'bad severity');
      return {
        id: str(f.id, 'finding id'),
        severity,
        owner: f.owner as string,
        title: str(f.title, 'finding title'),
        status:
          f.status === 'closed' || f.status === 'open' ? f.status : fail(R, 'bad finding status'),
      };
    });
    const cost = isObj(j.cost)
      ? { estimate: num(j.cost.estimate, 'cost.estimate'), used: num(j.cost.used, 'cost.used') }
      : null;
    const list = (v: unknown, what: string): string[] =>
      Array.isArray(v) ? v.map((x) => relPath(x, root, what)) : [];
    const banks = list(j.banks, 'bank');
    const diagrams = list(j.diagrams, 'diagram');
    const manifestRel = j.manifest === undefined ? null : relPath(j.manifest, root, 'manifest');
    const isoRel =
      j.isolationReport === undefined ? null : relPath(j.isolationReport, root, 'isolationReport');
    const overrides = new Map<string, string>();
    for (const o of Array.isArray(j.overrides) ? j.overrides : []) {
      if (isObj(o) && typeof o.key === 'string' && typeof o.reason === 'string' && o.reason.trim())
        overrides.set(o.key, o.reason.trim());
    }

    const flags: [string, string][] = [];
    // guards, run in process
    const allow = loadAllow(resolve(root, 'scripts/docs/leaks-allow.json'), false);
    const leak = scanPaths(root, [], allow, []);
    if (leak.hits.length)
      flags.push(['R5:leaks', `${leak.hits.length} leak hit(s) under docs/site`]);
    const claimPool: { text: string; src: string; line: string }[] = [];
    if (manifestRel) {
      const m = readManifest(root, manifestRel);
      const stale = staleLines(root, m);
      if (stale.length) flags.push(['R2:stale', `${stale.length} stale citation(s)`]);
      let misses = 0;
      for (const p of m.pages) {
        const text = existsSync(resolve(root, p.page))
          ? readBounded(resolve(root, p.page), 2_000_000, R).toString('utf8')
          : '';
        const pc = parseClaims(text);
        if (!pc.table || pc.rows.length === 0) misses++;
        for (const r of pc.rows) {
          const out: { line?: string } = {};
          if (checkRow(root, r, out)) misses++;
          else claimPool.push({ text: r.claim, src: `${r.path}:${r.start}`, line: out.line ?? '' });
        }
      }
      if (misses)
        flags.push(['R1:claims', `${misses} unverified claim(s) or page(s) without claims`]);
    }
    const lockOk = (b: string): boolean => {
      try {
        return lockState(resolve(root, b)) === 'ok';
      } catch {
        return false;
      }
    };
    if (banks.some((b) => !lockOk(b)))
      flags.push(['R7:bank', 'a question bank is unlocked or changed']);
    if (isoRel) {
      const f = resolve(root, isoRel);
      const last = existsSync(f) ? readFileSync(f, 'utf8').trimEnd().split('\n').pop() : '';
      if (last !== 'docs:isolation ok')
        flags.push(['R6:isolation', 'isolation report missing or not ok']);
    }
    if (cost && cost.used >= 1.4 * cost.estimate)
      flags.push(['R3:budget', `used ${cost.used} is 1.4x or more of ${cost.estimate}`]);
    for (const m of metrics)
      if (m.n === 0) flags.push([`R12:metric:${m.id}`, `metric ${clean(m.id, 20)} has n=0`]);
    for (const f of findings)
      if (f.status === 'open' && (f.severity === 'HIGH' || f.severity === 'MEDIUM'))
        flags.push([
          `R10:finding:${f.id}`,
          `open ${f.severity} finding ${clean(f.id, 20)} (${f.owner})`,
        ]);
    for (const d of diagrams)
      if (!existsSync(resolve(root, d)))
        flags.push([`R15:missing:${d}`, `diagram missing: ${clean(d, 60)}`]);
    flags.sort((x, y) => codeUnit(x[0], y[0]));

    const open = flags.filter(([k]) => !overrides.has(k));
    const status = flags.length === 0 ? 'PASS' : open.length === 0 ? 'PASS (overridden)' : 'FAIL';
    const L: string[] = [`# Gate packet: ${clean(phase, 40)}`, '', `Status: ${status}`];
    L.push('', '## Red flags');
    if (flags.length === 0) L.push('none');
    for (const [k, why] of flags.slice(0, 20))
      L.push(
        `- ${clean(k, 80)}: ${why}${overrides.has(k) ? ` [OVERRIDDEN: ${clean(overrides.get(k)!, 100)}]` : ''}`,
      );
    if (flags.length > 20) L.push(`- ... ${flags.length - 20} more`);
    L.push('', '## Metrics (value, n, target)');
    if (metrics.length === 0) L.push('none');
    for (const m of metrics.slice(0, 20)) {
      const met = {
        '>=': m.value >= m.target,
        '<=': m.value <= m.target,
        '>': m.value > m.target,
        '<': m.value < m.target,
        '==': m.value === m.target,
      }[m.op];
      let d = '';
      if (m.previous !== undefined) {
        const delta = m.value - m.previous;
        d =
          m.noise !== undefined && Math.abs(delta) < m.noise
            ? ` no change (delta ${delta.toFixed(3)} under noise ${m.noise})`
            : ` delta ${delta >= 0 ? '+' : ''}${delta.toFixed(3)}${m.noise !== undefined ? ` (noise ${m.noise})` : ''}`;
      }
      L.push(
        `- ${clean(m.id, 20)} ${clean(m.name, 50)}: ${m.value} (n=${m.n}) target ${m.op} ${m.target} ${met ? 'met' : 'NOT met'}${d}`,
      );
    }
    if (metrics.length > 20) L.push(`- ... ${metrics.length - 20} more`);
    L.push(
      '',
      '## Cost',
      cost
        ? `used ${cost.used} of ${cost.estimate} (${(cost.used / (cost.estimate || 1)).toFixed(2)}x)`
        : 'not given',
    );
    for (const owner of ['mcp', 'workflow']) {
      const fs = findings.filter((f) => f.owner === owner && f.status === 'open');
      const big = fs.filter((f) => f.severity !== 'LOW');
      L.push('', `## Findings: ${owner} (${fs.length} open)`);
      for (const f of big.slice(0, 12))
        L.push(`- ${clean(f.id, 20)} ${f.severity}: ${clean(f.title, 80)}`);
      if (big.length > 12) L.push(`- ... ${big.length - 12} more HIGH or MEDIUM`);
      if (fs.length > big.length) L.push(`- ${fs.length - big.length} LOW not listed`);
    }
    const pick = <T>(items: T[], key: (t: T) => string, n: number): T[] =>
      items
        .map((t) => [sha256(seed + '\0' + key(t)), t] as const)
        .sort((x, y) => codeUnit(x[0], y[0]))
        .slice(0, n)
        .map(([, t]) => t);
    L.push('', '## 10 claims to spot-check');
    const cl = pick(claimPool, (c) => c.src + c.text, 10);
    if (cl.length === 0) L.push('none');
    for (const c of cl)
      L.push(`- ${clean(c.text, 60)} | ${clean(c.src, 60)} | code: ${clean(c.line.trim(), 80)}`);
    L.push('', '## 5 diagrams to open');
    const dg = pick(diagrams, (d) => d, 5);
    if (dg.length === 0) L.push('none');
    for (const d of dg) L.push(`- ${clean(d, 100)}`);
    const packet = L.join('\n') + '\n';
    if (L.length > MAX_LINES || Buffer.byteLength(packet) > MAX_BYTES)
      throw new Cannot(R, 'packet over one page');
    const dest = resolve(root, outRel);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, packet);
    process.stdout.write(
      packet + (status === 'FAIL' ? `docs:gate FAIL (${open.length})\n` : 'docs:gate ok\n'),
    );
    process.exit(status === 'FAIL' ? 1 : 0);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
