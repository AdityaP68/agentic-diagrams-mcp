/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared ground-truth specs for the M6 black-box tests (written from docs/knowledge/spec/render_diagram.md only).
export const KINDS = [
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
] as const;
export type Kind = (typeof KINDS)[number];

export interface Fixture {
  name: string;
  kind: Kind;
  spec: any;
  /** Expected stats.drawn (from the contract). */
  drawn: number;
}

const t = (text: string) => ({ type: 'terminal', text });
const nt = (text: string) => ({ type: 'nonterminal', text });

export const FIXTURES: Fixture[] = [
  {
    name: 'sequence',
    kind: 'sequence',
    drawn: 3 + 5 + 2,
    spec: {
      title: 'Login flow',
      participants: [{ id: 'user', label: 'User' }, { id: 'web' }, { id: 'db', label: 'Database' }],
      messages: [
        { from: 'user', to: 'web', text: 'GET /index', kind: 'sync' },
        { from: 'web', to: 'db', text: 'query rows', kind: 'async' },
        { from: 'db', to: 'web', text: 'rows', kind: 'reply' },
        { from: 'web', to: 'web', text: 'render the page' },
        { from: 'web', to: 'user', text: '' },
      ],
      notes: [
        { over: 'web', text: 'cached' },
        { over: ['user', 'db'], text: 'spans both lifelines', after: 1 },
      ],
    },
  },
  {
    name: 'sequence-no-messages',
    kind: 'sequence',
    drawn: 1,
    spec: { participants: [{ id: 'solo' }], messages: [] },
  },
  {
    name: 'fishbone',
    kind: 'fishbone',
    drawn: 1 + 2 + 3 + 2,
    spec: {
      title: 'Late delivery',
      effect: 'Late delivery',
      categories: [
        {
          name: 'People',
          causes: [
            { text: 'Training', subcauses: ['New hires', 'Turnover'] },
            { text: 'Staffing' },
          ],
        },
        { name: 'Process', causes: [{ text: 'Handoffs' }] },
      ],
    },
  },
  {
    name: 'swot',
    kind: 'swot',
    drawn: 2 + 1 + 0 + 3,
    spec: {
      title: 'Company',
      strengths: ['Brand', 'Team'],
      weaknesses: ['Cost'],
      opportunities: [],
      threats: ['A', 'B', 'C'],
    },
  },
  {
    name: 'venn',
    kind: 'venn',
    drawn: 3 + 2,
    spec: {
      title: 'Overlap',
      sets: [
        { id: 'a', label: 'Alpha', items: ['x', 'y'] },
        { id: 'b', label: 'Beta' },
        { id: 'c', label: 'Gamma', items: ['z'] },
      ],
      overlaps: [
        { sets: ['a', 'b'], label: 'AB', items: ['i'] },
        { sets: ['a', 'b', 'c'], items: ['all'] },
      ],
    },
  },
  {
    name: 'venn-two',
    kind: 'venn',
    drawn: 2,
    spec: {
      sets: [
        { id: 'l', label: 'Left' },
        { id: 'r', label: 'Right', items: ['q'] },
      ],
    },
  },
  {
    name: 'venn-nested',
    kind: 'venn',
    drawn: 3,
    spec: {
      mode: 'nested',
      sets: [
        { id: 'o', label: 'Outer', items: ['one'] },
        { id: 'm', label: 'Middle', items: ['two'] },
        { id: 'i', label: 'Inner', items: ['three'] },
      ],
    },
  },
  {
    name: 'comparison-matrix',
    kind: 'comparison-matrix',
    drawn: 4,
    spec: {
      title: 'Plans',
      corner: 'Feature',
      columns: ['Basic', 'Pro'],
      rows: [
        { label: 'Price', cells: ['$1', '$2'] },
        { label: 'Speed', cells: ['', 'fast'] },
      ],
    },
  },
  {
    name: 'timeline',
    kind: 'timeline',
    drawn: 3,
    spec: {
      title: 'History',
      events: [
        { label: '2020', text: 'Started' },
        { label: '2021-Q2', text: '' },
        { label: 'Later', text: 'A longer description of what happened on the timeline here.' },
      ],
    },
  },
  {
    name: 'railroad',
    kind: 'railroad',
    drawn: 7,
    spec: {
      title: 'Grammar',
      rules: [
        {
          name: 'expr',
          body: {
            type: 'sequence',
            items: [
              t('('),
              { type: 'repeat', item: nt('term'), min: 1, separator: t(',') },
              { type: 'optional', item: t('x') },
              { type: 'choice', items: [t('a'), t('b')] },
              t(')'),
            ],
          },
        },
      ],
    },
  },
  {
    name: 'railroad-two-rules',
    kind: 'railroad',
    drawn: 2,
    spec: {
      rules: [
        { name: 'num', body: { type: 'repeat', item: nt('digit'), min: 0 } },
        { name: 'digit', body: t('0') },
      ],
    },
  },
  {
    name: 'two-by-two',
    kind: 'two-by-two',
    drawn: 2 + 0 + 1 + 3,
    spec: {
      title: 'Priorities',
      xAxis: { name: 'Effort', low: 'Low', high: 'High' },
      yAxis: { name: 'Impact', low: 'Low', high: 'High' },
      topLeft: { title: 'Quick wins', items: ['A', 'B'] },
      topRight: { title: 'Big bets', items: [] },
      bottomLeft: { title: 'Fill-ins', items: ['C'] },
      bottomRight: { title: 'Money pits', items: ['D', 'E', 'F'] },
    },
  },
  {
    name: 'pyramid',
    kind: 'pyramid',
    drawn: 3,
    spec: {
      title: 'Needs',
      levels: [
        { label: 'Self-actualization' },
        { label: 'Esteem', text: 'Respect and recognition by others' },
        { label: 'Physiological', text: 'Food, water, shelter' },
      ],
    },
  },
  {
    name: 'cycle',
    kind: 'cycle',
    drawn: 4,
    spec: {
      title: 'Loop',
      steps: [
        { label: 'Plan', text: 'decide' },
        { label: 'Do' },
        { label: 'Check' },
        { label: 'Act', text: 'adjust' },
      ],
    },
  },
  {
    name: 'gantt',
    kind: 'gantt',
    drawn: 4,
    spec: {
      title: 'Project',
      sections: [
        {
          name: 'Design',
          tasks: [
            { id: 't1', label: 'Research', start: '2025-01-01', end: '2025-01-10' },
            { id: 't2', label: 'Mockups', start: '2025-01-10', days: 5 },
          ],
        },
        {
          name: 'Build',
          tasks: [
            { id: 't3', label: 'Code', start: '2025-01-15', end: '2025-02-15', days: 31 },
            { id: 't4', label: 'Launch', start: '2025-02-28' },
          ],
        },
      ],
    },
  },
];

