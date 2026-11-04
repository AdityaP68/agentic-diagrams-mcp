import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { readCalls } from '../../scripts/trace/read.ts';
import {
  analyze,
  assistantLine,
  bash,
  edit,
  grep,
  jsonl,
  mcp,
  read,
  resultLine,
  sub,
  transcript,
  write,
} from '../helpers/trace-fixtures.ts';

describe('readCalls: pairing and basic fields', () => {
  it('pairs tool_use with tool_result: resultBytes, ms, error null', () => {
    const calls = readCalls(
      transcript([{ ...read('/r/a.ts'), result: 'hello world', ms: 750 }]),
      [],
    );
    expect(calls).toHaveLength(1);
    const c = calls[0]!;
    expect(c.tool).toBe('Read');
    expect(c.target).toBe('/r/a.ts');
    expect(c.resultBytes).toBe(11);
    expect(c.ms).toBe(750);
    expect(c.error).toBeNull();
    expect(c.role).toBe('main');
    expect(c.seq).toBe(0);
  });

  it('counts resultBytes in UTF-8 bytes and accepts string content', () => {
    const e = String.fromCodePoint(0xe9);
    const calls = readCalls(
      jsonl([
        assistantLine({
          requestId: 'r1',
          tsMs: 0,
          tools: [{ id: 't1', name: 'Read', input: { file_path: '/a' } }],
        }),
        resultLine({ toolUseId: 't1', tsMs: 10, text: e + e, asString: true }),
      ]),
      [],
    );
    expect(calls[0]!.resultBytes).toBe(4);
  });

  it('a call without a result has resultBytes 0, ms null, error null', () => {
    const calls = readCalls(transcript([{ ...read('/a'), result: null }]), []);
    expect(calls[0]!.resultBytes).toBe(0);
    expect(calls[0]!.ms).toBeNull();
    expect(calls[0]!.error).toBeNull();
  });

  it('sets label unplaced and used null on output', () => {
    const calls = readCalls(transcript([read('/a'), analyze()]), []);
    for (const c of calls) {
      expect(c.label).toBe('unplaced');
      expect(c.used).toBeNull();
    }
  });

  it('numbers seq 0..n-1 in order', () => {
    const calls = readCalls(transcript([read('/a'), read('/b'), read('/c')]), []);
    expect(calls.map((c) => c.seq)).toEqual([0, 1, 2]);
    expect(calls.map((c) => c.target)).toEqual(['/a', '/b', '/c']);
  });

  it('ignores assistant turns without tool_use', () => {
    const text = jsonl([assistantLine({ requestId: 'r', tsMs: 0, tools: [], text: 'just words' })]);
    expect(readCalls(text, [])).toEqual([]);
  });
});

describe('readCalls: error detection', () => {
  it('is_error true gives a non-null error string that does not echo the result text', () => {
    const calls = readCalls(
      transcript([{ ...read('/a'), result: 'SECRET-FAILURE-TEXT', error: true }]),
      [],
    );
    expect(typeof calls[0]!.error).toBe('string');
    expect(calls[0]!.error!.length).toBeGreaterThan(0);
    expect(calls[0]!.error).not.toContain('SECRET-FAILURE-TEXT');
  });

  it('is_error false and absent give error null', () => {
    const calls = readCalls(transcript([{ ...read('/a'), error: false }, { ...read('/b') }]), []);
    expect(calls.map((c) => c.error)).toEqual([null, null]);
  });
});

