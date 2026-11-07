// docs:leaks (R5). Plan: docs/plans/docs-guards.md.
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { hostname, userInfo } from 'node:os';
import { describe, expect, it } from 'vitest';
import { isServerFileName } from '../../scripts/docs/leaksLib.ts';
import {
  BIDI,
  C0,
  DEL,
  HIDDEN_RE,
  LSEP,
  SECRETS,
  ZWSP,
  both,
  lastLine,
  lines,
  mkTree,
  outsideUnchanged,
  put,
  run,
  sha256,
  snapshot,
  useTrees,
} from '../helpers/docs-guards.ts';

useTrees();

const leaks = (t: { root: string }, args: string[] = []) => run('leaks', args, { root: t.root });
const seeded = (t: { root: string }, text: string, rel = 'docs/site/a.md') => {
  put(t.root, rel, text);
  return leaks(t);
};

describe('docs:leaks pass', () => {
  it('clean docs pass; a missing default dir passes with zero files', () => {
    const t = mkTree();
    expect(leaks(t).status).toBe(0);
    put(
      t.root,
      'docs/site/a.md',
      '# Title\n\nPlain prose with `code` and a sha ' + 'ab12'.repeat(10) + '\n',
    );
    const r = leaks(t);
    expect(r.status, both(r)).toBe(0);
    expect(lastLine(r.stdout)).toBe('docs:leaks ok');
  });

  it('tabs and newlines are fine; low-entropy long runs and hex hashes are fine', () => {
    const t = mkTree();
    const r = seeded(
      t,
      `a\tb\r\n${'a'.repeat(60)}\n${'0123456789abcdef'.repeat(4)}\n${sha256('x')}\n`,
    );
    expect(r.status, both(r)).toBe(0);
  });

  it('the trace folder is skipped by default but scanned when named', () => {
    const t = mkTree();
    put(t.root, 'docs/site/_trace/prompts.txt', `${SECRETS['aws key']}\n`);
    expect(leaks(t).status).toBe(0);
    const named = leaks(t, ['docs/site/_trace']);
    expect(named.status).toBe(1);
    expect(named.stdout).toMatch(/^R5 docs\/site\/_trace\/prompts\.txt:1 /m);
    expect(leaks(t, ['docs/site/_trace/prompts.txt']).status).toBe(1);
  });

  it('named files outside docs/site are scanned', () => {
    const t = mkTree();
    put(t.root, 'notes/n.md', `see ${SECRETS['email']}\n`);
    put(t.root, 'docs/site/clean.md', 'ok\n');
    expect(leaks(t).status).toBe(0);
    expect(leaks(t, ['notes/n.md']).status).toBe(1);
  });

  it('is deterministic and order independent of directory creation', () => {
    const t = mkTree();
    for (const f of ['z', 'm', 'a'])
      put(t.root, `docs/site/${f}.md`, `${SECRETS['aws key']} ${f}\n`);
    const a = leaks(t);
    const b = leaks(t);
    expect(a.stdout).toBe(b.stdout);
    const paths = lines(a.stdout)
      .filter((l) => l.startsWith('R5 '))
      .map((l) => l.split(' ')[1]!);
    expect(paths).toEqual([...paths].sort());
  });
});

