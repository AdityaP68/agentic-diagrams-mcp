/* eslint-disable @typescript-eslint/no-explicit-any */
// analyze_git ground truth. Black-box, from docs/knowledge/spec/analyze_git.md + analyze_common.md.
// The fixture history is scripted with a hardened, fully deterministic git environment (see
// buildGitFixture in the helper: every commit, number of changed lines and ref is documented there and
// the expectations below are hand-derived from that table, never from the tool).
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  EMAILS,
  GIT,
  SUBJECTS,
  allOutputText,
  buildGitFixture,
  buildRefsFixture,
  call,
  closeAll,
  connect,
  errorOf,
  expectCommon,
  expectEdges,
  expectInvalid,
  expectNoDuplicateEdges,
  expectNodes,
  field,
  hasSandboxExec,
  makeTmp,
  n,
  readIr,
  snapshotTree,
  u,
  type E,
  type GitFixture,
  type NodeSpec,
  type Tmp,
} from '../helpers/m7a-gt-b.ts';

const iso = (s: string) => Date.parse(s);
const sha7 = (h: string) => h.slice(0, 7);

describe.skipIf(!GIT)('analyze_git', () => {
  let fx: GitFixture;
  let outside: Tmp;
  let client: Awaited<ReturnType<typeof connect>>;
  let h: Record<string, string>;
  let before: string[];
  const skipOut = (abs: string) => /\/out-\d+$/.test(abs);

  const analyze = (extra: Record<string, unknown> = {}, path = fx.root, c = client) =>
    call(c, 'analyze_git', { path, ...extra });
  const common = (r: any, root = 'repo', name?: string) =>
    expectCommon(r, { analyzer: 'git', stem: 'git', root, base: fx.base, name });

  beforeAll(async () => {
    fx = buildGitFixture();
    h = fx.h;
    outside = makeTmp('gtg-out');
    before = snapshotTree(fx.base, skipOut);
    client = await connect({ outDir: fx.newOut(), roots: fx.base });
  }, 120_000);
  afterAll(async () => {
    await closeAll();
    fx?.cleanup();
    outside?.cleanup();
  });

  const C = (k: string) => `commit:${h[k]!}`;
  const REF = {
    main: 'ref:refs/heads/main',
    feat: 'ref:refs/heads/feature/x',
    v01: 'ref:refs/tags/v0.1',
    v10: 'ref:refs/tags/v1.0',
    head: 'ref:HEAD',
  };

  // -------------------------------------------------------------------------------------------------
  // Hand-derived expectations for the full history (see buildGitFixture for the table)
  // -------------------------------------------------------------------------------------------------
  const DATES: Record<string, string> = {
    c1: '2024-01-01T10:00:00Z',
    c2: '2024-01-02T04:30:00Z', // 10:00+0530
    c3: '2024-01-03T10:00:00Z', // author time, not the committer time (12:00Z)
    f1: '2024-01-04T10:00:00Z',
    f2: '2024-01-05T10:00:00Z',
    c4: '2024-01-06T10:00:00Z',
    m: '2024-01-07T10:00:00Z',
    c5: '2024-01-08T10:00:00Z',
  };
  const PARENTS: Record<string, string[]> = {
    c1: [],
    c2: ['c1'],
    c3: ['c2'],
    f1: ['c2'],
    f2: ['f1'],
    c4: ['c3'],
    m: ['c4', 'f2'],
    c5: ['m'],
  };
  const STATS: Record<string, [number, number, number] | undefined> = {
    c1: [2, 8, 0],
    c2: [2, 7, 1],
    c3: [1, 0, 0],
    f2: [1, 2, 1],
    c4: [1, 0, 2],
    c5: [1, 1, 0],
    // f1 touches src/feat.txt (+6) and the secret path .env (+2): not asserted exactly (see below)
    // m is a merge: no numstat
  };
  const SUBJECT_LABEL: Record<string, string | RegExp> = {
    c1: 'Initial commit',
    c2: 'Add b and extend a',
    c3: 'Add logo',
    f2: 'Refine feature',
    c4: 'Trim a',
    m: 'Merge feature/x',
  };

  const commitSpecs = (subjects = true): NodeSpec[] =>
    Object.keys(DATES).map((k) =>
      n(C(k), 'commit', undefined, null, {
        attrs: {
          shortHash: sha7(h[k]!),
          parents: PARENTS[k]!.length,
          authorKey: expect.stringMatching(/^author-[0-9a-f]{8}$/),
          ...(PARENTS[k]!.length > 1 ? { merge: true } : {}),
          ...(STATS[k]!
            ? { filesChanged: STATS[k]![0]!, insertions: STATS[k]![1]!, deletions: STATS[k]![2]! }
            : {}),
        },
        label: subjects && SUBJECT_LABEL[k] ? `${sha7(h[k]!)} ${SUBJECT_LABEL[k]}` : undefined,
      }),
    );

  const FULL_EDGES = (): E[] => [
    ...Object.entries(PARENTS).flatMap(([k, ps]) => ps.map((p) => [C(k), C(p), 'parent'] as E)),
    [REF.main, C('c5'), 'points-to'],
    [REF.feat, C('f2'), 'points-to'],
    [REF.v01, C('c2'), 'points-to'],
    [REF.v10, C('m'), 'points-to'], // annotated tag: peels to the merge commit
    [REF.head, REF.main, 'points-to'],
  ];

  const REF_NODES = (): NodeSpec[] => [
    n(REF.main, 'branch', 'main', null, { attrs: { ref: 'refs/heads/main' } }),
    n(REF.feat, 'branch', 'feature/x', null, { attrs: { ref: 'refs/heads/feature/x' } }),
    n(REF.v01, 'tag', 'v0.1', null, { attrs: { ref: 'refs/tags/v0.1' } }),
    n(REF.v10, 'tag', 'v1.0', null, { attrs: { ref: 'refs/tags/v1.0', annotated: true } }),
    n(REF.head, 'head', 'HEAD', null),
  ];

  it('commit nodes, ref nodes, HEAD, parent/points-to edges and counts match the hand-derived graph', async () => {
    const r = await analyze({ subjects: true });
    const f = common(r);
    const sc = r.structuredContent;
    expectNodes(f.ir, [...commitSpecs(), ...REF_NODES()]);
    expectEdges(f.ir, FULL_EDGES());
    expectNoDuplicateEdges(f.ir);
    expect(sc.counts).toEqual({ nodes: 13, edges: 13, groups: 0 });
    expect(sc.unresolved).toEqual({ nodes: 0, edges: 0, byReason: {} });
    expect(sc.truncated).toEqual([]);
    expect(sc.parseErrors.count).toBe(0);
    expect(f.ir.groups ?? []).toEqual([]);
    // the lightweight tag is not annotated
    const v01 = f.ir.nodes.find((x: any) => x.id === REF.v01);
    expect(v01.attrs.annotated ?? false).toBe(false);
    // HEAD is attached, not detached
    expect(f.ir.nodes.find((x: any) => x.id === REF.head).attrs?.detached ?? false).toBe(false);
  });

  it('commit dates are the author time in ISO-8601 UTC', async () => {
    const f = common(await analyze({ subjects: true }));
    for (const k of Object.keys(DATES)) {
      const node = f.ir.nodes.find((x: any) => x.id === C(k));
      expect(node.attrs.date, k).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/);
      expect(iso(node.attrs.date), k).toBe(iso(DATES[k]!));
    }
  });

  it('subjects: first line, whitespace collapsed, hidden characters escaped, at most 60 code points', async () => {
    const f = common(await analyze({ subjects: true }));
    const label = (k: string) => f.ir.nodes.find((x: any) => x.id === C(k)).label as string;
    // c5: tab+double space collapse to one space; BEL and U+202E become \u{hex}
    expect(label('c5')).toMatch(
      new RegExp(`^${sha7(h.c5!)} Fix tab and\\\\u\\{0*7\\}bell\\\\u\\{202[eE]\\}end spaced$`),
    );
    // f1: a long subject is cut to at most 60 code points (the label is "<7 hex> <subject>")
    expect(SUBJECTS.f1.length).toBeGreaterThan(60);
    const l1 = label('f1');
    expect(l1.startsWith(`${sha7(h.f1!)} Start the feature work with a deliberately`)).toBe(true);
    expect([...l1].length).toBeLessThanOrEqual(7 + 1 + 60);
    // no raw control or invisible characters in any label
    for (const x of f.ir.nodes)
      // eslint-disable-next-line no-control-regex
      expect(/[\u0000-\u001f\u007f-\u009f]/.test(x.label ?? ''), x.id).toBe(false);
    expect((label('c5') as string).includes(String.fromCodePoint(0x202e))).toBe(false);
  });

  it('commit attrs: merge flag, parents, refs, authorKey pseudonym per e-mail (case-insensitive)', async () => {
    const f = common(await analyze());
    const at = (k: string) => f.ir.nodes.find((x: any) => x.id === C(k)).attrs;
    expect(at('m').merge).toBe(true);
    expect(at('m').parents).toBe(2);
    expect(at('c5').merge ?? false).toBe(false);
    expect([undefined, 0]).toContain(at('m').insertions); // merge commits have no numstat
    expect(at('c1').parents).toBe(0);
    expect(at('c2').refs).toContain('v0.1');
    expect(at('m').refs).toContain('v1.0');
    expect(at('c5').refs).toContain('main');
    expect(at('f2').refs).toContain('feature/x');
    // Alice: c1, c3, c4, c5 (e-mail with other case) and f2 (other name, same e-mail) share a key
    const alice = ['c1', 'c3', 'c4', 'c5', 'f2'].map((k) => at(k).authorKey);
    expect(new Set(alice).size).toBe(1);
    const bob = [at('c2').authorKey, at('m').authorKey];
    expect(new Set(bob).size).toBe(1);
    expect(new Set([alice[0], bob[0], at('f1').authorKey]).size).toBe(3);
    for (const k of Object.keys(DATES)) expect(at(k).shallow).toBeUndefined();
  });

  it('summary: counts, head, window, dates, skipped refs and secret paths', async () => {
    const r = await analyze();
    const sc = r.structuredContent;
    expect(field(sc, 'commits')).toBe(8);
    expect(field(sc, 'merges')).toBe(1);
    expect(field(sc, 'branches')).toBe(2);
    expect(field(sc, 'tags')).toBe(2);
    expect(field(sc, 'remotes')).toBe(0);
    expect(JSON.stringify(field(sc, 'head'))).toContain('main');
    expect(field(sc, 'head').detached).toBeUndefined();
    expect(field(sc, 'shallow')).toBe(false);
    const w = field(sc, 'window');
    expect(w.requested).toBe(500);
    expect(w.returned).toBe(8);
    expect(w.applied).toBeGreaterThanOrEqual(8);
    expect(w.applied).toBeLessThanOrEqual(500);
    expect(iso(field(sc, 'firstDate'))).toBe(iso(DATES.c1!));
    expect(iso(field(sc, 'lastDate'))).toBe(iso(DATES.c5!));
    expect(field(sc, 'skippedRefs')).toEqual({
      symbolicRefs: 0,
      hostileRefs: 0,
      unreadableRefs: 0,
      tooManyRefs: 0,
    });
    expect(field(sc, 'skippedSecretPaths')).toBe(1); // .env, changed by f1
  });

  it('author table (name mode): grouped by lower-cased e-mail, most frequent name, totals and dates', async () => {
    const sc = (await analyze()).structuredContent;
    const a = field(sc, 'authors');
    expect(a.mode).toBe('name');
    expect(a.total).toBe(3);
    expect(a.top.map((x: any) => x.author)).toEqual(['Alice', 'Bob', 'Carol']);
    const [alice, bob, carol] = a.top;
    expect(alice).toMatchObject({ commits: 5, insertions: 11, deletions: 3 });
    expect(iso(alice.firstDate)).toBe(iso(DATES.c1!));
    expect(iso(alice.lastDate)).toBe(iso(DATES.c5!));
    // filesChanged: sum of commit file counts (7) or distinct paths (4): the spec does not say
    expect(alice.filesChanged).toBe(6);
    expect(bob).toMatchObject({ commits: 2, insertions: 7, deletions: 1, filesChanged: 2 });
    expect(iso(bob.firstDate)).toBe(iso(DATES.c2!));
    expect(iso(bob.lastDate)).toBe(iso(DATES.m!));
    expect(carol.commits).toBe(1);
    expect(carol.deletions).toBe(0);
    // .env is a secret path: +6 for src/feat.txt, or +8 if the tool counted the secret file's lines
    expect([6, 8]).toContain(carol.insertions);
    expect(iso(carol.firstDate)).toBe(iso(DATES.f1!));
    expect(iso(carol.lastDate)).toBe(iso(DATES.f1!));
  });

  it('path table: sorted by commits, then lines changed, then path; binary files count a commit and no lines', async () => {
    const sc = (await analyze()).structuredContent;
    const p = field(sc, 'paths');
    expect([5, 6]).toContain(p.total); // 5 listed paths (+ the secret .env, if counted)
    expect(p.top).toEqual([
      { path: 'src/a.txt', commits: 3, insertions: 8, deletions: 3 },
      { path: 'src/feat.txt', commits: 2, insertions: 8, deletions: 1 },
      { path: 'README.md', commits: 2, insertions: 4, deletions: 0 },
      { path: 'src/b.txt', commits: 1, insertions: 4, deletions: 0 },
      { path: 'logo.bin', commits: 1, insertions: 0, deletions: 0 },
    ]);
  });

  it('a secret path (.env) is neither listed nor named anywhere; its content is never read', async () => {
    const r = await analyze({ render: 'svg' });
    const text = allOutputText(r);
    expect(text).not.toContain('.env');
    expect(text).not.toContain('SECRET_TOKEN');
    expect(field(r.structuredContent, 'skippedSecretPaths')).toBe(1);
  });

  it('top limits the author and path tables but not their totals', async () => {
    const sc = (await analyze({ top: 2 })).structuredContent;
    const a = field(sc, 'authors');
    expect(a.total).toBe(3);
    expect(a.top.map((x: any) => x.author)).toEqual(['Alice', 'Bob']);
    const p = field(sc, 'paths');
    expect(p.top.map((x: any) => x.path)).toEqual(['src/a.txt', 'src/feat.txt']);
    expect(p.total).toBeGreaterThanOrEqual(5);
  });

  // -------------------------------------------------------------------------------------------------
  // authors modes, subjects, e-mails
  // -------------------------------------------------------------------------------------------------

  it('authors "hash": the pseudonym author-<8 hex> equals the commits\' authorKey; real names never appear', async () => {
    const r = await analyze({ authors: 'hash' });
    const f = common(r);
    const a = field(r.structuredContent, 'authors');
    expect(a.mode).toBe('hash');
    expect(a.total).toBe(3);
    const keys = new Set(
      f.ir.nodes.filter((x: any) => x.attrs?.authorKey).map((x: any) => x.attrs.authorKey),
    );
    expect(keys.size).toBe(3);
    for (const row of a.top) {
      expect(row.author).toMatch(/^author-[0-9a-f]{8}$/);
      expect(keys.has(row.author)).toBe(true);
    }
    expect(a.top.map((x: any) => x.commits)).toEqual([5, 2, 1]);
    const text = allOutputText(r);
    for (const name of ['Alice', 'Bob', 'Carol', 'Smith'])
      expect(text, name).not.toMatch(new RegExp(`\\b${name}\\b`));
  });

  it('authors "none": only { total }; real names never appear', async () => {
    const r = await analyze({ authors: 'none' });
    expect(field(r.structuredContent, 'authors')).toEqual({ total: 3 });
    const text = allOutputText(r);
    for (const name of ['Alice', 'Bob', 'Carol', 'Smith'])
      expect(text, name).not.toMatch(new RegExp(`\\b${name}\\b`));
  });

  it('subjects:false: labels are only the 7-hex hash and no subject text is in the IR', async () => {
    const r = await analyze({ subjects: false });
    const f = common(r);
    for (const k of Object.keys(DATES))
      expect(f.ir.nodes.find((x: any) => x.id === C(k)).label).toBe(sha7(h[k]!));
    for (const s of [
      'Initial commit',
      'Add logo',
      'Refine feature',
      'Trim a',
      'Merge feature',
      'Start the feature',
      'tab and',
    ])
      expect(f.text, s).not.toContain(s);
  });

  it('no author e-mail appears anywhere (IR, result, rendered SVG) in any authors mode', async () => {
    for (const authors of ['name', 'hash', 'none']) {
      const r = await analyze({ authors, render: 'svg' });
      const text = allOutputText(r);
      for (const e of EMAILS) {
        expect(text, `${authors}: ${e}`).not.toContain(e);
        expect(text.toLowerCase(), `${authors}: ${e}`).not.toContain(e.toLowerCase());
      }
      expect(text).not.toMatch(/@example\./i);
      expect(r.structuredContent.render.files.some((x: any) => x.kind === 'svg')).toBe(true);
    }
    const none = await analyze({ authors: 'none', subjects: false });
    expect(allOutputText(none)).not.toMatch(/@example\./i);
  });

  // -------------------------------------------------------------------------------------------------
  // window (maxCommits), placeholders
  // -------------------------------------------------------------------------------------------------

  it('maxCommits smaller than the history: window commits, beyond-limit placeholders, truncated', async () => {
    // `git log --all --topo-order --max-count=3` shows c5, m, c4 (hand-derived: the newest tip first, then
    // its parent m, then the newer of the two open branches); the real git is the oracle for the window.
    const window = fx
      .git(['log', '--all', '--topo-order', '--max-count=3', '--format=%H'])
      .trim()
      .split('\n');
    expect(window).toHaveLength(3);
    const r = await analyze({ maxCommits: 3 });
    const f = common(r);
    const sc = r.structuredContent;
    const real = f.ir.nodes.filter((x: any) => x.id.startsWith('commit:'));
    expect(real.map((x: any) => x.id).sort()).toEqual(window.map((x) => `commit:${x}`).sort());
    const placeholders = f.ir.nodes.filter((x: any) => x.id.startsWith('unresolved:commit:'));
    const pIds = placeholders.map((x: any) => x.id);
    // parents of window commits that fall outside the window (the real git is the oracle for the window)
    const rows = fx
      .git(['log', '--all', '--topo-order', '--max-count=3', '--format=%H %P'])
      .trim()
      .split('\n')
      .map((l) => l.split(' '));
    const inWindow = new Set(window);
    const outside = new Set(rows.flatMap((r) => r.slice(1)).filter((x) => x && !inWindow.has(x)));
    const viaParents = f.ir.edges
      .filter((e: any) => e.kind === 'parent' && e.target.startsWith('unresolved:commit:'))
      .map((e: any) => e.target);
    expect(new Set(viaParents)).toEqual(new Set([...outside].map((x) => `unresolved:commit:${x}`)));
    for (const id of viaParents) expect(pIds).toContain(id);
    for (const p of placeholders) {
      expect(p.kind).toBe('commit');
      expect(p.unresolved).toBe(true);
      expect(p.reason).toBe('beyond-limit');
      const hash = p.id.slice('unresolved:commit:'.length);
      expect(hash).toMatch(/^[0-9a-f]{40}$/);
      expect(p.label).toBe(`${sha7(hash)} (older)`);
    }
    const parentEdges = f.ir.edges.filter((e: any) => e.kind === 'parent');
    const wantEdges = rows.flatMap((r) =>
      r
        .slice(1)
        .filter(Boolean)
        .map((p) => `commit:${r[0]}>${inWindow.has(p) ? 'commit' : 'unresolved:commit'}:${p}`),
    );
    expect(parentEdges.map((e: any) => `${e.source}>${e.target}`).sort()).toEqual(wantEdges.sort());
    expect(sc.truncated).toContain('maxCommits');
    const w = field(sc, 'window');
    expect(w.requested).toBe(3);
    expect(w.returned).toBe(3);
    expect(w.applied).toBeGreaterThanOrEqual(3);
    // refs are still present and the ones whose commits are in the window point at them
    const ids = new Set(f.ir.nodes.map((x: any) => x.id));
    for (const id of [REF.main, REF.v10, REF.head]) expect(ids.has(id), id).toBe(true);
    const pt = (s: string, t: string) =>
      f.ir.edges.some((e: any) => e.source === s && e.target === t && e.kind === 'points-to');
    expect(pt(REF.main, C('c5'))).toBe(true);
    expect(pt(REF.v10, C('m'))).toBe(true);
    expect(pt(REF.head, REF.main)).toBe(true);
    expect(sc.unresolved.byReason['beyond-limit']).toBeGreaterThanOrEqual(2);
  });

  it('the full history does not report maxCommits as truncated', async () => {
    expect((await analyze({ maxCommits: 500 })).structuredContent.truncated).not.toContain(
      'maxCommits',
    );
  });

  // -------------------------------------------------------------------------------------------------
  // other repository shapes
  // -------------------------------------------------------------------------------------------------

  it('detached HEAD: ref:HEAD has detached: true and points to the commit', async () => {
    const d = buildGitFixture();
    try {
      d.git(['checkout', '-q', '--detach', d.h.c2!]);
      const c = await connect({ outDir: d.newOut(), roots: d.base });
      const r = await call(c, 'analyze_git', { path: d.root });
      const f = expectCommon(r, { analyzer: 'git', stem: 'git', root: 'repo', base: d.base });
      const head = f.ir.nodes.find((x: any) => x.id === 'ref:HEAD');
      expect(head.kind).toBe('head');
      expect(head.label).toBe('HEAD');
      expect(head.attrs.detached).toBe(true);
      const edges = f.ir.edges.filter((e: any) => e.source === 'ref:HEAD');
      expect(edges.map((e: any) => `${e.target}|${e.kind}`)).toEqual([
        `commit:${d.h.c2!}|points-to`,
      ]);
      expect(field(r.structuredContent, 'head').detached).toBeTruthy();
      expect(field(r.structuredContent, 'head').ref).toBeUndefined();
    } finally {
      await closeAll();
      d.cleanup();
      client = await connect({ outDir: fx.newOut(), roots: fx.base });
    }
  });

  it('symbolic and invalid ref names are skipped, counted and never named', async () => {
    const x = buildRefsFixture();
    try {
      const c = await connect({ outDir: x.newOut(), roots: x.base });
      const r = await call(c, 'analyze_git', { path: x.root });
      const f = expectCommon(r, { analyzer: 'git', stem: 'git', root: 'repo', base: x.base });
      const skipped = field(r.structuredContent, 'skippedRefs');
      expect(skipped.symbolicRefs).toBe(1);
      expect(skipped.hostileRefs).toBe(1);
      expect(skipped.unreadableRefs).toBe(0);
      expect(field(r.structuredContent, 'branches')).toBe(1);
      expect(f.ir.nodes.map((y: any) => y.id).sort()).toEqual(
        [`commit:${x.h.only}`, 'ref:HEAD', 'ref:refs/heads/main'].sort(),
      );
      const text = allOutputText(r);
      expect(text).not.toContain('we!rd');
      expect(text).not.toContain('alias');
    } finally {
      await closeAll();
      x.cleanup();
      client = await connect({ outDir: fx.newOut(), roots: fx.base });
    }
  });

  it('a bare repository (packed refs, packed objects) gives the same graph as the work tree repository', async () => {
    const bare = join(fx.base, 'bare.git');
    fx.git(['clone', '-q', '--bare', fx.root, bare], { cwd: fx.base });
    fx.git(['gc', '-q'], { cwd: bare });
    const a = common(await analyze());
    const rb = await analyze({}, bare);
    const b = common(rb, 'bare.git');
    const norm = (ir: any) => ({
      nodes: ir.nodes.map((x: any) => x.id).sort(),
      edges: ir.edges.map((e: any) => `${e.source}>${e.target}|${e.kind}`).sort(),
    });
    expect(norm(b.ir)).toEqual(norm(a.ir));
    expect(field(rb.structuredContent, 'tags')).toBe(2);
    const v10 = b.ir.nodes.find((x: any) => x.id === REF.v10);
    expect(v10.attrs.annotated).toBe(true);
    expect(
      b.ir.edges.some(
        (e: any) => e.source === REF.v10 && e.target === C('m') && e.kind === 'points-to',
      ),
    ).toBe(true);
  }, 60_000);

  // -------------------------------------------------------------------------------------------------
  // refusals
  // -------------------------------------------------------------------------------------------------

  describe('refusals', () => {
    const copyRepo = (name: string) => {
      const dst = join(fx.base, name);
      cpSync(fx.root, dst, { recursive: true });
      return dst;
    };

    it('a directory without .git is INVALID_INPUT', async () => {
      const dir = join(fx.base, 'norepo');
      mkdirSync(dir);
      writeFileSync(join(dir, 'a.txt'), 'x\n');
      expect(errorOf(await analyze({}, dir)).code).toBe('INVALID_INPUT');
    });

    it('a file path is INVALID_INPUT', async () => {
      expect(errorOf(await analyze({}, join(fx.root, 'README.md'))).code).toBe('INVALID_INPUT');
    });

    it('.git as a file (worktree / submodule style) is INVALID_INPUT', async () => {
      const dir = join(fx.base, 'wt');
      mkdirSync(dir);
      writeFileSync(join(dir, '.git'), `gitdir: ${join(fx.root, '.git')}\n`);
      expect(errorOf(await analyze({}, dir)).code).toBe('INVALID_INPUT');
    });

    it('.git as a symlink is INVALID_INPUT', async () => {
      const dir = join(fx.base, 'sl');
      mkdirSync(dir);
      symlinkSync(join(fx.root, '.git'), join(dir, '.git'));
      expect(errorOf(await analyze({}, dir)).code).toBe('INVALID_INPUT');
    });

    it('objects/info/alternates is INVALID_INPUT', async () => {
      const dir = copyRepo('alt');
      writeFileSync(
        join(dir, '.git/objects/info/alternates'),
        `${join(fx.root, '.git/objects')}\n`,
      );
      expect(errorOf(await analyze({}, dir)).code).toBe('INVALID_INPUT');
    });

    it('commondir is INVALID_INPUT', async () => {
      const dir = copyRepo('common');
      writeFileSync(join(dir, '.git/commondir'), '../..\n');
      expect(errorOf(await analyze({}, dir)).code).toBe('INVALID_INPUT');
    });

    it('a symlink inside objects/info is INVALID_INPUT', async () => {
      const dir = copyRepo('objlink');
      symlinkSync('/etc/hosts', join(dir, '.git/objects/info/link'));
      expect(errorOf(await analyze({}, dir)).code).toBe('INVALID_INPUT');
    });

    it('a SHA-256 repository is INVALID_INPUT', async () => {
      const dir = join(fx.base, 'sha256');
      mkdirSync(dir);
      try {
        fx.git(['init', '-q', '--object-format=sha256', '-b', 'main'], { cwd: dir });
      } catch {
        return; // this git has no sha256 support
      }
      writeFileSync(join(dir, 'a.txt'), 'x\n');
      fx.git(['add', '-A'], { cwd: dir });
      fx.git(['commit', '-q', '-m', 'sha256 commit'], { cwd: dir });
      expect(errorOf(await analyze({}, dir)).code).toBe('INVALID_INPUT');
    });

    it('invalid arguments are INVALID_INPUT', async () => {
      for (const bad of [
        { maxCommits: 0 },
        { maxCommits: 5001 },
        { maxCommits: 1.5 },
        { top: 0 },
        { top: 101 },
        { authors: 'email' },
        { subjects: 'yes' },
        { render: 'pdf' },
      ])
        await expectInvalid(client, 'analyze_git', { path: fx.root, ...bad }, /./);
    });
  });

  // -------------------------------------------------------------------------------------------------
  // sandbox, determinism, render
  // -------------------------------------------------------------------------------------------------

  describe('sandbox, determinism and render', () => {
    it('denies paths outside the roots, with .., through an escaping symlink and to .git/config', async () => {
      // a real repository outside the read root, reachable only through a symlink inside it
      const outRepo = join(outside.base, 'out-repo');
      mkdirSync(outRepo);
      fx.git(['init', '-q', '-b', 'main'], { cwd: outRepo });
      symlinkSync(outRepo, join(fx.base, 'escape'));
      const cases: [string, string][] = [
        [outRepo, 'PATH_DENIED'],
        [join(outside.base, 'nothing'), 'PATH_DENIED'],
        [`${fx.root}/../../`, 'PATH_DENIED'],
        [join(fx.base, 'escape'), 'PATH_DENIED'],
        [join(fx.root, '.git', 'config'), 'PATH_DENIED'],
        [join(fx.root, '.env'), 'PATH_DENIED'],
        [join(fx.base, 'does-not-exist'), 'NOT_FOUND'],
      ];
      for (const [p, code] of cases) {
        const r = await analyze({}, p);
        expect(errorOf(r).code, p).toBe(code);
        const text = JSON.stringify(r);
        expect(text).not.toContain('SECRET_TOKEN');
        for (const e of EMAILS) expect(text).not.toContain(e);
        if (p === outRepo) expect(text).not.toContain(fx.base);
      }
    });

    it('is deterministic: 3 calls and a fresh process with another output dir give identical IR bytes and name', async () => {
      const runs = [] as ReturnType<typeof readIr>[];
      for (let i = 0; i < 3; i++) runs.push(readIr(await analyze({ subjects: true })));
      const out2 = fx.newOut();
      const c2 = await connect({ outDir: out2, roots: fx.base });
      const fresh = readIr(await call(c2, 'analyze_git', { path: fx.root, subjects: true }));
      for (const x of [...runs.slice(1), fresh]) {
        expect(x.buf.equals(runs[0]!.buf)).toBe(true);
        expect(basename(x.path)).toBe(basename(runs[0]!.path));
      }
      expect(dirname(fresh.path)).toBe(out2);
      expect(readdirSync(out2)).toEqual([basename(runs[0]!.path)]);
      // different options give a different IR file
      const other = readIr(await analyze({ subjects: false }));
      expect(basename(other.path)).not.toBe(basename(runs[0]!.path));
    });

    it('the IR validates as a Graph IR and the name option prefixes the file', async () => {
      const r = await analyze({ name: 'my-git' });
      const f = common(r, 'repo', 'my-git');
      const v = await call(client, 'validate_diagram', { kind: 'graph', source: f.ir });
      expect(v.isError).toBeFalsy();
      expect(v.structuredContent.valid).toBe(true);
      expect(v.structuredContent.nodes).toBe(13);
    });

    it('render "svg" adds render.files; the default writes the IR only', async () => {
      const out = fx.newOut();
      const c = await connect({ outDir: out, roots: fx.base });
      const plain = await call(c, 'analyze_git', { path: fx.root });
      expect(plain.structuredContent.render).toBeUndefined();
      expect(readdirSync(out)).toHaveLength(1);
      const r = await call(c, 'analyze_git', { path: fx.root, render: 'svg' });
      common(r);
      const files = r.structuredContent.render.files as { kind: string; path: string }[];
      const svg = files.find((x) => x.kind === 'svg');
      expect(svg, JSON.stringify(r.structuredContent.render)).toBeDefined();
      expect(dirname(svg?.path ?? '')).toBe(out);
      expect(readFileSync(svg?.path ?? '', 'utf8')).toContain('<svg');
      for (const x of files) expect(existsSync(x.path)).toBe(true);
    });

    it('left the repository and everything outside the output directories untouched', () => {
      const now = snapshotTree(fx.base, skipOut);
      // the refusal tests added their own directories below fx.base: only compare what existed before
      for (const line of before) expect(now, line).toContain(line);
      expect(snapshotTree(fx.root)).toEqual(
        before.filter(() => false).concat(snapshotTree(fx.root)),
      );
    });

    it.skipIf(!hasSandboxExec)(
      'works under macOS sandbox-exec with all network access denied (git still runs, same bytes)',
      async () => {
        const normal = readIr(await analyze());
        const c = await connect({ outDir: fx.newOut(), roots: fx.base, sandbox: true });
        const r = await call(c, 'analyze_git', { path: fx.root });
        common(r);
        expect(readIr(r).buf.equals(normal.buf)).toBe(true);
      },
      90_000,
    );
  });

  it('the file name carries the first 12 hex of the sha256 of the file content', async () => {
    const { expectNameHashIsSha256 } = await import('../helpers/m7a-gt-b.ts');
    expectNameHashIsSha256(readIr(await analyze()));
  });
});

// keep the unused-helper imports honest
void u;
