// Text measurement from the bundled DejaVu Sans (the same font resvg uses for PNG), so box sizes
// computed here match what is drawn. Minimal TrueType reader: head.unitsPerEm, cmap (format 4/12), hhea, hmtx.
// NOTE: render/* modules run inside worker threads under Node's type stripping: no enums, no parameter properties.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FONT_FILE = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../assets/fonts/DejaVuSans.ttf',
);
export const FONT_FAMILY = 'DejaVu Sans';
export const MONO_FONT_FILE = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../assets/fonts/DejaVuSansMono.ttf',
);
export const MONO_FONT_FAMILY = 'DejaVu Sans Mono';
// same rule as the sans stack: unquoted family names, safe inside a double-quoted attribute
export const MONO_FONT_STACK = `ui-monospace, SFMono-Regular, Menlo, ${MONO_FONT_FAMILY}, monospace`;
// unquoted multi-word family names are valid CSS and keep the value safe inside a double-quoted attribute
export const SYSTEM_FONT_STACK = `ui-sans-serif, system-ui, -apple-system, Segoe UI, ${FONT_FAMILY}, sans-serif`;

interface Metrics {
  unitsPerEm: number;
  advance: (cp: number) => number;
}

const cache = new Map<string, { bytes: Uint8Array; metrics: Metrics }>();

export function fontBytes(): Uint8Array {
  return load(FONT_FILE).bytes;
}

export function monoFontBytes(): Uint8Array {
  return load(MONO_FONT_FILE).bytes;
}

function load(file: string) {
  const hit = cache.get(file);
  if (hit) return hit;
  const buf = readFileSync(file);
  const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tables = new Map<string, number>();
  const numTables = dv.getUint16(4);
  for (let i = 0; i < numTables; i++) {
    const o = 12 + i * 16;
    tables.set(
      String.fromCharCode(
        dv.getUint8(o),
        dv.getUint8(o + 1),
        dv.getUint8(o + 2),
        dv.getUint8(o + 3),
      ),
      dv.getUint32(o + 8),
    );
  }
  const need = (t: string) => {
    const v = tables.get(t);
    if (v === undefined) throw new Error(`font missing table ${t}`);
    return v;
  };
  const unitsPerEm = dv.getUint16(need('head') + 18);
  const numHMetrics = dv.getUint16(need('hhea') + 34);
  const hmtx = need('hmtx');
  const glyphAdvance = (g: number) => dv.getUint16(hmtx + 4 * Math.min(g, numHMetrics - 1));

  const cmap = need('cmap');
  const nSub = dv.getUint16(cmap + 2);
  let sub = -1;
  for (let i = 0; i < nSub; i++) {
    const plat = dv.getUint16(cmap + 4 + i * 8);
    const enc = dv.getUint16(cmap + 6 + i * 8);
    if ((plat === 3 && (enc === 1 || enc === 10)) || (plat === 0 && enc >= 3)) {
      const off = cmap + dv.getUint32(cmap + 8 + i * 8);
      const fmt = dv.getUint16(off);
      if (fmt === 4 || fmt === 12) {
        if (sub < 0 || fmt === 12) sub = off;
      }
    }
  }
  if (sub < 0) throw new Error('font has no usable cmap');
  const fmt = dv.getUint16(sub);
  const glyphFor = (cp: number): number => {
    if (fmt === 4) {
      if (cp > 0xffff) return 0;
      const segX2 = dv.getUint16(sub + 6);
      const endCodes = sub + 14;
      const startCodes = endCodes + segX2 + 2;
      const deltas = startCodes + segX2;
      const rangeOffsets = deltas + segX2;
      let lo = 0;
      let hi = segX2 / 2 - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const end = dv.getUint16(endCodes + mid * 2);
        const start = dv.getUint16(startCodes + mid * 2);
        if (cp > end) lo = mid + 1;
        else if (cp < start) hi = mid - 1;
        else {
          const ro = dv.getUint16(rangeOffsets + mid * 2);
          if (ro === 0) return (cp + dv.getInt16(deltas + mid * 2)) & 0xffff;
          const g = dv.getUint16(rangeOffsets + mid * 2 + ro + (cp - start) * 2);
          return g === 0 ? 0 : (g + dv.getInt16(deltas + mid * 2)) & 0xffff;
        }
      }
      return 0;
    }
    const nGroups = dv.getUint32(sub + 12);
    let lo = 0;
    let hi = nGroups - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const g = sub + 16 + mid * 12;
      const start = dv.getUint32(g);
      const end = dv.getUint32(g + 4);
      if (cp > end) lo = mid + 1;
      else if (cp < start) hi = mid - 1;
      else return dv.getUint32(g + 8) + (cp - start);
    }
    return 0;
  };
  const memo = new Map<number, number>();
  const advance = (cp: number) => {
    let a = memo.get(cp);
    if (a === undefined) {
      a = glyphAdvance(glyphFor(cp));
      memo.set(cp, a);
    }
    return a;
  };
  const loaded = { bytes, metrics: { unitsPerEm, advance } };
  cache.set(file, loaded);
  return loaded;
}

/** Width of `text` in px at `fontSize` (single line; no kerning, which keeps it deterministic and slightly conservative). */
export function measureText(text: string, fontSize: number, mono = false): number {
  const { unitsPerEm, advance } = load(mono ? MONO_FONT_FILE : FONT_FILE).metrics;
  let units = 0;
  for (const ch of text) units += advance(ch.codePointAt(0)!);
  return (units * fontSize) / unitsPerEm;
}
