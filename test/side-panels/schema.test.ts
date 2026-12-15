/* eslint-disable @typescript-eslint/no-explicit-any */
// Side panels, sections 1-3 and H2/H3 (docs/knowledge/spec/side-panels.md): where `panels` is accepted, the model of
// every panel kind at its caps and one over, the totals, and every error row E1-E14 at its path with its words. All on
// the kit validator in-process (the same function validate_diagram and render_diagram call); tool.test.ts repeats a
// sample through both tools.
import { describe, expect, it } from 'vitest';
import { validateCustomDiagram } from '../../src/diagrams/index.ts';
import {
  KINDS,
  LONE,
  NAMED_COLOURS,
  PANEL_KINDS,
  REJECTED,
  TEXT_FIELDS,
  builderOf,
  checklist,
  cp,
  edit,
  everyField,
  fitUnits,
  hostOf,
  keyvalue,
  legend,
  modelExample,
  notes,
  said,
  seqTall as seqHost,
  table,
  validate,
  withPanels,
  type Issue,
} from '../helpers/side-panels.ts';
import { base as canvasBase } from '../helpers/canvas.ts';

const accepted = (kind: string, spec: unknown): void => {
  const v = validate(kind, spec);
  expect(v.valid, JSON.stringify(v.issues).slice(0, 500)).toBe(true);
};
/** Refused, with an issue at `path`; returns that issue. The first issue is the headline. */
const refusedAt = (kind: string, spec: unknown, path: string | RegExp): Issue => {
  const v = validate(kind, spec);
  expect(v.valid, `accepted: ${JSON.stringify(spec).slice(0, 300)}`).toBe(false);
  const hit = v.issues.find((i) =>
    typeof path === 'string' ? i.path === path : path.test(i.path),
  );
  expect(hit, `no issue at ${path}: ${JSON.stringify(v.issues).slice(0, 500)}`).toBeTruthy();
  return hit!;
};
const P = (kind: string, panels: unknown) => withPanels(hostOf(kind as any), panels);

describe('S1: where panels is accepted', () => {
  for (const kind of KINDS) {
    it(`${kind}: the section 2 example is valid`, () => accepted(kind, P(kind, modelExample())));
    it(`${kind}: one panel of every kind with every text field is valid`, () =>
      accepted(kind, P(kind, everyField())));
    it(`${kind}: panels: [] is valid (S1a)`, () => accepted(kind, P(kind, [])));
    it(`${kind}: the host without panels is still valid`, () => accepted(kind, hostOf(kind)));
    it(`${kind}: an unknown top-level key names panels among the allowed keys`, () => {
      const i = refusedAt(kind, { ...hostOf(kind), panelz: [] }, /^panelz$/);
      expect(i.hint ?? '').toMatch(/^unknown field; allowed here: /);
      expect((i.hint ?? '').split(/[:,]\s*/)).toContain('panels');
    });
  }

  const others: [string, any][] = [
    ['canvas', canvasBase()],
    [
      'swot',
      {
        title: 'Company',
        strengths: ['Brand'],
        weaknesses: ['Cost'],
        opportunities: [],
        threats: ['A'],
      },
    ],
  ];
  for (const [kind, spec] of others)
    it(`${kind}: panels stays an unknown key`, () => {
      accepted(kind, spec);
      refusedAt(kind, { ...spec, panels: [] }, /^panels/);
      refusedAt(kind, { ...spec, panels: [notes()] }, /^panels/);
    });
});