export const specOf = (name: string): any =>
  structuredClone(FIXTURES.find((f) => f.name === name)!.spec);
export const firstFixture = (kind: Kind): Fixture => FIXTURES.find((f) => f.kind === kind)!;

// ---- hostile specs -------------------------------------------------------------------------------------------

const cp = (...c: number[]) => String.fromCodePoint(...c);
export const HOSTILE_STRINGS: Record<string, string> = {
  markup: `<script>alert(1)</script> &"' <b>`,
  entities: `&amp; &lt;b&gt; &#60; "quoted" 'single'`,
  emoji: `Rocket ${cp(0x1f680)} ${cp(0x1f469, 0x200d, 0x1f4bb)}`.replace(cp(0x200d), ''),
  rtl: `${cp(0x5e9, 0x5dc, 0x5d5, 0x5dd)} ${cp(0x645, 0x631, 0x62d, 0x628, 0x627)} abc`,
  combining: `e${cp(0x301)}${cp(0x302)}${cp(0x303)} a${cp(0x300)}${cp(0x308)} ${cp(0x61, 0x30a)}`,
  cjk: `${cp(0x65e5, 0x672c, 0x8a9e)} ${cp(0x4e2d, 0x6587)}`,
  longWord: 'W'.repeat(30) + '<' + 'i'.repeat(8),
};

const W = (n: number) => 'W'.repeat(n);

/** A minimal valid spec of `kind` with `s` in every label field (s must be 1..40 chars). `long` goes in generous fields. */
export function hostileSpec(kind: Kind, s: string, long: string = W(100)): any {
  switch (kind) {
    case 'sequence':
      return {
        title: s,
        participants: [
          { id: s, label: s },
          { id: 'second', label: s + ' 2' },
        ],
        messages: [
          { from: s, to: 'second', text: long },
          { from: 'second', to: 'second', text: s },
        ],
        notes: [{ over: [s, 'second'], text: long }],
      };
    case 'fishbone':
      return {
        title: s,
        effect: s,
        categories: [
          { name: s, causes: [{ text: long.slice(0, 100), subcauses: [s, long.slice(0, 100)] }] },
          { name: s + '2', causes: [{ text: s }] },
        ],
      };
    case 'swot':
      return {
        title: s,
        strengths: [s, long],
        weaknesses: [long],
        opportunities: [s],
        threats: [],
      };
    case 'venn':
      return {
        title: s,
        sets: [
          { id: 'a', label: s, items: [s, long.slice(0, 60)] },
          { id: 'b', label: s + '2', items: [s] },
        ],
        overlaps: [{ sets: ['a', 'b'], label: s, items: [s] }],
      };
    case 'comparison-matrix':
      return {
        title: s,
        corner: s,
        columns: [s, s + '2'],
        rows: [
          { label: s, cells: [long, s] },
          { label: long.slice(0, 80), cells: ['', long] },
        ],
      };
    case 'timeline':
      return {
        title: s,
        events: [
          { label: s, text: long },
          { label: s + '2', text: s },
        ],
      };
    case 'railroad':
      return {
        title: s,
        rules: [
          {
            name: s,
            body: {
              type: 'sequence',
              items: [
                t(s),
                nt(long.slice(0, 60)),
                { type: 'choice', items: [t(s), nt(s)] },
                { type: 'repeat', item: t(s), separator: nt(s) },
              ],
            },
          },
        ],
      };
    case 'two-by-two':
      return {
        title: s,
        xAxis: { name: s, low: s, high: s },
        yAxis: { name: s, low: s, high: s },
        topLeft: { title: s, items: [s, long] },
        topRight: { title: s, items: [] },
        bottomLeft: { title: s, items: [long.slice(0, 80)] },
        bottomRight: { title: s, items: [s] },
      };
    case 'pyramid':
      return {
        title: s,
        levels: [
          { label: s, text: long.slice(0, 100) },
          { label: s + '2' },
          { label: s + '3', text: s },
        ],
      };
    case 'cycle':
      return { title: s, steps: [{ label: s, text: s }, { label: s + '2' }, { label: s + '3' }] };
    case 'gantt':
      return {
        title: s,
        sections: [
          {
            name: s,
            tasks: [
              { id: 'x1', label: s, start: '2025-03-01', days: 3 },
              { id: 'x2', label: long.slice(0, 100), start: '2025-03-02' },
            ],
          },
        ],
      };
  }
}
