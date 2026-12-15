// Every file in test/golden/ is compared by the tests that own it; this guard additionally checks, against the commit this
// work was cut from (`e473c5b`), that no existing golden was edited, renamed or deleted except the ones the registry
// lists for shapes-and-ends and the items after it (test/helpers/golden-moves.ts; docs/plans/shapes-and-ends.md section 3):
// a change that only "updates the snapshots" cannot pass. New files are allowed only when the registry lists them.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  baseOf,
  goldenProblems,
  gitRunner,
  haveRef,
  readGoldenChanges,
} from '../helpers/golden-moves.ts';
import { repo } from '../helpers/styles.ts';

const ITEM = 'shapes-and-ends';
const BASE = baseOf(ITEM); // product-review after milestones 1-9, the commit this work was cut from
const git = gitRunner();

describe('existing goldens are untouched', () => {
  it(`no file under test/golden/ differs from ${BASE} (additions are allowed)`, (ctx) => {
    if (!haveRef(BASE)) return ctx.skip(); // another checkout without the tag: the golden tests themselves still compare bytes
    const touched = goldenProblems(ITEM, readGoldenChanges(BASE), { exact: false }).filter(
      (p) => p.status !== 'A',
    );
    expect(touched, 'goldens change only through snapshots:update, and not in this change').toEqual(
      [],
    );
  });
  it('the only new goldens are the shape and ends sheets and the named member-rows goldens', (ctx) => {
    if (!haveRef(BASE)) return ctx.skip();
    const added = goldenProblems(ITEM, readGoldenChanges(BASE), { exact: false }).filter(
      (p) => p.status === 'A',
    );
    expect(added).toEqual([]);
  });
  it('style-parity.json: only draw entries and the classic dark heatmap differ from the base, the rest and all keys are kept', (ctx) => {
    let before: Record<string, string>;
    try {
      before = JSON.parse(git(['show', `${BASE}:test/golden/style-parity.json`]));
    } catch {
      ctx.skip();
      return;
    }
    const now = JSON.parse(
      readFileSync(join(repo, 'test/golden/style-parity.json'), 'utf8'),
    ) as Record<string, string>;
    const may = (k: string) => k.startsWith('draw|') || k === 'heatmap|-|classic|dark';
    expect(
      Object.keys(before).filter((k) => !(k in now)),
      'no entry is removed',
    ).toEqual([]);
    const changed = Object.keys(before).filter((k) => now[k] !== before[k]);
    expect(
      changed.filter((k) => !may(k)),
      'entries that may not change',
    ).toEqual([]);
    expect(
      Object.keys(now).filter((k) => !(k in before) && !may(k)),
      'new entries must be draw entries',
    ).toEqual([]);
  });
  it('style-spec-hashes.json: entry "1" is unchanged and only entry "2" is new', (ctx) => {
    let before: Record<string, unknown>;
    try {
      before = JSON.parse(git(['show', `${BASE}:test/golden/style-spec-hashes.json`]));
    } catch {
      ctx.skip();
      return;
    }
    const now = JSON.parse(
      readFileSync(join(repo, 'test/golden/style-spec-hashes.json'), 'utf8'),
    ) as Record<string, unknown>;
    for (const k of Object.keys(before)) expect(now[k], `entry ${k}`).toEqual(before[k]);
    expect(Object.keys(now).filter((k) => !(k in before))).toEqual(['2']);
  });
});
