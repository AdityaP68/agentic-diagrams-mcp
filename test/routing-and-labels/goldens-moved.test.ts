// Guard for this change (spec routing-and-labels.md section 6, plan section 5): against the commit this work was cut
// from (`6b331ef`, the tag process-kind), every file under test/golden/ is unchanged except the files the registry lists
// for routing-and-labels (test/helpers/golden-moves.ts, 18 names, each moved) and the goldens later items added or
// moved by name. A change that only "updates the snapshots" cannot pass, and neither can a new or deleted golden.
// Goldens move only through `npm run snapshots:update -- --reason "routing and labels: ..."`.
import { describe, expect, it } from 'vitest';
import {
  GOLDEN_MOVES,
  gitRunner,
  baseOf,
  goldenProblems,
  haveRef,
  readGoldenChanges,
} from '../helpers/golden-moves.ts';

const ITEM = 'routing-and-labels';
const BASE = baseOf(ITEM);
const git = gitRunner();
const OWN = GOLDEN_MOVES.find((m) => m.item === ITEM)!;

describe('goldens move only as named', () => {
  it('MOVED is the plan list: 18 names, each a file of test/golden/, no pattern characters', () => {
    expect(OWN.moved).toHaveLength(18);
    expect(OWN.added).toEqual([]);
    for (const f of OWN.moved) {
      expect(f, f).toMatch(/^test\/golden\/[A-Za-z0-9._-]+$/);
      expect(f, `${f} has a pattern character`).not.toMatch(/[*?[\]{}()|^$+]/);
    }
  });

  it('plain-graph goldens are not in MOVED (B6): flat, modules, imports, calls, m4, m7b, types', () => {
    for (const f of OWN.moved)
      expect(f).not.toMatch(/^test\/golden\/(flat|modules|imports|calls|m4|m7b|types)\./);
  });

  it(`every name in MOVED is a golden of ${BASE}`, (ctx) => {
    if (!haveRef(BASE)) return ctx.skip();
    const files = new Set(
      git(['ls-tree', '-r', '--name-only', BASE, '--', 'test/golden']).split('\n').filter(Boolean),
    );
    expect(OWN.moved.filter((f) => !files.has(f))).toEqual([]);
  });

  it(`no file under test/golden/ differs from ${BASE}, is added or is deleted, except the names in MOVED`, (ctx) => {
    if (!haveRef(BASE)) return ctx.skip(); // another checkout without the commit: the golden tests still compare bytes
    expect(
      goldenProblems(ITEM, readGoldenChanges(BASE), { exact: false }),
      'goldens change only through snapshots:update, and only those named in the registry',
    ).toEqual([]);
  });
});
