// The trial counts failed calls of the diagram tools (the retries an agent had to make) and their error codes, so a
// trial can say how many were the caller's input and whether any was a server fault.
import { describe, expect, it } from 'vitest';
import { digest, errorCodeOf } from '../../scripts/trial/lib.mjs';

const use = (id: string, name: string) =>
  JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name }] } });
const result = (id: string, content: unknown, is_error = true) =>
  JSON.stringify({
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: id, is_error, content }] },
  });
const ours = 'mcp__diagram-mcp__render_graph';

describe('errorCodeOf', () => {
  it('reads the code of our structured errors and recognizes an SDK rejection', () => {
    expect(
      errorCodeOf([{ type: 'text', text: JSON.stringify({ error: { code: 'INVALID_INPUT' } }) }]),
    ).toBe('INVALID_INPUT');
    expect(errorCodeOf(JSON.stringify({ error: { code: 'INTERNAL' } }))).toBe('INTERNAL');
    expect(
      errorCodeOf('MCP error -32602: Input validation error: Invalid arguments for tool x'),
    ).toBe('INVALID_PARAMS');
    expect(errorCodeOf('something else')).toBe('UNKNOWN');
    expect(errorCodeOf(JSON.stringify({ error: { code: 'bad code' } }))).toBe('UNKNOWN');
    expect(errorCodeOf(undefined)).toBe('UNKNOWN');
  });
});

describe('digest counts failed diagram calls', () => {
  it('counts only failed calls of our tools, with their codes', () => {
    const lines = [
      use('a', ours),
      result('a', JSON.stringify({ error: { code: 'INVALID_INPUT' } })),
      use('b', ours),
      result('b', JSON.stringify({ ok: true }), false),
      use('c', 'Bash'),
      result('c', 'exit 1'),
      use('d', 'mcp__diagram-mcp__analyze_imports'),
      result('d', JSON.stringify({ error: { code: 'INTERNAL' } })),
    ];
    const d = digest(lines);
    expect(d.diagramCalls).toBe(3);
    expect(d.diagramErrors).toBe(2);
    expect(d.diagramErrorCodes).toEqual(['INVALID_INPUT', 'INTERNAL']);
  });

  it('is zero for a run that never called our tools', () => {
    const d = digest([use('c', 'Bash'), result('c', 'exit 1')]);
    expect(d.diagramErrors).toBe(0);
    expect(d.diagramErrorCodes).toEqual([]);
  });
});
