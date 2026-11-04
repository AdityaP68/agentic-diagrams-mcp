// docs:budget and work checkpoints (R3). Plan: docs/plans/docs-guards.md.
import { describe, expect, it } from 'vitest';
import {
  both,
  exists,
  lines,
  mkTree,
  outsideUnchanged,
  put,
  readText,
  run,
  snapshot,
  useTrees,
  writeSession,
} from '../helpers/docs-guards.ts';

useTrees();

const budget = (root: string, args: string[]) => run('budget', args, { root });
const used = (root: string, n: number, limit = 1000, extra: string[] = []) =>
  budget(root, ['--phase', 'p1', '--limit', String(limit), '--used', String(n), ...extra]);

describe('docs:budget thresholds', () => {
  it.each([
    [0, 0],
    [999, 0],
    [1000, 10],
    [1200, 10],
    [1399, 10],
    [1400, 20],
    [5000, 20],
  ])('used %i of 1000 exits %i', (n, code) => {
    const t = mkTree();
    expect(used(t.root, n).status).toBe(code);
  });

  it('prints phase, used, limit, ratio with two decimals and remaining', () => {
    const t = mkTree();
    const r = used(t.root, 600);
    expect(r.stdout).toMatch(/phase\D+p1/);
    expect(r.stdout).toMatch(/used\D+600/);
    expect(r.stdout).toMatch(/limit\D+1000/);
    expect(r.stdout).toMatch(/ratio\D+0\.60/);
    expect(r.stdout).toMatch(/remaining\D+400/);
  });

  it('warn and stop lines carry R3', () => {
    const t = mkTree();
    expect(used(t.root, 1100).stdout).toMatch(/R3 warn/);
    expect(used(t.root, 1500).stdout).toMatch(/R3 stop/);
    expect(used(t.root, 100).stdout).not.toMatch(/R3 (warn|stop)/);
  });

  it('ratio is two decimals', () => {
    const t = mkTree();
    expect(used(t.root, 1234).stdout).toMatch(/ratio\D+1\.23\b/);
  });

  it('--progress k/n projects used*n/k rounded', () => {
    const t = mkTree();
    expect(used(t.root, 300, 1000, ['--progress', '1/3']).stdout).toMatch(/projected\D+900/);
    expect(used(t.root, 100, 1000, ['--progress', '3/7']).stdout).toMatch(/projected\D+233/);
    expect(used(t.root, 100, 1000).stdout).not.toMatch(/projected/);
  });

  it('--reported helper tokens are added to used', () => {
    const t = mkTree();
    const r = used(t.root, 500, 1000, ['--reported', '600']);
    expect(r.status).toBe(10);
    expect(r.stdout).toMatch(/used\D+1100/);
  });

  it('is deterministic', () => {
    const t = mkTree();
    expect(used(t.root, 700).stdout).toBe(used(t.root, 700).stdout);
  });
});

describe('docs:budget transcripts', () => {
  it('counts main output tokens plus subagent output tokens, never fresh input or cache', () => {
    const t = mkTree();
    const tr = writeSession(`${t.base}/sess`, {
      main: [100, 200],
      subs: { 'agent-a': [300], 'agent-b': [150, 50] },
    });
    const r = budget(t.root, ['--phase', 'p1', '--limit', '1000', '--transcript', tr]);
    expect(r.status, both(r)).toBe(0);
    expect(r.stdout).toMatch(/used\D+800/);
  });

  it('subagent tokens can push a run over the limit', () => {
    const t = mkTree();
    const tr = writeSession(`${t.base}/sess`, { main: [100], subs: { 'agent-a': [1400] } });
    const r = budget(t.root, ['--phase', 'p1', '--limit', '1000', '--transcript', tr]);
    expect(r.status).toBe(20);
  });

  it('transcript plus --reported', () => {
    const t = mkTree();
    const tr = writeSession(`${t.base}/sess`, { main: [400] });
    const r = budget(t.root, [
      '--phase',
      'p1',
      '--limit',
      '1000',
      '--transcript',
      tr,
      '--reported',
      '700',
    ]);
    expect(r.status).toBe(10);
    expect(r.stdout).toMatch(/used\D+1100/);
  });

  it('--since drops earlier lines', () => {
    const t = mkTree();
    const tr = writeSession(`${t.base}/sess`, { main: [900] });
    const r = budget(t.root, [
      '--phase',
      'p1',
      '--limit',
      '1000',
      '--transcript',
      tr,
      '--since',
      '2026-12-01T00:00:00Z',
    ]);
    expect(r.stdout).toMatch(/used\D+0\b/);
  });

  it('missing transcript is exit 2', () => {
    const t = mkTree();
    expect(
      budget(t.root, ['--phase', 'p1', '--limit', '1000', '--transcript', `${t.base}/nope.jsonl`])
        .status,
    ).toBe(2);
  });
});

