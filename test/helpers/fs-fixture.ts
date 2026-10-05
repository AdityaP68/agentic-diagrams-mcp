// Programmatic fixtures for analyze_filesystem tests. Every expected number is computed here from
// what is written to disk (never from the tool), following docs/knowledge/spec.md.
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  chmodSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** LOC per spec: count of "\n" plus one when the file is non-empty and lacks a trailing newline. Binary (NUL in first 8 KiB) is 0. */
export function computeLoc(data: Buffer): number {
  if (data.length === 0) return 0;
  if (data.subarray(0, 8192).includes(0)) return 0;
  let n = 0;
  for (const b of data) if (b === 0x0a) n++;
  if (data[data.length - 1] !== 0x0a) n++;
  return n;
}

export function isBinary(data: Buffer): boolean {
  return data.subarray(0, 8192).includes(0);
}

export interface SkippedExpectation {
  ignored: number;
  secret: number;
  symlink: number;
  special: number;
  binary: number;
  tooLarge: number;
  unreadable: number;
  hostileName: number;
}

export interface Expectation {
  files: number;
  dirs: number;
  bytes: number;
  /** LOC as it must be when LOC is requested. */
  loc: number;
  /** skipped counters; `binary` is the value when LOC is requested (it is 0 otherwise). */
  skipped: SkippedExpectation;
}

export interface ModelFile {
  /** Path relative to the fixture root, '/'-separated. */
  rel: string;
  data: Buffer;
  /** True when a .gitignore rule removes it (itself, or an ancestor directory is ignored). */
  ignored: boolean;
}

export interface FsFixture {
  /** realpath'd temp base; contains repo/, outside/ and (not created) out/. */
  base: string;
  /** The analyzed repo root (realpath'd). */
  root: string;
  /** A directory outside any read root, containing OUTSIDE_MARKER. */
  outside: string;
  /** A fresh, not-yet-created output directory path. */
  newOutDir(): string;
  model: {
    files: ModelFile[];
    emptyDirs: string[];
    /** Entries (files and directories) removed by .gitignore, one per ignored top entry. */
    ignoredTops: string[];
    /** Secret top entries (files, or directories counted once). */
    secretTops: string[];
    symlinks: string[];
    special: string[];
    hostileSkipped: string[];
  };
  /** Expected results with .gitignore honored (the default). */
  expected: Expectation;
  /** Expected results with respectGitignore:false. */
  expectedNoIgnore: Expectation;
  /** Expected results when analyzing only `<root>/<prefix>` (prefix without trailing slash). */
  expectedFor(prefix: string, opts?: { respectGitignore?: boolean }): Expectation;
  names: {
    /** Basenames of every listed (non-ignored) regular file, hostile included. */
    listed: string[];
    /** Listed ASCII names with size > 0 (safe to look for in any render, whatever the metric). */
    shownAscii: string[];
    /** Unique names that exist only in ignored places. */
    ignoredOnly: string[];
    /** Names/strings that must never appear anywhere in output. */
    secretNames: string[];
    /** Content of secret files that must never appear. */
    secretContent: string;
    /** Hostile but listable file name (quote, space, markup, unicode, $(x)). */
    hostile: string;
    /** File name present only outside the root (behind the escaping symlink). */
    outsideMarker: string;
  };
  largestBySize: { rel: string; size: number };
  largestByLoc: { rel: string; loc: number };
  /** Number of listed files in `src/deep` (the directory used for the collapse test), recursive. */
  deepFiles: { files: number; bytes: number; loc: number };
  hasFifo: boolean;
  cleanup(): void;
}

const SECRET_CONTENT = 'TOPSECRET-VALUE-9f3a71c2';
const HOSTILE = `q"uo'te <b>&amp; $(x) ünï.txt`;
const OUTSIDE_MARKER = 'OUTSIDE_MARKER_FILE.txt';

function repeatLines(n: number, line: string): string {
  return `${line}\n`.repeat(n);
}

function ancestors(rel: string): string[] {
  const parts = rel.split('/');
  const out: string[] = [];
  for (let i = 1; i < parts.length; i++) out.push(parts.slice(0, i).join('/'));
  return out;
}

