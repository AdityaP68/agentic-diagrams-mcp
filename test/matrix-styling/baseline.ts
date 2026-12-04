// Generated 2026-12-04 from the server as built BEFORE the matrix-styling change (HEAD 04ff2e5 plus the uncommitted
// agent-friction tree): the "old specs unchanged" baseline of spec section 2 (rich mode off). Never regenerate it
// from a build that holds the feature. Before the change the result keys were exactly files, kind, stats.
export const OLD: Record<string, unknown> = {
  'gt-matrix': {
    title: 'Plans',
    corner: 'Feature',
    columns: ['Basic', 'Pro'],
    rows: [
      { label: 'Price', cells: ['$1', '$2'] },
      { label: 'Speed', cells: ['', 'fast'] },
    ],
  },
  'syntax-note': {
    title: 'Database options',
    corner: 'Criterion',
    columns: ['PostgreSQL', 'MySQL', 'SQLite'],
    rows: [
      { label: 'Concurrency', cells: ['Excellent (MVCC)', 'Good', 'Single writer'] },
      { label: 'Setup effort', cells: ['Moderate', 'Moderate', 'None'] },
    ],
  },
  'code-like-cells': {
    columns: ['Ledger', 'Keys'],
    rows: [
      { label: 'Analyst', cells: ['R read', 'X'] },
      { label: 'Analyst', cells: ['W write', 'r:'] },
      { label: '__proto__', cells: ['', 'constructor'] },
    ],
  },
  'alias-values-numbers': {
    columns: ['A', 'B'],
    rows: [
      { label: 'r1', values: [3, 4.5] },
      { label: 'r2', cells: [1, 'two'] },
    ],
  },
  'wide-and-long': {
    title: 'T'.repeat(120),
    corner: 'c'.repeat(60),
    columns: Array.from({ length: 12 }, (_, i) => `column ${i} ` + 'w'.repeat(40)),
    rows: Array.from({ length: 20 }, (_, i) => ({
      label: `row ${i} ` + 'l'.repeat(60),
      cells: Array.from({ length: 12 }, (_, j) =>
        j % 3 ? `cell ${i}.${j} ` + 'lorem ipsum '.repeat(10) : '',
      ),
    })),
  },
};