describe('docs:budget bad input is exit 2', () => {
  const bad: Array<[string, string[]]> = [
    ['neither --used nor --transcript', ['--phase', 'p1', '--limit', '1000']],
    [
      'both --used and --transcript',
      ['--phase', 'p1', '--limit', '1000', '--used', '1', '--transcript', 'x.jsonl'],
    ],
    ['no limit', ['--phase', 'p1', '--used', '1']],
    ['no phase', ['--limit', '1000', '--used', '1']],
    ['zero limit', ['--phase', 'p1', '--limit', '0', '--used', '1']],
    ['negative limit', ['--phase', 'p1', '--limit', '-5', '--used', '1']],
    ['float limit', ['--phase', 'p1', '--limit', '1.5', '--used', '1']],
    ['text limit', ['--phase', 'p1', '--limit', 'abc', '--used', '1']],
    ['empty limit', ['--phase', 'p1', '--limit', '', '--used', '1']],
    ['hex limit', ['--phase', 'p1', '--limit', '0x10', '--used', '1']],
    ['huge limit', ['--phase', 'p1', '--limit', '1e400', '--used', '1']],
    ['negative used', ['--phase', 'p1', '--limit', '10', '--used', '-1']],
    ['text used', ['--phase', 'p1', '--limit', '10', '--used', 'many']],
    ['progress 0/3', ['--phase', 'p1', '--limit', '10', '--used', '1', '--progress', '0/3']],
    ['progress 4/3', ['--phase', 'p1', '--limit', '10', '--used', '1', '--progress', '4/3']],
    ['progress text', ['--phase', 'p1', '--limit', '10', '--used', '1', '--progress', 'half']],
    ['option as value', ['--phase', '--limit', '10', '--used', '1']],
    ['unknown option', ['--phase', 'p1', '--limit', '10', '--used', '1', '--output=x']],
    ['bad reported', ['--phase', 'p1', '--limit', '10', '--used', '1', '--reported', '-3']],
  ];
  it.each(bad)('%s', (_n, args) => {
    const t = mkTree();
    const before = snapshot(t.base);
    const r = budget(t.root, args);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/^R3 cannot run: /m);
    expect(outsideUnchanged(t, before)).toBe(true);
    expect(exists(t.root, 'docs')).toBe(false);
  });
});

describe('docs:budget kills', () => {
  const kills = (root: string, agents: string[]) =>
    put(
      root,
      'docs/site/_work/kills.jsonl',
      agents.map((a) => JSON.stringify({ agent: a })).join('\n') + '\n',
    );

  it('two kills of one agent force exit 20 even far below the limit', () => {
    const t = mkTree();
    kills(t.root, ['writer-a', 'writer-a']);
    const r = used(t.root, 1);
    expect(r.status).toBe(20);
    expect(r.stdout).toMatch(/R3 stop: agent killed twice/);
  });

  it('single kills of different agents do not stop', () => {
    const t = mkTree();
    kills(t.root, ['writer-a', 'writer-b', 'writer-c']);
    expect(used(t.root, 1).status).toBe(0);
  });

  it('a malformed kills line is exit 2', () => {
    const t = mkTree();
    put(t.root, 'docs/site/_work/kills.jsonl', '{"agent":"a"}\nnot json\n');
    expect(used(t.root, 1).status).toBe(2);
  });

  it('prototype-key agent names in kills are counted without crashing', () => {
    const t = mkTree();
    put(
      t.root,
      'docs/site/_work/kills.jsonl',
      '{"agent":"__proto__"}\n{"agent":"constructor"}\n{"agent":"__proto__"}\n',
    );
    const r = used(t.root, 1);
    expect(r.signal).toBeNull();
    expect([0, 2, 20]).toContain(r.status);
    // two lines for one name: a stop when counted, otherwise fail closed; never a plain pass
    expect(r.status).not.toBe(0);
  });
});

