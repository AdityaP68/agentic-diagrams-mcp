// Regression tests for the independent M13 review: one test per finding.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.ts';
import { DiagramError } from '../../src/errors.ts';
import { buildRecord, localIso, repoRef } from '../../src/record.ts';
import { requestStore, runRequest } from '../../src/request-context.ts';
import { Sandbox } from '../../src/sandbox.ts';
import { withRecording } from '../../src/tools/recording.ts';

const tmp = () => realpathSync(mkdtempSync(join(tmpdir(), 'm13r-')));
const at = (iso: string) => () => new Date(iso);
const mk = (out: string, now: () => Date) =>
  new Sandbox({ readRoots: [out], outDir: out, outLayout: 'daily', now });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('M1: folders dated in the future are never searched', () => {
  it('a planted future folder does not shadow the real file', () => {
    const out = tmp();
    mk(out, at('2026-10-07T10:00:00')).writeOutFile('imports-abc.json', 'REAL');
    mkdirSync(join(out, '2099-01-01'));
    writeFileSync(join(out, '2099-01-01', 'imports-abc.json'), 'PLANTED');
    expect(mk(out, at('2026-10-08T10:00:00')).readOutFile('imports-abc.json').toString()).toBe(
      'REAL',
    );
  });
  it('84 planted future folders do not push yesterday out of the newest-60 window', () => {
    const out = tmp();
    mk(out, at('2026-10-07T10:00:00')).writeOutFile('g-1.json', 'REAL');
    for (let m = 1; m <= 3; m++)
      for (let d = 1; d <= 28; d++)
        mkdirSync(join(out, `2099-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`));
    expect(mk(out, at('2026-10-08T10:00:00')).readOutFile('g-1.json').toString()).toBe('REAL');
  });
});

describe('M2: today is tried before anything is listed', () => {
  it("today's file is found with other entries around", () => {
    const out = tmp();
    const s = mk(out, at('2026-10-08T10:00:00'));
    for (let i = 0; i < 300; i++) writeFileSync(join(out, `junk-${i}.json`), '{}');
    s.writeOutFile('t-1.json', 'today');
    expect(s.readOutFile('t-1.json').toString()).toBe('today');
  });
});

describe('M3 and L7: the call’s file list is what exists', () => {
  it('a failed publication takes its files out of the record, an earlier write stays', () => {
    const out = tmp();
    const s = mk(out, at('2026-10-08T10:00:00'));
    mkdirSync(join(out, '2026-10-08', 'blocked-1.json'), { recursive: true });
    runRequest({ tool: 't' }, () => {
      s.writeOutFile('first-1.json', '{}');
      expect(() =>
        s.publishOut([
          { name: 'a-1.svg', data: 'x' },
          { name: 'blocked-1.json', data: 'y' },
        ]),
      ).toThrow(DiagramError);
      expect(requestStore()!.files.map((f) => f.name)).toEqual(['first-1.json']);
    });
  });
  it('the same file written twice is listed once, with the latest content', () => {
    const out = tmp();
    const s = mk(out, at('2026-10-08T10:00:00'));
    runRequest({ tool: 't' }, () => {
      s.writeOutFile('x-1.json', 'one');
      s.writeOutFile('x-1.json', 'second');
      const f = requestStore()!.files;
      expect(f).toHaveLength(1);
      expect(f[0]!.bytes).toBe(6);
    });
  });
});

describe('M4: the record time is right in any time zone', () => {
  it('formats local components and the offset of the zone in force', () => {
    const saved = process.env.TZ;
    try {
      process.env.TZ = 'Asia/Kolkata';
      expect(localIso(new Date(Date.UTC(2026, 9, 7, 4, 0, 0)))).toBe('2026-10-07T09:30:00+05:30');
      process.env.TZ = 'America/Los_Angeles';
      expect(localIso(new Date(Date.UTC(2026, 9, 7, 16, 5, 9)))).toBe('2026-10-07T09:05:09-07:00');
      process.env.TZ = 'UTC';
      expect(localIso(new Date(Date.UTC(2026, 0, 2, 3, 4, 5)))).toBe('2026-01-02T03:04:05+00:00');
    } finally {
      if (saved === undefined) delete process.env.TZ;
      else process.env.TZ = saved;
    }
  });
});