export const PINS = [
  {
    name: 'gt-matrix',
    theme: 'light',
    files: [
      'comparison-matrix-63de06394c9a.json',
      'comparison-matrix-63de06394c9a.png',
      'comparison-matrix-63de06394c9a.svg',
    ],
    svgSha256: '207d7882ad71dbb0229d3dca63d14bb1db1463e3dafd5a0f74623a43a907e8f7',
    sourceSha256: 'a487dcff2ba003b22cbbabeadba2a27aebd2510bab6ac472419c1ae651bf0232',
    stats: { drawn: 4, width: 313, height: 158, truncatedLabels: 0, pngWidth: 313, pngHeight: 158 },
  },
  {
    name: 'gt-matrix',
    theme: 'dark',
    files: [
      'comparison-matrix-012fc1052fae.json',
      'comparison-matrix-012fc1052fae.png',
      'comparison-matrix-012fc1052fae.svg',
    ],
    svgSha256: '327e1398a1afe493200802732cb86bcba4057f514e9817d78130d40f6190bf3b',
    sourceSha256: 'a487dcff2ba003b22cbbabeadba2a27aebd2510bab6ac472419c1ae651bf0232',
    stats: { drawn: 4, width: 313, height: 158, truncatedLabels: 0, pngWidth: 313, pngHeight: 158 },
  },
  {
    name: 'syntax-note',
    theme: 'light',
    files: [
      'comparison-matrix-28ea7abd4adc.json',
      'comparison-matrix-28ea7abd4adc.png',
      'comparison-matrix-28ea7abd4adc.svg',
    ],
    svgSha256: 'd961f94cbed4f871d40254a44989f238fa2b9677784ea9f21bfd9e708895a14a',
    sourceSha256: 'a9d648df8265d3e4110f6464a0b05c2c3b1eb40b043e6e79e63318e68485aa20',
    stats: { drawn: 6, width: 472, height: 158, truncatedLabels: 0, pngWidth: 472, pngHeight: 158 },
  },
  {
    name: 'syntax-note',
    theme: 'dark',
    files: [
      'comparison-matrix-27bd560a294b.json',
      'comparison-matrix-27bd560a294b.png',
      'comparison-matrix-27bd560a294b.svg',
    ],
    svgSha256: '5ba2157fb922b07909914c59a55a6378d95ca6376ce2983e8bfa172a2b1d4993',
    sourceSha256: 'a9d648df8265d3e4110f6464a0b05c2c3b1eb40b043e6e79e63318e68485aa20',
    stats: { drawn: 6, width: 472, height: 158, truncatedLabels: 0, pngWidth: 472, pngHeight: 158 },
  },
  {
    name: 'code-like-cells',
    theme: 'light',
    files: [
      'comparison-matrix-d4ce4ab103ff.json',
      'comparison-matrix-d4ce4ab103ff.png',
      'comparison-matrix-d4ce4ab103ff.svg',
    ],
    svgSha256: 'eef02237bbe64ba9cbefb142f3154346b70e53cf2e93184bbf569e78b9c153c8',
    sourceSha256: 'f4a0af01c87f43666e5c7282db752b579fb92f97e1a14cfd97ae8396302a3cdb',
    stats: { drawn: 6, width: 318, height: 157, truncatedLabels: 0, pngWidth: 318, pngHeight: 157 },
  },
  {
    name: 'code-like-cells',
    theme: 'dark',
    files: [
      'comparison-matrix-99973dc97a3f.json',
      'comparison-matrix-99973dc97a3f.png',
      'comparison-matrix-99973dc97a3f.svg',
    ],
    svgSha256: '8626437cd7ccfe3bb28ec0d2bf12d6f9c7c6dfb50dd465189df0df5d49fe449b',
    sourceSha256: 'f4a0af01c87f43666e5c7282db752b579fb92f97e1a14cfd97ae8396302a3cdb',
    stats: { drawn: 6, width: 318, height: 157, truncatedLabels: 0, pngWidth: 318, pngHeight: 157 },
  },
  {
    name: 'alias-values-numbers',
    theme: 'light',
    files: [
      'comparison-matrix-af1cc4e6e0d9.json',
      'comparison-matrix-af1cc4e6e0d9.png',
      'comparison-matrix-af1cc4e6e0d9.svg',
    ],
    svgSha256: 'e9390d49af62da611a056afb4e6e28b9da90d02d0aa3da315b78b0f279caabdc',
    sourceSha256: '5fc690cc4548df0fc6052f6bb1d46b7e1fd0f0b16c35815893ac4d7e5be223d6',
    stats: { drawn: 4, width: 313, height: 126, truncatedLabels: 0, pngWidth: 313, pngHeight: 126 },
  },
  {
    name: 'alias-values-numbers',
    theme: 'dark',
    files: [
      'comparison-matrix-d8d77e992fd5.json',
      'comparison-matrix-d8d77e992fd5.png',
      'comparison-matrix-d8d77e992fd5.svg',
    ],
    svgSha256: 'e3ca683aa59df6ed56c99b9c9dcc0f5b5c854abaa63b96d5dab063f1674f1c9e',
    sourceSha256: '5fc690cc4548df0fc6052f6bb1d46b7e1fd0f0b16c35815893ac4d7e5be223d6',
    stats: { drawn: 4, width: 313, height: 126, truncatedLabels: 0, pngWidth: 313, pngHeight: 126 },
  },
  {
    name: 'wide-and-long',
    theme: 'light',
    files: [
      'comparison-matrix-cdbb4a01f18f.json',
      'comparison-matrix-cdbb4a01f18f.png',
      'comparison-matrix-cdbb4a01f18f.svg',
    ],
    svgSha256: '406d1131e390ed1f1bd41ec1a956143267e0a07736028acac5b453efe3497d3f',
    sourceSha256: '0f1118ab1024f41fafcb79acb53c620a05681c2b79cb57d68ac3ad730d8f2ab2',
    stats: {
      drawn: 240,
      width: 2893,
      height: 1753,
      truncatedLabels: 193,
      pngWidth: 2400,
      pngHeight: 1454,
    },
  },
  {
    name: 'wide-and-long',
    theme: 'dark',
    files: [
      'comparison-matrix-9ef2f1851c0f.json',
      'comparison-matrix-9ef2f1851c0f.png',
      'comparison-matrix-9ef2f1851c0f.svg',
    ],
    svgSha256: '180a3cb38b2f55add661d01ed44e6fc97db59ccc1dc06f02fe26940e213ca718',
    sourceSha256: '0f1118ab1024f41fafcb79acb53c620a05681c2b79cb57d68ac3ad730d8f2ab2',
    stats: {
      drawn: 240,
      width: 2893,
      height: 1753,
      truncatedLabels: 193,
      pngWidth: 2400,
      pngHeight: 1454,
    },
  },
] as const;
