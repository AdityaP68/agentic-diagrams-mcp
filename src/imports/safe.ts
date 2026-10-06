// Sanitizing text that comes from analyzed files (import specifiers) before it becomes an IR id or label.
// Ids are bounded and free of control characters (the IR rejects them); look-alike separators, bidi and
// zero-width characters are escaped so a specifier cannot disguise itself in a render.

const MAX_TEXT = 200;

function bad(code: number): boolean {
  return (
    code < 0x20 ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0xad ||
    (code >= 0x200b && code <= 0x200f) ||
    code === 0x2028 ||
    code === 0x2029 ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2060 && code <= 0x2064) ||
    (code >= 0x2066 && code <= 0x2069) ||
    code === 0xfeff ||
    (code >= 0xd800 && code <= 0xdfff)
  );
}

/** Escape disallowed characters as \u{hex} and cap the length by code points (adds an ellipsis when cut). */
export function cleanText(s: string, max = MAX_TEXT): string {
  let out = '';
  let n = 0;
  for (const ch of s) {
    if (n >= max) return `${out}…`;
    const code = ch.codePointAt(0)!;
    out += bad(code) ? `\\u{${code.toString(16)}}` : ch;
    n++;
  }
  return out;
}
