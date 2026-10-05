// Sample specs for every M6 kind (used by goldens, e2e and visual checks). Each one deliberately includes a long
// label, a non-ASCII label and markup-like text so the golden also covers wrapping, truncation and escaping.
export const LONG =
  'An exceptionally long label that goes well past any sensible box width and forces wrapping';

export const SPECS: Record<string, unknown> = {
  sequence: {
    title: 'Checkout flow',
    participants: [
      { id: 'user', label: 'Customer' },
      { id: 'web', label: 'Web <App> & "Shop"' },
      { id: 'api', label: 'Order API' },
      { id: 'db', label: 'Datenbank (Größe)' },
    ],
    messages: [
      { from: 'user', to: 'web', text: 'Click "Buy"' },
      { from: 'web', to: 'api', text: 'POST /orders', kind: 'async' },
      { from: 'api', to: 'api', text: 'validate cart' },
      { from: 'api', to: 'db', text: LONG },
      { from: 'db', to: 'api', text: 'row id', kind: 'reply' },
      { from: 'api', to: 'web', text: '201 Created', kind: 'reply' },
      { from: 'web', to: 'user', text: 'Order confirmed ✓', kind: 'reply' },
    ],
    notes: [
      { over: 'api', text: 'Idempotent by cart id', after: 3 },
      {
        over: ['web', 'db'],
        text: 'Everything between these two is retried once on failure',
        after: 5,
      },
    ],
  },
  timeline: {
    title: 'Release history',
    events: [
      { label: '2021', text: 'Project kickoff and first prototype' },
      { label: 'Q3 2022', text: 'Public beta with 400 teams' },
      { label: 'March 2023 to June 2023', text: LONG },
      { label: '2024-01-15', text: 'Version 1.0 <stable> & supported' },
    ],
  },
  gantt: {
    title: 'Website relaunch',
    sections: [
      {
        name: 'Design',
        tasks: [
          { id: 'research', label: 'User research', start: '2025-01-06', days: 10 },
          {
            id: 'wire',
            label: 'Wireframes and a very long task name that must wrap or truncate',
            start: '2025-01-13',
            end: '2025-01-31',
          },
        ],
      },
      {
        name: 'Build',
        tasks: [
          { id: 'front', label: 'Front end', start: '2025-01-27', end: '2025-03-14' },
          { id: 'back', label: 'Back end', start: '2025-02-03', days: 35 },
          { id: 'launch', label: 'Launch day', start: '2025-03-17' },
        ],
      },
    ],
  },
  fishbone: {
    title: 'Why did the deploy fail?',
    effect: 'Failed production deploy',
    categories: [
      {
        name: 'People',
        causes: [
          {
            text: 'On-call unfamiliar with the service',
            subcauses: ['No handover notes', 'New hire'],
          },
          { text: 'Rushed review' },
        ],
      },
      {
        name: 'Process',
        causes: [{ text: 'No staging soak' }, { text: LONG }, { text: 'Manual config edit' }],
      },
      {
        name: 'Tools',
        causes: [{ text: 'Flaky CI', subcauses: ['Shared runners'] }, { text: 'Stale cache' }],
      },
      { name: 'Environment', causes: [{ text: 'Quota exhausted' }, { text: 'Region outage' }] },
      { name: 'Ünïcode & <Markup>', causes: [{ text: 'Locale-specific date parse' }] },
    ],
  },
  swot: {
    title: 'Coffee shop expansion',
    strengths: [
      'Loyal regulars',
      'Prime corner location',
      'In-house roasting that customers rave about in reviews',
    ],
    weaknesses: ['Small kitchen', 'Single supplier'],
    opportunities: ['Office park opening next door', 'Catering for events'],
    threats: ['Chain opening nearby', 'Rising bean prices', LONG],
  },
  'two-by-two': {
    title: 'Prioritisation',
    xAxis: { name: 'Effort', low: 'Low effort', high: 'High effort' },
    yAxis: { name: 'Impact', low: 'Low impact', high: 'High impact' },
    topLeft: { title: 'Quick wins', items: ['Fix typos in onboarding', 'Cache the home page'] },
    topRight: { title: 'Big bets', items: ['Rewrite billing', LONG] },
    bottomLeft: { title: 'Fill-ins', items: ['Rename a button'] },
    bottomRight: { title: 'Money pits', items: [] },
  },
  'comparison-matrix': {
    title: 'Database options',
    corner: 'Criterion',
    columns: ['PostgreSQL', 'MySQL', 'SQLite'],
    rows: [
      { label: 'Concurrency', cells: ['Excellent (MVCC)', 'Good', 'Single writer'] },
      { label: 'Setup effort', cells: ['Moderate', 'Moderate', 'None, embedded in the app'] },
      { label: 'Best for', cells: [LONG, 'Web workloads & <legacy> apps', 'Local tools'] },
    ],
  },
  pyramid: {
    title: 'Needs hierarchy',
    levels: [
      { label: 'Self-actualization', text: 'Creativity and growth' },
      { label: 'Esteem' },
      { label: 'Belonging', text: 'Friends, family and community' },
      { label: 'Safety' },
      { label: 'Physiological', text: LONG },
    ],
  },
  cycle: {
    title: 'Plan, do, check, act',
    steps: [
      { label: 'Plan', text: 'Define the goal' },
      { label: 'Do', text: 'Run a small experiment' },
      { label: 'Check', text: LONG },
      { label: 'Act' },
    ],
  },
  venn: {
    title: 'Skills',
    sets: [
      { id: 'a', label: 'Design', items: ['Layout', 'Colour'] },
      { id: 'b', label: 'Code', items: ['Types', 'Tests'] },
      { id: 'c', label: 'Product', items: ['Roadmap'] },
    ],
    overlaps: [
      { sets: ['a', 'b'], label: 'Prototyping' },
      { sets: ['b', 'c'], items: ['Estimates'] },
      { sets: ['a', 'b', 'c'], label: 'Unicorn' },
    ],
  },
  railroad: {
    title: 'Number literal',
    rules: [
      {
        name: 'number',
        body: {
          type: 'sequence',
          items: [
            { type: 'optional', item: { type: 'terminal', text: '-' } },
            {
              type: 'choice',
              items: [
                { type: 'terminal', text: '0' },
                {
                  type: 'sequence',
                  items: [
                    { type: 'nonterminal', text: 'digit 1-9' },
                    { type: 'repeat', min: 0, item: { type: 'nonterminal', text: 'digit' } },
                  ],
                },
              ],
            },
            {
              type: 'optional',
              item: {
                type: 'sequence',
                items: [
                  { type: 'terminal', text: '.' },
                  { type: 'repeat', min: 1, item: { type: 'nonterminal', text: 'digit' } },
                ],
              },
            },
          ],
        },
      },
      {
        name: 'list',
        body: {
          type: 'repeat',
          min: 1,
          item: { type: 'nonterminal', text: 'number' },
          separator: { type: 'terminal', text: ',' },
        },
      },
    ],
  },
};

export const NESTED_VENN = {
  title: 'Containment',
  mode: 'nested',
  sets: [
    { id: 'all', label: 'Animals', items: ['Fungi do not count'] },
    { id: 'mam', label: 'Mammals', items: ['Whales'] },
    { id: 'dog', label: 'Dogs' },
  ],
};
