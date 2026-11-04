import { describe, expect, it } from 'vitest';
import { findRedundancy } from '../../scripts/trace/redundant.ts';
import { readCalls } from '../../scripts/trace/read.ts';
import {
  analyze,
  edit,
  grep,
  mcp,
  mkCalls,
  read,
  sub,
  transcript,
  type Step,
} from '../helpers/trace-fixtures.ts';

const find = (steps: Step[], subs: ReturnType<typeof sub>[] = []) =>
  findRedundancy(readCalls(transcript(steps), subs));
const named = (p: ReturnType<typeof find>, name: string) => p.filter((x) => x.pattern === name);

describe('findRedundancy patterns', () => {
  it('no repeats gives no patterns; empty input gives []', () => {
    expect(find([read('/a'), read('/b'), grep('x', '/c')])).toEqual([]);
    expect(findRedundancy([])).toEqual([]);
  });

  it('reread-same-agent: same path read twice by one agent', () => {
    const p = named(find([read('/r/a.ts'), read('/r/b.ts'), read('/r/a.ts')]), 'reread-same-agent');
    expect(p).toHaveLength(1);
    expect(p[0]!.subject).toBe('/r/a.ts');
    expect(p[0]!.count).toBe(2);
    expect(p[0]!.tokens).toBeGreaterThan(0);
  });

  it('a re-read after an Edit of the same path is not a reread', () => {
    expect(
      named(find([read('/r/a.ts'), edit('/r/a.ts'), read('/r/a.ts')]), 'reread-same-agent'),
    ).toEqual([]);
  });

  it('same-hash: identical call twice', () => {
    const p = named(find([grep('needle', '/r'), read('/x'), grep('needle', '/r')]), 'same-hash');
    expect(p).toHaveLength(1);
    expect(p[0]!.subject).toBe('Grep');
    expect(p[0]!.count).toBe(2);
  });

  it('same-hash also fires across agents', () => {
    const s = sub('a.jsonl', 'writer', transcript([grep('needle', '/r')], { prefix: 's' }));
    const p = findRedundancy(readCalls(transcript([grep('needle', '/r')]), [s]));
    expect(named(p, 'same-hash')).toHaveLength(1);
  });

  it('rerender-no-change: a render with the same argument hash as before', () => {
    const render = { tool: mcp('render_diagram'), input: { source: 'graph TD; a-->b' } };
    const p = named(find([render, analyze(), render]), 'rerender-no-change');
    expect(p).toHaveLength(1);
    expect(p[0]!.count).toBe(2);
    expect(p[0]!.tokens).toBeGreaterThan(0);
  });

  it('a render with a changed spec is not a rerender-no-change', () => {
    const p = find([
      { tool: mcp('render_diagram'), input: { source: 'a' } },
      { tool: mcp('render_diagram'), input: { source: 'b' } },
    ]);
    expect(named(p, 'rerender-no-change')).toEqual([]);
  });

  it('failed-retry: an error followed by the same tool within 5 calls counts tokens of both', () => {
    const p = named(
      find([
        {
          ...grep('first', '/r'),
          error: true,
          usage: { output_tokens: 100, cache_creation_input_tokens: 0 },
        },
        read('/x'),
        { ...grep('second', '/r'), usage: { output_tokens: 50, cache_creation_input_tokens: 0 } },
      ]),
      'failed-retry',
    );
    expect(p).toHaveLength(1);
    expect(p[0]!.subject).toBe('Grep');
    expect(p[0]!.tokens).toBe(150);
  });

  it('an error followed by the same tool much later (7 calls) is not a retry', () => {
    const filler = Array.from({ length: 7 }, (_, i) => read(`/f${i}`));
    const p = find([{ ...grep('first', '/r'), error: true }, ...filler, grep('second', '/r')]);
    expect(named(p, 'failed-retry')).toEqual([]);
  });

  it('an error followed by a different tool is not a retry', () => {
    expect(
      named(find([{ ...grep('first', '/r'), error: true }, read('/x')]), 'failed-retry'),
    ).toEqual([]);
  });

  it('cross-agent-read: same path read by two agents', () => {
    const s = sub('a.jsonl', 'writer', transcript([read('/r/shared.ts')], { prefix: 's' }));
    const p = named(
      findRedundancy(readCalls(transcript([read('/r/shared.ts')]), [s])),
      'cross-agent-read',
    );
    expect(p).toHaveLength(1);
    expect(p[0]!.subject).toBe('/r/shared.ts');
    expect(p[0]!.count).toBe(2);
  });

  it('a path read by only one subagent is not a cross-agent read', () => {
    const s = sub('a.jsonl', 'writer', transcript([read('/r/only.ts')], { prefix: 's' }));
    expect(
      named(findRedundancy(readCalls(transcript([read('/r/other.ts')]), [s])), 'cross-agent-read'),
    ).toEqual([]);
  });
});

describe('findRedundancy ordering and tokens', () => {
  const rr = (path: string, output: number) => [
    { tool: 'Read', target: path, argHash: `${path}-1`, tokens: { output } },
    { tool: 'Read', target: path, argHash: `${path}-2`, tokens: { output } },
  ];

  it('tokens of a call are output plus cache write; pattern tokens sum the repeated calls', () => {
    const calls = mkCalls([
      {
        tool: 'Read',
        target: '/a',
        argHash: 'x1',
        tokens: { output: 10, cacheWrite: 5, input: 999, cacheRead: 999 },
      },
      {
        tool: 'Read',
        target: '/a',
        argHash: 'x2',
        tokens: { output: 20, cacheWrite: 7, input: 999, cacheRead: 999 },
      },
    ]);
    const p = named(findRedundancy(calls), 'reread-same-agent');
    expect(p[0]!.tokens).toBe(42);
  });

  it('sorts by tokens descending', () => {
    const p = named(
      findRedundancy(mkCalls([...rr('/small', 5), ...rr('/big', 500), ...rr('/mid', 50)])),
      'reread-same-agent',
    );
    expect(p.map((x) => x.subject)).toEqual(['/big', '/mid', '/small']);
  });

  it('breaks ties by subject in code-unit order (uppercase before lowercase)', () => {
    const p = named(
      findRedundancy(mkCalls([...rr('/a', 10), ...rr('/Z', 10), ...rr('/B', 10)])),
      'reread-same-agent',
    );
    expect(p.map((x) => x.subject)).toEqual(['/B', '/Z', '/a']);
  });

  it('is deterministic and does not mutate its input', () => {
    const calls = readCalls(transcript([read('/a'), read('/a'), grep('x'), grep('x')]), []);
    const before = JSON.stringify(calls);
    const a = JSON.stringify(findRedundancy(calls));
    expect(JSON.stringify(calls)).toBe(before);
    expect(JSON.stringify(findRedundancy(calls))).toBe(a);
  });
});
