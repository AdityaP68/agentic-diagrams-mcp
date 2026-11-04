import { describe, expect, it } from 'vitest';
import { labelCalls } from '../../scripts/trace/label.ts';
import { readCalls } from '../../scripts/trace/read.ts';
import {
  analyze,
  bash,
  edit,
  grep,
  mcp,
  read,
  sub,
  transcript,
  write,
  type Step,
} from '../helpers/trace-fixtures.ts';

const labels = (steps: Step[], ctx?: Parameters<typeof labelCalls>[1]): string[] =>
  labelCalls(readCalls(transcript(steps), []), ctx).map((c) => c.label);

describe('labelCalls: structure rule (5 in a row)', () => {
  const greps = (n: number): Step[] =>
    Array.from({ length: n }, (_, i) => grep(`p${i}`, `/r/d${i}`));

  it('wrong from the fifth structure-hunting call on', () => {
    const l = labels(greps(7));
    expect(l.slice(0, 4)).not.toContain('wrong');
    expect(l.slice(4)).toEqual(['wrong', 'wrong', 'wrong']);
  });

  it('four in a row is not wrong', () => {
    expect(labels(greps(4))).not.toContain('wrong');
  });

  it('Glob, Grep and structure Bash (find, ls -R, tree) all count', () => {
    const l = labels([
      { tool: 'Glob', input: { pattern: '**/*.ts' } },
      grep('x', '/r'),
      bash('find . -name "*.ts"'),
      bash('ls -R src'),
      bash('tree src'),
    ]);
    expect(l[4]).toBe('wrong');
    expect(l.slice(0, 4)).not.toContain('wrong');
  });

  it('Bash for build and test does not count', () => {
    const l = labels(Array.from({ length: 8 }, (_, i) => bash(`npm test -- ${i}`)));
    expect(l).not.toContain('wrong');
    expect(l.every((x) => x === 'right')).toBe(true);
  });

  it('an analyze_* call resets the run, and is right', () => {
    const l = labels([...greps(3), analyze(), ...greps(3)]);
    expect(l).not.toContain('wrong');
    expect(l[3]).toBe('right');
  });

  it('transform_graph and query_graph are right', () => {
    const l = labels([
      { tool: mcp('transform_graph'), input: { graph: 'g' } },
      { tool: mcp('query_graph'), input: { q: 'x' } },
    ]);
    expect(l).toEqual(['right', 'right']);
  });

  it('is counted per agent: three greps in main and three in a subagent are not wrong', () => {
    const main = transcript(greps(3));
    const s = sub(
      'a.jsonl',
      'page writer',
      transcript(
        greps(3).map((g) => ({ ...g, input: { ...g.input, extra: 1 } })),
        { prefix: 's' },
      ),
    );
    const out = labelCalls(readCalls(main, [s]));
    expect(out.map((c) => c.label)).not.toContain('wrong');
  });

  it('five greps already made before the call but an analyze call earlier in the same run: only the later run counts', () => {
    const l = labels([analyze(), ...greps(5)]);
    expect(l.slice(1, 5)).not.toContain('wrong');
    expect(l[5]).toBe('wrong');
  });
});

