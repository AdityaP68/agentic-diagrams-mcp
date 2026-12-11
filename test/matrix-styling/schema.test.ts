/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec sections 1 and 6: every new schema rule is INVALID_INPUT at the exact path (the kit validator and both tools;
// render_diagram prefixes `spec.`), hostile text is refused at its path, nothing is written for a refused spec, the
// schema adds no defaults, and names that look like prototype members behave like any other.
import { existsSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { validateCustomDiagram } from '../../src/diagrams/index.ts';
import {
  COLOURS,
  KIND,
  SYMBOLS,
  cp,
  edit,
  errorOf,
  largest,
  mx,
  okContent,
  openMatrix,
  parsed,
  styled,
  val,
  type Matrix,
} from '../helpers/matrix-styling.ts';
import { OLD } from './baseline.ts';

let srv: Matrix;
beforeAll(async () => {
  srv = await openMatrix();
}, 60_000);
afterAll(async () => srv?.close());

const outCount = (): number =>
  existsSync(srv.server.out) ? readdirSync(srv.server.out, { recursive: true }).length : 0;

/** The kit validator and both tools must refuse the spec at `path`. Returns the in-process issues. */
async function refused(spec: unknown, path: string): Promise<any[]> {
  const local = validateCustomDiagram(KIND, spec) as any;
  expect(local.valid, `the validator accepted ${JSON.stringify(spec).slice(0, 300)}`).toBe(false);
  expect(
    local.issues.map((i: any) => i.path),
    JSON.stringify(local.issues).slice(0, 400),
  ).toContain(path);
  const v = await srv.validate(spec);
  expect(v.isError, 'validate_diagram accepted').toBe(true);
  expect(errorOf(v).code).toBe('INVALID_INPUT');
  expect(errorOf(v).issues.map((i: any) => i.path)).toContain(path);
  const before = outCount();
  const r = await srv.render(spec, { preview: false });
  expect(r.isError, 'render_diagram accepted').toBe(true);
  expect(errorOf(r).code).toBe('INVALID_INPUT');
  expect(errorOf(r).issues.map((i: any) => i.path)).toContain(
    path === '(root)' ? 'spec' : `spec.${path}`,
  );
  expect(outCount(), 'a refused spec wrote files').toBe(before);
  return local.issues;
}

/** The validator and validate_diagram accept, and the parsed spec equals the input (no defaults). */
async function accepted(spec: unknown): Promise<void> {
  expect(parsed(spec)).toStrictEqual(spec);
  const v = await srv.validate(spec);
  expect(v.isError, JSON.stringify(v.structuredContent).slice(0, 400)).toBeFalsy();
  expect(okContent(v).valid).toBe(true);
}

const bad = (change: (s: any) => void) => edit(styled(), change);

describe('accepted specs', () => {
  it('STYLED, with no defaults added', async () => accepted(styled()));
  it('the largest spec', async () => accepted(largest()));

  it.each(Object.entries(OLD).filter(([n]) => n !== 'alias-values-numbers'))(
    'old spec %s parses to itself',
    (_n, spec) => {
      expect(parsed(spec)).toStrictEqual(spec);
    },
  );

  const variants: [string, any][] = [
    ['takeaway only, 200 chars', mx([['a']], { takeaway: 't'.repeat(200) })],
    [
      'a group on one row only',
      edit(mx([['a'], ['b']]), (s) => (s.rows[1].group = 'g'.repeat(60))),
    ],
    ['16 values', mx([['k0']], { values: Array.from({ length: 16 }, (_, i) => val(`k${i}`)) })],
    ['every colour', mx([['x']], { values: COLOURS.map((c, i) => val(`k${i}`, { color: c })) })],
    ['every symbol', mx([['x']], { values: SYMBOLS.map((s, i) => val(`k${i}`, { symbol: s })) })],
    ['a key of 6 astral code points', mx([['x']], { values: [val(cp(0x1f600).repeat(6))] })],
    ['a key of 6 chars', mx([['x']], { values: [val('abcdef')] })],
    ['keys that differ in case only', mx([['R']], { values: [val('R'), val('r')] })],
    [
      'two values with one label',
      mx([['a']], { values: [val('a'), val('b', { label: 'value a' })] }),
    ],
    ['values alone, no columnGroups or pairs', mx([['a']], { values: [val('a')] })],
    [
      'column groups in another order than the columns, one column ungrouped',
      mx([['', '', '', '']], {
        columnGroups: [
          { label: 'B', columns: ['c2', 'c3'] },
          { label: 'A', columns: ['c0'] },
        ],
      }),
    ],
    [
      'a duplicated column name that no group lists',
      {
        columns: ['d', 'd', 'e'],
        rows: [{ label: 'r', cells: ['', '', ''] }],
        columnGroups: [{ label: 'G', columns: ['e'] }],
      },
    ],
    [
      'duplicated row labels that no pair names',
      edit(styled(), (s) => {
        s.rows.push({ label: 'Twin', cells: ['', '', '', ''] });
        s.rows.push({ label: 'Twin', cells: ['', '', '', ''] });
      }),
    ],
    ['pairs without a title', bad((s) => delete s.pairs.title)],
    ['the same pair twice (a warning only)', bad((s) => s.pairs.list.push(s.pairs.list[0]))],
    [
      '200 pair entries',
      bad((s) => (s.pairs.list = Array.from({ length: 200 }, () => s.pairs.list[0]))),
    ],
    [
      'a group split over two runs (a warning only)',
      bad((s) => s.rows.push(...s.rows.splice(1, 1))),
    ],
  ];
  it.each(variants)('%s', async (_n, spec) => accepted(spec));
});

describe('the existing fixups still apply first', () => {
  const spec = {
    columns: ['a', 'b'],
    values: [val('3'), val('R', { color: 'red' })],
    rows: [
      { label: 'x', values: [3, 'R'] },
      { label: 'y', cells: [4, 3] },
    ],
  };
  it('a row written with `values` and number cells, next to the top-level `values`', async () => {
    expect(parsed(spec)).toStrictEqual({
      columns: ['a', 'b'],
      values: spec.values,
      rows: [
        { label: 'x', cells: ['3', 'R'] },
        { label: 'y', cells: ['4', '3'] },
      ],
    });
    expect(okContent(await srv.validate(spec)).valid).toBe(true);
  });
});

// [name, change to STYLED, issue path]
const RULES: [string, (s: any) => void, string][] = [
  // values
  ['a key equal to an earlier key', (s) => (s.values[3].key = 'V'), 'values[3].key'],
  ['a key with a space', (s) => (s.values[0].key = 'a b'), 'values[0].key'],
  ['a key that is a space', (s) => (s.values[0].key = ' '), 'values[0].key'],
  ['a key with a leading space', (s) => (s.values[0].key = ' V'), 'values[0].key'],
  ['a key with a trailing space', (s) => (s.values[0].key = 'V '), 'values[0].key'],
  ['a key with a no-break space', (s) => (s.values[0].key = `a${cp(0xa0)}b`), 'values[0].key'],
  ['a key with an em space', (s) => (s.values[0].key = `a${cp(0x2003)}b`), 'values[0].key'],
  ['a key with an ideographic space', (s) => (s.values[0].key = `a${cp(0x3000)}`), 'values[0].key'],
  ['a key with a tab', (s) => (s.values[0].key = 'a\tb'), 'values[0].key'],
  ['a key with a newline', (s) => (s.values[0].key = 'a\nb'), 'values[0].key'],
  ['an empty key', (s) => (s.values[0].key = ''), 'values[0].key'],
  ['a key of 7 chars', (s) => (s.values[0].key = 'abcdefg'), 'values[0].key'],
  [
    'a key of 7 astral code points',
    (s) => (s.values[0].key = cp(0x1f600).repeat(7)),
    'values[0].key',
  ],
  ['the key __proto__ (over 6)', (s) => (s.values[0].key = '__proto__'), 'values[0].key'],
  ['the key constructor (over 6)', (s) => (s.values[0].key = 'constructor'), 'values[0].key'],
  ['a missing key', (s) => delete s.values[0].key, 'values[0].key'],
  ['a missing value label', (s) => delete s.values[1].label, 'values[1].label'],
  ['a blank value label', (s) => (s.values[1].label = '  '), 'values[1].label'],
  ['a value label of 61', (s) => (s.values[1].label = 'l'.repeat(61)), 'values[1].label'],
  ['a missing colour', (s) => delete s.values[2].color, 'values[2].color'],
  ['a hex colour', (s) => (s.values[2].color = '#ff0000'), 'values[2].color'],
  ['a capitalized colour', (s) => (s.values[2].color = 'Red'), 'values[2].color'],
  ['an unknown colour', (s) => (s.values[2].color = 'pink'), 'values[2].color'],
  ['an unknown symbol', (s) => (s.values[2].symbol = 'tick'), 'values[2].symbol'],
  ['a capitalized symbol', (s) => (s.values[2].symbol = 'Check'), 'values[2].symbol'],
  ['values empty', (s) => ((s.values = []), delete s.pairs), 'values'],
  [
    '17 values',
    (s) => {
      for (let i = s.values.length; i < 17; i++) s.values.push(val(`k${i}`));
    },
    'values',
  ],
  ['values not a list', (s) => (s.values = {}), 'values'],
  // takeaway and group
  ['a blank takeaway', (s) => (s.takeaway = ' '), 'takeaway'],
  ['an empty takeaway', (s) => (s.takeaway = ''), 'takeaway'],
  ['a takeaway of 201', (s) => (s.takeaway = 't'.repeat(201)), 'takeaway'],
  ['a blank group', (s) => (s.rows[0].group = ''), 'rows[0].group'],
  ['a group of 61', (s) => (s.rows[1].group = 'g'.repeat(61)), 'rows[1].group'],
  ['a numeric group', (s) => (s.rows[1].group = 1), 'rows[1].group'],
  // column groups
  [
    'a group naming no column',
    (s) => (s.columnGroups[1].columns = ['Deploy', 'Vault']),
    'columnGroups[1].columns[1]',
  ],
  [
    'column names compared without trimming',
    (s) => (s.columnGroups[0].columns[0] = 'Ledger '),
    'columnGroups[0].columns[0]',
  ],
  [
    'column names compared without case folding',
    (s) => (s.columnGroups[0].columns[0] = 'ledger'),
    'columnGroups[0].columns[0]',
  ],
  [
    'a column name that occurs twice',
    (s) => (s.columns[1] = 'Ledger'),
    'columnGroups[0].columns[0]',
  ],
  [
    'a column listed in a second group',
    (s) => (s.columnGroups[1].columns = ['Payments', 'Deploy']),
    'columnGroups[1].columns[0]',
  ],
  [
    'a column listed twice in one group',
    (s) => (s.columnGroups[0].columns = ['Ledger', 'Ledger']),
    'columnGroups[0].columns[1]',
  ],
  [
    'columns of a group not adjacent',
    (s) => (s.columnGroups = [{ label: 'g', columns: ['Ledger', 'Deploy'] }]),
    'columnGroups[0].columns',
  ],
  [
    'columns of a group in another order',
    (s) => (s.columnGroups[1].columns = ['Keys', 'Deploy']),
    'columnGroups[1].columns',
  ],
  ['columnGroups empty', (s) => (s.columnGroups = []), 'columnGroups'],
  [
    'a column group without columns',
    (s) => (s.columnGroups[0].columns = []),
    'columnGroups[0].columns',
  ],
  [
    'a column group without a label',
    (s) => delete s.columnGroups[0].label,
    'columnGroups[0].label',
  ],
  ['a blank column group label', (s) => (s.columnGroups[0].label = ' '), 'columnGroups[0].label'],
  [
    'a column group label of 61',
    (s) => (s.columnGroups[0].label = 'g'.repeat(61)),
    'columnGroups[0].label',
  ],
  // pairs
  ['a pair naming no row', (s) => (s.pairs.list[0].rows[1] = 'Auditor'), 'pairs.list[0].rows[1]'],
  [
    'row labels compared without case folding',
    (s) => (s.pairs.list[1].rows[0] = 'key custodian'),
    'pairs.list[1].rows[0]',
  ],
  [
    'row labels compared without trimming',
    (s) => (s.pairs.list[1].rows[1] = 'Developer '),
    'pairs.list[1].rows[1]',
  ],
  [
    'a label that two rows carry',
    (s) => s.rows.push({ label: 'Developer', cells: ['', '', '', ''] }),
    'pairs.list[1].rows[1]',
  ],
  [
    'both entries naming one row',
    (s) => (s.pairs.list[0].rows = ['Developer', 'Developer']),
    'pairs.list[0].rows',
  ],
  ['one row in a pair', (s) => (s.pairs.list[0].rows = ['Developer']), 'pairs.list[0].rows'],
  [
    'three rows in a pair',
    (s) => (s.pairs.list[0].rows = ['Developer', 'Key custodian', 'Finance analyst']),
    'pairs.list[0].rows',
  ],
  ['a pair value that is no key', (s) => (s.pairs.list[1].value = 'Q'), 'pairs.list[1].value'],
  [
    'a pair value that differs in case',
    (s) => (s.pairs.list[0].value = 'x'),
    'pairs.list[0].value',
  ],
  ['a pair without a value', (s) => delete s.pairs.list[0].value, 'pairs.list[0].value'],
  ['pairs without values', (s) => delete s.values, 'pairs.list[0].value'],
  ['an empty pair list', (s) => (s.pairs.list = []), 'pairs.list'],
  ['no pair list', (s) => delete s.pairs.list, 'pairs.list'],
  [
    '201 pair entries',
    (s) => (s.pairs.list = Array.from({ length: 201 }, () => s.pairs.list[0])),
    'pairs.list',
  ],
  ['a blank pair title', (s) => (s.pairs.title = ''), 'pairs.title'],
  ['a pair title of 61', (s) => (s.pairs.title = 'p'.repeat(61)), 'pairs.title'],
  ['pairs as a list', (s) => (s.pairs = []), 'pairs'],
  // unchanged
  ['a wrong cell count', (s) => s.rows[2].cells.pop(), 'rows[2].cells'],
];

describe('every rule is INVALID_INPUT at its path', () => {
  it.each(RULES)('%s', async (_n, change, path) => {
    await refused(bad(change), path);
  });

  it('a column name that occurs twice is fine until a group names it', async () => {
    const dup = {
      columns: ['d', 'd'],
      rows: [{ label: 'r', cells: ['', ''] }],
      takeaway: 't',
    };
    await accepted(dup);
    await refused(
      { ...dup, columnGroups: [{ label: 'g', columns: ['d'] }] },
      'columnGroups[0].columns[0]',
    );
  });
});

describe('strict objects', () => {
  const unknown: [string, (s: any) => void, string, string[]][] = [
    ['top level', (s) => (s.legend = []), 'legend', []],
    ['a row', (s) => (s.rows[0].color = 'red'), 'rows[0].color', ['label', 'cells', 'group']],
    [
      'a value',
      (s) => (s.values[0].colour = 'red'),
      'values[0].colour',
      ['key', 'label', 'color', 'symbol'],
    ],
    [
      'a column group',
      (s) => (s.columnGroups[0].color = 'red'),
      'columnGroups[0].color',
      ['label', 'columns'],
    ],
    ['pairs', (s) => (s.pairs.note = 'x'), 'pairs.note', ['title', 'list']],
    [
      'a pair entry',
      (s) => (s.pairs.list[0].label = 'x'),
      'pairs.list[0].label',
      ['rows', 'value'],
    ],
  ];
  it.each(unknown)(
    '%s: unknown key, hint lists the allowed keys',
    async (_n, change, path, keys) => {
      const issues = await refused(bad(change), path);
      const hint: string = issues.find((i: any) => i.path === path).hint;
      expect(hint.startsWith('unknown field; allowed here: '), hint).toBe(true);
      const listed = hint.slice('unknown field; allowed here: '.length).split(', ');
      const want = keys.length
        ? keys
        : 'title corner takeaway columns rows values columnGroups pairs panels'.split(' ');
      expect(listed.sort()).toEqual([...want].sort());
    },
  );

  it('an own __proto__ key on a value is refused, not dropped', async () => {
    const s = styled();
    s.values[0] = JSON.parse('{"key":"V","label":"view","color":"blue","__proto__":{"x":1}}');
    expect(validateCustomDiagram(KIND, s).valid).toBe(false);
  });
});

describe('hostile characters are refused at their path, never echoed raw', () => {
  const BAD: [string, string][] = [
    ['C0', cp(0x07)],
    ['DEL', cp(0x7f)],
    ['bidi override', cp(0x202e)],
    ['zero width space', cp(0x200b)],
    ['line separator', cp(0x2028)],
    ['lone surrogate', String.fromCharCode(0xd800)],
  ];
  const FIELDS: [string, (s: any, t: string) => void][] = [
    ['takeaway', (s, t) => (s.takeaway = t)],
    ['rows[0].group', (s, t) => (s.rows[0].group = t)],
    ['rows[0].cells[0]', (s, t) => (s.rows[0].cells[0] = t)],
    ['values[0].key', (s, t) => (s.values[0].key = t)],
    ['values[0].label', (s, t) => (s.values[0].label = t)],
    ['columnGroups[0].label', (s, t) => (s.columnGroups[0].label = t)],
    ['columnGroups[0].columns[0]', (s, t) => (s.columnGroups[0].columns[0] = t)],
    ['pairs.title', (s, t) => (s.pairs.title = t)],
    ['pairs.list[0].rows[0]', (s, t) => (s.pairs.list[0].rows[0] = t)],
    ['pairs.list[0].value', (s, t) => (s.pairs.list[0].value = t)],
  ];
  for (const [path, set] of FIELDS)
    it(path, async () => {
      for (const [name, ch] of BAD) {
        const s = bad((x) => set(x, `a${ch}b`));
        const v = validateCustomDiagram(KIND, s) as any;
        expect(v.valid, name).toBe(false);
        expect(
          v.issues.map((i: any) => i.path),
          name,
        ).toContain(path);
        expect(JSON.stringify(v.issues), name).not.toContain(ch);
      }
      const r = await srv.render(
        bad((x) => set(x, `a${cp(0x202e)}b`)),
        { preview: false },
      );
      expect(errorOf(r).code).toBe('INVALID_INPUT');
      expect(JSON.stringify(r)).not.toContain(cp(0x202e));
    });
});

describe('names that look like prototype members behave like any other', () => {
  const protoSpec = (): any => ({
    columns: ['__proto__', 'constructor', 'toString'],
    columnGroups: [{ label: '__proto__', columns: ['__proto__', 'constructor'] }],
    values: [val('X', { color: 'red' })],
    rows: [
      { label: '__proto__', group: '__proto__', cells: ['X', '', ''] },
      { label: 'constructor', group: '__proto__', cells: ['', 'X', ''] },
      { label: 'toString', group: 'constructor', cells: ['', '', 'X'] },
    ],
    pairs: {
      list: [
        { rows: ['__proto__', 'constructor'], value: 'X' },
        { rows: ['toString', '__proto__'], value: 'X' },
      ],
    },
  });

  it('as columns, column groups, row labels, row groups and pair references', async () => {
    await accepted(protoSpec());
  });

  it('as a column, row or value reference that does not exist they are refused', async () => {
    await refused(
      edit(protoSpec(), (s) => (s.columnGroups[0].columns = ['hasOwnProperty'])),
      'columnGroups[0].columns[0]',
    );
    await refused(
      edit(protoSpec(), (s) => (s.pairs.list[0].rows[0] = 'valueOf')),
      'pairs.list[0].rows[0]',
    );
    await refused(
      edit(protoSpec(), (s) => (s.pairs.list[0].value = 'constructor')),
      'pairs.list[0].value',
    );
  });
});