describe('docs:leaks seeded faults', () => {
  it.each(Object.entries(SECRETS))(
    '%s is R5 with path:line, a redaction and no full match',
    (_kind, secret) => {
      const t = mkTree();
      const r = seeded(t, `line one\nvalue is ${secret} here\nline three\n`);
      expect(r.status, both(r)).toBe(1);
      expect(r.stdout).toMatch(/^R5 docs\/site\/a\.md:2 /m);
      expect(lastLine(r.stdout)).toBe('docs:leaks FAIL (1)');
      expect(both(r)).not.toContain(secret);
      expect(both(r)).not.toContain('line one');
      expect(both(r)).not.toMatch(/\/Users\/|\/home\/|C:\\Users/);
    },
  );

  it('redaction shows length and at most four leading characters', () => {
    const t = mkTree();
    const aws = SECRETS['aws key']!;
    const r = seeded(t, `${aws}\n`);
    const line = lines(r.stdout)[0]!;
    expect(line).toMatch(/len=20/);
    const head = /head=(\S*)/.exec(line)?.[1] ?? '';
    expect(head.length).toBeLessThanOrEqual(4);
    expect(head).toBe(aws.slice(0, head.length));
  });

  it('private keys show no head at all', () => {
    const t = mkTree();
    const r = seeded(t, `${SECRETS['private key header']}\n`);
    expect(r.stdout).not.toMatch(/head=\S/);
  });

  it.each([
    ['control character', `a${C0}b`],
    ['DEL', `a${DEL}b`],
    ['bidi override', `a${BIDI}b`],
    ['zero width space', `a${ZWSP}b`],
    ['line separator', `a${LSEP}b`],
  ])('hidden character: %s', (_n, text) => {
    const t = mkTree();
    const r = seeded(t, `fine\n${text}\n`);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R5 docs\/site\/a\.md:2 /m);
    expect(both(r)).not.toMatch(HIDDEN_RE);
    expect(r.stdout).not.toMatch(/head=\S/);
  });

  it('configured names match case-insensitively on whole words only', () => {
    const t = mkTree();
    put(t.root, 'docs/site/a.md', 'built by ZORBLAX today\nzorblaxes are fine\nxzorblax too\n');
    const r = leaks(t, ['--names', 'Zorblax,Quuxmaster']);
    expect(r.status).toBe(1);
    const hits = lines(r.stdout).filter((l) => l.startsWith('R5 '));
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatch(/a\.md:1 /);
    expect(both(r).toLowerCase()).not.toContain('zorblax');
  });

  it('names from the allowlist file work too', () => {
    const t = mkTree();
    put(
      t.root,
      'scripts/docs/leaks-allow.json',
      JSON.stringify({ names: ['Quuxmaster'], allow: [] }),
    );
    expect(seeded(t, 'ask quuxmaster\n').status).toBe(1);
  });

  it.skipIf(userInfo().username.length < 3)('the OS user name is a leak', () => {
    const t = mkTree();
    const r = seeded(t, `written by ${userInfo().username}\n`);
    expect(r.status).toBe(1);
    expect(both(r)).not.toContain(userInfo().username);
  });

  it.skipIf(hostname().length < 3 || /[^A-Za-z0-9.-]/.test(hostname()))(
    'the host name is a leak',
    () => {
      const t = mkTree();
      const r = seeded(t, `running on ${hostname()}\n`);
      expect(r.status).toBe(1);
    },
  );

  it('several kinds in several files are all reported, sorted, with a count', () => {
    const t = mkTree();
    put(t.root, 'docs/site/b.md', `${SECRETS['email']}\n`);
    put(t.root, 'docs/site/a.md', `${SECRETS['aws key']}\nok\n${SECRETS['github token']}\n`);
    const r = leaks(t);
    expect(r.status).toBe(1);
    const hits = lines(r.stdout).filter((l) => l.startsWith('R5 '));
    expect(hits.map((h) => h.split(' ')[1])).toEqual([
      'docs/site/a.md:1',
      'docs/site/a.md:3',
      'docs/site/b.md:1',
    ]);
    expect(lastLine(r.stdout)).toBe('docs:leaks FAIL (3)');
  });

  it('a hostile file name (bidi) fails closed', () => {
    const t = mkTree();
    put(t.root, `docs/site/x${BIDI}y.md`, 'plain\n');
    const r = leaks(t);
    expect([1, 2]).toContain(r.status);
    expect(both(r)).not.toMatch(HIDDEN_RE);
  });
});

describe('docs:leaks allowlist', () => {
  function firstHit(t: { root: string }, text: string) {
    const r = seeded(t, text);
    const line = lines(r.stdout)[0]!;
    const m = /^R5 (\S+):\d+ (.*?) len=/.exec(line);
    expect(m, line).not.toBeNull();
    return { path: m![1]!, kind: m![2]! };
  }

  it('a hit is ignored only when path, kind and hash all match', () => {
    const t = mkTree();
    const secret = SECRETS['aws key']!;
    const { path, kind } = firstHit(t, `x ${secret}\n`);
    const allow = (e: Record<string, string>) =>
      put(t.root, 'scripts/docs/leaks-allow.json', JSON.stringify({ names: [], allow: [e] }));
    const good = { path, kind, sha256: sha256(secret) };
    allow(good);
    expect(leaks(t).status).toBe(0);
    for (const bad of [
      { ...good, sha256: sha256('other') },
      { ...good, kind: kind + 'x' },
      { ...good, path: 'docs/site/other.md' },
    ]) {
      allow(bad);
      expect(leaks(t).status).toBe(1);
    }
  });

  it('an allowed hit does not hide a different secret in the same file', () => {
    const t = mkTree();
    const secret = SECRETS['aws key']!;
    const { path, kind } = firstHit(t, `${secret}\n`);
    put(t.root, 'docs/site/a.md', `${secret}\nAKIA${'ZZZZYYYYXXXXWWWW'}\n`);
    put(
      t.root,
      'scripts/docs/leaks-allow.json',
      JSON.stringify({ names: [], allow: [{ path, kind, sha256: sha256(secret) }] }),
    );
    const r = leaks(t);
    expect(r.status).toBe(1);
    expect(lines(r.stdout).filter((l) => l.startsWith('R5 '))).toHaveLength(1);
  });

  it.each(['not json', '[]', '{"names":"x","allow":[]}', '{"names":[],"allow":[{"path":"a"}]}'])(
    'malformed allowlist %j is exit 2',
    (text) => {
      const t = mkTree();
      put(t.root, 'docs/site/a.md', 'clean\n');
      put(t.root, 'scripts/docs/leaks-allow.json', text);
      expect(leaks(t).status).toBe(2);
    },
  );

  it('a prototype key in the allowlist does not leak into behaviour', () => {
    const t = mkTree();
    put(t.root, 'docs/site/a.md', `${SECRETS['email']}\n`);
    put(
      t.root,
      'scripts/docs/leaks-allow.json',
      '{"names":[],"allow":[],"__proto__":{"allow":[{"path":"docs/site/a.md","kind":"x","sha256":"y"}]}}',
    );
    const r = leaks(t);
    expect([1, 2]).toContain(r.status);
  });
});

