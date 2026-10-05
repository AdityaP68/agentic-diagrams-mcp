/* eslint-disable @typescript-eslint/no-explicit-any */
// Schema strictness and hostile-input tests for the custom kit: every string leaf rejects hostile characters at
// its exact path, every object rejects unknown keys, limits are enforced, adversarial nesting never reaches zod.
import { describe, expect, it } from 'vitest';
import { pathStr } from '../../src/diagrams/common.ts';
import { validateCustomDiagram } from '../../src/diagrams/index.ts';
import { NESTED_VENN, SPECS } from '../fixtures/m6/specs.ts';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const all: [string, string, any][] = [
  ...Object.entries(SPECS).map(([k, s]): [string, string, any] => [k, k, s]),
  ['venn-nested', 'venn', NESTED_VENN],
];

type Path = (string | number)[];
function walk(v: unknown, path: Path, fn: (v: unknown, path: Path) => void): void {
  fn(v, path);
  if (Array.isArray(v)) v.forEach((x, i) => walk(x, [...path, i], fn));
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) walk(x, [...path, k], fn);
}
function setAt(root: any, path: Path, value: unknown): void {
  let cur = root;
  for (const p of path.slice(0, -1)) cur = cur[p];
  cur[path[path.length - 1]!] = value;
}
const cp = (...c: number[]) => String.fromCodePoint(...c);
const HOSTILE = [
  ['NUL', cp(0)],
  ['newline', cp(10)],
  ['ESC', cp(0x1b)],
  ['DEL', cp(0x7f)],
  ['C1', cp(0x85)],
  ['line separator', cp(0x2028)],
  ['paragraph separator', cp(0x2029)],
  ['RLO bidi override', cp(0x202e)],
  ['isolate', cp(0x2066)],
  ['zero-width space', cp(0x200b)],
  ['BOM', cp(0xfeff)],
  ['non-character', cp(0xffff)],
  ['lone high surrogate', String.fromCharCode(0xd800)],
  ['lone low surrogate', String.fromCharCode(0xdc00)],
] as const;

describe('every string leaf rejects hostile characters at its own path', () => {
  for (const [name, kind, spec] of all) {
    it(name, () => {
      expect(validateCustomDiagram(kind, spec).valid).toBe(true);
      const leaves: Path[] = [];
      walk(spec, [], (v, p) => {
        if (typeof v === 'string') leaves.push(p);
      });
      expect(leaves.length).toBeGreaterThan(5);
      for (const p of leaves)
        for (const [what, ch] of HOSTILE) {
          const s = clone(spec);
          setAt(s, p, `a${ch}b`);
          const r = validateCustomDiagram(kind, s);
          expect(r.valid, `${pathStr(p)} accepted ${what}`).toBe(false);
          if (!r.valid)
            expect(
              r.issues.some((i) => i.path === pathStr(p)),
              `${pathStr(p)} / ${what}: ${JSON.stringify(r.issues[0])}`,
            ).toBe(true);
        }
    });
  }
});

describe('strict objects', () => {
  for (const [name, kind, spec] of all)
    it(`${name}: an unknown key is rejected at every object`, () => {
      const objs: Path[] = [];
      walk(spec, [], (v, p) => {
        if (v && typeof v === 'object' && !Array.isArray(v)) objs.push(p);
      });
      for (const p of objs) {
        const s = clone(spec);
        const target = p.length ? p.reduce((a: any, k) => a[k], s) : s;
        target.bogus = 1;
        const r = validateCustomDiagram(kind, s);
        expect(r.valid, `object at ${pathStr(p)}`).toBe(false);
        if (!r.valid)
          expect(
            r.issues.some((i) => i.path.endsWith('bogus')),
            pathStr(p),
          ).toBe(true);
      }
    });

  it('blank labels are rejected, empty message text and empty matrix cells are allowed', () => {
    const s = clone(SPECS.timeline as any);
    s.events[0].label = '   ';
    expect(validateCustomDiagram('timeline', s).valid).toBe(false);
    const t = clone(SPECS.timeline as any);
    t.events[0].text = '';
    expect(validateCustomDiagram('timeline', t).valid).toBe(true);
    const m = clone(SPECS['comparison-matrix'] as any);
    m.rows[0].cells[1] = '';
    expect(validateCustomDiagram('comparison-matrix', m).valid).toBe(true);
  });
});

