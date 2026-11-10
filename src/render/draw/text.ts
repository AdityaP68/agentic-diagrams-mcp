// Draw text layout: the labels' cleaning and wrapping, plus the rule that a text empty after cleaning is not drawn and
// counts as one cut. Pure; worker-safe.
import { cleanLabel, layoutLabel, type LabelBox, type LabelOpts } from '../labels.ts';

/** Like `layoutLabel`, but a text with nothing left after cleaning gives no lines and counts as cut. */
export function layoutDraw(raw: string, o: LabelOpts): LabelBox {
  if (cleanLabel(raw) === '') return { lines: [], width: 0, height: 0, truncated: true };
  return layoutLabel(raw, o);
}

/** Cut a cleaned text to `max` code points with an ellipsis; reports the cut. */
export function cutCodePoints(raw: string, max: number): { text: string; cut: boolean } {
  const clean = cleanLabel(raw);
  const pts = [...clean];
  if (pts.length <= max) return { text: clean, cut: false };
  return {
    text:
      pts
        .slice(0, max - 1)
        .join('')
        .trimEnd() + '…',
    cut: true,
  };
}
