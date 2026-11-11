/* eslint-disable @typescript-eslint/no-explicit-any */
// Stable fill: a kind always gets the same fill of a style and variant, whatever else is drawn.
// Contract: docs/knowledge/spec/style-registry.md ("Stable fill"). No painter calls it yet (goldens are unchanged).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  KIND_FILL_SLOT,
  getStyle,
  resolveTokens,
  stableFill,
  styleIds,
} from '../../src/render/styles/registry.ts';
import { cp, fnv1a32, VARIANTS } from '../helpers/styles.ts';

const cases = styleIds().flatMap((id) => VARIANTS.map((v) => [id, v] as const));
const kinds = (id: string, v: (typeof VARIANTS)[number]): string[] =>
  (resolveTokens(id, v) as any).fills.kind;

describe('FNV-1a (the test helper is the reference: published test vectors)', () => {
  it('matches the known 32-bit vectors', () => {
    expect(fnv1a32('')).toBe(0x811c9dc5);
    expect(fnv1a32('a')).toBe(0xe40c292c);
    expect(fnv1a32('foobar')).toBe(0xbf9cf968);
  });
});

describe.each(cases)('stableFill (%s, %s)', (id, v) => {
  const fills = kinds(id, v);
  const n = fills.length;

  it('has 2 to 24 slots', () => {
    expect(n).toBeGreaterThanOrEqual(2);
    expect(n).toBeLessThanOrEqual(24);
  });
  it('no kind, an empty kind: the neutral slot 0', () => {
    expect(stableFill(id, v, undefined)).toBe(fills[0]);
    expect(stableFill(id, v, '')).toBe(fills[0]);
    expect(stableFill(id, v)).toBe(fills[0]);
  });
  it('KIND_FILL_SLOT kinds get their slot, a slot in 1..n-1', () => {
    expect(KIND_FILL_SLOT.size).toBeGreaterThan(0);
    for (const [kind, slot] of KIND_FILL_SLOT) {
      expect(typeof kind).toBe('string');
      expect(kind.length).toBeGreaterThan(0);
      expect(Number.isInteger(slot), kind).toBe(true);
      expect(slot, kind).toBeGreaterThanOrEqual(1);
      expect(slot, kind).toBeLessThanOrEqual(n - 1);
      expect(stableFill(id, v, kind), kind).toBe(fills[slot]);
    }
  });
  it('any other kind: slot 1 + (fnv1a32(kind) mod (n - 1)) over UTF-16 code units', () => {
    for (const kind of [
      'zzz-not-a-kind',
      'Z',
      'file',
      'class',
      'function',
      'ext:lodash',
      'ünï',
      cp(0x1f600),
      'a'.repeat(300),
    ]) {
      if (KIND_FILL_SLOT.has(kind)) continue;
      expect(stableFill(id, v, kind), kind).toBe(fills[1 + (fnv1a32(kind) % (n - 1))]);
    }
  });
  it('never gives the neutral slot to a kind that has a name', () => {
    for (const kind of [
      'a',
      'b',
      'c',
      'kind-1',
      'kind-2',
      'kind-3',
      'kind-4',
      'kind-5',
      'kind-6',
    ]) {
      if (KIND_FILL_SLOT.has(kind)) continue;
      const idx = 1 + (fnv1a32(kind) % (n - 1));
      expect(idx).toBeGreaterThanOrEqual(1);
      expect(stableFill(id, v, kind)).toBe(fills[idx]);
    }
  });
  it('hostile kinds return a member of fills.kind (C0, DEL, bidi, zero width, lone surrogates, prototype names, 2,000 chars)', () => {
    const hostile = [
      cp(0, 1, 2, 7, 0x1b, 0x7f),
      `${cp(0x202e)}file${cp(0x202c)}`,
      `a${cp(0x200b, 0x2028, 0x2029, 0xfeff)}b`,
      cp(0xd800),
      cp(0xdc00, 0x41),
      `x${cp(0xd83d)}`,
      cp(0xffff, 0xfffe),
      '__proto__',
      'constructor',
      'toString',
      'x'.repeat(2000),
      cp(0x1f600).repeat(1000),
      ' ',
    ];
    for (const kind of hostile) {
      const f = stableFill(id, v, kind);
      expect(typeof f).toBe('string');
      expect(fills, JSON.stringify(kind.slice(0, 12))).toContain(f);
    }
  });
  it('hashes lone surrogates by their code unit, like any other', () => {
    for (const kind of [cp(0xd800), cp(0xdfff), `a${cp(0xd800)}`]) {
      if (KIND_FILL_SLOT.has(kind)) continue;
      expect(stableFill(id, v, kind)).toBe(fills[1 + (fnv1a32(kind) % (n - 1))]);
    }
  });
  it('is a pure function of (style, variant, kind): same answer after any other calls, in any order', () => {
    const probe = ['alpha', 'beta', 'gamma', 'delta', '', 'file', 'class'];
    const first = probe.map((k) => stableFill(id, v, k));
    // other kinds, other variants and styles in between
    for (const k of ['q', 'r', 's', 'x'.repeat(50)]) {
      stableFill(id, v, k);
      for (const [oi, ov] of cases) stableFill(oi, ov, k);
    }
    expect(probe.map((k) => stableFill(id, v, k))).toEqual(first);
    expect([...probe].reverse().map((k) => stableFill(id, v, k))).toEqual([...first].reverse());
    expect(probe.map((k) => stableFill(id, v, k))).toEqual(first);
  });
  it('same kind, same fill: whatever other kinds are present (property)', () => {
    fc.assert(
      fc.property(
        fc.string({ unit: 'binary', maxLength: 40 }),
        fc.array(fc.string({ maxLength: 20 }), { maxLength: 30 }),
        (kind, others) => {
          const alone = stableFill(id, v, kind);
          for (const o of others) stableFill(id, v, o);
          expect(stableFill(id, v, kind)).toBe(alone);
          expect(fills).toContain(alone);
          if (kind !== '' && !KIND_FILL_SLOT.has(kind))
            expect(alone).toBe(fills[1 + (fnv1a32(kind) % (n - 1))]);
        },
      ),
    );
  });
  it('no render output uses it yet: calling it does not change the style', () => {
    const before = structuredClone(getStyle(id));
    for (let i = 0; i < 20; i++) stableFill(id, v, `k${i}`);
    expect(getStyle(id)).toEqual(before);
  });
});

describe('KIND_FILL_SLOT', () => {
  it('is a Map of kind name to slot, without the neutral slot and without prototype names as keys', () => {
    expect(KIND_FILL_SLOT).toBeInstanceOf(Map);
    for (const slot of KIND_FILL_SLOT.values()) expect(slot).not.toBe(0);
    for (const k of ['__proto__', 'constructor', 'toString', ''])
      expect(KIND_FILL_SLOT.has(k), k).toBe(false);
  });
  it('every slot exists in every style and variant', () => {
    const smallest = Math.min(...cases.map(([id, v]) => kinds(id, v).length));
    for (const [kind, slot] of KIND_FILL_SLOT) expect(slot, kind).toBeLessThanOrEqual(smallest - 1);
  });
  it('is the same on every read', () => {
    expect([...KIND_FILL_SLOT]).toEqual([...KIND_FILL_SLOT]);
  });
});