describe('docs:leaks cannot verify (exit 2)', () => {
  it('a missing named path', () => {
    const t = mkTree();
    const r = leaks(t, ['docs/site/missing.md']);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/^R5 cannot run: /m);
  });

  it('a symlink found while scanning, including one pointing to a clean file', () => {
    const t = mkTree();
    put(t.root, 'docs/site/real.md', 'ok\n');
    symlinkSync('real.md', `${t.root}/docs/site/link.md`);
    expect(leaks(t).status).toBe(2);
  });

  it('a directory symlink that leaves the root', () => {
    const t = mkTree();
    mkdirSync(`${t.root}/docs/site`, { recursive: true });
    symlinkSync(`${t.base}/canary`, `${t.root}/docs/site/out`);
    expect(leaks(t).status).toBe(2);
  });

  it('a named path outside the root is refused', () => {
    const t = mkTree();
    expect(leaks(t, [`${t.base}/canary/keep.txt`]).status).toBe(2);
    expect(leaks(t, ['../canary/keep.txt']).status).toBe(2);
  });

  it('a binary file (invalid UTF-8)', () => {
    const t = mkTree();
    put(t.root, 'docs/site/b.bin', Buffer.from([0xff, 0xfe, 0x00, 0x80, 0xc3, 0x28]));
    expect(leaks(t).status).toBe(2);
  });

  it('a file over 2 MB', () => {
    const t = mkTree();
    put(t.root, 'docs/site/big.md', 'a\n'.repeat(1_100_000));
    expect(leaks(t).status).toBe(2);
  });

  it('a file just under 2 MB is scanned normally', () => {
    const t = mkTree();
    put(t.root, 'docs/site/big.md', 'ab\n'.repeat(600_000));
    expect(leaks(t).status).toBe(0);
  });

  it('more than 5,000 files', () => {
    const t = mkTree();
    mkdirSync(`${t.root}/docs/site/many`, { recursive: true });
    for (let i = 0; i < 5_001; i++) writeFileSync(`${t.root}/docs/site/many/f${i}.md`, 'x\n');
    expect(leaks(t).status).toBe(2);
  }, 60_000);

  it('a line over 100,000 characters', () => {
    const t = mkTree();
    put(t.root, 'docs/site/long.md', 'ab '.repeat(40_000) + '\n');
    expect(leaks(t).status).toBe(2);
  });

  it.each([
    [['--bogus']],
    [['--names']],
    [['--names', '--root']],
    [['--allowlist', '../x.json']],
    [['--output=x']],
  ])('bad option %j', (args) => {
    const t = mkTree();
    const before = snapshot(t.base);
    const r = leaks(t, args);
    expect(r.status).toBe(2);
    expect(outsideUnchanged(t, before)).toBe(true);
  });

  it('a path named like an option must be given after ./', () => {
    const t = mkTree();
    put(t.root, '-weird.md', `${SECRETS['email']}\n`);
    const r = leaks(t, ['./-weird.md']);
    expect(r.status).toBe(1);
  });

  it('never writes anything', () => {
    const t = mkTree();
    put(t.root, 'docs/site/a.md', `${SECRETS['email']}\n`);
    const before = snapshot(t.base);
    leaks(t);
    expect(snapshot(t.base)).toEqual(before);
  });
});

describe('docs:leaks server file names', () => {
  const name = 'diagram-out/2026-11-04/types-src-types-311986c9b635';
  it.each(['json', 'svg', 'png', 'dot', 'mmd', 'md'])('a generated .%s name passes', (ext) => {
    const t = mkTree();
    expect(seeded(t, `see \`${name}.${ext}\`\n`).status).toBe(0);
  });
  it('only the exact generated shape is exempt', () => {
    const ok = (tok: string, rest = '.json') => isServerFileName(tok, rest);
    expect(ok(name)).toBe(true);
    expect(ok(name, '.exe')).toBe(false);
    expect(ok(name, '')).toBe(false);
    expect(ok(name.replace('diagram-out', 'other'))).toBe(false);
    expect(ok(name.replace('types-src', 'Types-Src'))).toBe(false);
    expect(ok(name.slice(0, -1))).toBe(false);
    const key = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
    expect(ok(`diagram-out/2026-11-04/${key}-311986c9b635`)).toBe(false);
    expect(ok(`diagram-out/2026-11-04/${'w'.repeat(25)}-311986c9b635`)).toBe(false);
  });
});