describe('L1: the repository reference follows the repository', () => {
  it('a new commit on the same branch is seen (the cache is keyed by file times)', () => {
    const root = tmp();
    mkdirSync(join(root, '.git', 'refs', 'heads'), { recursive: true });
    writeFileSync(join(root, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    const ref = join(root, '.git', 'refs', 'heads', 'main');
    writeFileSync(ref, `${'1'.repeat(40)}\n`);
    expect(repoRef(root)).toEqual({ branch: 'main', commit: '1'.repeat(40) });
    writeFileSync(ref, `${'2'.repeat(40)}\n`);
    const later = new Date(Date.now() + 5000);
    utimesSync(ref, later, later);
    expect(repoRef(root)).toEqual({ branch: 'main', commit: '2'.repeat(40) });
  });
});

describe('L2 and L3: the record is bounded in bytes and clean', () => {
  const base = {
    tool: 't',
    ok: true,
    ms: 1,
    time: new Date(2026, 9, 7, 9, 30),
    args: { kind: 'x' },
    result: {},
  };
  it('long file names, a long hostile cwd and emoji stay under 4,096 bytes', () => {
    const files = Array.from({ length: 20 }, (_, i) => ({
      name: `${'n'.repeat(90)}${i}-1.svg`,
      bytes: 1,
      sha256: 'a'.repeat(64),
    }));
    for (const cwd of [
      'x'.repeat(300),
      '😀'.repeat(300),
      `/a${String.fromCodePoint(1).repeat(300)}`,
    ]) {
      const r = buildRecord({ ...base, cwd, files, client: { name: 'c', version: '1' } } as never);
      expect(Buffer.byteLength(JSON.stringify(r))).toBeLessThanOrEqual(4096);
      expect(r.files).toBeDefined();
    }
  });
  it('control, line-separator and bidi characters in client or cwd are dropped, never recorded', () => {
    const bad = `x${String.fromCodePoint(0x2028)}y`;
    const r = buildRecord({
      ...base,
      cwd: `/p${String.fromCodePoint(0x202e)}q`,
      files: [],
      client: { name: bad, version: '1' },
    } as never);
    const text = JSON.stringify(r);
    expect(r.client).toBeUndefined();
    expect(r.cwd).toBeUndefined();
    expect(text).not.toContain(String.fromCodePoint(0x2028));
    expect(text).not.toContain(String.fromCodePoint(0x202e));
  });
  it('a surrogate pair is never split by the cut', () => {
    const r = buildRecord({ ...base, cwd: '😀'.repeat(400), files: [] } as never);
    expect(String(r.cwd)).not.toMatch(/[\ud800-\udbff]$/);
  });
});

describe('L4: a gitdir pointer cannot send the reader elsewhere', () => {
  it('a .git file pointing at a directory that is not a git directory yields nothing', () => {
    const other = tmp();
    writeFileSync(join(other, 'HEAD'), `${'f'.repeat(40)}\n`);
    const root = tmp();
    writeFileSync(join(root, '.git'), `gitdir: ${other}\n`);
    expect(repoRef(root)).toBeUndefined();
  });
  it('a commondir pointing outside any .git directory is not read', () => {
    const root = tmp();
    const g = join(root, '.git');
    mkdirSync(join(g, 'refs', 'heads'), { recursive: true });
    writeFileSync(join(g, 'HEAD'), 'ref: refs/heads/dev\n');
    const elsewhere = tmp();
    writeFileSync(join(elsewhere, 'HEAD'), 'x');
    mkdirSync(join(elsewhere, 'refs', 'heads'), { recursive: true });
    writeFileSync(join(elsewhere, 'refs', 'heads', 'dev'), `${'e'.repeat(40)}\n`);
    writeFileSync(join(g, 'commondir'), elsewhere);
    expect(repoRef(root)).toEqual({ branch: 'dev' }); // the branch name only: no commit from outside
  });
});

describe('L5: a file where a day folder should be', () => {
  it('writing is refused with a structured error, reading falls back to older days and the flat directory', () => {
    const out = tmp();
    mk(out, at('2026-10-07T10:00:00')).writeOutFile('g-1.json', 'old');
    writeFileSync(join(out, '2026-10-08'), 'i am a file');
    const s = mk(out, at('2026-10-08T10:00:00'));
    expect(() => s.writeOutFile('x-1.svg', 'x')).toThrow(DiagramError);
    expect(s.readOutFile('g-1.json').toString()).toBe('old');
    writeFileSync(join(out, 'legacy-1.json'), 'flat');
    expect(s.readOutFile('legacy-1.json').toString()).toBe('flat');
  });
  it('a planted symlink as an older day folder is skipped, not followed', () => {
    const out = tmp();
    const elsewhere = tmp();
    writeFileSync(join(elsewhere, 'secret-1.json'), 'SECRET');
    symlinkSync(elsewhere, join(out, '2026-10-06'));
    const s = mk(out, at('2026-10-08T10:00:00'));
    expect(() => s.readOutFile('secret-1.json')).toThrowError(/no such file/);
  });
});

describe('L6: the folder written into must be the real one', () => {
  it('a day folder swapped for a symlink after the sandbox checked it is caught at the write', () => {
    const out = tmp();
    const elsewhere = tmp();
    symlinkSync(elsewhere, join(out, '2026-10-09'));
    // a sandbox whose own folder check was already passed (the swap happened right after it)
    class Raced extends Sandbox {
      protected override outBase(day: string): string {
        return day ? join(out, day) : out;
      }
    }
    const raced = new Raced({
      readRoots: [out],
      outDir: out,
      outLayout: 'daily',
      now: at('2026-10-09T10:00:00'),
    });
    expect(() => raced.writeOutFile('x-1.svg', 'x')).toThrow(/changed during the write/);
    expect(readdirSync(elsewhere)).toEqual([]);
  });
});

describe('L8: tools with and without an input schema', () => {
  it('both are wrapped; the one without arguments records no inputs and still gets its signal', async () => {
    const out = tmp();
    const sandbox = mk(out, at('2026-10-08T10:00:00'));
    const server = withRecording(new McpServer({ name: 't', version: '1' }), sandbox);
    const { z } = await import('zod');
    server.registerTool(
      'with_args',
      { description: 'x', inputSchema: { kind: z.string() } },
      async () => {
        sandbox.writeOutFile('a-1.json', '{}');
        return { content: [{ type: 'text' as const, text: 'ok' }] };
      },
    );
    let seen: AbortSignal | undefined;
    server.registerTool(
      'no_args',
      { description: 'y' },
      async (extra: { signal?: AbortSignal }) => {
        seen = extra.signal;
        sandbox.writeOutFile('b-1.json', '{}');
        return { content: [{ type: 'text' as const, text: 'ok' }] };
      },
    );
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'c', version: '1' });
    await Promise.all([server.connect(a), client.connect(b)]);
    await client.callTool({ name: 'with_args', arguments: { kind: 'pie' } });
    await client.callTool({ name: 'no_args', arguments: {} });
    await sleep(20);
    const lines = readFileSync(join(out, '2026-10-08', 'index.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as { tool: string; input: Record<string, unknown> });
    expect(lines.map((l) => l.tool)).toEqual(['with_args', 'no_args']);
    expect(lines[0]!.input).toEqual({ kind: 'pie' });
    expect(lines[1]!.input).toEqual({});
    expect(seen).toBeInstanceOf(AbortSignal);
    await client.close();
  });
});

describe('L9: an empty variable means unset', () => {
  it('DIAGRAM_MCP_OUT_LAYOUT="" gives the default', () => {
    const dir = tmp();
    const c = loadConfig({
      cwd: dir,
      env: {
        DIAGRAM_MCP_READ_ROOTS: dir,
        DIAGRAM_MCP_OUT_DIR: join(dir, 'o'),
        DIAGRAM_MCP_OUT_LAYOUT: '',
      },
    });
    expect(c.outLayout).toBe('daily');
  });
});

describe('concurrent requests keep separate records', () => {
  it('two interleaved requests see only their own files', async () => {
    const out = tmp();
    const s = mk(out, at('2026-10-08T10:00:00'));
    const run = (name: string, other: string) =>
      runRequest({ tool: name }, async () => {
        s.writeOutFile(`${name}-1.json`, '{}');
        await sleep(10);
        s.writeOutFile(`${name}-2.json`, '{}');
        await sleep(5);
        return requestStore()!
          .files.map((f) => f.name)
          .filter((n) => n.startsWith(other));
      });
    const [a, b] = await Promise.all([run('aa', 'bb'), run('bb', 'aa')]);
    expect(a).toEqual([]);
    expect(b).toEqual([]);
  });
});