describe('S2-S7: each kind at its caps is accepted, one over is refused (E5, E13)', () => {
  const kind = 'sequence';
  const caps: Record<string, number> = {
    notes: 12,
    keyvalue: 16,
    table: 24,
    checklist: 16,
    legend: 12,
    flow: 8,
  };
  for (const pk of PANEL_KINDS) {
    const field = pk === 'table' ? 'rows' : pk === 'flow' ? 'steps' : 'items';
    it(`${pk}: ${caps[pk]} ${field} accepted, ${caps[pk]! + 1} refused at panels[0].${field} naming ${caps[pk]}`, () => {
      accepted(kind, P(kind, [builderOf[pk](caps[pk])]));
      const i = refusedAt(kind, P(kind, [builderOf[pk](caps[pk]! + 1)]), `panels[0].${field}`);
      expect(said(i)).toContain(String(caps[pk]));
    });
    it(`${pk}: an empty ${field} list is refused (at least 1)`, () => {
      const p = builderOf[pk](1);
      p[field] = [];
      const i = refusedAt(kind, P(kind, [p]), `panels[0].${field}`);
      expect(said(i)).toMatch(pk === 'flow' ? /2/ : /1/);
    });
    it(`${pk}: side right and bottom accepted; a title of 60 accepted, 61 refused`, () => {
      accepted(kind, P(kind, [{ ...builderOf[pk](1), side: 'right' }]));
      accepted(kind, P(kind, [{ ...builderOf[pk](1), side: 'bottom' }]));
      accepted(kind, P(kind, [{ ...builderOf[pk](1), title: 't'.repeat(60) }]));
      const i = refusedAt(
        kind,
        P(kind, [{ ...builderOf[pk](1), title: 't'.repeat(61) }]),
        'panels[0].title',
      );
      expect(said(i)).toContain('60');
    });
  }

  it('table: 6 columns accepted, 7 refused at columns; 0 columns refused', () => {
    accepted(kind, P(kind, [table(6, 2)]));
    expect(said(refusedAt(kind, P(kind, [table(7, 2)]), 'panels[0].columns'))).toContain('6');
    refusedAt(kind, P(kind, [{ kind: 'table', columns: [], rows: [[]] }]), /^panels\[0\]\.columns/);
  });
  it('notes: numbered true and false accepted; numbered must be boolean', () => {
    accepted(kind, P(kind, [notes(1, { numbered: true })]));
    accepted(kind, P(kind, [notes(1, { numbered: false })]));
    refusedAt(kind, P(kind, [notes(1, { numbered: 'yes' })]), 'panels[0].numbered');
  });
  it('checklist: every state accepted, state optional', () => {
    accepted(
      kind,
      P(kind, [
        {
          kind: 'checklist',
          items: [
            { text: 'a', state: 'done' },
            { text: 'b', state: 'open' },
            { text: 'c', state: 'na' },
            { text: 'd' },
          ],
        },
      ]),
    );
  });
  it('legend: line alone, color alone and both are accepted; every line value', () => {
    accepted(
      kind,
      P(kind, [
        {
          kind: 'legend',
          items: [
            { label: 'a', line: 'solid' },
            { label: 'b', line: 'dashed' },
            { label: 'c', line: 'dotted' },
            { label: 'd', line: 'thick', color: 'teal' },
            { label: 'e', color: 'grey' },
          ],
        },
      ]),
    );
  });
  it('table: align left/right per column accepted; cells may be empty or blank', () => {
    accepted(
      kind,
      P(kind, [
        {
          kind: 'table',
          columns: ['a', 'b', 'c'],
          align: ['left', 'right', 'left'],
          rows: [
            ['', ' ', 'x'],
            ['1', '', ''],
          ],
        },
      ]),
    );
  });

  const lengths: [string, number][] = TEXT_FIELDS.map((f) => [f.path, f.cap]);
  it.each(lengths)(
    '%s: at its cap (%i code units) accepted, one over refused naming the cap',
    (path, cap) => {
      const f = TEXT_FIELDS.find((x) => x.path === path)!;
      const at = everyField();
      f.set(at, 'w'.repeat(cap));
      accepted(kind, P(kind, at));
      const over = everyField();
      f.set(over, 'w'.repeat(cap + 1));
      expect(said(refusedAt(kind, P(kind, over), path))).toContain(String(cap));
    },
  );
  it.each(lengths)('%s: the cap counts code units (astral characters count 2)', (path, cap) => {
    const f = TEXT_FIELDS.find((x) => x.path === path)!;
    const at = everyField();
    f.set(at, fitUnits(cp(0x1f600), cap));
    accepted(kind, P(kind, at));
    const over = everyField();
    f.set(over, fitUnits(cp(0x1f600), cap) + cp(0x1f600));
    refusedAt(kind, P(kind, over), path);
  });
});