describe('limits are enforced with exact paths', () => {
  const longs = (n: number) => 'x'.repeat(n);
  const cases: [string, string, (s: any) => void, string][] = [
    [
      'sequence',
      '25 participants',
      (s) => {
        s.participants = Array.from({ length: 25 }, (_, i) => ({ id: `p${i}` }));
        s.messages = [];
        delete s.notes;
      },
      'participants',
    ],
    [
      'sequence',
      '201 messages',
      (s) => {
        s.messages = Array.from({ length: 201 }, () => ({ from: 'user', to: 'web', text: '' }));
        delete s.notes;
      },
      'messages',
    ],
    [
      'sequence',
      'unknown participant',
      (s) => {
        s.messages[1].to = 'nobody';
      },
      'messages[1].to',
    ],
    [
      'sequence',
      'note over unknown',
      (s) => {
        s.notes[1].over = ['web', 'zzz'];
      },
      'notes[1].over[1]',
    ],
    [
      'sequence',
      'note after out of range',
      (s) => {
        s.notes[0].after = 99;
      },
      'notes[0].after',
    ],
    [
      'sequence',
      'duplicate participant',
      (s) => {
        s.participants[2].id = 'user';
      },
      'participants[2].id',
    ],
    [
      'sequence',
      'label too long',
      (s) => {
        s.participants[0].label = longs(81);
      },
      'participants[0].label',
    ],
    [
      'timeline',
      'empty events',
      (s) => {
        s.events = [];
      },
      'events',
    ],
    [
      'timeline',
      'text too long',
      (s) => {
        s.events[0].text = longs(301);
      },
      'events[0].text',
    ],
    [
      'gantt',
      'bad date',
      (s) => {
        s.sections[0].tasks[0].start = '2025-02-30';
      },
      'sections[0].tasks[0].start',
    ],
    [
      'gantt',
      'end before start',
      (s) => {
        s.sections[0].tasks[1].end = '2025-01-01';
      },
      'sections[0].tasks[1].end',
    ],
    [
      'gantt',
      'duplicate id across sections',
      (s) => {
        s.sections[1].tasks[0].id = 'research';
      },
      'sections[1].tasks[0].id',
    ],
    [
      'gantt',
      'end and days disagree',
      (s) => {
        s.sections[0].tasks[1].days = 3;
      },
      'sections[0].tasks[1].days',
    ],
    [
      'gantt',
      'span too long',
      (s) => {
        s.sections[1].tasks[2].start = '2090-01-01';
      },
      'sections',
    ],
    [
      'fishbone',
      '9 categories',
      (s) => {
        s.categories = Array.from({ length: 9 }, () => ({ name: 'c', causes: [{ text: 't' }] }));
      },
      'categories',
    ],
    [
      'fishbone',
      '5 subcauses',
      (s) => {
        s.categories[0].causes[0].subcauses = ['a', 'b', 'c', 'd', 'e'];
      },
      'categories[0].causes[0].subcauses',
    ],
    [
      'swot',
      '21 items',
      (s) => {
        s.strengths = Array.from({ length: 21 }, () => 'x');
      },
      'strengths',
    ],
    [
      'two-by-two',
      'missing quadrant',
      (s) => {
        delete s.topLeft;
      },
      'topLeft',
    ],
    [
      'comparison-matrix',
      'cell count mismatch',
      (s) => {
        s.rows[1].cells.pop();
      },
      'rows[1].cells',
    ],
    [
      'comparison-matrix',
      '13 columns',
      (s) => {
        s.columns = Array.from({ length: 13 }, () => 'c');
      },
      'columns',
    ],
    [
      'pyramid',
      '11 levels',
      (s) => {
        s.levels = Array.from({ length: 11 }, () => ({ label: 'l' }));
      },
      'levels',
    ],
    [
      'cycle',
      '2 steps',
      (s) => {
        s.steps = s.steps.slice(0, 2);
      },
      'steps',
    ],
    [
      'cycle',
      '13 steps',
      (s) => {
        s.steps = Array.from({ length: 13 }, () => ({ label: 's' }));
      },
      'steps',
    ],
    [
      'venn',
      '1 set',
      (s) => {
        s.sets = s.sets.slice(0, 1);
        delete s.overlaps;
      },
      'sets',
    ],
    [
      'venn',
      'overlap unknown set',
      (s) => {
        s.overlaps[0].sets = ['a', 'zzz'];
      },
      'overlaps[0].sets[1]',
    ],
    [
      'venn',
      'duplicate overlap',
      (s) => {
        s.overlaps[1].sets = ['b', 'a'];
      },
      'overlaps[1].sets',
    ],
    [
      'venn',
      'duplicate set id',
      (s) => {
        s.sets[1].id = 'a';
      },
      'sets[1].id',
    ],
    [
      'railroad',
      'unknown node type',
      (s) => {
        s.rules[0].body.items[0].type = 'loop';
      },
      'rules[0].body.items[0]',
    ],
    [
      'railroad',
      'duplicate rule names',
      (s) => {
        s.rules[1].name = 'number';
      },
      'rules[1].name',
    ],
    [
      'railroad',
      'choice with one alternative',
      (s) => {
        s.rules[0].body.items[1].items.pop();
      },
      'rules[0].body.items[1]',
    ],
  ];
  for (const [kind, what, mutate, path] of cases)
    it(`${kind}: ${what}`, () => {
      const s = clone(SPECS[kind]) as any;
      mutate(s);
      const r = validateCustomDiagram(kind, s);
      expect(r.valid).toBe(false);
      if (!r.valid) {
        expect(r.issues.length).toBeLessThanOrEqual(50);
        expect(
          r.issues.some((i) => i.path.startsWith(path)),
          JSON.stringify(r.issues.slice(0, 3)),
        ).toBe(true);
        for (const i of r.issues) expect(typeof i.expected).toBe('string');
      }
    });

  it('overlaps are not allowed in nested mode', () => {
    const s = clone(NESTED_VENN) as any;
    s.overlaps = [{ sets: ['all', 'mam'], items: ['x'] }];
    const r = validateCustomDiagram('venn', s);
    expect(r.valid).toBe(false);
  });
  it('unknown kind', () => {
    const r = validateCustomDiagram('mindmap', {});
    expect(r).toMatchObject({ valid: false, issues: [{ path: 'kind' }] });
  });
  it('the got value of an issue is bounded', () => {
    const s = clone(SPECS.timeline as any);
    s.events[0].label = 'y'.repeat(5000);
    const r = validateCustomDiagram('timeline', s);
    expect(r.valid).toBe(false);
    if (!r.valid) for (const i of r.issues) expect(JSON.stringify(i.got).length).toBeLessThan(200);
  });
});

