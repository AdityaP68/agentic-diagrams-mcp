// docs:claims (R1, R7). Plan: docs/plans/docs-guards.md.
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BIDI,
  BODY_MARKER,
  C0,
  HIDDEN_RE,
  SRC_X,
  both,
  claimTable,
  type ClaimRow,
  lastLine,
  lines,
  mkTree,
  outsideUnchanged,
  pageText,
  put,
  run,
  snapshot,
  useTrees,
} from '../helpers/docs-guards.ts';

useTrees();

const P = 'docs/site/p.md';
const claims = (t: { root: string }, args: string[]) => run('claims', args, { root: t.root });
function setup(rows: ClaimRow[], page = P) {
  const t = mkTree();
  put(t.root, 'src/x.ts', SRC_X);
  put(t.root, page, pageText(rows));
  return t;
}
const verdict = (rows: ClaimRow[]) => {
  const t = setup(rows);
  return claims(t, [P]);
};
const jsonOf = (stdout: string) =>
  JSON.parse(stdout.slice(stdout.indexOf('{'), stdout.lastIndexOf('}') + 1));

describe('docs:claims pass', () => {
  it('verifies path:line, path:start-end, backticks or not', () => {
    const r = verdict([
      ['foo is defined', '`src/x.ts:2`', '`foo`'],
      ['baz is defined', 'src/x.ts:5', 'baz'],
      ['range', '`src/x.ts:1-3`', '`foo`'],
      ['range end', '`src/x.ts:3-5`', '`baz`'],
    ]);
    expect(r.status, both(r)).toBe(0);
    expect(lastLine(r.stdout)).toBe('docs:claims ok');
  });

  it('the header matches case-insensitively', () => {
    const t = mkTree();
    put(t.root, 'src/x.ts', SRC_X);
    put(
      t.root,
      P,
      `${claimTable([['c', '`src/x.ts:2`', '`foo`']], 'CLAIM | source | IdEnTiFiEr')}\n`,
    );
    expect(claims(t, [P]).status).toBe(0);
  });

  it('identifiers made of non-word characters match as substrings', () => {
    const r = verdict([
      ['arrow', '`src/x.ts:2`', '`foo()`'],
      ['brace', '`src/x.ts:2`', '`() {`'],
    ]);
    expect(r.status, both(r)).toBe(0);
  });

  it('works with several pages and prints per-page rows in --json, sorted by page', () => {
    const t = setup([['a', '`src/x.ts:2`', '`foo`']], 'docs/site/b.md');
    put(
      t.root,
      'docs/site/a.md',
      pageText([
        ['a', '`src/x.ts:2`', '`foo`'],
        ['b', '`src/x.ts:5`', '`baz`'],
      ]),
    );
    const r = claims(t, ['--json', 'docs/site/b.md', 'docs/site/a.md']);
    expect(r.status, both(r)).toBe(0);
    expect(jsonOf(r.stdout)).toEqual({
      pages: [
        { page: 'docs/site/a.md', verified: 2, total: 2 },
        { page: 'docs/site/b.md', verified: 1, total: 1 },
      ],
      verified: 3,
      total: 3,
    });
  });

  it('is deterministic, and independent of page argument order', () => {
    const t = setup([['a', '`src/x.ts:99`', '`foo`']], 'docs/site/b.md');
    put(t.root, 'docs/site/a.md', pageText([['a', '`src/x.ts:2`', '`foo`']]));
    const one = claims(t, ['docs/site/a.md', 'docs/site/b.md']);
    const two = claims(t, ['docs/site/b.md', 'docs/site/a.md']);
    expect(one.stdout).toBe(two.stdout);
    expect(one.stdout).toBe(claims(t, ['docs/site/a.md', 'docs/site/b.md']).stdout);
  });

  it('duplicate rows are counted row by row', () => {
    const row: ClaimRow = ['dup', '`src/x.ts:2`', '`foo`'];
    const t = setup([row, row, row]);
    expect(jsonOf(claims(t, ['--json', P]).stdout)).toMatchObject({ verified: 3, total: 3 });
  });
});

