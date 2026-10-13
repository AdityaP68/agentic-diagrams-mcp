// A comparison matrix written with `values` (numbers) instead of `cells` (text) failed twice in the trial runs, on
// the same prompt. It is read as intended; every other mistake stays an error that names its path.
import { describe, expect, it } from 'vitest';
import { drawDiagram, validateCustomDiagram } from '../../src/diagrams/index.ts';
import { normalizeSpec } from '../../src/diagrams/spec-aliases.ts';
import { runRequest, requestStore } from '../../src/request-context.ts';

const asWritten = {
  title: 'ADR 12',
  columns: ['Database table', 'Message broker', 'In-memory timer'],
  rows: [
    { label: 'Reliability', values: [4, 5, 1] },
    { label: 'Cost', values: [4, 2, 5] },
  ],
};

describe('normalizeSpec for comparison-matrix', () => {
  it('reads values as cells and numbers as text, and says what it did', () => {
    const r = normalizeSpec('comparison-matrix', asWritten);
    expect((r.spec as { rows: unknown[] }).rows[0]).toEqual({
      label: 'Reliability',
      cells: ['4', '5', '1'],
    });
    expect(r.fixups).toEqual(['matrix-number-cells', 'matrix-values-as-cells']);
  });
  it('changes nothing when the spec is already right (same object)', () => {
    const ok = { columns: ['A'], rows: [{ label: 'r', cells: ['x'] }] };
    const r = normalizeSpec('comparison-matrix', ok);
    expect(r.spec).toBe(ok);
    expect(r.fixups).toEqual([]);
  });
  it('numbers in cells alone are written as text; other values are left for the validator to reject', () => {
    const r = normalizeSpec('comparison-matrix', {
      columns: ['A', 'B'],
      rows: [{ label: 'r', cells: [1.5, { x: 1 }] }],
    });
    expect((r.spec as { rows: { cells: unknown[] }[] }).rows[0]!.cells).toEqual(['1.5', { x: 1 }]);
    expect(r.fixups).toEqual(['matrix-number-cells']);
  });
  it('leaves a row with both values and cells, non-objects and other kinds alone; never mutates', () => {
    const both = { columns: ['A'], rows: [{ label: 'r', cells: ['x'], values: [1] }] };
    expect(normalizeSpec('comparison-matrix', both).spec).toBe(both);
    for (const v of [null, 3, 'x', [], { rows: 'no' }, { rows: [5, null] }])
      expect(normalizeSpec('comparison-matrix', v).fixups).toEqual([]);
    const frozen = JSON.stringify(asWritten);
    normalizeSpec('comparison-matrix', asWritten);
    expect(JSON.stringify(asWritten)).toBe(frozen);
    expect(normalizeSpec('swot', asWritten).spec).toBe(asWritten);
  });
  it('a hostile __proto__ key stays an own key and pollutes nothing', () => {
    const hostile = JSON.parse(
      '{"columns":["A"],"rows":[{"label":"r","values":["x"],"__proto__":{"y":1}}]}',
    );
    const r = normalizeSpec('comparison-matrix', hostile);
    expect(Object.hasOwn((r.spec as { rows: object[] }).rows[0]!, '__proto__')).toBe(true);
    expect(({} as Record<string, unknown>).y).toBeUndefined();
  });
});

describe('through the validator', () => {
  it('the spec as the agent wrote it now draws, and the fix-ups reach the request', () => {
    runRequest({ tool: 'render_diagram' }, () => {
      const v = validateCustomDiagram('comparison-matrix', asWritten);
      expect(v.valid).toBe(true);
      expect(requestStore()?.fixups).toEqual(['matrix-number-cells', 'matrix-values-as-cells']);
    });
    expect(drawDiagram('comparison-matrix', asWritten, 'light').svg).toContain('Reliability');
  });
  it('a wrong cell count is still an error that names the path', () => {
    const v = validateCustomDiagram('comparison-matrix', {
      columns: ['A', 'B'],
      rows: [{ label: 'r', values: [1] }],
    });
    expect(v.valid).toBe(false);
    if (!v.valid) expect(v.issues.map((i) => i.path).join(' ')).toContain('rows[0].cells');
  });
});

describe('data structure params', () => {
  it('a tree given its keys as values or insert is read as keys, and the call notes it', async () => {
    const { parseDsParams } = await import('../../src/ds/schema.ts');
    for (const field of ['values', 'insert', 'inserts']) {
      runRequest({ tool: 'render_data_structure' }, () => {
        const p = parseDsParams('bst', { [field]: [50, 30, 70] });
        expect(p.keys).toEqual([50, 30, 70]);
        expect(requestStore()?.fixups).toEqual([`ds-${field}-as-keys`]);
      });
    }
  });
  it('a list given its values as keys is read as values', async () => {
    const { parseDsParams } = await import('../../src/ds/schema.ts');
    expect(parseDsParams('array', { keys: [1, 2, 3] }).values).toEqual([1, 2, 3]);
  });
  it('leaves a structure that has both fields, or the right field already, alone', async () => {
    const { parseDsParams } = await import('../../src/ds/schema.ts');
    expect(() => parseDsParams('bst', { keys: [1], values: [2] })).toThrow();
    expect(parseDsParams('bst', { keys: [1, 2] }).keys).toEqual([1, 2]);
  });
  it('an unknown field now names the documented ones', async () => {
    const { parseDsParams } = await import('../../src/ds/schema.ts');
    try {
      parseDsParams('bst', { nodes: [1] });
      expect.unreachable();
    } catch (e) {
      const issue = (e as { issues: { expected: string }[] }).issues[0]!;
      expect(issue.expected).toBe('only these fields: keys, ops');
    }
  });
});
