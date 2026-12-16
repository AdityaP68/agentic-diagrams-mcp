// The token flip harness: change one token of a style variant, draw the same pictures again and see whether a byte
// moved. A token no picture shows is "not drawn yet" and must be on the spec's list; a token that is drawn must move
// bytes. The drawing is in process (worker threads would not see the patched tables). Contract:
// docs/knowledge/spec/style-registry.md ("Tokens no painter draws yet").
import { PALETTE } from '../../src/diagrams/chart-common.ts';
import { RAMP } from '../../src/diagrams/chart-grid.ts';
import { HIGHLIGHT } from '../../src/render/model.ts';
import type { Tokens } from '../../src/render/styles/spec.ts';
import { THEMES, themeFromTokens, type ThemeName } from '../../src/render/theme.ts';

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Every leaf of a tokens object as a dotted path (arrays by index; keys in code-unit order). */
export function leafPaths(v: unknown, prefix = '', depth = 0): string[] {
  if (depth > 8) throw new Error('tokens too deep');
  if (Array.isArray(v)) return v.flatMap((x, i) => leafPaths(x, `${prefix}${i}.`, depth + 1));
  if (v !== null && typeof v === 'object')
    return Object.keys(v)
      .sort(cmp)
      .flatMap((k) => leafPaths((v as Json)[k], `${prefix}${k}.`, depth + 1));
  return [prefix.slice(0, -1)];
}

const NEW_COLOUR = '#123456';
const ALT_COLOUR = '#654321';
const CHOICES: Record<string, string[]> = {
  mark: ['dots', 'hatch', 'cross', 'dense'],
  colour: ['ink', 'accent'],
  family: ['sans', 'mono'],
  weight: ['regular', 'bold'],
  repeat: ['shade', 'cycle'],
  node: ['rect', 'pill'],
  group: ['solid', 'dotted'],
  edgeCorner: ['sharp', 'round'],
  fill: ['solid', 'outline'],
  arrow: ['filled', 'open'],
  title: ['inline', 'band'],
  stroke: ['page', 'outline'],
};

/** A different value of the same kind: a colour, a number, a choice, a flag or a dash string. */
export function otherValue(path: string, v: unknown): unknown {
  if (typeof v === 'boolean') return !v;
  if (typeof v === 'number') return path === 'layout.grid' ? (v === 8 ? 4 : 8) : v + 1;
  if (typeof v === 'string') {
    if (/^#[0-9a-f]{6}$/.test(v)) return v === NEW_COLOUR ? ALT_COLOUR : NEW_COLOUR;
    if (v.startsWith('tone:')) return NEW_COLOUR;
    if (/^\d+( \d+)*$/.test(v)) return '7 2';
    const last = path.split('.').pop()!;
    // a tone's own `colour` (ink/accent) and a type's `family` share names with other keys: judge by the value
    const list = CHOICES[last]?.includes(v) ? CHOICES[last] : undefined;
    if (list) return list.find((x) => x !== v);
    return `${v}-x`;
  }
  throw new Error(`cannot flip ${path}`);
}

/** A copy of the tokens with the value at `path` changed. */
export function flipped(t: Tokens, path: string): Tokens {
  const copy = structuredClone(t) as Json;
  const keys = path.split('.');
  let o = copy;
  for (const k of keys.slice(0, -1)) o = o[k];
  const last = keys[keys.length - 1]!;
  o[last] = otherValue(path, o[last]);
  return copy as Tokens;
}

/** Runs `fn` with the tables of one theme name rebuilt from `tokens`, then puts the real ones back. */
export async function withTokens<T>(
  name: ThemeName,
  tokens: Tokens,
  fn: () => Promise<T>,
): Promise<T> {
  const saved = {
    theme: THEMES[name],
    palette: PALETTE[name],
    ramp: RAMP[name],
    highlight: HIGHLIGHT[name],
  };
  THEMES[name] = themeFromTokens(tokens, saved.theme.shapeBacked);
  PALETTE[name] = [...tokens.series.colours];
  RAMP[name] = tokens.ramp;
  HIGHLIGHT[name] = tokens.colour.highlight;
  try {
    return await fn();
  } finally {
    THEMES[name] = saved.theme;
    PALETTE[name] = saved.palette;
    RAMP[name] = saved.ramp;
    HIGHLIGHT[name] = saved.highlight;
  }
}

/** `a.{b,c}.{d,e}` as the four paths (every brace group is expanded; the spec lists families this way). */
export function expandBraces(p: string, depth = 0): string[] {
  if (depth > 4) throw new Error('too many brace groups');
  const m = /^([^{]*)\{([^{}]*)\}(.*)$/.exec(p);
  if (!m) return [p];
  return m[2]!.split(',').flatMap((x) => expandBraces(`${m[1]}${x}${m[3]}`, depth + 1));
}

/**
 * The tokens no painter draws yet: flipping them changes no byte of any picture (checked by test/styles/token-flip.test.ts
 * and mirrored in the spec). The tone `rotate` of a dots mark is ignored by design (dots have no direction).
 */
export const NOT_DRAWN: readonly string[] = [
  'colour.accentText',
  'colour.halo',
  'colour.onAccent',
  'colour.soft',
  'icon',
  'shadow',
  'tones.accent-dots.rotate',
  'tones.dense.rotate',
  'tones.dots.rotate',
  ...['edgeLabel', 'group', 'legend', 'nodeSmall', 'takeaway', 'tick', 'title'].flatMap((k) =>
    ['family', 'size', 'weight'].map((f) => `type.${k}.${f}`),
  ),
  'type.node.weight',
].filter((p) => p !== 'type.edgeLabel.size');
