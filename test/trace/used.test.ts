import { describe, expect, it } from 'vitest';
import { markUsed } from '../../scripts/trace/used.ts';
import { mkCalls } from '../helpers/trace-fixtures.ts';

const calls = () =>
  mkCalls([
    { tool: 'Read', target: '/r/cited.ts' },
    { tool: 'Read', target: '/r/not-cited.ts' },
    { tool: 'Write', target: '/r/docs/page.md' },
    { tool: 'mcp__diagram-mcp__analyze_imports', target: 'mcp__diagram-mcp__analyze_imports' },
    { tool: 'Bash', target: null },
  ]);

describe('markUsed', () => {
  it('without a delivered list every call is used: null', () => {
    expect(markUsed(calls(), null).map((c) => c.used)).toEqual([null, null, null, null, null]);
  });

  it('a call is used when its target is in the delivered list; others false', () => {
    const out = markUsed(calls(), ['/r/cited.ts']);
    expect(out.map((c) => c.used)).toEqual([true, false, false, false, false]);
  });

  it('a Write of a delivered file is used', () => {
    expect(markUsed(calls(), ['/r/docs/page.md'])[2]!.used).toBe(true);
  });

  it('an empty delivered list (given) marks everything false, not null', () => {
    expect(markUsed(calls(), []).map((c) => c.used)).toEqual([false, false, false, false, false]);
  });

  it('null targets are never used', () => {
    expect(markUsed(calls(), ['null', ''])[4]!.used).toBe(false);
  });

  it('does not mutate its input and keeps order and other fields', () => {
    const input = calls();
    const before = JSON.stringify(input);
    const out = markUsed(input, ['/r/cited.ts']);
    expect(JSON.stringify(input)).toBe(before);
    expect(out.map((c) => c.seq)).toEqual(input.map((c) => c.seq));
    expect(out.map((c) => c.tool)).toEqual(input.map((c) => c.tool));
  });

  it('delivered entries are exact paths (no prefix matching)', () => {
    expect(markUsed(calls(), ['/r/cited'])[0]!.used).toBe(false);
  });
});