describe('readCalls: tokens', () => {
  it('uses the usage of the turn', () => {
    const calls = readCalls(
      transcript([
        {
          ...read('/a'),
          usage: {
            input_tokens: 100,
            cache_read_input_tokens: 30,
            cache_creation_input_tokens: 60,
            output_tokens: 10,
          },
        },
      ]),
      [],
    );
    expect(calls[0]!.tokens).toEqual({ input: 100, cacheRead: 30, cacheWrite: 60, output: 10 });
  });

  it('splits one turn evenly over several tool_use, rounded down', () => {
    const text = jsonl([
      assistantLine({
        requestId: 'r1',
        tsMs: 0,
        tools: [
          { id: 'a', name: 'Read', input: { file_path: '/1' } },
          { id: 'b', name: 'Read', input: { file_path: '/2' } },
          { id: 'c', name: 'Read', input: { file_path: '/3' } },
        ],
        usage: {
          input_tokens: 100,
          cache_read_input_tokens: 31,
          cache_creation_input_tokens: 60,
          output_tokens: 10,
        },
      }),
      resultLine({ toolUseId: 'a', tsMs: 5 }),
      resultLine({ toolUseId: 'b', tsMs: 6 }),
      resultLine({ toolUseId: 'c', tsMs: 7 }),
    ]);
    const calls = readCalls(text, []);
    expect(calls).toHaveLength(3);
    for (const c of calls) {
      expect(c.tokens).toEqual({ input: 33, cacheRead: 10, cacheWrite: 20, output: 3 });
    }
    expect(calls.map((c) => c.ms)).toEqual([5, 6, 7]);
  });

  it('keeps the LAST line per requestId (streaming repeats)', () => {
    const first = assistantLine({
      requestId: 'same',
      tsMs: 0,
      tools: [{ id: 'x1', name: 'Read', input: { file_path: '/early' } }],
      usage: {
        output_tokens: 1,
        input_tokens: 1,
        cache_creation_input_tokens: 1,
        cache_read_input_tokens: 1,
      },
    });
    const last = assistantLine({
      requestId: 'same',
      tsMs: 100,
      tools: [{ id: 'x1', name: 'Read', input: { file_path: '/early' } }],
      usage: {
        output_tokens: 77,
        input_tokens: 2,
        cache_creation_input_tokens: 4,
        cache_read_input_tokens: 8,
      },
    });
    const calls = readCalls(jsonl([first, last, resultLine({ toolUseId: 'x1', tsMs: 150 })]), []);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.tokens).toEqual({ input: 2, cacheRead: 8, cacheWrite: 4, output: 77 });
  });

  it('missing usage gives zero tokens, not a throw', () => {
    const line = assistantLine({
      requestId: 'r',
      tsMs: 0,
      tools: [{ id: 'a', name: 'Read', input: { file_path: '/a' } }],
    });
    delete (line.message as Record<string, unknown>).usage;
    const calls = readCalls(jsonl([line]), []);
    expect(calls[0]!.tokens).toEqual({ input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
  });
});

describe('readCalls: argHash and target', () => {
  it('argHash is 12 hex, sha256 of canonical (sorted-key) JSON', () => {
    const calls = readCalls(transcript([{ tool: 'Grep', input: { pattern: 'x', a: 1 } }]), []);
    const expected = createHash('sha256')
      .update('{"a":1,"pattern":"x"}')
      .digest('hex')
      .slice(0, 12);
    expect(calls[0]!.argHash).toBe(expected);
    expect(calls[0]!.argHash).toMatch(/^[0-9a-f]{12}$/);
  });

  it('same arguments in a different key order hash the same; different arguments differ', () => {
    const calls = readCalls(
      transcript([
        { tool: 'Grep', input: { pattern: 'x', path: '/p' } },
        { tool: 'Grep', input: { path: '/p', pattern: 'x' } },
        { tool: 'Grep', input: { pattern: 'y', path: '/p' } },
      ]),
      [],
    );
    expect(calls[0]!.argHash).toBe(calls[1]!.argHash);
    expect(calls[2]!.argHash).not.toBe(calls[0]!.argHash);
  });

  it('target is the path for Read, Edit, Write and Grep with path', () => {
    const calls = readCalls(
      transcript([read('/r/a.ts'), edit('/r/b.ts'), write('/r/c.ts'), grep('p', '/r/dir')]),
      [],
    );
    expect(calls.map((c) => c.target)).toEqual(['/r/a.ts', '/r/b.ts', '/r/c.ts', '/r/dir']);
  });

  it('target for an MCP call is its tool name', () => {
    const calls = readCalls(transcript([analyze('analyze_imports')]), []);
    expect(calls[0]!.tool).toBe(mcp('analyze_imports'));
    expect(calls[0]!.target).toContain('analyze_imports');
  });

  it('targets that are not paths or tool names are dropped (null)', () => {
    const calls = readCalls(
      transcript([
        bash('echo hello && cat /etc/passwd'),
        grep('NEEDLE_PATTERN'),
        { tool: 'Read', input: { file_path: 42 } },
      ]),
      [],
    );
    expect(calls.map((c) => c.target)).toEqual([null, null, null]);
  });
});

describe('readCalls: subagents and stage', () => {
  it('main first, then subagents sorted by name regardless of input order; role from meta.description', () => {
    const b = sub('agent-b.jsonl', 'second role', transcript([read('/b')], { prefix: 'b' }));
    const a = sub('agent-a.jsonl', 'first role', transcript([read('/a')], { prefix: 'a' }));
    const calls = readCalls(transcript([read('/main')]), [b, a]);
    expect(calls.map((c) => [c.seq, c.role, c.target])).toEqual([
      [0, 'main', '/main'],
      [1, 'first role', '/a'],
      [2, 'second role', '/b'],
    ]);
  });

  it('a subagent without meta still gets a non-empty role and default stage generate', () => {
    const calls = readCalls('', [
      sub('agent-z.jsonl', null, transcript([read('/z')], { prefix: 'z' })),
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.role.length).toBeGreaterThan(0);
    expect(calls[0]!.role).not.toBe('main');
    expect(calls[0]!.stage).toBe('generate');
  });

  const stageOf = (description: string): string =>
    readCalls('', [sub('a.jsonl', description, transcript([read('/x')]))])[0]!.stage;

  it('stage by role: inventory, review, fix, else generate', () => {
    expect(stageOf('facts inventory writer')).toBe('inventory');
    expect(stageOf('write facts file')).toBe('inventory');
    expect(stageOf('Inventory of modules')).toBe('inventory');
    expect(stageOf('docs reviewer')).toBe('review');
    expect(stageOf('fact-check pages')).toBe('review');
    expect(stageOf('diagram critic')).toBe('review');
    expect(stageOf('non-technical reader')).toBe('review');
    expect(stageOf('fix findings')).toBe('fix');
    expect(stageOf('page writer')).toBe('generate');
  });

  it('main thread is generate by default', () => {
    expect(readCalls(transcript([read('/a')]), [])[0]!.stage).toBe('generate');
  });

  it('opts.stage overrides main and every subagent', () => {
    const calls = readCalls(
      transcript([read('/a')]),
      [sub('a.jsonl', 'docs reviewer', transcript([read('/b')], { prefix: 's' }))],
      {
        stage: 'fix',
      },
    );
    expect(calls.map((c) => c.stage)).toEqual(['fix', 'fix']);
  });

  it('ids from different files do not collide (same tool_use id in main and sub)', () => {
    const main = transcript([{ ...read('/m'), result: 'MMM' }]);
    const subText = transcript([{ ...read('/s'), result: 'SSSSS' }]);
    const calls = readCalls(main, [sub('a.jsonl', 'x', subText)]);
    expect(calls.map((c) => c.resultBytes)).toEqual([3, 5]);
  });
});
