// Conventions, errors and limits of the Mermaid text export (in-process).
import { describe, expect, it } from 'vitest';
import { DiagramError } from '../../src/errors.ts';
import { exportMermaid, type MermaidTypeId } from '../../src/mermaid/index.ts';
import { config } from '../helpers/m8-config.ts';

const run = (
  type: MermaidTypeId,
  spec: unknown,
  direction?: 'TB' | 'LR' | 'BT' | 'RL',
  cfg = config,
) => exportMermaid({ type, spec, direction, config: cfg });
const fail = (fn: () => unknown): DiagramError => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(DiagramError);
    return e as DiagramError;
  }
  throw new Error('expected a DiagramError');
};
const ir = (nodes: unknown[], edges: unknown[] = [], groups: unknown[] = []) => ({
  version: 1,
  nodes,
  edges,
  groups,
});
const lines = (text: string) => text.split('\n').slice(0, -1);

describe('limits are enforced and reported', () => {
  const tiny = { ...config, limits: { ...config.limits, maxNodes: 3, maxEdges: 3 } };

  it('node and edge caps (Graph IR and native specs): LIMIT_EXCEEDED with expected/got/hint', () => {
    const nodes = Array.from({ length: 4 }, (_, i) => ({ id: `n${i}` }));
    const e1 = fail(() => run('flowchart', ir(nodes), undefined, tiny));
    expect(e1.code).toBe('LIMIT_EXCEEDED');
    expect(e1.detail).toMatchObject({ expected: '<= 3', got: 4 });
    const e2 = fail(() =>
      run(
        'sequence',
        {
          participants: [{ id: 'a' }],
          messages: Array.from({ length: 4 }, () => ({ from: 'a', to: 'a', text: 'x' })),
        },
        undefined,
        tiny,
      ),
    );
    expect(e2.code).toBe('LIMIT_EXCEEDED');
    expect(e2.detail.hint).toBeTruthy();
    const e3 = fail(() =>
      run(
        'kanban',
        { columns: [{ title: 't', cards: Array.from({ length: 4 }, () => ({ text: 'c' })) }] },
        undefined,
        tiny,
      ),
    );
    expect(e3.code).toBe('LIMIT_EXCEEDED');
  });

  it('output line cap and output byte cap', () => {
    const big = { ...config, limits: { ...config.limits, maxNodes: 50_000, maxEdges: 200_000 } };
    const many = {
      participants: [{ id: 'a' }],
      messages: Array.from({ length: 100_000 }, () => ({ from: 'a', to: 'a', text: 'x' })),
    };
    const e1 = fail(() => run('sequence', many, undefined, big));
    expect(e1).toMatchObject({ code: 'LIMIT_EXCEEDED' });
    expect(e1.message).toMatch(/lines/);
    const tasks = Array.from({ length: 25_000 }, (_, i) => ({
      id: `t${i}`,
      label: 'w'.repeat(190),
      start: '2025-01-01',
      days: 1,
    }));
    const e2 = fail(() => run('gantt', { sections: [{ name: 's', tasks }] }, undefined, big));
    expect(e2).toMatchObject({ code: 'LIMIT_EXCEEDED' });
    expect(e2.message).toMatch(/output bytes/);
  });

  it('a spec with over a million values is refused before any schema work', () => {
    const e = fail(() => run('timeline', { events: Array.from({ length: 1_000_010 }, () => []) }));
    expect(e.code).toBe('LIMIT_EXCEEDED');
  });

  it('mind-map depth cap', () => {
    const chain = (n: number) =>
      ir(
        Array.from({ length: n }, (_, i) => ({ id: `n${i}` })),
        Array.from({ length: n - 1 }, (_, i) => ({ source: `n${i}`, target: `n${i + 1}` })),
      );
    expect(run('mind-map', chain(65)).validate.ok).toBe(true); // depth 64
    expect(fail(() => run('mind-map', chain(66))).code).toBe('LIMIT_EXCEEDED');
  });

  it('labels over 200 characters are truncated, reported and never silent', () => {
    const r = run('flowchart', ir([{ id: 'a', label: 'q'.repeat(500) }]));
    expect(r.truncated).toEqual(['labels']);
    expect(r.warnings).toContain('1 text(s) truncated to 200 characters');
    expect(r.text).toContain(`${'q'.repeat(197)}...`);
  });

  it('class members beyond 50 are dropped and reported', () => {
    const attrs = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`field:f${i}`, 'int']));
    const r = run('class-diagram', ir([{ id: 'A', attrs }]));
    expect(r.truncated).toEqual(['members']);
    expect(lines(r.text).filter((l) => l.includes('n0 : '))).toHaveLength(50);
  });

  it('warns when the output exceeds Mermaid defaults (maxTextSize, maxEdges)', () => {
    const nodes = Array.from({ length: 600 }, (_, i) => ({
      id: `n${i}`,
      label: `Node number ${i} ${'padding '.repeat(8)}`,
    }));
    const edges = Array.from({ length: 599 }, (_, i) => ({
      source: `n${i}`,
      target: `n${i + 1}`,
      label: 'next',
    }));
    const r = run('flowchart', ir(nodes, edges));
    expect(r.warnings.join('|')).toMatch(/maxTextSize/);
    expect(r.warnings.join('|')).toMatch(/maxEdges/);
  });

  it('is fast at the configured maximum (2,000 nodes, 20,000 edges, groups)', () => {
    const nodes = Array.from({ length: 2_000 }, (_, i) => ({
      id: `n${i}`,
      label: `Label ${i}`,
      group: `g${i % 20}`,
    }));
    const edges = Array.from({ length: 20_000 }, (_, i) => ({
      source: `n${(i * 7) % 2000}`,
      target: `n${(i * 13 + 1) % 2000}`,
      label: `e${i}`,
    }));
    const groups = Array.from({ length: 20 }, (_, i) => ({
      id: `g${i}`,
      ...(i > 0 ? { parent: `g${i - 1}` } : {}),
    }));
    for (const type of ['flowchart', 'state-machine', 'class-diagram', 'c4-container'] as const) {
      const t0 = Date.now();
      const r = run(type, ir(nodes, edges, groups));
      expect(r.validate.ok).toBe(true);
      expect(Date.now() - t0).toBeLessThan(5_000);
    }
  });

  it('group nesting at the schema limit (32) works', () => {
    const groups = Array.from({ length: 32 }, (_, i) => ({
      id: `g${i}`,
      ...(i > 0 ? { parent: `g${i - 1}` } : {}),
    }));
    const r = run('flowchart', ir([{ id: 'a', group: 'g31' }], [], groups));
    expect(r.validate.ok).toBe(true);
    expect(lines(r.text).filter((l) => l.trim() === 'end')).toHaveLength(32);
  });
});

