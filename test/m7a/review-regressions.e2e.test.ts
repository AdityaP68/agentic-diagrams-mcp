/* eslint-disable @typescript-eslint/no-explicit-any */
// Regression tests for the independent Opus review of M7a (commit 4f960ac): object-store escape, a positive
// control that actually exercises the tool's argv, partial and shallow clones, pseudonym salting, OpenAPI refs.
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { logArgv } from '../../src/gitlog/analyze.ts';
import {
  GIT,
  buildGitFixture,
  call,
  closeAll,
  connect,
  field,
  gitEnv,
  makeTmp,
  readIr,
  runGit,
} from '../helpers/m7a-gt-b.ts';

const gitSuite = GIT ? describe : describe.skip;
const errCode = (r: any) => r.structuredContent?.error?.code;
const text = (r: any) => JSON.stringify(r);

gitSuite('analyze_git: object store and clone shapes', () => {
  afterEach(closeAll);

  const refused = async (tamper: (root: string, outsideFile: string) => void) => {
    const fx = buildGitFixture();
    try {
      const outsideFile = join(fx.base, 'OUTSIDE_SECRET_OBJECTS');
      writeFileSync(outsideFile, 'x');
      tamper(fx.root, fx.base);
      const c = await connect({ outDir: fx.newOut(), roots: fx.root });
      const r = await call(c, 'analyze_git', { path: fx.root });
      expect(r.isError, text(r)).toBe(true);
      expect(errCode(r)).toBe('INVALID_INPUT');
      expect(text(r)).not.toContain('OUTSIDE_SECRET');
    } finally {
      fx.cleanup();
    }
  };

  it('refuses a case-variant alternates file (Alternates)', async () => {
    await refused((root, base) =>
      writeFileSync(join(root, '.git', 'objects', 'info', 'Alternates'), `${base}\n`),
    );
  });

  it('refuses a case-variant objects/INFO directory containing alternates', async () => {
    await refused((root, base) => {
      const info = join(root, '.git', 'objects', 'info');
      rmSync(info, { recursive: true, force: true });
      mkdirSync(join(root, '.git', 'objects', 'INFO'));
      writeFileSync(join(root, '.git', 'objects', 'INFO', 'alternates'), `${base}\n`);
    });
  });

  it('refuses a relative alternates path and http-alternates', async () => {
    await refused((root) =>
      writeFileSync(join(root, '.git', 'objects', 'info', 'alternates'), '../../../elsewhere\n'),
    );
    await refused((root) =>
      writeFileSync(join(root, '.git', 'objects', 'info', 'http-alternates'), 'http://x/\n'),
    );
  });

  it('refuses a symlink among the loose objects', async () => {
    await refused((root, base) => {
      const objects = join(root, '.git', 'objects');
      const dir = readdirSync(objects).find((d) => /^[0-9a-f]{2}$/.test(d))!;
      const file = readdirSync(join(objects, dir))[0]!;
      rmSync(join(objects, dir, file));
      symlinkSync(join(base, 'OUTSIDE_SECRET_OBJECTS'), join(objects, dir, file));
    });
  });

  it('refuses unexpected entries in objects/, pack/ and info/', async () => {
    await refused((root) => writeFileSync(join(root, '.git', 'objects', 'weird'), 'x'));
    await refused((root) => writeFileSync(join(root, '.git', 'objects', 'pack', 'evil.pack'), 'x'));
    await refused((root) => writeFileSync(join(root, '.git', 'objects', 'info', 'grafts'), 'x'));
  });

  it('still analyzes a normal repository, including one with a pack and a commit-graph', async () => {
    const fx = buildGitFixture();
    try {
      fx.git(['gc', '-q']);
      fx.git(['commit-graph', 'write', '--reachable']);
      const c = await connect({ outDir: fx.newOut(), roots: fx.base });
      const r = await call(c, 'analyze_git', { path: fx.root });
      expect(r.isError, text(r)).toBeFalsy();
      expect(field(r.structuredContent, 'commits')).toBeGreaterThan(5);
    } finally {
      fx.cleanup();
    }
  }, 120_000);

  it('reads a partial clone (promisor packs) without churn numbers and says so', async () => {
    const fx = buildGitFixture();
    try {
      writeFileSync(
        join(fx.root, '.git', 'objects', 'pack', `pack-${'a'.repeat(40)}.promisor`),
        '',
      );
      const c = await connect({ outDir: fx.newOut(), roots: fx.base });
      const r = await call(c, 'analyze_git', { path: fx.root });
      expect(r.isError, text(r)).toBeFalsy();
      expect(field(r.structuredContent, 'commits')).toBeGreaterThan(5);
      expect(text(r.structuredContent)).toContain('noChurn');
    } finally {
      fx.cleanup();
    }
  }, 120_000);

  it('accepts a large .git/shallow file (more than 4 KiB) instead of failing', async () => {
    const fx = buildGitFixture();
    try {
      // a shallow boundary at the root commit repeated: a large file that git accepts
      writeFileSync(join(fx.root, '.git', 'shallow'), `${fx.h.c1}\n`.repeat(150));
      const c = await connect({ outDir: fx.newOut(), roots: fx.base });
      const r = await call(c, 'analyze_git', { path: fx.root });
      expect(errCode(r), text(r)).not.toBe('INVALID_INPUT');
    } finally {
      fx.cleanup();
    }
  }, 120_000);

  it('author pseudonyms are salted by repository state and omitted with authors:"none"', async () => {
    const a = buildGitFixture();
    const b = buildGitFixture();
    try {
      b.git(['commit', '--allow-empty', '-q', '-m', 'extra'], { env: gitEnv(b.home) });
      const ca = await connect({ outDir: a.newOut(), roots: a.base });
      const cb = await connect({ outDir: b.newOut(), roots: b.base });
      const keys = (ir: any) =>
        ir.nodes
          .filter((n: any) => n.kind === 'commit')
          .map((n: any) => n.attrs?.authorKey)
          .sort();
      const ra = await call(ca, 'analyze_git', { path: a.root, authors: 'hash' });
      const rb = await call(cb, 'analyze_git', { path: b.root, authors: 'hash' });
      const ka = keys(readIr(ra).ir);
      const kb = keys(readIr(rb).ir);
      expect(ka.every((k: string) => /^author-[0-9a-f]{8}$/.test(k))).toBe(true);
      // the same author in a repository with different refs gets a different pseudonym
      expect(new Set(ka).size).toBeGreaterThan(1);
      expect(ka.filter((k: string) => kb.includes(k))).toEqual([]);
      const none = await call(ca, 'analyze_git', { path: a.root, authors: 'none' });
      expect(readIr(none).ir.nodes.every((n: any) => n.attrs?.authorKey === undefined)).toBe(true);
    } finally {
      a.cleanup();
      b.cleanup();
    }
  }, 180_000);

  it('positive control that exercises the TOOL ARGV: a signed-commit log fires a planted gpg program on the real repo, never through the tool', async () => {
    const fx = buildGitFixture();
    try {
      const canary = join(fx.base, 'canary');
      mkdirSync(canary);
      const gpg = join(fx.base, 'evil-gpg.sh');
      writeFileSync(gpg, `#!/bin/sh\necho hit >> "${join(canary, 'gpg')}"\nexit 0\n`);
      chmodSync(gpg, 0o755);
      writeFileSync(
        join(fx.root, '.git', 'config'),
        `[gpg]\n\tprogram = ${gpg}\n[log]\n\tshowSignature = true\n`,
      );
      // forge a commit with a gpgsig header so that signature display invokes the configured program
      const env = gitEnv(fx.home);
      const raw = runGit(fx.root, ['cat-file', 'commit', 'HEAD'], env);
      const [head, ...rest] = raw.split('\n\n');
      const forged = `${head}\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n AAAA\n -----END PGP SIGNATURE-----\n\n${rest.join('\n\n')}`;
      const sha = execForged(fx.root, forged, env);
      runGit(fx.root, ['update-ref', 'refs/heads/main', sha], env);

      // control: the tool's own argv (plus the config's showSignature) run naively against the real repository
      runGit(
        fx.root,
        [...logArgv(5, true).slice(0, 1), '--show-signature', ...logArgv(5, true).slice(1)],
        env,
      );
      expect(readdirSync(canary), 'the hostile signature setup must fire naively').toContain('gpg');
      rmSync(join(canary, 'gpg'));

      const c = await connect({ outDir: fx.newOut(), roots: fx.base });
      const r = await call(c, 'analyze_git', { path: fx.root });
      expect(r.isError, text(r)).toBeFalsy();
      expect(existsSync(join(canary, 'gpg'))).toBe(false);
    } finally {
      fx.cleanup();
    }
  }, 120_000);

  it('leaves no diagram-mcp-git-* scratch directory in the temp dir', async () => {
    const fx = buildGitFixture();
    try {
      const tmp = process.env.TMPDIR ?? '/tmp';
      const before = new Set(readdirSync(tmp).filter((n) => n.startsWith('diagram-mcp-git-')));
      const c = await connect({ outDir: fx.newOut(), roots: fx.base });
      for (let i = 0; i < 3; i++) await call(c, 'analyze_git', { path: fx.root });
      await call(c, 'analyze_git', { path: join(fx.base, 'nope') });
      // other test files run analyze_git in parallel and own scratch directories while they run: wait for those
      // to finish (a real leak never disappears)
      const leftovers = () =>
        readdirSync(tmp).filter((n) => n.startsWith('diagram-mcp-git-') && !before.has(n));
      let after = leftovers();
      for (let i = 0; i < 40 && after.length > 0; i++) {
        await new Promise((r) => setTimeout(r, 500));
        after = leftovers();
      }
      expect(after).toEqual([]);
    } finally {
      fx.cleanup();
    }
  }, 120_000);
});