describe('S8 / E12: named colours only', () => {
  for (const c of NAMED_COLOURS)
    it(`${c} is accepted on a keyvalue item and a legend item`, () => {
      accepted(
        'sequence',
        P(
          'sequence',
          [keyvalue(1), legend(1)].map((p) => edit(p, (x) => (x.items[0].color = c))),
        ),
      );
    });
  for (const bad of ['#ff0000', '#FFF', 'pink', 'Green', 'gray', 'rgb(0,0,0)', ''])
    it(`"${bad}" is refused at ...color naming blue`, () => {
      const kv = edit(keyvalue(1), (x) => (x.items[0].color = bad));
      expect(
        said(refusedAt('sequence', P('sequence', [kv]), 'panels[0].items[0].color')),
      ).toContain('blue');
      const lg = edit(legend(1), (x) => (x.items[0].color = bad));
      expect(
        said(refusedAt('sequence', P('sequence', [lg]), 'panels[0].items[0].color')),
      ).toContain('blue');
    });
});

describe('S9 / E2 / E11: totals over all panels', () => {
  for (const kind of KINDS) {
    it(`${kind}: 6 panels accepted, 7 refused at panels naming 6`, () => {
      accepted(
        kind,
        P(
          kind,
          Array.from({ length: 6 }, () => notes(1)),
        ),
      );
      const i = refusedAt(
        kind,
        P(
          kind,
          Array.from({ length: 7 }, () => notes(1)),
        ),
        'panels',
      );
      expect(said(i)).toContain('6');
    });
    it(`${kind}: 80 items accepted (a table counts its header plus its rows), 81 refused naming 80 items`, () => {
      const at = [table(1, 24), table(1, 24), table(1, 24), notes(5)]; // 25 + 25 + 25 + 5
      accepted(kind, P(kind, at));
      const over = [table(1, 24), table(1, 24), table(1, 24), notes(6)];
      expect(said(refusedAt(kind, P(kind, over), 'panels'))).toContain('80 items');
    });
    it(`${kind}: 16,384 UTF-8 bytes of panel text accepted, 16,385 refused naming 16384 bytes`, () => {
      // 40 items of 200 two-byte characters (400 bytes) + one of 192 (384 bytes) = 16,384 bytes in 41 items
      const e = cp(0xe9);
      const items = [...Array.from({ length: 40 }, () => e.repeat(200)), e.repeat(192)];
      const split = (list: string[]) => [
        { kind: 'notes', items: list.slice(0, 12) },
        { kind: 'notes', items: list.slice(12, 24) },
        { kind: 'notes', items: list.slice(24, 36) },
        { kind: 'notes', items: list.slice(36) },
      ];
      accepted(kind, P(kind, split(items)));
      const over = [...items.slice(0, 40), `${e.repeat(192)}a`];
      expect(said(refusedAt(kind, P(kind, split(over)), 'panels'))).toContain('16384 bytes');
    });
  }
  it('titles, keys, values, columns, cells and labels all count toward the bytes', () => {
    // 6 panels whose large text is in titles, columns and cells: 6 x 60 + 6 x 40 + 12 x 6 x 80 = 6,360 one-byte
    // characters are accepted; the same with three-byte characters (19,080 bytes) must be refused
    const big = (ch: string) => [
      ...Array.from({ length: 5 }, () => ({ ...notes(1), title: ch.repeat(60) })),
      {
        kind: 'table',
        title: ch.repeat(60),
        columns: Array.from({ length: 6 }, () => ch.repeat(40)),
        rows: Array.from({ length: 12 }, () => Array.from({ length: 6 }, () => ch.repeat(80))),
      },
    ];
    accepted('sequence', P('sequence', big('a')));
    expect(said(refusedAt('sequence', P('sequence', big(cp(0x20ac))), 'panels'))).toContain(
      '16384 bytes',
    );
  });
});