describe('labelCalls: avoidable rules', () => {
  it('re-read of a path by the same agent is avoidable; the first is not', () => {
    const l = labels([
      read('/r/a.ts'),
      read('/r/b.ts'),
      { ...read('/r/a.ts'), usage: { output_tokens: 31 } },
    ]);
    expect(l[0]).not.toBe('avoidable');
    expect(l[1]).not.toBe('avoidable');
    expect(l[2]).toBe('avoidable');
  });

  it('re-read after an Edit of it is not avoidable', () => {
    expect(labels([read('/r/a.ts'), edit('/r/a.ts'), read('/r/a.ts')])[2]).not.toBe('avoidable');
  });

  it('re-read after a Write of it is not avoidable', () => {
    expect(labels([read('/r/a.ts'), write('/r/a.ts'), read('/r/a.ts')])[2]).not.toBe('avoidable');
  });

  it('an Edit of a different path in between does not excuse the re-read', () => {
    expect(labels([read('/r/a.ts'), edit('/r/other.ts'), read('/r/a.ts')])[2]).toBe('avoidable');
  });

  it('a path read by a different agent is not a same-agent re-read', () => {
    const s = sub('a.jsonl', 'page writer', transcript([read('/r/a.ts')], { prefix: 's' }));
    const out = labelCalls(readCalls(transcript([read('/r/a.ts')]), [s]));
    expect(out.map((c) => c.label)).not.toContain('avoidable');
  });

  it('Read of a path listed in factsPaths is avoidable', () => {
    const l = labels([read('/r/known.ts'), read('/r/other.ts')], { factsPaths: ['/r/known.ts'] });
    expect(l[0]).toBe('avoidable');
    expect(l[1]).not.toBe('avoidable');
  });

  it('without factsPaths the same Read is not avoidable', () => {
    expect(labels([read('/r/known.ts')])[0]).not.toBe('avoidable');
  });

  it('same tool and same argument hash as an earlier call is avoidable; first stays right', () => {
    const render = {
      tool: mcp('render_diagram'),
      input: { source: 'graph TD; a-->b', kind: 'mermaid' },
    };
    const l = labels([render, read('/x'), render]);
    expect(l[0]).toBe('right');
    expect(l[2]).toBe('avoidable');
  });

  it('same arguments but a different tool is not a same-hash repeat', () => {
    const input = { source: 'graph TD; a-->b' };
    const l = labels([
      { tool: mcp('render_diagram'), input },
      { tool: mcp('render_graph'), input },
    ]);
    expect(l[1]).not.toBe('avoidable');
  });

  it('validate_diagram followed by a successful render of the same source is avoidable', () => {
    const src = 'graph TD; a-->b';
    const l = labels([
      { tool: mcp('validate_diagram'), input: { source: src, kind: 'mermaid' } },
      { tool: mcp('render_diagram'), input: { source: src, format: 'svg' } },
    ]);
    expect(l[0]).toBe('avoidable');
    expect(l[1]).toBe('right');
  });

  it('validate_diagram is kept when the following render of the same source fails', () => {
    const src = 'graph TD; a-->b';
    const l = labels([
      { tool: mcp('validate_diagram'), input: { source: src } },
      { tool: mcp('render_diagram'), input: { source: src }, error: true },
    ]);
    expect(l[0]).not.toBe('avoidable');
  });

  it('validate_diagram followed by a render of a different source is not avoidable', () => {
    const l = labels([
      { tool: mcp('validate_diagram'), input: { source: 'a' } },
      { tool: mcp('render_diagram'), input: { source: 'b' } },
    ]);
    expect(l[0]).not.toBe('avoidable');
  });
});

describe('labelCalls: diagram_catalog', () => {
  const cat = (kind: string): Step => ({ tool: mcp('diagram_catalog'), input: { kind } });

  it('wrong when the kind is in knownKinds', () => {
    expect(labels([cat('sequence')], { knownKinds: ['sequence', 'er'] })[0]).toBe('wrong');
  });

  it('not wrong for an unknown kind, or without knownKinds', () => {
    expect(labels([cat('gantt')], { knownKinds: ['sequence'] })[0]).not.toBe('wrong');
    expect(labels([cat('sequence')])[0]).not.toBe('wrong');
  });
});

describe('labelCalls: defaults and purity', () => {
  it('local tools are right by default: Edit, Write, plan tools, Bash build', () => {
    const l = labels([
      edit('/a'),
      write('/b'),
      { tool: 'TodoWrite', input: { todos: [] } },
      bash('npm run check'),
    ]);
    expect(l).toEqual(['right', 'right', 'right', 'right']);
  });

  it('a lone Glob that no rule places is unplaced', () => {
    expect(labels([{ tool: 'Glob', input: { pattern: '*.md' } }])).toEqual(['unplaced']);
  });

  it('returns a new array and does not mutate the input calls', () => {
    const calls = readCalls(transcript([analyze(), read('/a')]), []);
    const before = JSON.stringify(calls);
    const out = labelCalls(calls);
    expect(out).not.toBe(calls);
    expect(JSON.stringify(calls)).toBe(before);
    expect(out).toHaveLength(2);
    expect(out[0]).not.toBe(calls[0]);
  });

  it('empty input gives empty output; labels are deterministic', () => {
    expect(labelCalls([])).toEqual([]);
    const calls = readCalls(transcript([read('/a'), read('/a'), analyze()]), []);
    expect(JSON.stringify(labelCalls(calls))).toBe(JSON.stringify(labelCalls(calls)));
  });
});
