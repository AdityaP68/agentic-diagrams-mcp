// The author-text rule shared by the IR and the diagram specs: no control, bidi, invisible or zero-width characters,
// non-characters or lone surrogates. Pure and worker-safe; imports nothing.

// C0/C1 controls, DEL, line/paragraph separators, bidi controls, zero-width and non-characters.
// Written as code-point ranges (not literal characters) so editors and formatters cannot mangle them.
const BAD_RANGES: [number, number][] = [
  [0x0, 0x1f],
  [0x7f, 0x9f],
  [0x061c, 0x061c], // Arabic letter mark (bidi)
  [0x180e, 0x180e],
  [0x200b, 0x200f],
  [0x2028, 0x202e],
  [0x2060, 0x2064], // word joiner, invisible operators
  [0x2066, 0x2069],
  [0xfeff, 0xfeff],
  [0xfffe, 0xffff],
  [0xe0000, 0xe007f], // tag characters
  [0xd800, 0xdfff], // lone surrogates (pairs arrive as one code point)
];
export const isBadCode = (c: number): boolean => BAD_RANGES.some(([a, b]) => c >= a && c <= b);
export const isCleanText = (s: string): boolean => {
  for (const ch of s) if (isBadCode(ch.codePointAt(0)!)) return false;
  return true;
};
export const CLEAN_MSG =
  'must not contain control, bidi, invisible or zero-width characters, non-characters or lone surrogates';