describe('docs:budget work checkpoints', () => {
  const work = (root: string, ...args: string[]) => budget(root, ['work', ...args]);

  it('done writes an empty marker file, idempotently', () => {
    const t = mkTree();
    expect(work(t.root, 'done', 'writer-a', 'intro').status).toBe(0);
    expect(readText(t.root, 'docs/site/_work/writer-a/intro.done')).toBe('');
    expect(work(t.root, 'done', 'writer-a', 'intro').status).toBe(0);
    expect(readText(t.root, 'docs/site/_work/writer-a/intro.done')).toBe('');
  });

  it('has exits 0 when done and 3 when not', () => {
    const t = mkTree();
    work(t.root, 'done', 'writer-a', 'intro');
    expect(work(t.root, 'has', 'writer-a', 'intro').status).toBe(0);
    expect(work(t.root, 'has', 'writer-a', 'other').status).toBe(3);
    expect(work(t.root, 'has', 'writer-b', 'intro').status).toBe(3);
  });

  it('list prints sorted section names, one per line', () => {
    const t = mkTree();
    for (const s of ['zeta', 'alpha', 'mid.1', 'b-2']) work(t.root, 'done', 'writer-a', s);
    work(t.root, 'done', 'writer-b', 'other');
    const r = work(t.root, 'list', 'writer-a');
    expect(r.status).toBe(0);
    expect(lines(r.stdout)).toEqual(['alpha', 'b-2', 'mid.1', 'zeta']);
    expect(work(t.root, 'list', 'writer-b').stdout).toBe(work(t.root, 'list', 'writer-b').stdout);
  });

  it('list of an unknown agent prints nothing and exits 0', () => {
    const t = mkTree();
    const r = work(t.root, 'list', 'nobody');
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe('');
  });

  it('kill appends a line and the second kill makes the budget stop', () => {
    const t = mkTree();
    expect(work(t.root, 'kill', 'writer-a').status).toBe(0);
    expect(used(t.root, 1).status).toBe(0);
    expect(work(t.root, 'kill', 'writer-a').status).toBe(0);
    const text = readText(t.root, 'docs/site/_work/kills.jsonl');
    expect(lines(text).map((l) => JSON.parse(l))).toEqual([
      { agent: 'writer-a' },
      { agent: 'writer-a' },
    ]);
    expect(used(t.root, 1).status).toBe(20);
  });

  it('accepts names that are only odd as object keys (constructor)', () => {
    const t = mkTree();
    expect(work(t.root, 'done', 'constructor', 'toString').status).toBe(0);
    expect(work(t.root, 'has', 'constructor', 'toString').status).toBe(0);
    expect(work(t.root, 'has', 'constructor', 'valueOf').status).toBe(3);
  });

  const badNames = [
    '../x',
    '..',
    '.',
    'a/b',
    '/abs',
    '-x',
    '--force',
    'A',
    'UPPER',
    '',
    '_x',
    '__proto__',
    'x'.repeat(65),
    'a b',
    'a\nb',
    'a‮b',
    '.hidden',
  ];
  it.each(badNames)('bad agent %j is exit 2 and writes nothing', (name) => {
    const t = mkTree();
    const before = snapshot(t.base);
    for (const sub of ['done', 'has', 'list', 'kill']) {
      const args = sub === 'done' || sub === 'has' ? [sub, name, 'sec'] : [sub, name];
      const r = work(t.root, ...args);
      expect(r.status, `${sub} ${JSON.stringify(name)}`).toBe(2);
    }
    expect(outsideUnchanged(t, before)).toBe(true);
    expect(exists(t.root, 'docs/site/_work/kills.jsonl')).toBe(false);
  });

  it.each([
    '../x',
    '..',
    'a/b',
    '-x',
    'A',
    '',
    '__proto__',
    'x'.repeat(65),
    'a\u0000b'.replace('\u0000', '\n'),
  ])('bad section %j is exit 2 and writes nothing', (section) => {
    const t = mkTree();
    const before = snapshot(t.base);
    expect(work(t.root, 'done', 'writer-a', section).status).toBe(2);
    expect(work(t.root, 'has', 'writer-a', section).status).toBe(2);
    expect(outsideUnchanged(t, before)).toBe(true);
    expect(exists(t.root, 'docs/site/_work/writer-a')).toBe(false);
  });

  it('a symlinked work folder pointing outside the root is refused', async () => {
    const t = mkTree();
    const { symlinkSync, mkdirSync } = await import('node:fs');
    mkdirSync(`${t.root}/docs/site/_work`, { recursive: true });
    symlinkSync(`${t.base}/canary`, `${t.root}/docs/site/_work/writer-a`);
    const before = snapshot(t.base);
    const r = work(t.root, 'done', 'writer-a', 'intro');
    expect(r.status).toBe(2);
    expect(outsideUnchanged(t, before)).toBe(true);
  });

  it('unknown work subcommand and missing args are exit 2', () => {
    const t = mkTree();
    expect(work(t.root, 'explode', 'writer-a').status).toBe(2);
    expect(work(t.root, 'done', 'writer-a').status).toBe(2);
    expect(work(t.root).status).toBe(2);
  });
});
