/* eslint-disable @typescript-eslint/no-explicit-any */
// diagram_catalog guides, validate_diagram (all kinds), in process.
import { existsSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { guideFor, guideIndex } from '../../src/authoring/guides.ts';
import { AUTHORING_KINDS, validateAuthoring } from '../../src/authoring/validate.ts';
import { CATALOG } from '../../src/catalog.ts';
import { PLANNED, SUPPORT } from '../../src/catalog-tools.ts';
import { DiagramError } from '../../src/errors.ts';
import { makeRepo, setup, type Fixture } from '../helpers/m7b.ts';

let fx: Fixture | undefined;
afterEach(() => fx?.cleanup());
const cfg = () => {
  fx = makeRepo({}, 'm9a-');
  return setup(fx);
};

describe('diagram_catalog', () => {
  const supported = CATALOG.filter((c) => c.status === 'supported').map((c) => c.id);

  it.each(supported)(
    '%s: has a guide with markdown, its tools and a valid example when one is given',
    (id) => {
      const { config } = cfg();
      const g = guideFor(id);
      expect(g.markdown.length).toBeGreaterThan(50);
      expect(g.tools).toEqual(SUPPORT[id]!.tools);
      expect(g.type).toBe(id);
      // every type with an authored input format ships an example that validates (analyzers take a path instead)
      if (g.validateKind && !g.validateKind.startsWith('mermaid:'))
        expect(g.example, `${id}: no example for ${g.validateKind}`).toBeDefined();
      if (g.example !== undefined && g.validateKind) {
        const v = validateAuthoring(g.validateKind, g.example, config);
        expect(v.valid, `${id}: example does not validate as ${g.validateKind}`).toBe(true);
      }
    },
  );

  it('custom kinds always ship a validating example and name their validate kind', () => {
    const { config } = cfg();
    for (const id of [
      'sequence',
      'fishbone',
      'swot',
      'venn',
      'comparison-matrix',
      'timeline',
      'railroad',
      'two-by-two',
      'pyramid',
      'cycle',
      'gantt',
      'bar',
      'line',
      'area',
      'scatter',
      'pie',
      'donut',
      'histogram',
      'boxplot',
      'heatmap',
      'radar',
      'waterfall',
      'chart-funnel',
      'chart-treemap',
      'chart-sunburst',
      'sankey',
      'chord',
    ]) {
      const g = guideFor(id);
      expect(g.example, id).toBeDefined();
      expect(g.validateKind, id).toBe(id);
      expect(validateAuthoring(id, g.example, config).valid).toBe(true);
    }
  });

  it('Graph IR types with Mermaid notation lead with the Graph IR guide and offer the Mermaid variant', () => {
    for (const id of ['flowchart', 'state-machine', 'mind-map', 'c4-context']) {
      const g = guideFor(id);
      expect(g.guide, id).toBe('graph-ir');
      expect(g.validateKind, id).toBe('graph');
      expect(g.example, id).toBeDefined();
      expect(g.variants, id).toEqual(['mermaid']);
      expect(guideFor(id, 'mermaid').validateKind).toBe(`mermaid:${id}`);
    }
    for (const id of ['er-diagram', 'class-diagram', 'git-graph']) {
      expect(guideFor(id).variants, id).toEqual(['mermaid']);
      expect(guideFor(id, 'mermaid').validateKind, id).toBe(`mermaid:${id}`);
    }
    // the data structure called `graph` is not the Graph IR
    expect(guideFor('graph').validateKind).toBe('ds:graph');
  });

  it('validate paths are relative to the source the caller sent', () => {
    const { config } = cfg();
    let err: any;
    try {
      validateAuthoring('swot', { title: 'x', strengths: 'no' }, config);
    } catch (e) {
      err = e;
    }
    expect(err.detail.path).not.toMatch(/^(spec|params)\b/);
    try {
      validateAuthoring('bst', { keys: 'x' }, config);
    } catch (e) {
      err = e;
    }
    expect(err.detail.path).not.toMatch(/^(spec|params)\b/);
  });

  it('offers the Mermaid variant for types with both forms and refuses it elsewhere', () => {
    expect(guideFor('sequence').variants).toEqual(['mermaid']);
    const m = guideFor('sequence', 'mermaid');
    expect(m.tools).toEqual(['export_mermaid']);
    expect(m.validateKind).toBe('mermaid:sequence');
    expect(() => guideFor('swot', 'mermaid')).toThrow(DiagramError);
  });

  it('planned types fail with NOT_IMPLEMENTED and the reason; unknown and path-like ids are INVALID_INPUT', () => {
    for (const id of Object.keys(PLANNED)) {
      let err: any;
      try {
        guideFor(id);
      } catch (e) {
        err = e;
      }
      expect(err?.code, id).toBe('NOT_IMPLEMENTED');
      expect(err.detail.hint).toContain(PLANNED[id]!.reason);
    }
    for (const bad of [
      'nope',
      '../../etc/passwd',
      'a/b',
      'swot.md',
      '',
      'x'.repeat(5000),
      '__proto__',
      'constructor',
      'SWOT',
    ]) {
      let err: any;
      try {
        guideFor(bad);
      } catch (e) {
        err = e;
      }
      expect(err?.code, bad.slice(0, 20)).toBe('INVALID_INPUT');
      expect(JSON.stringify(err.detail).length).toBeLessThan(600);
    }
  });

  it('lists every guide file once with the types it covers, and every listed guide exists', () => {
    const idx = guideIndex();
    const covered = idx.flatMap((g) => g.types).sort();
    expect(covered).toEqual(Object.keys(SUPPORT).sort());
    for (const g of idx)
      expect(
        existsSync(new URL(`../../docs/knowledge/syntax/${g.guide}.md`, import.meta.url)),
      ).toBe(true);
  });
});

describe('validate_diagram kinds', () => {
  it('knows every authoring kind and rejects unknown ones with a pointer', () => {
    const { config } = cfg();
    expect(AUTHORING_KINDS).toEqual(
      expect.arrayContaining(['graph', 'swot', 'bst', 'dp-table', 'mermaid:flowchart']),
    );
    for (const bad of ['', 'nope', 'mermaid:nope', 'mermaid:', '__proto__', 'x'.repeat(200)]) {
      expect(() => validateAuthoring(bad, {}, config), bad.slice(0, 10)).toThrow(
        /unknown kind|Invalid|invalid/i,
      );
    }
  });

  it('custom specs: valid passes, invalid returns path, expected and got', () => {
    const { config } = cfg();
    expect(validateAuthoring('swot', guideFor('swot').example, config)).toEqual({
      valid: true,
      kind: 'swot',
    });
    let err: any;
    try {
      validateAuthoring('swot', { title: 'x', strengths: 'not a list' }, config);
    } catch (e) {
      err = e;
    }
    expect(err.code).toBe('INVALID_INPUT');
    expect(err.detail).toMatchObject({ path: expect.any(String), expected: expect.any(String) });
  });

  it('data structures and traces: params are parsed and built (invariants hold), bad params are structured errors', () => {
    const { config } = cfg();
    expect(validateAuthoring('bst', { keys: [5, 3, 8] }, config)).toMatchObject({
      valid: true,
      kind: 'bst',
    });
    expect(validateAuthoring('heap', { type: 'max', values: [3, 9, 2] }, config).valid).toBe(true);
    for (const [kind, params] of [
      ['bst', { keys: 'x' }],
      ['bst', { keys: Array.from({ length: 500 }, (_, i) => i) }],
      ['stack', { ops: [{ op: 'explode' }] }],
      ['trie', {}],
    ] as const) {
      let err: any;
      try {
        validateAuthoring(kind, params, config);
      } catch (e) {
        err = e;
      }
      expect(['INVALID_INPUT', 'LIMIT_EXCEEDED'], kind).toContain(err?.code);
    }
    let own: any;
    try {
      validateAuthoring('bst', JSON.parse('{"__proto__":{"x":1},"keys":[1]}'), config);
    } catch (e) {
      own = e;
    }
    expect(own?.code).toBe('INVALID_INPUT');
  });

  it('mermaid specs: valid text export passes, a bad spec is a structured error', () => {
    const { config } = cfg();
    const g = {
      version: 1,
      nodes: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
      edges: [{ source: 'a', target: 'b' }],
    };
    expect(validateAuthoring('mermaid:flowchart', g, config)).toMatchObject({
      valid: true,
      kind: 'mermaid:flowchart',
    });
    expect(() => validateAuthoring('mermaid:flowchart', { version: 1 }, config)).toThrow(
      DiagramError,
    );
  });

  it('graph kind keeps its exact result shape', () => {
    const { config } = cfg();
    expect(validateAuthoring('graph', { version: 1, nodes: [{ id: 'a' }] }, config)).toEqual({
      valid: true,
      nodes: 1,
      edges: 0,
      groups: 0,
      unresolved: 0,
    });
  });
});
