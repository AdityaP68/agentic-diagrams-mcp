// Roles, tones and the tone mark (contract: docs/knowledge/spec/shapes-and-ends.md, "Fills" and "Colour-vision rule").
// Fixed tables and small pure functions: which fill a role or a tone gets, the letter that backs a tone, the words the
// legend uses. Colour never carries meaning alone: every tone except `neutral` has a letter. Pure; worker-safe.
import type { RoleName, ShapeName, ToneName } from '../../ir/draw.ts';
import { ROLE_NAMES } from '../../ir/draw.ts';
import { levelFill, levelText } from '../styles/contrast.ts';
import { defaultNodeShape } from '../styles/looks.ts';
import type { MNode } from '../model.ts';
import type { Tokens } from '../styles/spec.ts';

/** The fixed slot of `fills.kind` of every role (slot 0 is the neutral fill). */
export const ROLE_SLOT: ReadonlyMap<RoleName, number> = new Map<RoleName, number>([
  ['neutral', 0],
  ['external', 0],
  ['person', 1],
  ['frontend', 2],
  ['edge', 2],
  ['service', 3],
  ['system', 3],
  ['workflow', 4],
  ['messaging', 5],
  ['store', 6],
]);

/** The slot of a role (a role is an enum value: the table has every one). */
export const roleSlot = (role: RoleName): number => ROLE_SLOT.get(role) ?? 0;

/** Slot `s >= 1` maps to `fills.kind[1 + (s - 1) mod (n - 1)]`; slot 0 is `fills.kind[0]`. */
export function roleFill(k: Pick<Tokens, 'fills'>, role: RoleName): string {
  const kinds = k.fills.kind;
  const s = roleSlot(role);
  return s === 0 || kinds.length < 2 ? kinds[0]! : kinds[1 + ((s - 1) % (kinds.length - 1))]!;
}

/** The roles that show the same fill, in Role order (the legend names them together). */
export function rolesOfSlot(slot: number): RoleName[] {
  return ROLE_NAMES.filter((r) => roleSlot(r) === slot);
}

/** The tone mark letters: `good` +, `warn` !, `bad` x, `level-i` the digit i. `neutral` has none. */
export const TONE_LETTER: ReadonlyMap<ToneName, string> = new Map<ToneName, string>([
  ['good', '+'],
  ['warn', '!'],
  ['bad', 'x'],
  ['level-0', '0'],
  ['level-1', '1'],
  ['level-2', '2'],
  ['level-3', '3'],
  ['level-4', '4'],
]);
/** The words of the legend entry of a tone. */
export const TONE_WORDS: ReadonlyMap<ToneName, string> = new Map<ToneName, string>([
  ['good', 'good'],
  ['warn', 'warning'],
  ['bad', 'bad'],
  ['level-0', 'level 0'],
  ['level-1', 'level 1'],
  ['level-2', 'level 2'],
  ['level-3', 'level 3'],
  ['level-4', 'level 4'],
]);

/** The letter that backs a tone, or undefined for `neutral` (no mark). */
export const toneLetter = (tone: ToneName): string | undefined => TONE_LETTER.get(tone);
export const toneWords = (tone: ToneName): string => TONE_WORDS.get(tone) ?? '';

const levelOf = (tone: ToneName): number | undefined =>
  tone.startsWith('level-') ? Number(tone.slice(6)) : undefined;

/** The fill of a tone, as a `Fill` token: a `fills.tone` entry, `fills.kind[0]` for neutral, or a ramp colour. */
export function toneFill(k: Pick<Tokens, 'fills' | 'ramp'>, tone: ToneName): string {
  const i = levelOf(tone);
  if (i !== undefined) return levelFill(k.ramp, i);
  switch (tone) {
    case 'good':
    case 'warn':
    case 'bad':
      return k.fills.tone[tone];
    default:
      return k.fills.kind[0]!;
  }
}

/** The text colour on a tone fill: a level fill takes ink or page (the better contrast), the others take ink. */
export function toneText(k: Pick<Tokens, 'colour' | 'ramp'>, tone: ToneName): string {
  const i = levelOf(tone);
  return i !== undefined ? levelText(k, i) : k.colour.ink;
}

/** The shape a role implies when no shape is given (spec "Effective shape", step 2). */
export function roleShape(role: RoleName | undefined): ShapeName | undefined {
  switch (role) {
    case 'person':
      return 'person';
    case 'store':
      return 'cylinder';
    case 'messaging':
      return 'queue';
    default:
      return undefined;
  }
}

/** The effective shape of a node: `draw.shape`, else the one its role implies, else the style's default. */
export const effectiveShape = (
  d: { shape?: ShapeName; role?: RoleName } | undefined,
  k: Pick<Tokens, 'shape'>,
): ShapeName => d?.shape ?? roleShape(d?.role) ?? defaultNodeShape(k);

/** A circle with no text at all is the start dot: painted solid in the ink colour, and not a kind in the legend. */
export const isStartDot = (
  n: Pick<MNode, 'shape' | 'label' | 'subtitle' | 'description'>,
): boolean =>
  n.shape === 'circle' &&
  [n.label, n.subtitle, n.description].every((b) => (b?.lines ?? []).every((ln) => ln === ''));
