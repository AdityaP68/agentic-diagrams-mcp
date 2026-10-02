// Small SVG helpers shared by the custom writers. Deterministic: fixed precision, escaped text, no random ids.
export function esc(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

/** Format a number with at most 2 decimals and no trailing zeros ("-0" becomes "0"). */
export function n(v: number): string {
  const s = (Math.round(v * 100) / 100).toString();
  return s === '-0' ? '0' : s;
}