describe('adversarial structure never reaches the schema', () => {
  it('garbage input never throws', () => {
    for (const bad of [null, undefined, 1, 'x', [], [[]], true, () => 1, NaN])
      for (const [, kind] of all) expect(validateCustomDiagram(kind, bad).valid).toBe(false);
  });
  it('an own __proto__ key from JSON is rejected', () => {
    const s = JSON.parse(
      '{"title":"t","steps":[{"label":"a"},{"label":"b"},{"label":"c"}],"__proto__":{"x":1}}',
    );
    const r = validateCustomDiagram('cycle', s);
    expect(r.valid).toBe(false);
    if (!r.valid) expect(r.issues.some((i) => i.path.includes('__proto__'))).toBe(true);
  });
  it('very deep nesting is refused iteratively (no stack overflow)', () => {
    let deep: unknown = 1;
    for (let i = 0; i < 100_000; i++) deep = [deep];
    for (const [, kind] of all) {
      const r = validateCustomDiagram(kind, { title: 'x', extra: deep });
      expect(r.valid).toBe(false);
    }
  });
  it('more than 20,000 values is refused', () => {
    const r = validateCustomDiagram('swot', { strengths: Array.from({ length: 30_000 }, () => 1) });
    expect(r.valid).toBe(false);
    if (!r.valid) expect(r.issues[0]!.expected).toContain('20000');
  });
  it('railroad: depth 30 nesting is fine, depth 45 is refused', () => {
    const nest = (d: number): unknown =>
      d === 0 ? { type: 'terminal', text: 'x' } : { type: 'optional', item: nest(d - 1) };
    expect(
      validateCustomDiagram('railroad', { rules: [{ name: 'r', body: nest(30) }] }).valid,
    ).toBe(true);
    expect(
      validateCustomDiagram('railroad', { rules: [{ name: 'r', body: nest(45) }] }).valid,
    ).toBe(false);
  });
  it('railroad: more than 400 nodes is refused; a rule wider than 4000 px is refused with a hint', () => {
    const seq = (n: number, text: string) => ({
      type: 'sequence',
      items: Array.from({ length: n }, () => ({ type: 'terminal', text })),
    });
    const many = {
      rules: Array.from({ length: 8 }, (_, i) => ({ name: `r${i}`, body: seq(60, 'a') })),
    };
    expect(validateCustomDiagram('railroad', many).valid).toBe(false);
    const wide = { rules: [{ name: 'w', body: seq(60, 'z'.repeat(60)) }] };
    const r = validateCustomDiagram('railroad', wide);
    expect(r.valid).toBe(false);
    if (!r.valid) {
      expect(r.issues[0]!.path).toBe('rules[0].body');
      expect(r.issues[0]!.hint).toMatch(/split/);
    }
  });
});
