// Hostile strings shared by the M8 tests (built with code points: invisible characters never appear literally).
export const cp = (...n: number[]) => String.fromCodePoint(...n);
export const isCtl = (c: string) => {
  const k = c.codePointAt(0)!;
  return k < 0x20 || k === 0x7f || k === 0x2028 || k === 0x2029;
};
export const noCtl = (s: string) => [...s].map((c) => (isCtl(c) ? ' ' : c)).join('');

export const HOSTILE: string[] = [
  '\n%% injected',
  'a\r\nclick n0 href "javascript:alert(1)"',
  '%%{init: {"securityLevel":"loose"}}%%',
  '---\ntitle: x\n---',
  'end',
  'x"]; classDef a fill:red; n9["',
  ':::evil',
  '<script>alert(1)</script>',
  '<br/>',
  '<img src=x onerror=alert(1)>',
  '<a href="x" onclick="y">z</a>',
  '[*] --> n0',
  '\ntitle injected',
  '\nsection injected',
  '\nparticipant evil',
  'a;b;c',
  '`md`',
  '"quoted"',
  'back\\slash',
  `${cp(0x2028)}ls${cp(0x2029)}ps`,
  `${cp(0)}nul`,
  `zw${cp(0x200b, 0x202e, 0xfeff)}bidi`,
  `${cp(0xd800)}lone`,
  '😀 emoji',
  'javascript:alert(1)',
  '}\nend\n}',
  'subgraph x',
  'n0 --> n0',
  'Note over p0: x',
  'a'.repeat(95),
];