describe('docs:claims violations (R1)', () => {
  const miss = (rows: ClaimRow[]) => {
    const r = verdict(rows);
    expect(r.status, both(r)).toBe(1);
    expect(r.stdout).toMatch(/^R1 docs\/site\/p\.md:\d+ \S/m);
    expect(lastLine(r.stdout)).toMatch(/^docs:claims FAIL \(\d+\)$/);
    expect(both(r)).not.toContain(BODY_MARKER);
    return r;
  };

  it('wrong line', () => miss([['c', '`src/x.ts:4`', '`foo`']]));
  it('wrong identifier', () => miss([['c', '`src/x.ts:2`', '`nothere`']]));
  it('line beyond the end of the file', () => miss([['c', '`src/x.ts:999`', '`foo`']]));
  it('line zero', () => miss([['c', '`src/x.ts:0`', '`foo`']]));
  it('range that does not contain the identifier', () => miss([['c', '`src/x.ts:3-4`', '`baz`']]));
  it('reversed range', () => miss([['c', '`src/x.ts:5-1`', '`foo`']]));
  it('missing file', () => miss([['c', '`src/none.ts:1`', '`foo`']]));
  it('path with ..', () => {
    const t = setup([['c', '`../outside.ts:1`', '`foo`']]);
    put(t.base, 'outside.ts', 'foo\n');
    expect(claims(t, [P]).status).toBe(1);
  });
  it('path with .. that stays inside', () => miss([['c', '`src/../src/x.ts:2`', '`foo`']]));
  it('absolute path', () => {
    const t = setup([]);
    put(t.root, P, pageText([['c', `\`${t.root}/src/x.ts:2\``, '`foo`']]));
    expect(claims(t, [P]).status).toBe(1);
  });
  it('whole word: foo does not match foobar-only lines', () =>
    miss([['c', '`src/x.ts:5`', '`foo`']]));
  it('whole word: a substring of a longer word', () => miss([['c', '`src/x.ts:2`', '`unctio`']]));
  it('empty identifier', () => miss([['c', '`src/x.ts:2`', '']]));
  it('empty identifier made of backticks', () => miss([['c', '`src/x.ts:2`', '``']]));
  it('source without a line number', () => miss([['c', '`src/x.ts`', '`foo`']]));
  it('source that is a directory', () => miss([['c', '`src:1`', '`foo`']]));
  it('non-numeric line', () => miss([['c', '`src/x.ts:two`', '`foo`']]));

  it('a symlink that leaves the root fails the claim', () => {
    const t = setup([['c', '`link.ts:1`', '`foo`']]);
    put(t.base, 'outside.ts', 'foo\n');
    symlinkSync(`${t.base}/outside.ts`, `${t.root}/link.ts`);
    expect(claims(t, [P]).status).toBe(1);
  });

  it('a symlink that stays inside the root is accepted or rejected, but never crashes', () => {
    const t = setup([['c', '`link.ts:2`', '`foo`']]);
    symlinkSync('src/x.ts', `${t.root}/link.ts`);
    const r = claims(t, [P]);
    expect(r.signal).toBeNull();
    expect([0, 1]).toContain(r.status);
  });

  it('only the failing rows are reported, with their row number', () => {
    const r = miss([
      ['ok', '`src/x.ts:2`', '`foo`'],
      ['bad', '`src/x.ts:2`', '`zzz`'],
      ['ok2', '`src/x.ts:5`', '`baz`'],
    ]);
    expect(lines(r.stdout).filter((l) => l.startsWith('R1 '))).toHaveLength(1);
    expect(r.stdout).toMatch(/^R1 docs\/site\/p\.md:2 /m);
    expect(lastLine(r.stdout)).toBe('docs:claims FAIL (1)');
  });

  it('a page with no claim table', () => {
    const t = mkTree();
    put(t.root, P, '# Page\n\nJust prose, `src/x.ts:2` foo.\n');
    const r = claims(t, [P]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R1 /m);
  });

  it('a table with other headers is not a claim table', () => {
    const t = mkTree();
    put(t.root, 'src/x.ts', SRC_X);
    put(t.root, P, '| Claim | File | Name |\n| - | - | - |\n| c | `src/x.ts:2` | `foo` |\n');
    expect(claims(t, [P]).status).toBe(1);
  });

  it('a header-only table is empty and fails', () => {
    const t = mkTree();
    put(t.root, P, `${claimTable([])}\n`);
    expect(claims(t, [P]).status).toBe(1);
  });

  it('coverage counts only verified claims in --json, even on failure', () => {
    const t = setup([
      ['ok', '`src/x.ts:2`', '`foo`'],
      ['bad', '`src/x.ts:2`', '`zzz`'],
    ]);
    const r = claims(t, ['--json', P]);
    expect(r.status).toBe(1);
    expect(jsonOf(r.stdout)).toEqual({
      pages: [{ page: P, verified: 1, total: 2 }],
      verified: 1,
      total: 2,
    });
  });

  it('one bad page among good ones fails the run', () => {
    const t = setup([['ok', '`src/x.ts:2`', '`foo`']]);
    put(t.root, 'docs/site/q.md', 'no table\n');
    const r = claims(t, [P, 'docs/site/q.md']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R1 docs\/site\/q\.md/m);
  });
});

