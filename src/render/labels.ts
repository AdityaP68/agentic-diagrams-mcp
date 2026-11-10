// Label layout: wrap to a max width, cap lines with an ellipsis, report the measured box. Pure; worker-safe.
import { measureText } from './font.ts';

export interface LabelBox {
  lines: string[];
  width: number;
  height: number;
  /** True when text was cut (an ellipsis was written): lines beyond the cap, or an overlong word. */
  truncated?: boolean;
}

export interface LabelOpts {
  fontSize: number;
  maxWidth: number;
  maxLines: number;
  lineHeight?: number;
  /** Measure with the monospaced face (the line style's node and edge labels). */
  mono?: boolean;
}

const ELLIPSIS = '…';

function fitWord(word: string, fontSize: number, maxWidth: number, mono: boolean): string {
  // break an overlong single token by characters (the caller sees the cut as a trailing ellipsis)
  if (measureText(word, fontSize, mono) <= maxWidth) return word;
  let out = '';
  for (const ch of word) {
    if (measureText(out + ch + ELLIPSIS, fontSize, mono) > maxWidth) break;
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
      c === 0xfeff ||
      c === 0x061c || // Arabic letter mark (a bidi control)
      (c >= 0x2060 && c <= 0x206f) || // word joiner, invisible operators, deprecated format controls
      (c >= 0x80 && c <= 0x9f) || // C1 controls
      c === 0xfffe ||
      c === 0xffff || // not XML characters: the whole SVG would be refused
      (c >= 0xfff9 && c <= 0xfffb) || // interlinear annotation marks (invisible)
      (c >= 0xe0000 && c <= 0xe007f); // tag characters (invisible)
    out += hidden ? ' ' : ch;
  }
  return out.replace(/ {2,}/g, ' ').trim();
}

export function layoutLabel(raw: string, o: LabelOpts): LabelBox {
  const text = cleanLabel(raw);
  const mono = o.mono === true;
  const lineHeight = o.lineHeight ?? Math.round(o.fontSize * 1.3);
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  let truncated = false;
  let wordCut = false; // an overlong word was shortened (reported, but does not stop the line loop)
  for (const w of words) {
    const word = fitWord(w, o.fontSize, o.maxWidth, mono);
    if (word !== w) wordCut = true;
    const tryLine = cur ? `${cur} ${word}` : word;
    if (measureText(tryLine, o.fontSize, mono) <= o.maxWidth) {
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
    while (last && measureText(last + ELLIPSIS, o.fontSize, mono) > o.maxWidth)
      last = last.slice(0, -1);
    lines[lines.length - 1] = last.trimEnd() + ELLIPSIS;
  }
  if (lines.length === 0) lines.push('');
  const width = Math.max(...lines.map((l) => measureText(l, o.fontSize, mono)));
  return {
    lines,
    width,
    height: lines.length * lineHeight,
    ...(truncated || wordCut ? { truncated: true } : {}),
  };
}
