// Spec fixtures for the M11 chart kinds (golden cases). Every batch adds its entries here.
const quarters = ['Q1', 'Q2', 'Q3', 'Q4'];

export const SPECS: Record<string, unknown> = {
  bar: {
    title: 'Revenue by quarter',
    categories: quarters,
    series: [{ name: 'Revenue', values: [120, 150.5, 98, 175] }],
    xLabel: 'Quarter',
    yLabel: 'Revenue',
    unit: 'k',
  },
  'bar-grouped': {
    title: 'Revenue and cost',
    categories: quarters,
    series: [
      { name: 'Revenue', values: [120, 150, 98, 175] },
      { name: 'Cost', values: [80, 95, 70, 110] },
      { name: 'Profit', values: [40, 55, -12, 65] },
    ],
  },
  'bar-stacked': {
    title: 'Traffic by source',
    categories: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    series: [
      { name: 'Direct', values: [30, 42, 38, 51, 47] },
      { name: 'Search', values: [55, 60, 49, 72, 66] },
      { name: 'Social', values: [12, -5, 20, 18, 9] },
    ],
    stacked: true,
  },
  line: {
    title: 'Latency (ms)',
    categories: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'],
    series: [
      { name: 'p50', values: [41, 39, 44, 40, 38, 37] },
      { name: 'p99', values: [210, 190, 260, 240, 205, 180] },
    ],
    xLabel: 'Month',
    yLabel: 'ms',
  },
  area: {
    title: 'Active users',
    categories: ['W1', 'W2', 'W3', 'W4', 'W5'],
    series: [{ name: 'Users', values: [100, 140, 135, 190, 230] }],
  },
  'area-stacked': {
    title: 'Requests by status',
    categories: ['W1', 'W2', 'W3', 'W4', 'W5'],
    series: [
      { name: '2xx', values: [900, 940, 980, 1010, 1100] },
      { name: '4xx', values: [60, 55, 70, 64, 80] },
      { name: '5xx', values: [5, 9, 3, 12, 4] },
    ],
    stacked: true,
  },
  scatter: {
    title: 'Height and weight',
    series: [
      {
        name: 'Group A',
        points: [
          { x: 150, y: 52 },
          { x: 160, y: 58 },
          { x: 165, y: 63 },
          { x: 172, y: 70 },
          { x: 180, y: 78 },
        ],
      },
      {
        name: 'Group B',
        points: [
          { x: 155, y: 60 },
          { x: 168, y: 55 },
          { x: 175, y: 80 },
          { x: 183, y: 72 },
        ],
      },
    ],
    xLabel: 'Height (cm)',
    yLabel: 'Weight (kg)',
  },
  pie: {
    title: 'Browser share',
    slices: [
      { label: 'Chrome', value: 64.7 },
      { label: 'Safari', value: 18.6 },
      { label: 'Edge', value: 5.3 },
      { label: 'Firefox', value: 3 },
      { label: 'Other', value: 8.4 },
    ],
    unit: '%',
  },
  donut: {
    title: 'Budget',
    slices: [
      { label: 'Salaries', value: 520000 },
      { label: 'Cloud', value: 140000 },
      { label: 'Marketing', value: 90000 },
      { label: 'Misc', value: 0 },
    ],
    centerLabel: 'Total spend',
  },
  histogram: {
    title: 'Response times',
    values: [
      12, 15, 15, 18, 22, 23, 25, 25, 26, 28, 31, 33, 35, 36, 40, 44, 47, 52, 61, 75, 90, 120,
    ],
    bins: 8,
    xLabel: 'Milliseconds',
    yLabel: 'Requests',
    unit: 'ms',
  },
  boxplot: {
    title: 'Build time by team',
    groups: [
      { name: 'Alpha', values: [4, 5, 5, 6, 7, 7, 8, 9, 9, 10, 11, 25] },
      { name: 'Beta', values: [8, 9, 10, 10, 11, 12, 12, 13, 14, 15] },
      { name: 'Gamma', values: [2, 6, 7, 8, 8, 9, 9, 10, 18, 19, 20] },
    ],
    yLabel: 'Minutes',
    unit: 'min',
  },
  heatmap: {
    title: 'Commits by weekday and hour',
    rows: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    columns: ['9', '11', '13', '15', '17'],
    values: [
      [3, 8, 2, 9, 4],
      [5, 12, 4, 11, 6],
      [4, 10, 3, 14, 5],
      [6, 9, 1, 12, 8],
      [2, 5, 0, 6, 9],
    ],
  },
  radar: {
    title: 'Team skills',
    axes: ['Speed', 'Quality', 'Reliability', 'Docs', 'Testing', 'Design'],
    series: [
      { name: 'Team A', values: [8, 6, 7, 4, 7, 5] },
      { name: 'Team B', values: [5, 9, 8, 7, 6, 8] },
    ],
  },
  waterfall: {
    title: 'Profit bridge',
    steps: [
      { label: 'Revenue', value: 500 },
      { label: 'Cost of sales', value: -210 },
      { label: 'Gross profit', total: true },
      { label: 'Salaries', value: -150 },
      { label: 'Marketing', value: -60 },
      { label: 'Other income', value: 25 },
      { label: 'Net profit', total: true },
    ],
    unit: 'k',
  },
  'chart-funnel': {
    title: 'Signup funnel',
    stages: [
      { label: 'Visitors', value: 12000 },
      { label: 'Signed up', value: 3400 },
      { label: 'Activated', value: 1800 },
      { label: 'Paid', value: 420 },
    ],
  },
  'chart-treemap': {
    title: 'Disk usage',
    nodes: [
      { id: 'src' },
      { id: 'app', parent: 'src' },
      { id: 'main.ts', parent: 'app', value: 120 },
      { id: 'util.ts', parent: 'app', value: 45 },
      { id: 'lib', parent: 'src' },
      { id: 'parser.ts', parent: 'lib', value: 210 },
      { id: 'lexer.ts', parent: 'lib', value: 95 },
      { id: 'docs', value: 160 },
      { id: 'assets' },
      { id: 'logo.png', parent: 'assets', value: 80 },
      { id: 'font.woff', parent: 'assets', value: 35 },
      { id: 'README.md', value: 12 },
    ],
    unit: 'KB',
  },
  'chart-sunburst': {
    title: 'Disk usage',
    nodes: [
      { id: 'src' },
      { id: 'app', parent: 'src' },
      { id: 'main.ts', parent: 'app', value: 120 },
      { id: 'util.ts', parent: 'app', value: 45 },
      { id: 'lib', parent: 'src' },
      { id: 'parser.ts', parent: 'lib', value: 210 },
      { id: 'lexer.ts', parent: 'lib', value: 95 },
      { id: 'docs', value: 160 },
      { id: 'assets' },
      { id: 'logo.png', parent: 'assets', value: 80 },
      { id: 'font.woff', parent: 'assets', value: 35 },
      { id: 'README.md', value: 12 },
    ],
    unit: 'KB',
  },
  sankey: {
    title: 'Energy flow',
    nodes: ['Coal', 'Gas', 'Wind', 'Power plants', 'Industry', 'Homes', 'Losses'],
    links: [
      { source: 'Coal', target: 'Power plants', value: 40 },
      { source: 'Gas', target: 'Power plants', value: 30 },
      { source: 'Wind', target: 'Power plants', value: 25 },
      { source: 'Gas', target: 'Homes', value: 10 },
      { source: 'Power plants', target: 'Industry', value: 50 },
      { source: 'Power plants', target: 'Homes', value: 35 },
      { source: 'Power plants', target: 'Losses', value: 10 },
    ],
    unit: 'TWh',
  },
  chord: {
    title: 'Trade between regions',
    entities: ['Europe', 'Asia', 'Americas', 'Africa'],
    matrix: [
      [0, 30, 20, 8],
      [25, 5, 18, 12],
      [15, 22, 0, 4],
      [10, 9, 3, 0],
    ],
    unit: 'bn',
  },
};