// helper: write a forged commit object (hash-object needs the content on stdin)
function execForged(cwd: string, content: string, env: Record<string, string>): string {
  return execFileSync(GIT!, ['hash-object', '-t', 'commit', '-w', '--stdin'], {
    cwd,
    env,
    input: content,
    encoding: 'utf8',
  }).trim();
}

describe('analyze_openapi: $ref amplification and cycles', () => {
  afterEach(closeAll);

  const spec = (extra: string) =>
    `openapi: 3.0.3\ninfo: { title: t, version: '1' }\npaths:\n  /a:\n    get:\n      parameters:\n        - $ref: '#/components/parameters/A'\n      responses: { '200': { description: ok } }\ncomponents:\n${extra}`;

  it('reports a $ref cycle as an unresolved placeholder instead of dropping it', async () => {
    const t = makeTmp('oa-cycle');
    try {
      const root = t.put('api', {
        'openapi.yaml': spec(
          "  parameters:\n    A: { $ref: '#/components/parameters/B' }\n    B: { $ref: '#/components/parameters/A' }\n",
        ),
      });
      const c = await connect({ outDir: t.newOut(), roots: t.inDir });
      const r = await call(c, 'analyze_openapi', { path: root });
      expect(r.isError, text(r)).toBeFalsy();
      expect(text(readIr(r).ir)).toContain('ref-cycle');
    } finally {
      t.cleanup();
    }
  }, 120_000);

  it('stays fast when one array element is referenced under hundreds of leading-zero spellings', async () => {
    const t = makeTmp('oa-amp');
    try {
      const big = Array.from({ length: 4000 }, (_, i) => `    k${i}: { type: string }`).join('\n');
      // RFC 6901 allows only "0": "00", "000", ... used to be distinct cache keys for the same node
      const refs = Array.from(
        { length: 400 },
        (_, i) => `        - $ref: '#/components/parameters/P/x/${'0'.repeat(i + 1)}'`,
      ).join('\n');
      const root = t.put('api', {
        'openapi.yaml': `openapi: 3.0.3\ninfo: { title: t, version: '1' }\npaths:\n  /a:\n    get:\n      parameters:\n${refs}\n      responses: { '200': { description: ok } }\ncomponents:\n  parameters:\n    P:\n      x:\n        - { name: n, in: query, schema: { type: string } }\n  schemas:\n    S:\n      properties:\n${big}\n`,
      });
      const c = await connect({ outDir: t.newOut(), roots: t.inDir });
      const t0 = Date.now();
      const r = await call(c, 'analyze_openapi', { path: root });
      expect(Date.now() - t0).toBeLessThan(20_000);
      expect(r.isError, text(r)).toBeFalsy();
      expect(readIr(r).ir.nodes.length).toBeGreaterThan(1000);
    } finally {
      t.cleanup();
    }
  }, 120_000);
});