export function buildFsFixture(): FsFixture {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'fsx-')));
  const root = join(base, 'repo');
  const outside = join(base, 'outside');
  mkdirSync(root);
  mkdirSync(outside);
  writeFileSync(join(outside, OUTSIDE_MARKER), 'outside\n');

  const files: ModelFile[] = [];
  const put = (rel: string, data: string | Buffer, ignored = false) => {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const abs = join(root, ...rel.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, buf);
    files.push({ rel, data: buf, ignored });
  };
  const secretTops: string[] = [];
  const putSecret = (rel: string, top = rel) => {
    const abs = join(root, ...rel.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, `${SECRET_CONTENT}\n`);
    if (!secretTops.includes(top)) secretTops.push(top);
  };

  // --- ignore rules -------------------------------------------------------------------------
  put('.gitignore', 'dist/\n*.log\n!keep.log\n!ignored-reincluded.js\n/build\n**/tmp\n');
  put('src/.gitignore', '*.gen.ts\n!important.gen.ts\nlocal/\n');
  put('logs/.gitignore', '!audit.log\n');
  put('docs/.gitignore', '/draft.md\n');

  // --- listed files -------------------------------------------------------------------------
  put('README.md', '# Title\n\nHello\n');
  put('keep.log', 'kept by negation\n');
  put('src/index.ts', 'export const a = 1;\nexport const b = 2;\n');
  put('src/util.py', 'def f():\n    return 1\n');
  put('src/important.gen.ts', '// kept by negation\n');
  put('src/build/kept-in-src-build.ts', 'export {};\n'); // /build is anchored: only the root build/ is ignored
  put('src/deep/nested/leaf.ts', 'const leaf = true;'); // no trailing newline
  put('logs/audit.log', 'audit 1\naudit 2\n'); // nested .gitignore overrides the root *.log
  put('docs/guide.md', 'guide\n');
  put('docs/sub/draft.md', 'not ignored: /draft.md is anchored to docs/\n');
  put('docs/dist', 'a file called dist: "dist/" only matches directories\n');
  put('data/config.json', '{"a": 1}\n');
  put(
    'data/blob.bin',
    Buffer.concat([Buffer.from([0x89, 0x50, 0x00, 0x01, 0xff, 0x00]), Buffer.alloc(58, 7)]),
  );
  put('data/crlf.txt', 'a\r\nb\r\nc\r\n');
  put('data/empty.txt', '');
  put('data/nonl.txt', 'one\ntwo\nthree');
  put('data/unknown.xyz', '???\n');
  put('data/CASE.PY', 'print(1)\n');
  put('data/long.py', repeatLines(500, 'x')); // 1000 bytes, 500 lines: top by loc
  put('data/big.ts', repeatLines(3, 'a'.repeat(999))); // 3000 bytes, 3 lines: top by size
  put('loopdir/real.txt', 'real\n');
  put(`data/${HOSTILE}`, 'hostile content\n');

  const emptyDirs = ['emptydir'];
  mkdirSync(join(root, 'emptydir'));

  // --- ignored (removed by .gitignore) ---------------------------------------------------------
  const ignoredTops: string[] = [];
  const ign = (top: string, rels: [string, string][]) => {
    ignoredTops.push(top);
    for (const [rel, data] of rels) put(rel, data, true);
  };
  ign('app.log', [['app.log', 'ignored\n']]);
  ign('build', [['build/ignored-root-build.js', 'ignored\n']]);
  ign('dist', [
    ['dist/ignored-bundle.js', 'ignored\n'],
    ['dist/assets/ignored-asset.js', 'ignored\n'],
    ['dist/ignored-reincluded.js', 'cannot be re-included: parent dir is excluded\n'],
  ]);
  ign('tmp', [['tmp/ignored-tmp-root.txt', 'ignored\n']]);
  ign('src/a.gen.ts', [['src/a.gen.ts', 'ignored\n']]);
  ign('src/local', [['src/local/ignored-local-notes.txt', 'ignored\n']]);
  ign('src/tmp', [['src/tmp/ignored-src-tmp.txt', 'ignored\n']]);
  ign('src/deep/tmp', [['src/deep/tmp/ignored-deep-tmp.txt', 'ignored\n']]);
  ign('src/debug.log', [['src/debug.log', 'ignored\n']]);
  ign('logs/other.log', [['logs/other.log', 'ignored\n']]);
  ign('docs/draft.md', [['docs/draft.md', 'ignored\n']]);

  // --- secrets (never reported) ----------------------------------------------------------------
  putSecret('.env');
  putSecret('.env.local');
  putSecret('server.pem');
  putSecret('id_rsa');
  putSecret('.ssh/known_hosts', '.ssh');
  putSecret('.aws/zz-aws-inner-marker', '.aws');
  putSecret('src/.env.production');
  putSecret('data/prod.env');
  const secretNames = [
    '.env',
    '.env.local',
    'server.pem',
    'id_rsa',
    '.ssh',
    'known_hosts',
    '.aws',
    'zz-aws-inner-marker',
    '.env.production',
    'prod.env',
  ];

  // --- .git (always skipped, never counted) -----------------------------------------------------
  mkdirSync(join(root, '.git/objects/ab'), { recursive: true });
  writeFileSync(join(root, '.git/HEAD'), 'ref: refs/heads/main\n');
  writeFileSync(join(root, '.git/config'), '[core]\n');
  writeFileSync(join(root, '.git/objects/ab/cdef0123'), 'obj');

  // --- symlinks (never followed) ------------------------------------------------------------
  const symlinks: string[] = [];
  const link = (target: string, rel: string) => {
    symlinkSync(target, join(root, ...rel.split('/')));
    symlinks.push(rel);
  };
  link('src/index.ts', 'link-file.ts');
  link('src', 'link-dir');
  link('..', 'loopdir/back');
  link('lb', 'la');
  link('la', 'lb');
  link(outside, 'escape');

  // --- special: FIFO ------------------------------------------------------------------------
  const special: string[] = [];
  let hasFifo = false;
  try {
    execFileSync('mkfifo', [join(root, 'pipe')], { stdio: 'ignore' });
    special.push('pipe');
    hasFifo = true;
  } catch {
    /* mkfifo unavailable: skip this part of the ground truth */
  }

  // --- hostile names that are skipped (control character / look-alike separator) -------------------
  const hostileSkipped: string[] = [];
  for (const name of ['bad\nname.txt', 'look∕alike.txt']) {
    try {
      writeFileSync(join(root, 'data', name), 'x\n');
      hostileSkipped.push(`data/${name}`);
    } catch {
      /* filesystem refused this name */
    }
  }

  // --- ground truth ---------------------------------------------------------------------------
  const under = (rel: string, prefix: string) =>
    prefix === '' || rel === prefix || rel.startsWith(`${prefix}/`);
  function expectedFor(prefix: string, opts: { respectGitignore?: boolean } = {}): Expectation {
    const respect = opts.respectGitignore ?? true;
    const included = files.filter((f) => under(f.rel, prefix) && (!respect || !f.ignored));
    const dirs = new Set<string>([prefix]);
    for (const f of included)
      for (const a of ancestors(f.rel))
        if (under(a, prefix) && a.length >= prefix.length) dirs.add(a);
    for (const d of emptyDirs) if (under(d, prefix)) dirs.add(d);
    return {
      files: included.length,
      dirs: dirs.size,
      bytes: included.reduce((s, f) => s + f.data.length, 0),
      loc: included.reduce((s, f) => s + computeLoc(f.data), 0),
      skipped: {
        ignored: respect ? ignoredTops.filter((t) => under(t, prefix)).length : 0,
        secret: secretTops.filter((t) => under(t, prefix)).length,
        symlink: symlinks.filter((t) => under(t, prefix)).length,
        special: special.filter((t) => under(t, prefix)).length,
        binary: included.filter((f) => isBinary(f.data)).length,
        tooLarge: 0,
        unreadable: 0,
        hostileName: hostileSkipped.filter((t) => under(t, prefix)).length,
      },
    };
  }

  const listed = files.filter((f) => !f.ignored);
  const listedNames = listed.map((f) => f.rel.split('/').pop() as string);
  const deep = listed.filter((f) => f.rel.startsWith('src/deep/'));
  const bySize = [...listed].sort((a, b) => b.data.length - a.data.length)[0] as ModelFile;
  const byLoc = [...listed].sort((a, b) => computeLoc(b.data) - computeLoc(a.data))[0] as ModelFile;

  let outCounter = 0;
  return {
    base,
    root,
    outside,
    newOutDir: () => join(base, `out-${outCounter++}`),
    model: { files, emptyDirs, ignoredTops, secretTops, symlinks, special, hostileSkipped },
    expected: expectedFor(''),
    expectedNoIgnore: expectedFor('', { respectGitignore: false }),
    expectedFor,
    names: {
      listed: listedNames,
      shownAscii: listed
        .filter((f) => f.data.length > 0 && /^[\x20-\x7e]+$/.test(f.rel) && !f.rel.includes('"'))
        .map((f) => f.rel.split('/').pop() as string)
        .filter((n) => !n.startsWith('.')),
      ignoredOnly: [
        'app.log',
        'a.gen.ts',
        'debug.log',
        'other.log',
        'ignored-root-build.js',
        'ignored-bundle.js',
        'ignored-asset.js',
        'ignored-reincluded.js',
        'ignored-tmp-root.txt',
        'ignored-local-notes.txt',
        'ignored-src-tmp.txt',
        'ignored-deep-tmp.txt',
      ],
      secretNames,
      secretContent: SECRET_CONTENT,
      hostile: HOSTILE,
      outsideMarker: OUTSIDE_MARKER,
    },
    largestBySize: { rel: bySize.rel, size: bySize.data.length },
    largestByLoc: { rel: byLoc.rel, loc: computeLoc(byLoc.data) },
    deepFiles: {
      files: deep.length,
      bytes: deep.reduce((s, f) => s + f.data.length, 0),
      loc: deep.reduce((s, f) => s + computeLoc(f.data), 0),
    },
    hasFifo,
    cleanup: () => rmSync(base, { recursive: true, force: true }),
  };
}

