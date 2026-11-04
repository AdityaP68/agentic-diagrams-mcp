import { describe, expect, it } from 'vitest';
import { labelCalls } from '../../scripts/trace/label.ts';
import { readPrompts } from '../../scripts/trace/prompts.ts';
import { readCalls } from '../../scripts/trace/read.ts';
import { renderReport } from '../../scripts/trace/report.ts';
import { markUsed } from '../../scripts/trace/used.ts';
import { mcp, sub, transcript, type Step } from '../helpers/trace-fixtures.ts';

const M = {
  prompt: 'PROMPTMARK-7f3a',
  result: 'RESULTMARK-91bc',
  fileBody: 'FILEBODYMARK-22de',
  edOld: 'EDOLDMARK-5501',
  edNew: 'EDNEWMARK-5502',
  cmd: 'CMDMARK-8890',
  pattern: 'PATTERNMARK-4417',
  owner: 'OWNERMARK-0001',
  mcpArg: 'MCPARGMARK-3321',
  err: 'ERRMARK-6600',
};

const steps: Step[] = [
  { tool: 'Agent', input: { description: 'docs reviewer', prompt: M.prompt }, result: M.result },
  { tool: 'Read', input: { file_path: '/r/a.ts' }, result: M.result },
  { tool: 'Write', input: { file_path: '/r/w.md', content: M.fileBody }, result: M.result },
  {
    tool: 'Edit',
    input: { file_path: '/r/e.md', old_string: M.edOld, new_string: M.edNew },
    result: M.result,
  },
  { tool: 'Bash', input: { command: `echo ${M.cmd}` }, result: M.result },
  { tool: 'Grep', input: { pattern: M.pattern }, result: M.result },
  { tool: mcp('analyze_imports'), input: { root: '/r', note: M.mcpArg }, result: M.result },
  { tool: 'Read', input: { file_path: '/r/bad.ts' }, result: M.err, error: true },
  { tool: 'Skill', input: { skill: 'code-docs', args: M.prompt + '-skill' }, result: M.result },
];

const main = transcript(steps, { ownerFirst: M.owner });
const subText = transcript(steps.slice(0, 2), { prefix: 's' });
const subs = [sub('a.jsonl', 'page writer', subText)];

describe('privacy: calls', () => {
  const calls = readCalls(main, subs);
  const delivered = markUsed(labelCalls(calls), ['/r/a.ts']);

  it('no prompt, result, body, command, pattern or owner text in any call', () => {
    const dump = JSON.stringify(delivered);
    for (const m of Object.values(M)) expect(dump).not.toContain(m);
  });

  it('the report contains no marker text either', () => {
    const report = renderReport(delivered, []);
    for (const m of Object.values(M)) expect(report).not.toContain(m);
  });

  it('call objects have only the contract keys', () => {
    for (const c of calls) {
      expect(Object.keys(c).sort()).toEqual(
        [
          'seq',
          'role',
          'stage',
          'tool',
          'argHash',
          'target',
          'resultBytes',
          'error',
          'tokens',
          'ms',
          'label',
          'used',
        ].sort(),
      );
    }
  });

  it('targets are only paths or MCP tool names', () => {
    const allowed = /^(\/[^\s]*|mcp__[A-Za-z0-9_-]+__[A-Za-z0-9_]+)$/;
    for (const c of calls) if (c.target !== null) expect(c.target).toMatch(allowed);
  });
});

describe('privacy: prompts', () => {
  const p = readPrompts(main, subs, { inputs: 'all' });
  const dump = JSON.stringify(p);

  it('prompt records do hold owner, Agent, Skill and MCP input text', () => {
    expect(dump).toContain(M.owner);
    expect(dump).toContain(M.prompt);
    expect(dump).toContain(M.prompt + '-skill');
    expect(dump).toContain(M.mcpArg);
  });

  it('Bash input only with inputs: all', () => {
    expect(dump).toContain(M.cmd);
    expect(JSON.stringify(readPrompts(main, subs))).not.toContain(M.cmd);
  });

  it('never copies Write/Edit bodies, result text or grep patterns', () => {
    for (const m of [M.fileBody, M.edOld, M.edNew, M.result, M.err, M.pattern])
      expect(dump).not.toContain(m);
    expect(dump).toContain('/r/w.md');
    expect(dump).toContain('/r/e.md');
  });
});
