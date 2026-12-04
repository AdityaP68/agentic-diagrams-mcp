// Generated 2026-12-04 from the server as built BEFORE the sequence-frames change (tag canvas-routing tree):
// the "as before the change" baseline of spec section 6, row "old specs unchanged". Never regenerate it from a
// build that holds the feature. SYNTAX_EXAMPLE is the example of docs/knowledge/syntax/sequence.md as it was then.
export const SYNTAX_EXAMPLE = {
  title: 'Checkout',
  participants: [{ id: 'web', label: 'Web app' }, { id: 'api' }, { id: 'db', label: 'Database' }],
  messages: [
    { from: 'web', to: 'api', text: 'POST /orders' },
    { from: 'api', to: 'api', text: 'validate cart' },
    { from: 'api', to: 'db', text: 'insert', kind: 'async' },
    { from: 'db', to: 'api', text: 'row id', kind: 'reply' },
  ],
  notes: [{ over: ['web', 'api'], text: 'retried once on failure', after: 2 }],
};
export const PINS = [
  {
    name: 'gt-sequence',
    theme: 'light',
    files: ['sequence-f88aec64d8b5.json', 'sequence-f88aec64d8b5.png', 'sequence-f88aec64d8b5.svg'],
    svgSha256: 'da5d1798399c461488fbab2b1881234f0af327be33a8784650d3a3a3522b230d',
    stats: {
      drawn: 10,
      width: 382,
      height: 417,
      truncatedLabels: 0,
      pngWidth: 382,
      pngHeight: 417,
    },
  },
  {
    name: 'gt-sequence',
    theme: 'dark',
    files: ['sequence-9f33d01fa9e1.json', 'sequence-9f33d01fa9e1.png', 'sequence-9f33d01fa9e1.svg'],
    svgSha256: 'baad3872f1877b61918f1ddda8024d4616dc9add7c4064bf7fd3b159eebe32ae',
    stats: {
      drawn: 10,
      width: 382,
      height: 417,
      truncatedLabels: 0,
      pngWidth: 382,
      pngHeight: 417,
    },
  },
  {
    name: 'gt-no-messages',
    theme: 'light',
    files: ['sequence-81842790d3d0.json', 'sequence-81842790d3d0.png', 'sequence-81842790d3d0.svg'],
    svgSha256: '0456f2e9fd9631049f4dfab905ea3b7517c41a3b664ee759dd8165eed6022f27',
    stats: { drawn: 1, width: 106, height: 118, truncatedLabels: 0, pngWidth: 106, pngHeight: 118 },
  },
  {
    name: 'gt-no-messages',
    theme: 'dark',
    files: ['sequence-a2be5dcf8071.json', 'sequence-a2be5dcf8071.png', 'sequence-a2be5dcf8071.svg'],
    svgSha256: '835083fb043f7438fdb1df3d41612ff5ea354fa7dc6db92b964cdaca7a1f3dc6',
    stats: { drawn: 1, width: 106, height: 118, truncatedLabels: 0, pngWidth: 106, pngHeight: 118 },
  },
  {
    name: 'syntax-note',
    theme: 'light',
    files: ['sequence-d08f13d7a103.json', 'sequence-d08f13d7a103.png', 'sequence-d08f13d7a103.svg'],
    svgSha256: 'b099e87f06e29cffdd4eb1dd7ce202ab17014d99baf7bb2a746d21c52ca73393',
    stats: { drawn: 8, width: 386, height: 350, truncatedLabels: 0, pngWidth: 386, pngHeight: 350 },
  },
  {
    name: 'syntax-note',
    theme: 'dark',
    files: ['sequence-9e77809a96dd.json', 'sequence-9e77809a96dd.png', 'sequence-9e77809a96dd.svg'],
    svgSha256: '86a96b4c59c36bdf685a31a7c40ec8e026d99f3bc30cc347078a4e01918def62',
    stats: { drawn: 8, width: 386, height: 350, truncatedLabels: 0, pngWidth: 386, pngHeight: 350 },
  },
] as const;
