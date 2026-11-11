// The accessibility gate of the style registry: WCAG 2.x contrast for text and meaning-carrying lines, colour-vision
// separation of the kind fills (CIEDE2000 after Machado 2009 simulation) and a minimum type size. Pure arithmetic on
// token values: no fs, no state, no randomness. Contract: docs/knowledge/spec/style-registry.md ("Contrast gate").
import type { StyleSpec, Tokens } from './spec.ts';

export interface Failure {
  style: string;
  variant: 'light' | 'dark';
  rule: 'text' | 'line' | 'cvd' | 'size';
  /** Token path of the foreground (for `cvd`, the lower slot of the pair; for `size`, the type slot's size). */
  fg: string;
  /** Token path of the background (absent for `size`). */
  bg?: string;
  value: number;
  need: number;
}

const NEED_TEXT = 4.5;
const NEED_LINE = 3;
const NEED_CVD = 5;
const NEED_SIZE = 12;
const VARIANTS = ['light', 'dark'] as const;

type Rgb = [number, number, number];

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function parseHex(c: string): Rgb {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c);
  if (!m) throw new Error(`not a #rrggbb colour: ${JSON.stringify(c.slice(0, 20))}`);
  return [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)];
}

const toLinear = (v8: number): number => {
  const v = v8 / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
const fromLinear = (v: number): number => {
  const x = Math.min(1, Math.max(0, v));
  return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
};

const luminance = (rgb: Rgb): number =>
  0.2126 * toLinear(rgb[0]) + 0.7152 * toLinear(rgb[1]) + 0.0722 * toLinear(rgb[2]);

/** WCAG 2.x contrast ratio of two `#rrggbb` colours: (L1 + 0.05) / (L2 + 0.05), lighter over darker. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(parseHex(a));
  const lb = luminance(parseHex(b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const hex2 = (n: number): string => n.toString(16).padStart(2, '0');

/** Level fill `i` (0..4) of the tone ramp: `ramp[0] + (ramp[1] - ramp[0]) * i / 4` per sRGB channel, rounded half up. */
export function levelFill(ramp: readonly [string, string], i: number): string {
  const a = parseHex(ramp[0]);
  const b = parseHex(ramp[1]);
  let out = '#';
  for (let c = 0; c < 3; c++) out += hex2(Math.floor(a[c]! + ((b[c]! - a[c]!) * i) / 4 + 0.5));
  return out;
}

/** Text colour on a level fill: ink or page, whichever contrasts more (ties: ink). */
export function levelText(t: Pick<Tokens, 'colour' | 'ramp'>, i: number): string {
  const bg = levelFill(t.ramp, i);
  return contrastRatio(t.colour.ink, bg) >= contrastRatio(t.colour.page, bg)
    ? t.colour.ink
    : t.colour.page;
}

// ---- colour-vision separation --------------------------------------------------------------------------------------

// Machado, Oliveira and Fernandes (2009), severity 1.0, applied to linear sRGB.
const CVD: readonly (readonly number[])[] = [
  // protan
  [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  // deutan
  [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  // tritan
  [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
];

function simulate(rgb: Rgb, m: readonly number[]): Rgb {
  const r = toLinear(rgb[0]);
  const g = toLinear(rgb[1]);
  const b = toLinear(rgb[2]);
  const out = (i: number) => fromLinear(m[i]! * r + m[i + 1]! * g + m[i + 2]! * b) * 255;
  return [out(0), out(3), out(6)];
}

type Lab = [number, number, number];

/** sRGB (0..255, not rounded) to CIE L*a*b* under D65. */
function toLab(rgb: Rgb): Lab {
  const r = toLinear(rgb[0]);
  const g = toLinear(rgb[1]);
  const b = toLinear(rgb[2]);
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 / 116) * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

const rad = (d: number): number => (d * Math.PI) / 180;
const deg = (r: number): number => (r * 180) / Math.PI;

/** CIEDE2000 (Sharma, Wu and Dalal, 2005) with kL = kC = kH = 1. */
function deltaE2000(p: Lab, q: Lab): number {
  const [L1, a1, b1] = p;
  const [L2, a2, b2] = q;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cbar ** 7 / (Cbar ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const hp = (b: number, a: number) =>
    b === 0 && a === 0 ? 0 : (deg(Math.atan2(b, a)) + 360) % 360;
  const h1p = hp(b1, a1p);
  const h2p = hp(b2, a2p);
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp / 2));
  const Lbp = (L1 + L2) / 2;
  const Cbp = (C1p + C2p) / 2;
  let hbp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hbp = (h1p + h2p) / 2;
    else hbp = (h1p + h2p + (h1p + h2p < 360 ? 360 : -360)) / 2;
  }
  const T =
    1 -
    0.17 * Math.cos(rad(hbp - 30)) +
    0.24 * Math.cos(rad(2 * hbp)) +
    0.32 * Math.cos(rad(3 * hbp + 6)) -
    0.2 * Math.cos(rad(4 * hbp - 63));
  const dTheta = 30 * Math.exp(-(((hbp - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lbp - 50) ** 2) / Math.sqrt(20 + (Lbp - 50) ** 2);
  const Sc = 1 + 0.045 * Cbp;
  const Sh = 1 + 0.015 * Cbp * T;
  const Rt = -Math.sin(rad(2 * dTheta)) * Rc;
  const l = dLp / Sl;
  const c = dCp / Sc;
  const h = dHp / Sh;
  return Math.sqrt(l * l + c * c + h * h + Rt * c * h);
}

// ---- token access ---------------------------------------------------------------------------------------------------

/** A colour token or a `tone:<name>` fill as one colour: a tone is its mark colour blended at its opacity over the page. */
function solid(t: Tokens, value: string): string {
  if (!value.startsWith('tone:')) return value;
  const tone = Object.hasOwn(t.tones, value.slice(5)) ? t.tones[value.slice(5)] : undefined;
  if (!tone) throw new Error(`unknown tone: ${JSON.stringify(value.slice(0, 40))}`);
  const mark = parseHex(tone.colour === 'accent' ? t.colour.accent : t.colour.ink);
  const page = parseHex(t.colour.page);
  const mix = (i: 0 | 1 | 2) => Math.round(mark[i] * tone.opacity + page[i] * (1 - tone.opacity));
  const h = (v: number) => v.toString(16).padStart(2, '0');
  return `#${h(mix(0))}${h(mix(1))}${h(mix(2))}`;
}

/** The kit entries that are filled areas (text sits on them); the others are strokes or text colours. */
const KIT_FILLS = [
  'hl',
  'dep',
  'path',
  'sorted',
  'pivot',
  'range',
  'redFill',
  'blackFill',
  'mutedFill',
  'head',
  'bar',
] as const;
/** The other kit fills ink sits on (`mutedFill` is in the common list; `blackFill` has `blackText`; `bar` no text). */
const KIT_INK_SURFACES = KIT_FILLS.filter(
  (k) => k !== 'blackFill' && k !== 'bar' && k !== 'mutedFill',
);
const KIT_LINES = ['hlStroke', 'redStroke'] as const;

/** True when two fills are told apart by their pattern: a tone against a plain colour, or two tones that differ. */
function apartByShape(t: Tokens, a: string, b: string): boolean {
  const tone = (f: string) =>
    f.startsWith('tone:') && Object.hasOwn(t.tones, f.slice(5)) ? t.tones[f.slice(5)] : undefined;
  const ta = tone(a);
  const tb = tone(b);
  if (!ta && !tb) return false;
  if (!ta || !tb) return true;
  return (
    ta.mark !== tb.mark || ta.colour !== tb.colour || ta.size !== tb.size || ta.rotate !== tb.rotate
  );
}

function checkVariant(style: string, variant: 'light' | 'dark', t: Tokens, shapeBacked: boolean) {
  const out: Failure[] = [];
  const pair = (
    rule: 'text' | 'line',
    need: number,
    fgName: string,
    fg: string,
    bgName: string,
    bg: string,
  ) => {
    const value = contrastRatio(solid(t, fg), solid(t, bg));
    if (value < need) out.push({ style, variant, rule, fg: fgName, bg: bgName, value, need });
  };

  // text on the surfaces it is drawn on. Ink: the page, kind fills, zones, unresolved nodes and the kit fills (not the
  // dark `blackFill`, which has `blackText`, nor the `bar`). Muted: the page, kind fills (draw subtitles), zones
  // (group labels), unresolved nodes and `kit.mutedFill` (zero cells). Heatmap cell text is chosen by `onColor` (black
  // or white, whichever contrasts), so the ramp ends carry no ink or muted text.
  const common: [string, string][] = [
    ['colour.page', t.colour.page],
    ...t.fills.kind.map((c, i): [string, string] => [`fills.kind.${i}`, c]),
    ['colour.zoneFill', t.colour.zoneFill],
    ['colour.unresolvedFill', t.colour.unresolvedFill],
    ['kit.mutedFill', t.kit.mutedFill],
  ];
  const inkOnly: [string, string][] = KIT_INK_SURFACES.map((k) => [`kit.${k}`, t.kit[k]]);
  for (const [bn, bc] of common) pair('text', NEED_TEXT, 'colour.muted', t.colour.muted, bn, bc);
  for (const [bn, bc] of [...common, ...inkOnly])
    pair('text', NEED_TEXT, 'colour.ink', t.colour.ink, bn, bc);
  // tone fills carry ink or muted text; a level fill carries the better of ink and page (`levelText`). The tone mark is
  // ink on the page colour, which is the pair `colour.ink` on `colour.page` already judged above.
  for (const k of ['good', 'warn', 'bad'] as const) {
    const bg = t.fills.tone[k];
    pair('text', NEED_TEXT, 'colour.muted', t.colour.muted, `fills.tone.${k}`, bg);
    pair('text', NEED_TEXT, 'colour.ink', t.colour.ink, `fills.tone.${k}`, bg);
  }
  for (let i = 0; i < 5; i++)
    pair(
      'text',
      NEED_TEXT,
      `tone.level-${i}.text`,
      levelText(t, i),
      `tone.level-${i}`,
      levelFill(t.ramp, i),
    );
  // `kit.blackText` is drawn on `kit.blackFill` only; `colour.accentText` is not drawn by any painter yet, so the gate
  // skips it until one does
  pair('text', NEED_TEXT, 'kit.blackText', t.kit.blackText, 'kit.blackFill', t.kit.blackFill);
  pair('text', NEED_TEXT, 'colour.onAccent', t.colour.onAccent, 'colour.accent', t.colour.accent);

  // lines that carry meaning, on the page
  const lines: [string, string][] = [
    ['colour.outline', t.colour.outline],
    ['colour.edge', t.colour.edge],
    ['colour.zoneStroke', t.colour.zoneStroke],
    ['colour.unresolvedStroke', t.colour.unresolvedStroke],
    ['colour.highlight', t.colour.highlight],
    ['colour.accent', t.colour.accent],
    ...KIT_LINES.map((k): [string, string] => [`kit.${k}`, t.kit[k]]),
    ...t.series.colours.map((c, i): [string, string] => [`series.colours.${i}`, c]),
    ['ramp.0', t.ramp[0]],
    ['ramp.1', t.ramp[1]],
  ];
  for (const [fn, fc] of lines) pair('line', NEED_LINE, fn, fc, 'colour.page', t.colour.page);

  // kind fills told apart under colour-vision deficiency (slot 0 is the neutral fill and is not compared). A
  // `shapeBacked` style tells its kinds apart by pattern: a pair counts as apart when one is a tone and the other is
  // not, or both are tones that differ in mark, colour, size or rotation. Any other pair is judged by colour.
  const kinds = t.fills.kind;
  const labs = new Map<number, Lab[]>();
  const labsOf = (i: number): Lab[] => {
    let l = labs.get(i);
    if (!l) {
      const rgb = parseHex(solid(t, kinds[i]!));
      l = [rgb, ...CVD.map((m) => simulate(rgb, m))].map(toLab);
      labs.set(i, l);
    }
    return l;
  };
  for (let i = 1; i < kinds.length; i++)
    for (let j = i + 1; j < kinds.length; j++) {
      if (shapeBacked && apartByShape(t, kinds[i]!, kinds[j]!)) continue;
      let value = Infinity;
      for (let s = 1; s < 4; s++) value = Math.min(value, deltaE2000(labsOf(i)[s]!, labsOf(j)[s]!));
      if (value < NEED_CVD)
        out.push({
          style,
          variant,
          rule: 'cvd',
          fg: `fills.kind.${i}`,
          bg: `fills.kind.${j}`,
          value,
          need: NEED_CVD,
        });
    }

  // type sizes
  for (const slot of Object.keys(t.type).sort(cmp)) {
    const size = (t.type as Record<string, { size: number }>)[slot]!.size;
    if (size < NEED_SIZE)
      out.push({
        style,
        variant,
        rule: 'size',
        fg: `type.${slot}.size`,
        value: size,
        need: NEED_SIZE,
      });
  }
  return out;
}

/** Every failing pair of a style, both variants, sorted by variant, rule, fg, bg (code units). Empty means pass. */
export function checkStyle(spec: StyleSpec): Failure[] {
  const all: Failure[] = [];
  for (const v of VARIANTS)
    all.push(...checkVariant(spec.id, v, spec.variants[v], spec.shapeBacked === true));
  return all.sort(
    (a, b) =>
      cmp(a.variant, b.variant) ||
      cmp(a.rule, b.rule) ||
      cmp(a.fg, b.fg) ||
      cmp(a.bg ?? '', b.bg ?? ''),
  );
}

/** The entry of a failure: `"<variant> <rule> <fg> <bg> <value>"` (`-` when there is no bg; the value rounded down). */
export const entryOf = (f: Failure): string =>
  `${f.variant} ${f.rule} ${f.fg} ${f.bg ?? '-'} ${(Math.floor(f.value * 100) / 100).toString()}`;

/** The pair of an entry and the value measured when it was written. */
function parseEntry(e: string): { key: string; value: number } {
  const at = e.lastIndexOf(' ');
  return { key: e.slice(0, at), value: Number(e.slice(at + 1)) };
}

const TOLERANCE = 0.01;

export interface GrandfatherReport {
  /** Failing pairs that are not listed. */
  fresh: Failure[];
  /** Listed pairs whose value fell more than 0.01 below the value in the entry. */
  worse: Failure[];
  /** Entries whose pair passes now (remove them). */
  stale: string[];
}

/** The failures of a style set against its `GRANDFATHERED` entries (or `listed`, for a test). */
export function checkGrandfathered(
  spec: StyleSpec,
  listed: readonly string[] = GRANDFATHERED.get(spec.id) ?? [],
): GrandfatherReport {
  const known = new Map(listed.map((e) => parseEntry(e)).map((p) => [p.key, p.value]));
  const failing = new Set<string>();
  const report: GrandfatherReport = { fresh: [], worse: [], stale: [] };
  for (const f of checkStyle(spec)) {
    const key = parseEntry(entryOf(f)).key;
    failing.add(key);
    const was = known.get(key);
    if (was === undefined) report.fresh.push(f);
    else if (f.value < was - TOLERANCE) report.worse.push(f);
  }
  report.stale = listed.filter((e) => !failing.has(parseEntry(e).key));
  return report;
}

/**
 * Pairs the built-in styles fail today. Fixing them would move classic or line bytes, so each is named here (one
 * entry per pair, `"<variant> <rule> <fg> <bg> <value>"`: the value measured, rounded down; a size entry has `-` as bg)
 * with where it is drawn, and listed for the owner. A pair may not get worse than its entry by more than 0.01; a pair
 * that passes again must be removed. Only the two built-in styles may appear.
 */
const ENTRIES: [string, string[]][] = [
  [
    'classic',
    [
      'dark cvd fills.kind.3 fills.kind.6 0.95', // node fills are given by order (fillFor, used by model.ts); labels and shapes do not depend on the colour
      'dark cvd fills.kind.4 fills.kind.6 3.19', // node fills are given by order (fillFor, used by model.ts); labels and shapes do not depend on the colour
      'dark line colour.zoneStroke colour.page 2.35', // group outline (dot.ts cluster, elk.ts group box)
      'dark line ramp.0 colour.page 1.16', // low end of the heatmap, cells sit on the page (chart-grid.ts)
      'dark size type.edgeLabel.size - 11', // edge labels (model.ts edgeFontSize, drawn by dot.ts and elk.ts)
      'light cvd fills.kind.1 fills.kind.2 3.75', // node fills are given by order (fillFor, used by model.ts); labels and shapes do not depend on the colour
      'light cvd fills.kind.1 fills.kind.4 2.36', // node fills are given by order (fillFor, used by model.ts); labels and shapes do not depend on the colour
      'light cvd fills.kind.1 fills.kind.5 0.96', // node fills are given by order (fillFor, used by model.ts); labels and shapes do not depend on the colour
      'light cvd fills.kind.2 fills.kind.6 3.71', // node fills are given by order (fillFor, used by model.ts); labels and shapes do not depend on the colour
      'light cvd fills.kind.3 fills.kind.4 4.98', // node fills are given by order (fillFor, used by model.ts); labels and shapes do not depend on the colour
      'light cvd fills.kind.3 fills.kind.6 2.56', // node fills are given by order (fillFor, used by model.ts); labels and shapes do not depend on the colour
      'light cvd fills.kind.4 fills.kind.5 4.21', // node fills are given by order (fillFor, used by model.ts); labels and shapes do not depend on the colour
      'light cvd fills.kind.4 fills.kind.6 2.63', // node fills are given by order (fillFor, used by model.ts); labels and shapes do not depend on the colour
      'light line colour.zoneStroke colour.page 2.56', // group outline (dot.ts cluster, elk.ts group box)
      'light line ramp.0 colour.page 1.1', // low end of the heatmap, cells sit on the page (chart-grid.ts)
      'light line series.colours.4 colour.page 2.25', // series colour 4 of a chart (chart-common.ts seriesColor)
      'light line series.colours.5 colour.page 2.3', // series colour 5 of a chart (chart-common.ts seriesColor)
      'light size type.edgeLabel.size - 11', // edge labels (model.ts edgeFontSize, drawn by dot.ts and elk.ts)
    ],
  ],
  [
    'line',
    [
      'dark line ramp.0 colour.page 1', // low end of the heatmap, cells sit on the page (chart-grid.ts)
      'dark size type.edgeLabel.size - 10.5', // edge labels (model.ts edgeFontSize, drawn by dot.ts and elk.ts)
      'dark text colour.ink fills.kind.5 3.54', // node label on a kind fill (dot.ts, elk.ts)
      'dark text colour.ink fills.kind.6 3.94', // node label on a kind fill (dot.ts, elk.ts)
      'dark text colour.ink kit.path 3.54', // cell text on a kit fill (m5/kit.ts)
      'dark text colour.ink kit.pivot 3.94', // cell text on a kit fill (m5/kit.ts)
      'dark text colour.muted colour.zoneFill 3.9', // group label (dot.ts cluster, elk.ts group title)
      'dark text colour.muted fills.kind.1 3.9', // draw-mode subtitle and description under a node name (elk.ts, draw/frame.ts)
      'dark text colour.muted fills.kind.2 3.55', // draw-mode subtitle and description under a node name (elk.ts, draw/frame.ts)
      'dark text colour.muted fills.kind.3 3.55', // draw-mode subtitle and description under a node name (elk.ts, draw/frame.ts)
      'dark text colour.muted fills.kind.4 1.96', // draw-mode subtitle and description under a node name (elk.ts, draw/frame.ts)
      'dark text colour.muted fills.kind.5 1.48', // draw-mode subtitle and description under a node name (elk.ts, draw/frame.ts)
      'dark text colour.muted fills.kind.6 1.66', // draw-mode subtitle and description under a node name (elk.ts, draw/frame.ts)
      'light line ramp.0 colour.page 1', // low end of the heatmap, cells sit on the page (chart-grid.ts)
      'light size type.edgeLabel.size - 10.5', // edge labels (model.ts edgeFontSize, drawn by dot.ts and elk.ts)
      'light text colour.muted colour.zoneFill 4.26', // group label (dot.ts cluster, elk.ts group title)
      'light text colour.muted fills.kind.1 4.26', // draw-mode subtitle and description under a node name (elk.ts, draw/frame.ts)
      'light text colour.muted fills.kind.2 4.03', // draw-mode subtitle and description under a node name (elk.ts, draw/frame.ts)
      'light text colour.muted fills.kind.3 4.03', // draw-mode subtitle and description under a node name (elk.ts, draw/frame.ts)
      'light text colour.muted fills.kind.4 3.22', // draw-mode subtitle and description under a node name (elk.ts, draw/frame.ts)
      'light text colour.muted fills.kind.5 2.68', // draw-mode subtitle and description under a node name (elk.ts, draw/frame.ts)
      'light text colour.muted fills.kind.6 2.14', // draw-mode subtitle and description under a node name (elk.ts, draw/frame.ts)
    ],
  ],
];

function readOnly(entries: [string, string[]][]): ReadonlyMap<string, readonly string[]> {
  const m = new Map<string, readonly string[]>(entries.map(([k, v]) => [k, Object.freeze([...v])]));
  const refuse = () => {
    throw new Error('GRANDFATHERED is read-only');
  };
  for (const name of ['set', 'delete', 'clear'])
    Object.defineProperty(m, name, { value: refuse, enumerable: false });
  return m;
}

export const GRANDFATHERED: ReadonlyMap<string, readonly string[]> = readOnly(ENTRIES);
