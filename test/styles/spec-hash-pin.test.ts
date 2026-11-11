// The hashes of both built-in styles are pinned: editing a built-in token fails this test until RENDER_VERSION is
// bumped and the pin is renewed (that is what stops an edited style reusing an old output file name).
// Contract: docs/knowledge/spec/style-registry.md ("Rendering is unchanged", fourth bullet).
//
// The pin is the golden `test/golden/style-spec-hashes.json`, keyed by RENDER_VERSION: an entry is added with
//   npm run snapshots:update -- --reason "..."
// together with a RENDER_VERSION bump and is never rewritten (the writer refuses). Never edit it by hand.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RENDER_VERSION } from '../../src/render/index.ts';
import { getStyle, specHash, styleIds } from '../../src/render/styles/registry.ts';
import { pinOutcome, type Pins } from '../helpers/spec-pins.ts';
import { sha256, canonical, type Json } from '../helpers/styles.ts';

const PATH = join(import.meta.dirname, '../golden/style-spec-hashes.json');
const hashes = () =>
  Object.fromEntries(styleIds().map((id) => [id, specHash(getStyle(id) as Json)]));
const readPins = (): Pins | undefined =>
  existsSync(PATH) ? (JSON.parse(readFileSync(PATH, 'utf8')) as Pins) : undefined;

describe('built-in spec hashes are pinned', () => {
  it('RENDER_VERSION is a positive integer', () => {
    expect(Number.isInteger(RENDER_VERSION)).toBe(true);
    expect(RENDER_VERSION).toBeGreaterThanOrEqual(1);
  });
  it('the hashes are sha256 of the canonical spec', () => {
    for (const id of styleIds())
      expect(specHash(getStyle(id) as Json)).toBe(sha256(canonical(getStyle(id))));
  });
  it('the current version has a pin and it matches: a token change fails here until RENDER_VERSION is bumped', () => {
    // a snapshot update may add the entry of a new version, never rewrite the entry of an existing one
    const out = pinOutcome(readPins(), RENDER_VERSION, hashes(), !!process.env.SNAPSHOT_REASON);
    if (!out.ok) expect.fail(out.why);
    if (out.write !== undefined) {
      mkdirSync(join(PATH, '..'), { recursive: true });
      writeFileSync(PATH, out.write);
    }
  });
  it('the pin file lists every built-in style under its version, versions ascending', () => {
    const pins = readPins() as Pins;
    expect(Object.keys(pins[String(RENDER_VERSION)] ?? {})).toEqual(styleIds());
    const versions = Object.keys(pins).map(Number);
    expect(versions).toEqual([...versions].sort((a, b) => a - b));
    expect(Math.max(...versions)).toBeLessThanOrEqual(RENDER_VERSION);
  });
});

describe('pinOutcome (the writer rules)', () => {
  const h = { classic: 'a'.repeat(64), line: 'b'.repeat(64) };
  const pins: Pins = { '1': h };
  it('a changed classic hash fails with the same version even when a snapshot update is running', () => {
    for (const canWrite of [false, true]) {
      const out = pinOutcome(pins, 1, { ...h, classic: 'c'.repeat(64) }, canWrite);
      expect(out.ok).toBe(false);
    }
  });
  it('a changed style set fails for an existing version', () => {
    expect(pinOutcome(pins, 1, { classic: h.classic }, true).ok).toBe(false);
  });
  it('a bumped version adds its entry and keeps the old one untouched (snapshot update only)', () => {
    const next = { ...h, classic: 'c'.repeat(64) };
    expect(pinOutcome(pins, 2, next, false).ok).toBe(false);
    const out = pinOutcome(pins, 2, next, true);
    expect(out.ok).toBe(true);
    expect(JSON.parse((out as { write: string }).write)).toEqual({ '1': h, '2': next });
  });
  it('an unchanged entry passes and writes nothing', () => {
    expect(pinOutcome(pins, 1, { ...h }, true)).toEqual({ ok: true });
  });
  it('a missing file is created only by a snapshot update', () => {
    expect(pinOutcome(undefined, 1, h, false).ok).toBe(false);
    expect(pinOutcome(undefined, 1, h, true).ok).toBe(true);
  });
  it('versions are written ascending', () => {
    const out = pinOutcome({ '10': h }, 9, h, true) as { write: string };
    expect(Object.keys(JSON.parse(out.write))).toEqual(['9', '10']);
  });
  it('a prototype-named version key finds nothing', () => {
    expect(pinOutcome({} as Pins, 1, h, false).ok).toBe(false);
  });
});