describe('E1: panels must be an array', () => {
  for (const bad of [{}, 'notes', 3, null, true, { 0: notes() }])
    it(`${JSON.stringify(bad)} is refused at panels naming array`, () => {
      for (const kind of KINDS)
        expect(said(refusedAt(kind, P(kind, bad), 'panels'))).toMatch(/array/);
    });
  it('a panel that is not an object is refused at panels[0]', () => {
    refusedAt('sequence', P('sequence', ['notes']), /^panels\[0\]/);
    refusedAt('sequence', P('sequence', [null]), /^panels\[0\]/);
    refusedAt('sequence', P('sequence', [[notes()]]), /^panels\[0\]/);
  });
});

describe('E3: unknown or missing kind', () => {
  for (const k of ['chart', 'Notes', 'note', '', 'legends', 7, undefined])
    it(`kind ${JSON.stringify(k)} is refused at panels[1].kind naming all six kinds`, () => {
      const p = { ...notes(1) } as any;
      if (k === undefined) delete p.kind;
      else p.kind = k;
      const i = refusedAt('sequence', P('sequence', [notes(1), p]), 'panels[1].kind');
      for (const name of PANEL_KINDS) expect(said(i)).toContain(name);
    });
});

describe('E4 / H3: unknown keys', () => {
  /** The key path the spec names (`panels[i]`), or the kit convention of the key's own path. */
  const at = (base: string, key: string) =>
    new RegExp(`^${base.replace(/[[\].]/g, '\\$&')}(?:\\.${key})?$`);
  const cases: [string, any, string, string][] = [
    ['rows on notes', { ...notes(1), rows: [['a']] }, 'panels[0]', 'rows'],
    ['items on table', { ...table(1, 1), items: ['a'] }, 'panels[0]', 'items'],
    ['columns on keyvalue', { ...keyvalue(1), columns: ['a'] }, 'panels[0]', 'columns'],
    ['numbered on checklist', { ...checklist(1), numbered: true }, 'panels[0]', 'numbered'],
    ['align on legend', { ...legend(1), align: ['left'] }, 'panels[0]', 'align'],
    ['x on notes', { ...notes(1), x: 10 }, 'panels[0]', 'x'],
    ['y on table', { ...table(1, 1), y: 10 }, 'panels[0]', 'y'],
    ['color on a panel', { ...notes(1), color: 'red' }, 'panels[0]', 'color'],
    ['width on a panel', { ...notes(1), width: 300 }, 'panels[0]', 'width'],
    [
      'a keyvalue item',
      edit(keyvalue(1), (p) => (p.items[0].note = 'n')),
      'panels[0].items[0]',
      'note',
    ],
    [
      'a checklist item',
      edit(checklist(1), (p) => (p.items[0].color = 'red')),
      'panels[0].items[0]',
      'color',
    ],
    [
      'a legend item',
      edit(legend(1), (p) => (p.items[0].text = 't')),
      'panels[0].items[0]',
      'text',
    ],
  ];
  it.each(cases)('%s: refused at its object naming the key', (_n, panel, base, key) => {
    const i = refusedAt('sequence', P('sequence', [panel]), at(base, key));
    expect(`${i.path} ${said(i)}`).toContain(key);
  });
  it('the panel-level hint lists the keys allowed for that kind', () => {
    const want: Record<string, string[]> = {
      notes: ['kind', 'title', 'side', 'items', 'numbered'],
      keyvalue: ['kind', 'title', 'side', 'items'],
      table: ['kind', 'title', 'side', 'columns', 'rows', 'align'],
      checklist: ['kind', 'title', 'side', 'items'],
      legend: ['kind', 'title', 'side', 'items'],
      flow: ['kind', 'title', 'side', 'steps', 'numbered'],
    };
    for (const pk of PANEL_KINDS) {
      const i = refusedAt(
        'sequence',
        P('sequence', [{ ...builderOf[pk](1), bogus: 1 }]),
        at('panels[0]', 'bogus'),
      );
      expect(i.hint ?? '', pk).toMatch(/^unknown field; allowed here: /);
      const listed = (i.hint ?? '').replace(/^unknown field; allowed here: /, '').split(', ');
      for (const k of want[pk]!) expect(listed, `${pk} hint`).toContain(k);
    }
  });
  for (const key of ['__proto__', 'constructor', 'prototype'])
    for (const where of ['panel', 'item'] as const)
      it(`an own "${key}" key on a ${where} is an unknown key, never read as a property`, () => {
        const panel =
          where === 'panel'
            ? JSON.parse(`{"kind":"notes","items":["a"],"${key}":{"items":["b"],"kind":"table"}}`)
            : {
                kind: 'keyvalue',
                items: [JSON.parse(`{"key":"k","value":"v","${key}":{"color":"red"}}`)],
              };
        expect(Object.hasOwn(where === 'panel' ? panel : panel.items[0], key)).toBe(true);
        const v = validate('sequence', P('sequence', [panel]));
        expect(v.valid, `"${key}" accepted`).toBe(false);
        const base = where === 'panel' ? 'panels[0]' : 'panels[0].items[0]';
        expect(v.issues.some((i) => at(base, key).test(i.path))).toBe(true);
      });
  it('an inherited prototype property is not read as a panel field', () => {
    const proto = { items: ['from the prototype'], title: 'from the prototype' };
    const p = Object.create(proto);
    p.kind = 'notes';
    // own keys: kind only; items is required, so this must be refused, not filled in from the prototype
    const v = validateCustomDiagram('sequence', { ...seqHost(), panels: [p] }) as any;
    expect(v.valid).toBe(false);
    expect(v.issues.some((i: any) => /^panels\[0\]/.test(i.path))).toBe(true);
  });
});

