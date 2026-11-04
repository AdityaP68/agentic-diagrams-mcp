import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { labelCalls } from '../../scripts/trace/label.ts';
import { readPrompts } from '../../scripts/trace/prompts.ts';
import { readCalls } from '../../scripts/trace/read.ts';
import { renderReport } from '../../scripts/trace/report.ts';
import { stageSplit } from '../../scripts/trace/stages.ts';
import { findRedundancy } from '../../scripts/trace/redundant.ts';
import { markUsed } from '../../scripts/trace/used.ts';
import {
  assistantLine,
  jsonl,
  read,
  resultLine,
  sub,
  transcript,
} from '../helpers/trace-fixtures.ts';

const good = transcript([{ ...read('/r/good.ts'), result: 'fine' }]);

const hostile: string[] = [
  'not json at all',
  '{"type":"assistant"',
  '{}',
  'null',
  '[]',
  '"a string"',
  '42',
  '{"type":"assistant"}',
  '{"type":"assistant","message":null}',
  '{"type":"assistant","message":{"content":"text"}}',
  '{"type":"assistant","requestId":5,"message":{"content":[{"type":"tool_use"}]}}',
  '{"type":"assistant","message":{"content":[{"type":"tool_use","id":1,"name":{},"input":[]}],"usage":"x"}}',
  '{"type":"assistant","requestId":"r","message":{"content":[null,1,"x",{"type":"tool_use","id":"q","name":"Read","input":null}],"usage":{"output_tokens":"NaN"}}}',
  '{"type":"user","message":{"content":[{"type":"tool_result"}]}}',
  '{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"nope","content":{"x":1}}]}}',
  '{"type":"user","message":null}',
  '{"type":"user","timestamp":"not a date","message":{"content":"owner"}}',
  '{"type":"assistant","requestId":"__proto__","message":{"content":[{"type":"tool_use","id":"__proto__","name":"__proto__","input":{"__proto__":{"x":1},"constructor":2}}]}}',
  '\u0000\u0001 ‮',
  '{"a":' + '['.repeat(5000) + ']'.repeat(5000) + '}',
];

describe('hostile input never throws', () => {
  it('every hostile line, alone and with a good transcript', () => {
    for (const h of hostile) {
      expect(() => readCalls(h, [])).not.toThrow();
      expect(() => readPrompts(h, [])).not.toThrow();
      expect(() => readPrompts(h, [], { inputs: 'all' })).not.toThrow();
      const calls = readCalls(good + h + '\n' + good, [sub('a.jsonl', h, h)]);
      expect(() => renderReport(markUsed(labelCalls(calls), []), readPrompts(h, []))).not.toThrow();
    }
  });

  it('a good call survives hostile neighbours', () => {
    const calls = readCalls(hostile.join('\n') + '\n' + good + hostile.join('\n'), []);
    expect(calls.some((c) => c.target === '/r/good.ts' && c.resultBytes === 4)).toBe(true);
  });

  it('empty and whitespace-only inputs give nothing', () => {
    expect(readCalls('', [])).toEqual([]);
    expect(readCalls('\n\n  \n', [])).toEqual([]);
    expect(readPrompts('', [])).toEqual([]);
    expect(stageSplit([])).toEqual([]);
    expect(findRedundancy([])).toEqual([]);
  });

  it('a huge line (several MB) does not throw', () => {
    const big = jsonl([
      assistantLine({
        requestId: 'r',
        tsMs: 0,
        tools: [
          { id: 't', name: 'Read', input: { file_path: '/big', pad: 'x'.repeat(5_000_000) } },
        ],
      }),
      resultLine({ toolUseId: 't', tsMs: 1, text: 'y'.repeat(3_000_000) }),
    ]);
    const calls = readCalls(big, []);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.resultBytes).toBe(3_000_000);
    expect(() => readPrompts(big, [], { inputs: 'all' })).not.toThrow();
  });

  it('a subagent with bad meta fields and garbage text does not throw', () => {
    const weird = {
      name: 'a.jsonl',
      text: 'garbage',
      meta: { description: 5 as unknown as string },
    };
    expect(() => readCalls(good, [weird])).not.toThrow();
    expect(() => readPrompts(good, [weird])).not.toThrow();
  });

  it('prototype-polluting keys in tool input leave Object.prototype clean', () => {
    readCalls(hostile.join('\n'), []);
    readPrompts(hostile.join('\n'), [], { inputs: 'all' });
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });

  it('property: arbitrary text lines never throw', () => {
    fc.assert(
      fc.property(fc.array(fc.string({ maxLength: 200 }), { maxLength: 20 }), (lines) => {
        const text = lines.join('\n');
        const calls = readCalls(text, [sub('a.jsonl', lines[0] ?? null, text)]);
        renderReport(markUsed(labelCalls(calls), lines), readPrompts(text, []));
      }),
    );
  });

  it('property: arbitrary JSON values as lines never throw', () => {
    fc.assert(
      fc.property(fc.array(fc.jsonValue(), { maxLength: 15 }), (vals) => {
        const text = vals.map((v) => JSON.stringify(v)).join('\n');
        const calls = readCalls(text, []);
        findRedundancy(calls);
        stageSplit(calls);
        readPrompts(text, [], { inputs: 'all' });
      }),
    );
  });
});

describe('determinism', () => {
  const main = transcript([read('/a'), read('/a'), { tool: 'Grep', input: { pattern: 'x' } }], {
    ownerFirst: 'go',
  });
  const subs = [
    sub('b.jsonl', 'docs reviewer', transcript([read('/a')], { prefix: 'b' })),
    sub('a.jsonl', 'page writer', transcript([read('/b')], { prefix: 'a' })),
  ];

  it('same input gives byte-identical calls, prompts and report', () => {
    const run = () => {
      const calls = markUsed(labelCalls(readCalls(main, subs)), ['/a']);
      const prompts = readPrompts(main, subs, { inputs: 'all' });
      return (
        JSON.stringify([calls, prompts, findRedundancy(calls), stageSplit(calls)]) +
        renderReport(calls, prompts)
      );
    };
    expect(run()).toBe(run());
  });

  it('subagent array order does not change the output', () => {
    expect(JSON.stringify(readCalls(main, subs))).toBe(
      JSON.stringify(readCalls(main, [...subs].reverse())),
    );
  });
});