describe('Graph IR conventions', () => {
  it('flowchart: shapes, edge styles, undirected graphs, empty groups omitted', () => {
    const r = run('flowchart', {
      ...ir(
        [
          { id: 'a', kind: 'decision' },
          { id: 'b', kind: 'database' },
          { id: 'c', group: 'g1' },
        ],
        [
          { source: 'a', target: 'b', kind: 'thick' },
          { source: 'b', target: 'c', kind: 'dashed', label: 'x' },
        ],
        [{ id: 'g1' }, { id: 'g2' }],
      ),
      directed: false,
    });
    expect(r.text).toContain('n0{"a"}');
    expect(r.text).toContain('n1[("b")]');
    expect(r.text).toContain('n0 === n1');
    expect(r.text).toContain('n1 -.-|"x"| n2');
    expect(r.text).not.toContain('s1');
    expect(r.warnings).toContain('1 empty group(s) omitted');
  });

  it('state-machine: pseudo states, wrong-direction start, composite scope', () => {
    const r = run(
      'state-machine',
      ir(
        [
          { id: 's', kind: 'start' },
          { id: 'a' },
          { id: 'in', group: 'G' },
          { id: 'out', group: 'G' },
          { id: 'e', kind: 'end' },
          { id: 's2', kind: 'start' },
        ],
        [
          { source: 's', target: 'a' },
          { source: 'a', target: 'in' },
          { source: 'in', target: 'out', label: 'go' },
          { source: 'out', target: 'e' },
          { source: 'a', target: 's2' },
        ],
        [{ id: 'G', label: 'Grp' }],
      ),
    );
    expect(r.text).toContain('    [*] --> n1');
    expect(r.text).toContain('        n2 --> n3 : go'); // inside the composite
    expect(r.text).toContain('    n3 --> [*]');
    expect(r.text).toContain('state "s2" as n5'); // start with an incoming edge is an ordinary state
    expect(r.warnings.join('|')).toMatch(/wrong direction/);
  });

  it('state-machine: transition between composites is emitted at the common ancestor', () => {
    const r = run(
      'state-machine',
      ir(
        [
          { id: 'a', group: 'A' },
          { id: 'b', group: 'B' },
        ],
        [{ source: 'a', target: 'b' }],
        [{ id: 'A' }, { id: 'B' }],
      ),
    );
    expect(lines(r.text).at(-1)).toBe('    n0 --> n1');
  });

  it('class-diagram: relation operators, stereotypes, nested group flattening', () => {
    const r = run(
      'class-diagram',
      ir(
        [{ id: 'P', kind: 'interface' }, { id: 'C', group: 'in' }, { id: 'D' }],
        [
          { source: 'C', target: 'P', kind: 'extends' },
          { source: 'D', target: 'C', kind: 'composition' },
          { source: 'D', target: 'P', kind: 'whatever' },
        ],
        [{ id: 'out' }, { id: 'in', parent: 'out' }],
      ),
    );
    expect(r.text).toContain('n0 <|-- n1');
    expect(r.text).toContain('n2 *-- n1');
    expect(r.text).toContain('n2 --> n0');
    expect(r.text).toContain('<<interface>> n0');
    expect(r.text).toContain('namespace g0 {');
    expect(r.warnings.join('|')).toMatch(/flattened/);
  });

  it('c4: unknown kinds fall back by level and are reported; boundaries nest', () => {
    const r = run(
      'c4-container',
      ir(
        [
          { id: 'a', kind: 'nonsense' },
          { id: 'b', group: 'in', attrs: { description: 'd' } },
        ],
        [{ source: 'a', target: 'b' }],
        [
          { id: 'out', attrs: { boundary: 'system' } },
          { id: 'in', parent: 'out', attrs: { boundary: 'container' } },
        ],
      ),
    );
    expect(r.text).toContain('Container(e0, "a")');
    expect(r.text).toContain('System_Boundary(b0, "out") {');
    expect(r.text).toContain('        Container_Boundary(b1, "in") {');
    expect(r.text).toContain('Rel(e0, e1, "")');
    expect(r.warnings.join('|')).toMatch(/unknown or missing kind/);
  });

  it('mind-map: exactly one root, tree only', () => {
    const two = fail(() => run('mind-map', ir([{ id: 'a' }, { id: 'b' }])));
    expect(two.code).toBe('INVALID_INPUT');
    expect(two.detail.hint).toBeTruthy();
    const parents = fail(() =>
      run(
        'mind-map',
        ir(
          [{ id: 'r' }, { id: 'a' }, { id: 'b' }],
          [
            { source: 'r', target: 'a' },
            { source: 'r', target: 'b' },
            { source: 'a', target: 'b' },
          ],
        ),
      ),
    );
    expect(parents.message).toMatch(/more than one parent/);
    const cycle = fail(() =>
      run(
        'mind-map',
        ir(
          [{ id: 'r' }, { id: 'a' }, { id: 'b' }],
          [
            { source: 'a', target: 'b' },
            { source: 'b', target: 'a' },
            { source: 'r', target: 'r' },
          ].slice(0, 2),
        ),
      ),
    );
    expect(cycle.code).toBe('INVALID_INPUT');
  });

  it('invalid Graph IR is INVALID_INPUT with a path', () => {
    const e = fail(() =>
      run('flowchart', {
        version: 1,
        nodes: [{ id: 'a' }],
        edges: [{ source: 'a', target: 'zz' }],
      }),
    );
    expect(e).toMatchObject({ code: 'INVALID_INPUT', detail: { path: 'edges[0].target' } });
  });

  it('direction is ignored (with a warning) for types that have none', () => {
    const r = run('sequence', { participants: [{ id: 'a' }], messages: [] }, 'LR');
    expect(r.warnings).toContain('direction is ignored for sequence');
    expect(run('flowchart', ir([{ id: 'a' }]), 'BT').text.startsWith('flowchart BT\n')).toBe(true);
  });
});