/** A chain of `depth` nested directories ending in bottom.txt (for maxDepth tests). */
export function buildChain(depth: number): { base: string; root: string; cleanup(): void } {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'fsc-')));
  const root = join(base, 'chain');
  let dir = root;
  mkdirSync(dir);
  writeFileSync(join(dir, 'top.txt'), 'top\n');
  for (let i = 1; i <= depth; i++) {
    dir = join(dir, `d${i}`);
    mkdirSync(dir);
  }
  writeFileSync(join(dir, 'bottom.txt'), 'bottom\n');
  return { base, root, cleanup: () => rmSync(base, { recursive: true, force: true }) };
}

/** A repo with one file that cannot be read (chmod 000). Returns undefined when running as root. */
export function buildUnreadable():
  { base: string; root: string; readableBytes: number; cleanup(): void } | undefined {
  if (process.getuid?.() === 0) return undefined;
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'fsu-')));
  const root = join(base, 'repo');
  mkdirSync(root);
  writeFileSync(join(root, 'ok.txt'), 'fine\n');
  writeFileSync(join(root, 'locked.txt'), 'nope\n');
  chmodSync(join(root, 'locked.txt'), 0o000);
  return {
    base,
    root,
    readableBytes: 5,
    cleanup: () => {
      try {
        chmodSync(join(root, 'locked.txt'), 0o600);
      } catch {
        /* already gone */
      }
      rmSync(base, { recursive: true, force: true });
    },
  };
}