describe('E6 / E7: table shape', () => {
  it('a row with too few or too many cells is refused at rows[r] naming one cell per column (N)', () => {
    for (const row of [['a', 'b'], ['a', 'b', 'c', 'd'], []]) {
      const t = table(3, 4);
      t.rows[3] = row;
      const i = refusedAt('sequence', P('sequence', [notes(1), t]), 'panels[1].rows[3]');
      expect(said(i)).toContain('one cell per column (3)');
    }
  });
  it('align shorter or longer than columns is refused at align naming one per column (N)', () => {
    for (const align of [['left'], ['left', 'right', 'left', 'right']]) {
      const i = refusedAt('sequence', P('sequence', [table(3, 1, { align })]), 'panels[0].align');
      expect(said(i)).toContain('one per column (3)');
    }
  });
  it('a row that is not an array is refused at rows[r]', () => {
    const t = table(2, 2);
    t.rows[1] = 'a,b';
    refusedAt('sequence', P('sequence', [t]), /^panels\[0\]\.rows\[1\]/);
  });
});

describe('E8: legend item needs color or line', () => {
  it('a legend item with neither is refused at items[j] naming color or line', () => {
    const lg = legend(3);
    lg.items[2] = { label: 'nothing' };
    const i = refusedAt('sequence', P('sequence', [lg]), 'panels[0].items[2]');
    expect(said(i)).toContain('color or line');
  });
});

