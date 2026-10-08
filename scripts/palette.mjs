#!/usr/bin/env node
// Derive the line style's series palette from color theory instead of picking hexes by eye, and check it.
// Rules: work in OKLCH (perceptually uniform); one fixed lightness per page color so every series is equally strong
// against its background (dark page: light colors, white page: deep colors), a shared chroma (capped to the sRGB
// gamut), hues spread around the wheel starting from the accent (green, 140 degrees) in the order that keeps
// neighbouring series far apart, plus the page's ink (white or black) as the first series. Contrast (WCAG) against
// the page must be at least 4.5:1 for every color. Usage: node scripts/palette.mjs
const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
function oklchToRgb(L, C, h) {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
const inGamut = (rgb) => rgb.every((v) => v >= -1e-6 && v <= 1 + 1e-6);
/** The color at (L, h) with the largest chroma up to `cap` that stays inside sRGB. */
function color(L, cap, h) {
  let C = cap;
  while (C > 0 && !inGamut(oklchToRgb(L, C, h))) C -= 0.002;
  const rgb = oklchToRgb(L, Math.max(C, 0), h).map((v) =>
    Math.min(1, Math.max(0, toSrgb(Math.min(1, Math.max(0, v))))),
  );
  return `#${rgb
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => toLin(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// seven hues 360/7 apart start at the accent; the order below keeps neighbours far apart on the wheel
const HUES = [140, 255, 25, 315, 80, 195, 350];
/**
 * 24 series colors in three passes of eight: pass 0 is the ink and seven hues, passes 1 and 2 shift the hues and the
 * lightness a little and start with a gray, so nothing repeats before 24 and every color keeps >= 4.5:1.
 */
export function palette(page) {
  const dark = page === 'dark';
  const passes = dark
    ? [
        { L: 0.8, shift: 0, gray: '#ffffff' },
        { L: 0.88, shift: 25, gray: '#d4d4d4' },
        { L: 0.72, shift: 50, gray: '#a8a8a8' },
      ]
    : [
        { L: 0.5, shift: 0, gray: '#000000' },
        { L: 0.42, shift: 25, gray: '#4d4d4d' },
        { L: 0.46, shift: 50, gray: '#6b6b6b' },
      ];
  const bg = dark ? '#000000' : '#ffffff';
  const series = passes.flatMap((p) => [
    p.gray,
    ...HUES.map((h) => color(p.L, 0.16, (h + p.shift) % 360)),
  ]);
  return { bg, accent: series[1], series, ratios: series.map((c) => ratio(c, bg)) };
}

if (process.argv[1]?.endsWith('palette.mjs')) {
  for (const page of ['light', 'dark']) {
    const p = palette(page);
    console.log(`${page}: accent ${p.accent}`);
    console.log(`  series ${JSON.stringify(p.series)}`);
    console.log(
      `  unique ${new Set(p.series).size}, min contrast ${Math.min(...p.ratios).toFixed(2)} (all >= 4.5: ${p.ratios.every((r) => r >= 4.5)})`,
    );
  }
}