export interface BigTree {
  base: string;
  root: string;
  /** Regular files that are listed, excluding the root .gitignore itself. */
  files: number;
  /** Entered directories including the root. */
  dirs: number;
  /** Entries removed by .gitignore. */
  ignored: number;
  cleanup(): void;
}

/** 50,000 small files across 2,551 directories (50 top x 50 leaf x 20 files) with a .gitignore. */
export function buildBigTree(): BigTree {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'fsbig-')));
  const root = join(base, 'big');
  mkdirSync(root);
  writeFileSync(join(root, '.gitignore'), 'ignored-cache/\n*.tmp\n');
  const exts = ['ts', 'py', 'md', 'json', 'txt'];
  const body = 'x\n';
  for (let a = 0; a < 50; a++) {
    const top = join(root, `pkg${a}`);
    mkdirSync(top);
    writeFileSync(join(top, 'skip.tmp'), body);
    mkdirSync(join(top, 'ignored-cache'));
    writeFileSync(join(top, 'ignored-cache', 'c.txt'), body);
    for (let b = 0; b < 50; b++) {
      const leaf = join(top, `mod${b}`);
      mkdirSync(leaf);
      for (let f = 0; f < 20; f++)
        writeFileSync(join(leaf, `f${f}.${exts[f % exts.length]}`), body);
    }
  }
  return {
    base,
    root,
    files: 50 * 50 * 20,
    dirs: 1 + 50 + 50 * 50,
    ignored: 100,
    cleanup: () => rmSync(base, { recursive: true, force: true }),
  };
}
