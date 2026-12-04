/* eslint-disable @typescript-eslint/no-explicit-any */
// The new goldens of plan section 5 and the card-authorization acceptance (plan header: approve, decline, timeout and
// retry as framed branches with guards, an activation bar, outcome colours and a legend, in one call). The goldens
// stay red until created with `npm run snapshots:update -- --reason "sequence frames: ..."`; the fixture is task 4.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { drawDiagram, validateCustomDiagram } from '../../src/diagrams/index.ts';
import { expectGolden } from '../helpers/golden.ts';
import { renderPng } from '../helpers/m6.ts';
import { THEMES, frames, loadChecks, loadParse, walk } from '../helpers/sequence-frames.ts';

const CARD = join(
  resolve(import.meta.dirname, '../..'),
  'test/fixtures/sequence/card-authorization.json',
);
const card = (): any => {
  expect(existsSync(CARD), 'missing test/fixtures/sequence/card-authorization.json (task 4)').toBe(
    true,
  );
  return JSON.parse(readFileSync(CARD, 'utf8'));
};

describe('sequence frames goldens', () => {
  for (const theme of THEMES)
    it(`FRAMES (${theme})`, async () => {
      const d = drawDiagram('sequence', frames(), theme);
      await renderPng(d.svg);
      expectGolden(`sequence.frames.${theme}.svg`, d.svg);
    });

  it('card authorization (light)', async () => {
    const d = drawDiagram('sequence', card(), 'light');
    await renderPng(d.svg);
    expectGolden('sequence.card-authorization.light.svg', d.svg);
  });
});

describe('card-authorization acceptance', () => {
  it('is valid and has no check errors', async () => {
    const s = card();
    expect(validateCustomDiagram('sequence', s).valid).toBe(true);
    const parseSequence = await loadParse();
    const sequenceChecks = await loadChecks();
    expect(sequenceChecks(parseSequence(s).spec).filter((f: any) => f.severity !== 'info')).toEqual(
      [],
    );
  });

  it('shows approve, decline, timeout and retry in framed branches with guards, a bar, colours and a legend', () => {
    const all = walk(card().messages);
    const framed = all.filter((w) => w.kind === 'frame');
    expect(framed.some((f) => f.item.frame === 'alt' && f.item.else?.length)).toBe(true);
    const said = JSON.stringify(framed.map((f) => f.item));
    for (const word of [/approv/i, /declin/i, /time(d)?[ -]?out/i, /retr(y|ies)|tries/i])
      expect(said).toMatch(word);
    const messages = all.filter((w) => w.kind === 'message');
    expect(messages.some((m) => m.item.activate === true)).toBe(true);
    expect(messages.some((m) => m.item.color !== undefined)).toBe(true);
    expect(card().legend.length).toBeGreaterThan(0);
  });
});