describe('native spec rules', () => {
  it('rejects unknown keys and unresolved references with a path', () => {
    expect(
      fail(() => run('sequence', { participants: [{ id: 'a' }], messages: [], extra: 1 })).code,
    ).toBe('INVALID_INPUT');
    const e1 = fail(() =>
      run('sequence', {
        participants: [{ id: 'a' }],
        messages: [{ from: 'a', to: 'zz', text: 'x' }],
      }),
    );
    expect(e1.detail.path).toBe('messages[0].to');
    const e2 = fail(() =>
      run('sequence', {
        participants: [{ id: 'a' }],
        messages: [],
        notes: [{ over: ['a', 'q'], text: 'x' }],
      }),
    );
    expect(e2.detail.path).toBe('notes[0].over[1]');
    const e3 = fail(() =>
      run('er-diagram', {
        entities: [{ id: 'a' }],
        relationships: [{ from: 'a', to: 'b', fromCardinality: 'one', toCardinality: 'one' }],
      }),
    );
    expect(e3.detail.path).toBe('relationships[0].to');
    expect(
      fail(() => run('sequence', { participants: [{ id: 'a' }, { id: 'a' }], messages: [] }))
        .message,
    ).toMatch(/duplicate/);
  });

  it('sequence: arrows, self messages, note placement, clamped notes', () => {
    const r = run('sequence', {
      participants: [{ id: 'a' }, { id: 'b' }],
      messages: [
        { from: 'a', to: 'b', text: 'one' },
        { from: 'b', to: 'b', text: 'two', kind: 'reply' },
        { from: 'b', to: 'a', text: '', kind: 'async' },
      ],
      notes: [
        { over: 'a', text: 'N1', afterMessage: 0 },
        { over: ['a', 'b'], text: 'N2', afterMessage: 99 },
      ],
    });
    expect(lines(r.text).slice(3)).toEqual([
      '    p0->>p1: one',
      '    Note over p0: N1',
      '    p1-->>p1: two',
      '    p1-)p0: #8230;',
      '    Note over p0,p1: N2',
    ]);
    expect(r.warnings.join('|')).toMatch(/afterMessage beyond/);
  });

  it('gantt: date and range validation, end wins over days', () => {
    const task = (extra: object) => ({
      sections: [{ name: 's', tasks: [{ id: 't', label: 'l', start: '2025-01-10', ...extra }] }],
    });
    expect(fail(() => run('gantt', task({ start: '2025-02-30' }))).code).toBe('INVALID_INPUT');
    expect(fail(() => run('gantt', task({ end: '2025-01-09' }))).detail.path).toBe(
      'sections[0].tasks[0].end',
    );
    expect(fail(() => run('gantt', { sections: [{ name: 's', tasks: [] }] })).code).toBe(
      'INVALID_INPUT',
    );
    const both = run('gantt', task({ end: '2025-01-12', days: 7 }));
    expect(both.text).toContain(':t0, 2025-01-10, 2025-01-12');
    expect(both.warnings.join('|')).toMatch(/both end and days/);
    expect(run('gantt', task({})).text).toContain(':t0, 2025-01-10, 1d');
    expect(
      fail(() =>
        run('gantt', {
          sections: [
            {
              name: 's',
              tasks: [
                { id: 'x', label: 'a', start: '2025-01-01' },
                { id: 'x', label: 'b', start: '2025-01-01' },
              ],
            },
          ],
        }),
      ).message,
    ).toMatch(/duplicate task id/);
  });

  it('roadmap accepts the gantt or the timeline shape', () => {
    expect(run('roadmap', { events: [{ label: '2025', text: 'x' }] }).mermaidType).toBe('timeline');
    expect(
      run('roadmap', {
        sections: [{ name: 's', tasks: [{ id: 'a', label: 'x', start: '2025-01-01' }] }],
      }).mermaidType,
    ).toBe('gantt');
    expect(fail(() => run('roadmap', { nope: 1 })).code).toBe('INVALID_INPUT');
  });

  it('er-diagram: cardinality tokens and identifier sanitizing', () => {
    const card = ['one', 'zero-or-one', 'zero-or-more', 'one-or-more'] as const;
    const rels = card.flatMap((a) =>
      card.map((b) => ({ from: 'a', to: 'a', fromCardinality: a, toCardinality: b })),
    );
    const r = run('er-diagram', {
      entities: [
        { id: 'a', attributes: [{ type: 'varchar(255)', name: '1st name', keys: ['FK', 'PK'] }] },
      ],
      relationships: rels,
    });
    expect(lines(r.text)).toContain('        varchar_255_ _1st_name PK, FK');
    const toks = lines(r.text)
      .filter((l) => l.includes(' : '))
      .map((l) => l.trim().split(' ')[1]);
    expect(toks).toContain('||--||');
    expect(toks).toContain('|o--o|');
    expect(toks).toContain('}o--o{');
    expect(toks).toContain('}|--|{');
    expect(r.warnings.join('|')).toMatch(/sanitized/);
  });

  it('quadrant: numbers are rounded to 4 decimals and stay in [0, 1]', () => {
    const r = run('quadrant-chart', { points: [{ label: 'p', x: 0.123456789, y: 1 }] });
    expect(r.text).toContain('p: [0.1235, 1]');
    expect(fail(() => run('quadrant-chart', { points: [{ label: 'p', x: 1.5, y: 0 }] })).code).toBe(
      'INVALID_INPUT',
    );
  });

  it('git-graph: semantic rules', () => {
    const step = (...s: object[]) => ({ steps: [{ op: 'commit', id: 'a' }, ...s] });
    const code = (spec: unknown) => fail(() => run('git-graph', spec));
    expect(code({ steps: [{ op: 'branch', name: 'x' }] }).detail.path).toBe('steps[0].op');
    expect(code(step({ op: 'branch', name: 'bad name' })).code).toBe('INVALID_INPUT');
    expect(code(step({ op: 'branch', name: 'commit' })).message).toMatch(/reserved/);
    expect(code(step({ op: 'branch', name: 'main' })).message).toMatch(/already exists/);
    expect(code(step({ op: 'checkout', name: 'nope' })).detail.path).toBe('steps[1].name');
    expect(code(step({ op: 'merge', branch: 'main' })).message).toMatch(/itself/);
    expect(
      code(
        step(
          { op: 'branch', name: 'dev' },
          { op: 'checkout', name: 'main' },
          { op: 'merge', branch: 'dev' },
        ),
      ).message,
    ).toMatch(/nothing to merge/);
    expect(code(step({ op: 'cherry-pick', id: 'a' })).message).toMatch(/current branch/);
    expect(code(step({ op: 'cherry-pick', id: 'zz' })).message).toMatch(/unknown commit/);
    expect(code(step({ op: 'commit', id: 'a' })).message).toMatch(/duplicate/);
    const ok = run(
      'git-graph',
      step({ op: 'branch', name: 'dev' }, { op: 'commit', id: 'a;b' }, { op: 'commit', id: 'a,b' }),
    );
    expect(ok.warnings.join('|')).toMatch(/collided/);
    expect(lines(ok.text).filter((l) => l.includes('commit id:'))).toEqual([
      '    commit id: "a"',
      '    commit id: "a,b"',
      '    commit id: "c3"',
    ]);
  });

  it('timeline/gantt/journey/quadrant: line-leading reserved words are guarded', () => {
    const r = run('user-journey', {
      sections: [{ name: 'section', tasks: [{ name: 'title', score: 3, actors: ['x'] }] }],
    });
    expect(r.text).toContain("        'title: 3: x");
    expect(run('quadrant-chart', { points: [{ label: 'x-axis', x: 0, y: 0 }] }).text).toContain(
      "'x-axis: [0, 0]",
    );
  });

  it('javascript: schemes never survive in unquoted contexts', () => {
    const r = run('c4-context', ir([{ id: 'a', attrs: { description: 'javascript:alert(1)' } }]));
    expect(r.text).not.toMatch(/javascript:/i);
    expect(r.text).toContain('javascript alert(1)');
  });

  it('class members: every visibility character is accepted, including #', () => {
    const attrs = {
      'field:#prot': 'int',
      'field:-priv': 'int',
      'field:~pkg': 'int',
      'method:#m(a)': 'void',
    };
    const r = run('class-diagram', ir([{ id: 'A', attrs }]));
    expect(lines(r.text).filter((l) => l.includes('n0 : '))).toEqual([
      '    n0 : #int prot',
      '    n0 : -int priv',
      '    n0 : ~int pkg',
      '    n0 : #m(a) void',
    ]);
  });

  it('git-graph steps are capped by maxNodes', () => {
    const tiny = { ...config, limits: { ...config.limits, maxNodes: 3 } };
    const steps = Array.from({ length: 4 }, (_, i) => ({ op: 'commit', id: `c${i}` }));
    const e = fail(() => run('git-graph', { steps }, undefined, tiny));
    expect(e).toMatchObject({ code: 'LIMIT_EXCEEDED', detail: { expected: '<= 3', got: 4 } });
  });

  it('review regressions: kanban parens, gantt keyword/date labels, git keyword branches, ER key prefixes', () => {
    const k = run('kanban', { columns: [{ title: 'To (do)', cards: [{ text: 'a) b' }] }] });
    expect(k.text).toContain('c0[To do]');
    expect(k.text).toContain('k0[a b]');
    const g = run('gantt', {
      sections: [
        {
          name: 's',
          tasks: ['topAxis', 'inclusiveEndDates x', '2024-05-01 release'].map((label, i) => ({
            id: `t${i}`,
            label,
            start: '2025-01-01',
          })),
        },
      ],
    });
    expect(lines(g.text).filter((l) => l.startsWith("        '"))).toHaveLength(3);
    const gitSteps = (name: string) => ({ steps: [{ op: 'commit' }, { op: 'branch', name }] });
    for (const name of ['title', 'accTitle', 'accDescr', 'options'])
      expect(fail(() => run('git-graph', gitSteps(name))).message).toMatch(/reserved/);
    const er = run('er-diagram', {
      entities: [{ id: 'a', attributes: [{ type: 'PKG', name: 'pk_id' }] }],
    });
    expect(er.text).toContain('_PKG _pk_id');
  });

  it('state-machine warns about pseudo nodes in groups and dropped pseudo labels', () => {
    const r = run(
      'state-machine',
      ir(
        [
          { id: 's', kind: 'start', group: 'G' },
          { id: 'a' },
          { id: 'f', kind: 'fork', label: 'X' },
        ],
        [
          { source: 's', target: 'a' },
          { source: 'a', target: 'f' },
        ],
        [{ id: 'G' }],
      ),
    );
    expect(r.warnings.join('|')).toMatch(/inside a group/);
    expect(r.warnings.join('|')).toMatch(/fork\/join node label/);
  });

  it('the output byte cap stops generation early', () => {
    const big = { ...config, limits: { ...config.limits, maxNodes: 50_000, maxEdges: 200_000 } };
    const nodes = Array.from({ length: 2_000 }, (_, i) => ({
      id: `n${i}`,
      label: '😀'.repeat(150),
    }));
    const edges = Array.from({ length: 20_000 }, (_, i) => ({
      source: `n${i % 2000}`,
      target: `n${(i + 1) % 2000}`,
      label: '😀'.repeat(150),
    }));
    const t0 = Date.now();
    expect(fail(() => run('flowchart', ir(nodes, edges), undefined, big)).message).toMatch(
      /output bytes/,
    );
    expect(Date.now() - t0).toBeLessThan(3_000);
  });
});
