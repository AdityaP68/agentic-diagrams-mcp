import { describe, expect, it } from 'vitest';
import { readCalls } from '../../scripts/trace/read.ts';
import { readPrompts } from '../../scripts/trace/prompts.ts';
import {
  analyze,
  assistantLine,
  bash,
  jsonl,
  mcp,
  ownerLine,
  resultLine,
  sub,
  transcript,
  type Step,
} from '../helpers/trace-fixtures.ts';

const agent = (description: string, prompt: string): Step => ({
  tool: 'Agent',
  input: { description, prompt, subagent_type: 'general' },
});

describe('readPrompts: kinds', () => {
  it('owner message (string content) is a user record from owner to main, no call link', () => {
    const p = readPrompts(transcript([], { ownerFirst: 'please document the repo' }), []);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({
      kind: 'user',
      from: 'owner',
      to: 'main',
      callHash: null,
      text: 'please document the repo',
      chars: 'please document the repo'.length,
    });
    expect(p[0]!.ts).toMatch(/^2026-11-04T10:00:00/);
    expect(p[0]!.hash).toMatch(/^[0-9a-f]{12}$/);
  });

  it('owner message given as text blocks is also recorded', () => {
    const p = readPrompts(jsonl([ownerLine('block text here', 0, true)]), []);
    expect(p.map((x) => [x.kind, x.text])).toEqual([['user', 'block text here']]);
  });

  it('tool_result user lines are not owner messages', () => {
    const text = jsonl([
      assistantLine({
        requestId: 'r',
        tsMs: 0,
        tools: [{ id: 't', name: 'Read', input: { file_path: '/a' } }],
      }),
      resultLine({ toolUseId: 't', tsMs: 5, text: 'RESULT-TEXT' }),
    ]);
    expect(readPrompts(text, [], { inputs: 'all' }).filter((x) => x.kind === 'user')).toEqual([]);
  });

  it('Agent call prompt: agent-task from main to the description, linked to the call hash', () => {
    const main = transcript([agent('docs reviewer', 'Review the pages. Be strict.')]);
    const p = readPrompts(main, []);
    const call = readCalls(main, [])[0]!;
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({
      kind: 'agent-task',
      from: 'main',
      to: 'docs reviewer',
      text: 'Review the pages. Be strict.',
      callHash: call.argHash,
    });
  });

  it('SendMessage: agent-message with the message text', () => {
    const main = transcript([
      { tool: 'SendMessage', input: { to: 'docs reviewer', message: 'Round two: check pages' } },
    ]);
    const p = readPrompts(main, []);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ kind: 'agent-message', from: 'main', to: 'docs reviewer' });
    expect(p[0]!.text).toContain('Round two: check pages');
  });

  it('Skill call: skill-args record with the args', () => {
    const main = transcript([
      { tool: 'Skill', input: { skill: 'code-docs', args: 'build pages for src/imports' } },
    ]);
    const p = readPrompts(main, []);
    expect(p).toHaveLength(1);
    expect(p[0]!.kind).toBe('skill-args');
    expect(p[0]!.text).toContain('build pages for src/imports');
  });

  it('MCP tool input is recorded by default as tool-input, verbatim, linked by hash', () => {
    const main = transcript([
      { tool: mcp('analyze_imports'), input: { root: '/repo/src', depth: 3 } },
    ]);
    const p = readPrompts(main, []);
    const call = readCalls(main, [])[0]!;
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ kind: 'tool-input', from: 'main', callHash: call.argHash });
    expect(p[0]!.text).toContain('/repo/src');
    expect(p[0]!.chars).toBe(p[0]!.text.length);
  });

  it('Bash inputs only with inputs: all', () => {
    const main = transcript([bash('git log --oneline -3')]);
    expect(readPrompts(main, [])).toEqual([]);
    expect(readPrompts(main, [], { inputs: 'mcp' })).toEqual([]);
    const all = readPrompts(main, [], { inputs: 'all' });
    expect(all).toHaveLength(1);
    expect(all[0]!.kind).toBe('tool-input');
    expect(all[0]!.text).toContain('git log --oneline -3');
  });

  it('Write and Edit: never the body; path kept; absent by default', () => {
    const main = transcript([
      { tool: 'Write', input: { file_path: '/r/docs/new.md', content: 'BODY-OF-THE-FILE-WRITE' } },
      {
        tool: 'Edit',
        input: {
          file_path: '/r/docs/old.md',
          old_string: 'OLD-BODY-TEXT',
          new_string: 'NEW-BODY-TEXT',
        },
      },
    ]);
    expect(readPrompts(main, [])).toEqual([]);
    const all = readPrompts(main, [], { inputs: 'all' });
    expect(all).toHaveLength(2);
    const joined = JSON.stringify(all);
    expect(joined).toContain('/r/docs/new.md');
    expect(joined).toContain('/r/docs/old.md');
    for (const secret of ['BODY-OF-THE-FILE-WRITE', 'OLD-BODY-TEXT', 'NEW-BODY-TEXT']) {
      expect(joined).not.toContain(secret);
    }
  });

  it('plain Read/Grep inputs are not prompts, even with inputs: all? (only Bash/Edit/Write/MCP are)', () => {
    const main = transcript([{ tool: 'Read', input: { file_path: '/a' } }]);
    expect(readPrompts(main, [], { inputs: 'all' })).toEqual([]);
  });
});

describe('readPrompts: subagents, options, identity', () => {
  it('a subagent call is attributed to its description; its own first user line is not an owner message', () => {
    const s = sub(
      'a.jsonl',
      'page writer',
      transcript([analyze()], { prefix: 's', ownerFirst: 'You are the page writer. Task text.' }),
    );
    const p = readPrompts('', [s]);
    expect(p.filter((x) => x.kind === 'user')).toEqual([]);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ kind: 'tool-input', from: 'page writer' });
  });

  it('stage and task options are carried onto records; task defaults to null', () => {
    const main = transcript([agent('x', 'hello')]);
    expect(readPrompts(main, [])[0]!.task).toBeNull();
    const p = readPrompts(main, [], { task: 'docs-trace', stage: 'review' });
    expect(p[0]).toMatchObject({ task: 'docs-trace', stage: 'review' });
  });

  it('stage follows the role when no option is given', () => {
    const s = sub('a.jsonl', 'docs reviewer', transcript([analyze()], { prefix: 's' }));
    expect(readPrompts('', [s])[0]!.stage).toBe('review');
  });

  it('hash is a function of the text: same text same hash, different text differs', () => {
    const p = readPrompts(
      transcript([agent('a', 'same words'), agent('b', 'same words'), agent('c', 'other words')]),
      [],
    );
    expect(p[0]!.hash).toBe(p[1]!.hash);
    expect(p[2]!.hash).not.toBe(p[0]!.hash);
  });

  it('is deterministic (byte-identical) and independent of subagent input order', () => {
    const main = transcript([agent('a', 'one')], { ownerFirst: 'start' });
    const s1 = sub('a-1.jsonl', 'alpha', transcript([analyze()], { prefix: 'a' }));
    const s2 = sub('b-2.jsonl', 'beta', transcript([analyze('analyze_calls')], { prefix: 'b' }));
    const a = JSON.stringify(readPrompts(main, [s1, s2]));
    expect(JSON.stringify(readPrompts(main, [s2, s1]))).toBe(a);
    expect(JSON.stringify(readPrompts(main, [s1, s2]))).toBe(a);
  });
});