describe('docs:claims hostile input', () => {
  it('NUL, control and bidi characters in cells never reach the output and never verify', () => {
    const t = mkTree();
    put(t.root, 'src/x.ts', SRC_X);
    put(
      t.root,
      P,
      pageText([
        ['c', `\`src/x.ts\u0000:2\``, '`foo`'],
        ['c', `\`src/x${C0}.ts:2\``, '`foo`'],
        ['c', `\`src/x${BIDI}.ts:2\``, '`foo`'],
        ['c', '`src/x.ts:2`', `\`fo${BIDI}o\``],
        [`claim${BIDI}`, '`src/x.ts:2`', `\`foo\u0000\``],
      ]),
    );
    const r = claims(t, [P]);
    expect(r.status).toBe(1);
    expect(lines(r.stdout).filter((l) => l.startsWith('R1 '))).toHaveLength(5);
    expect(both(r)).not.toMatch(HIDDEN_RE);
    expect(both(r)).not.toContain('\u0000');
  });

  it('a page path with hidden characters or outside the root is refused', () => {
    const t = mkTree();
    put(t.root, `docs/site/x${BIDI}.md`, 'x');
    put(t.base, 'page.md', 'x');
    for (const page of [`docs/site/x${BIDI}.md`, '../page.md', `${t.base}/page.md`]) {
      const r = claims(t, [page]);
      expect([1, 2], page).toContain(r.status);
      expect(both(r)).not.toMatch(HIDDEN_RE);
    }
  });

  it('a page that is a directory, missing, or a symlink out of the root is exit 2', () => {
    const t = mkTree();
    mkdirSync(`${t.root}/docs/site/dir.md`, { recursive: true });
    expect(claims(t, ['docs/site/dir.md']).status).toBe(2);
    expect(claims(t, ['docs/site/missing.md']).status).toBe(2);
    put(t.base, 'out.md', pageText([['c', '`a:1`', '`a`']]));
    symlinkSync(`${t.base}/out.md`, `${t.root}/docs/site/out.md`);
    expect(claims(t, ['docs/site/out.md']).status).toBe(2);
  });

  it('prototype keys as identifiers and paths are plain text', () => {
    const t = mkTree();
    put(t.root, 'src/p.ts', 'const __proto__ = 1;\nconst constructor = 2;\n');
    put(
      t.root,
      P,
      pageText([
        ['c', '`src/p.ts:1`', '`__proto__`'],
        ['c', '`src/p.ts:2`', '`constructor`'],
        ['c', '`__proto__:1`', '`x`'],
      ]),
    );
    const r = claims(t, ['--json', P]);
    expect(r.status).toBe(1);
    expect(jsonOf(r.stdout)).toMatchObject({ verified: 2, total: 3 });
  });

  it('a cell with a very long identifier does not hang or crash', () => {
    const r = verdict([['c', '`src/x.ts:2`', '`' + 'a'.repeat(200_000) + '`']]);
    expect([1, 2]).toContain(r.status);
  });

  it('pipes inside code spans or escaped pipes do not shift cells into a pass', () => {
    const r = verdict([['a \\| b', '`src/x.ts:2`', '`foo`']]);
    expect(r.signal).toBeNull();
    expect([0, 1]).toContain(r.status);
  });

  it('writes nothing', () => {
    const t = setup([['c', '`src/x.ts:2`', '`foo`']]);
    const before = snapshot(t.base);
    claims(t, [P]);
    expect(snapshot(t.base)).toEqual(before);
  });
});

describe('docs:claims fail closed (exit 2)', () => {
  it.each([[[]], [['--bogus', P]], [['--output=x', P]], [['--root']]])(
    'bad arguments %j',
    (args) => {
      const t = setup([['c', '`src/x.ts:2`', '`foo`']]);
      const before = snapshot(t.base);
      const r = claims(t, args);
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/^R1 cannot run: /m);
      expect(outsideUnchanged(t, before)).toBe(true);
    },
  );

  it('a cited file over 2 MB', () => {
    const t = setup([['c', '`big.txt:1`', '`a`']]);
    writeFileSync(`${t.root}/big.txt`, 'a\n'.repeat(1_100_000));
    expect(claims(t, [P]).status).toBe(2);
  });

  it('more than 5,000 rows on a page', () => {
    const row: ClaimRow = ['c', '`src/x.ts:2`', '`foo`'];
    const t = setup(Array.from({ length: 5001 }, () => row));
    expect(claims(t, [P]).status).toBe(2);
  });

  it('exactly 5,000 rows is accepted', () => {
    const row: ClaimRow = ['c', '`src/x.ts:2`', '`foo`'];
    const t = setup(Array.from({ length: 5000 }, () => row));
    expect(claims(t, [P]).status).toBe(0);
  }, 60_000);

  it('more than 500 pages', () => {
    const t = setup([['c', '`src/x.ts:2`', '`foo`']]);
    const pages: string[] = [];
    for (let i = 0; i < 501; i++) {
      const p = `docs/site/many/p${i}.md`;
      put(t.root, p, pageText([['c', '`src/x.ts:2`', '`foo`']]));
      pages.push(p);
    }
    expect(claims(t, pages).status).toBe(2);
    expect(claims(t, pages.slice(0, 500)).status).toBe(0);
  }, 60_000);
});
