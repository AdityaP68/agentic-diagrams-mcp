import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { classOf, sizeBand } from '../../scripts/trace/classify.ts';
import type { TaskClass } from '../../scripts/trace/types.ts';
import { mcp } from '../helpers/trace-fixtures.ts';

const TABLE: [string, TaskClass][] = [
  ['analyze_imports', 'code-structure'],
  ['analyze_calls', 'code-structure'],
  ['analyze_types', 'code-structure'],
  ['analyze_filesystem', 'code-structure'],
  ['analyze_infra', 'infra-config'],
  ['analyze_schema', 'infra-config'],
  ['analyze_openapi', 'infra-config'],
  ['analyze_bpmn', 'infra-config'],
  ['analyze_git', 'git-history'],
  ['transform_graph', 'graph-transform'],
  ['query_graph', 'graph-transform'],
  ['render_diagram', 'hand-drawn'],
  ['render_graph', 'hand-drawn'],
  ['render_data_structure', 'data-structure'],
  ['render_algorithm_trace', 'algorithm-trace'],
  ['export_mermaid', 'export-validate'],
  ['validate_diagram', 'export-validate'],
  ['diagram_catalog', 'catalog'],
];

describe('classOf', () => {
  it.each(TABLE)('mcp tool %s -> %s', (name, cls) => {
    expect(classOf(mcp(name))).toBe(cls);
  });

  it('works for another server name carrying the same base tool', () => {
    expect(classOf('mcp__plugin_diagram__analyze_imports')).toBe('code-structure');
  });

  it('everything else is other', () => {
    for (const t of [
      'Read',
      'Bash',
      'Edit',
      'Write',
      'Grep',
      'Agent',
      '',
      'mcp__other__search',
      'mcp__diagram-mcp__unknown_tool',
      'mcp__diagram-mcp__',
      'mcp__diagram-mcp__analyze_imports_extra',
      'mcp__diagram-mcp__ANALYZE_IMPORTS',
    ])
      expect(classOf(t), t).toBe('other');
  });

  it('hostile names do not hit Object.prototype members', () => {
    for (const t of [
      '__proto__',
      'constructor',
      'toString',
      'hasOwnProperty',
      mcp('__proto__'),
      mcp('constructor'),
    ])
      expect(classOf(t), t).toBe('other');
  });

  it('property: always returns one of the known classes and never throws', () => {
    const known = new Set<string>([...TABLE.map((t) => t[1]), 'other']);
    fc.assert(
      fc.property(fc.string(), (s) => known.has(classOf(s))),
      { numRuns: 200 },
    );
  });
});

describe('sizeBand', () => {
  it('null and NaN are unknown', () => {
    expect(sizeBand(null)).toBe('unknown');
    expect(sizeBand(Number.NaN)).toBe('unknown');
  });

  it('boundaries: 50 is small, 51 medium, 500 medium, 501 large', () => {
    expect(sizeBand(0)).toBe('small');
    expect(sizeBand(1)).toBe('small');
    expect(sizeBand(50)).toBe('small');
    expect(sizeBand(51)).toBe('medium');
    expect(sizeBand(500)).toBe('medium');
    expect(sizeBand(501)).toBe('large');
    expect(sizeBand(50_000)).toBe('large');
  });

  it('property: monotone bands', () => {
    const rank = { small: 0, medium: 1, large: 2 } as const;
    fc.assert(
      fc.property(fc.nat(100000), fc.nat(100000), (a, b) => {
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        const ra = rank[sizeBand(lo) as keyof typeof rank];
        const rb = rank[sizeBand(hi) as keyof typeof rank];
        expect(ra).toBeLessThanOrEqual(rb);
      }),
      { numRuns: 100 },
    );
  });
});
