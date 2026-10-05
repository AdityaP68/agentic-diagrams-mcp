// Label layout: wrap to a max width, cap lines with an ellipsis, report the measured box. Pure; worker-safe.
import { measureText } from './font.ts';

export interface LabelBox {
  lines: string[];
  width: number;
  height: number;
}

export interface LabelOpts {
  fontSize: number;
  maxWidth: number;
  maxLines: number;
  lineHeight?: number;
}

const ELLIPSIS = '…';

function fitWord(word: string, fontSize: number, maxWidth: number): string {
  // break an overlong single token by characters
  if (measureText(word, fontSize) <= maxWidth) return word;
  let out = '';
  for (const ch of word) {
    if (measureText(out + ch + ELLIPSIS, fontSize) > maxWidth) break;
    out += ch;
  }
  return out + ELLIPSIS;
}

/** Strip control characters (newlines become spaces) so labels can never break out of their element. */
export function cleanLabel(text: string): string {
  let out = '';
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    const hidden =
      c < 0x20 ||
      c === 0x7f ||
      (c >= 0x200b && c <= 0x200f) || // zero-width, LRM/RLM
      (c >= 0x2028 && c <= 0x202e) || // separators, bidi embeddings and overrides
      (c >= 0x2066 && c <= 0x2069) || // bidi isolates
      c === 0xfeff;
    out += hidden ? ' ' : ch;
  }
  return out.replace(/ {2,}/g, ' ').trim();
}

export function layoutLabel(raw: string, o: LabelOpts): LabelBox {
  const text = cleanLabel(raw);
  const lineHeight = o.lineHeight ?? Math.round(o.fontSize * 1.3);
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  let truncated = false;
  for (const w of words) {
    const word = fitWord(w, o.fontSize, o.maxWidth);
    const tryLine = cur ? `${cur} ${word}` : word;
    if (measureText(tryLine, o.fontSize) <= o.maxWidth) {
      cur = tryLine;
    } else {
      if (cur) lines.push(cur);
      cur = word;
    }
    if (lines.length >= o.maxLines) {
      truncated = true;
      break;
    }
  }
  if (!truncated && cur) lines.push(cur);
  if (lines.length > o.maxLines) {
    lines.length = o.maxLines;
    truncated = true;
  }
  if (truncated && lines.length > 0) {
    let last = lines[lines.length - 1]!;
    while (last && measureText(last + ELLIPSIS, o.fontSize) > o.maxWidth) last = last.slice(0, -1);
    lines[lines.length - 1] = last.trimEnd() + ELLIPSIS;
  }
  if (lines.length === 0) lines.push('');
  const width = Math.max(...lines.map((l) => measureText(l, o.fontSize)));
  return { lines, width, height: lines.length * lineHeight };
}