describe('E9 / H2: hostile characters in any panel text', () => {
  for (const f of TEXT_FIELDS)
    it(`${f.path}: every rejected character is refused at the field, got shows it as \\u{hex}`, () => {
      for (const [name, ch] of REJECTED) {
        const p = everyField();
        f.set(p, `ok${ch}ok`);
        const v = validate('sequence', P('sequence', p));
        expect(v.valid, `${name} accepted in ${f.path}`).toBe(false);
        const i = v.issues.find((x) => x.path === f.path);
        expect(i, `${name}: ${JSON.stringify(v.issues).slice(0, 300)}`).toBeTruthy();
        expect(said(i), name).toContain('must not contain control, bidi');
        const got = String(i!.got);
        expect(got.length, 'got is bounded').toBeLessThanOrEqual(120);
        if (ch !== LONE) {
          expect(got.includes(ch), `${name} echoed raw`).toBe(false);
          expect(got).toContain(`\\u{${ch.codePointAt(0)!.toString(16)}}`);
        }
      }
    });
  it('a table cell with a hostile character is refused even though cells may be empty', () => {
    const t = table(2, 1);
    t.rows[0][1] = cp(0x202e);
    refusedAt('sequence', P('sequence', [t]), 'panels[0].rows[0][1]');
  });
  it('a long hostile value is shown bounded in got', () => {
    const p = everyField();
    p[0].items[0] = `${'a'.repeat(150)}${cp(0x07)}`;
    const i = refusedAt('sequence', P('sequence', p), 'panels[0].items[0]');
    expect(String(i.got).length).toBeLessThanOrEqual(120);
  });
});

describe('E10: blank or empty required text', () => {
  for (const f of TEXT_FIELDS.filter((x) => x.required))
    it(`${f.path}: "" and "   " are refused naming blank or at least 1`, () => {
      for (const v of ['', '   ']) {
        const p = everyField();
        f.set(p, v);
        expect(said(refusedAt('sequence', P('sequence', p), f.path))).toMatch(/blank|at least 1/);
      }
    });
  it('a table cell may be "" or blank', () => {
    const f = TEXT_FIELDS.find((x) => !x.required)!;
    for (const v of ['', '   ']) {
      const p = everyField();
      f.set(p, v);
      accepted('sequence', P('sequence', p));
    }
  });
});

describe('E14: enum values', () => {
  const cases: [string, (p: any[]) => void, string, string[]][] = [
    ['side left', (p) => (p[0].side = 'left'), 'panels[0].side', ['right', 'bottom']],
    ['side top', (p) => (p[2].side = 'top'), 'panels[2].side', ['right', 'bottom']],
    [
      'state maybe',
      (p) => (p[3].items[1].state = 'maybe'),
      'panels[3].items[1].state',
      ['done', 'open', 'na'],
    ],
    [
      'state Done',
      (p) => (p[3].items[0].state = 'Done'),
      'panels[3].items[0].state',
      ['done', 'open', 'na'],
    ],
    [
      'line double',
      (p) => (p[4].items[1].line = 'double'),
      'panels[4].items[1].line',
      ['solid', 'dashed', 'dotted', 'thick'],
    ],
    [
      'align center',
      (p) => (p[2].align = ['left', 'center', 'right']),
      'panels[2].align[1]',
      ['left', 'right'],
    ],
  ];
  it.each(cases)(
    '%s: refused at the field naming the allowed values',
    (_n, change, path, values) => {
      const p = everyField();
      change(p);
      const i = refusedAt('sequence', P('sequence', p), path);
      for (const v of values) expect(said(i)).toContain(v);
    },
  );
});

describe('errors are the same in the three kinds; paths start at the spec root', () => {
  const cases: [string, any[], string][] = [
    ['E6', [notes(1), edit(table(3, 4), (t) => (t.rows[3] = ['a']))], 'panels[1].rows[3]'],
    ['E8', [edit(legend(2), (l) => (l.items[1] = { label: 'x' }))], 'panels[0].items[1]'],
    ['E12', [edit(keyvalue(1), (k) => (k.items[0].color = '#000000'))], 'panels[0].items[0].color'],
    ['E13', [notes(1, { title: 't'.repeat(61) })], 'panels[0].title'],
  ];
  for (const kind of KINDS)
    it.each(cases)(`${kind}: %s`, (_c, panels, path) => {
      refusedAt(kind, P(kind, panels), path);
    });
  it('the headline is a panel issue when panels hold the only problem', () => {
    for (const kind of KINDS) {
      const v = validate(kind, P(kind, [notes(1, { side: 'left' })]));
      expect(v.valid).toBe(false);
      expect(v.issues[0]!.path).toBe('panels[0].side');
    }
  });
});
