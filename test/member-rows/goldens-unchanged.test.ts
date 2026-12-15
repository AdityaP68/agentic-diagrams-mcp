/* eslint-disable @typescript-eslint/no-explicit-any */
// Guard for the goldens (spec: docs/knowledge/spec/member-rows.md test list 13; plan docs/plans/member-rows.md section 4).
// Against the commit this work was cut from, only the goldens the plan names may move, and the IR goldens only by the
// additive card attrs; every other byte stays, and the new goldens are only the member rows ones.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  allowedSince,
  baseOf,
  goldenProblems,
  gitRunner,
  haveRef,
  readGoldenChanges,
} from '../helpers/golden-moves.ts';
import { repo } from '../helpers/styles.ts';

const ITEM = 'readable-pictures'; // the registry item whose base is the commit this work was cut from
const BASE = baseOf(ITEM);
const git = gitRunner();
const read = (rel: string): string => readFileSync(join(repo, rel), 'utf8');

// four readable goldens already differed from the base commit when this work started (stable kind fills, snapshot-changes.md):
// they are pinned by content, so a member rows change cannot hide inside that difference
const PINNED_AT_START: Record<string, string> = {
  'test/golden/calls.ts-repo.readable.svg':
    'de669cbeba9efb86692070d7f72a1bacdfc1d0e0ae06c76a27621be0e201a070',
  'test/golden/imports.fastapi-shape.readable.svg':
    '269c03c849da32a1a047dafc64841cfc735e27a2f7f95bd784327bac3445d80b',
  'test/golden/imports.nest-shape.readable.svg':
    '6b52d4524e207a4e4c7872cafde5c9635b507d70cd80a85cf994f759ccf11e7f',
  'test/golden/imports.ts-repo.readable.svg':
    'ad943df6376d58779888adb7ee515168a602ae9583cbfc6a4d99778eeddaa82e',
};

describe('existing goldens', () => {
  it(`only the planned goldens differ from ${BASE}; the four already-moved readable goldens keep their bytes`, (ctx) => {
    if (!haveRef(BASE)) return ctx.skip();
    // the registry lists what moves by default (through snapshots:update with a reason) and the exact additions
    const unplanned = goldenProblems(ITEM, readGoldenChanges(BASE), { exact: false }).filter(
      (p) => p.status !== 'A',
    );
    expect(
      unplanned,
      'goldens change only through snapshots:update, and only those of the plan',
    ).toEqual([]);
    for (const [f, sha] of Object.entries(PINNED_AT_START))
      expect(
        createHash('sha256')
          .update(readFileSync(join(repo, f)))
          .digest('hex'),
        f,
      ).toBe(sha);
  });
  it('deleted or renamed goldens: none', (ctx) => {
    if (!haveRef(BASE)) return ctx.skip();
    const bad = goldenProblems(ITEM, readGoldenChanges(BASE), { exact: false }).filter(
      (p) => p.code === 'bad-status',
    );
    expect(bad).toEqual([]);
  });
  it('the only new goldens are the member rows sheet and the two analyzer pictures', (ctx) => {
    if (!haveRef(BASE)) return ctx.skip();
    const added = goldenProblems(ITEM, readGoldenChanges(BASE), { exact: false }).filter(
      (p) => p.status === 'A',
    );
    expect(added).toEqual([]);
  });
  it('style-parity.json and style-spec-hashes.json are identical to the base (rows add no style tokens)', (ctx) => {
    if (!haveRef(BASE)) return ctx.skip();
    for (const f of ['test/golden/style-parity.json', 'test/golden/style-spec-hashes.json'])
      expect(read(f), f).toBe(git(['show', `${BASE}:${f}`]));
  });
  it('every other golden, Mermaid exports and m7a.infra.txt included, is byte-identical', (ctx) => {
    if (!haveRef(BASE)) return ctx.skip();
    const may = allowedSince(ITEM);
    const same = git(['ls-tree', '-r', '--name-only', BASE, 'test/golden'])
      .split('\n')
      .filter(Boolean)
      .filter((f) => !may.has(f) && !(f in PINNED_AT_START));
    expect(same.length).toBeGreaterThan(100);
    expect(same).toContain('test/golden/m7a.infra.txt');
    expect(same).toContain('test/golden/m8.er-diagram.mmd');
    for (const f of same) expect(read(f), f).toBe(git(['show', `${BASE}:${f}`]));
  });
});

describe('the moved IR goldens differ only by the additive card attrs', () => {
  const stripCards = (text: string, edgeKind: string, attr: string[]): unknown => {
    const j = JSON.parse(text);
    for (const e of j.graph.edges)
      if (e.kind === edgeKind && e.attrs) for (const a of attr) delete e.attrs[a];
    return j;
  };
  it('m7a.schema.er.txt: sourceCard and targetCard on fk edges, nothing else; the resolved fk edges carry them', (ctx) => {
    if (!haveRef(BASE)) return ctx.skip();
    const now = read('test/golden/m7a.schema.er.txt');
    const base = git(['show', `${BASE}:test/golden/m7a.schema.er.txt`]);
    expect(stripCards(now, 'fk', ['sourceCard', 'targetCard'])).toEqual(JSON.parse(base));
    const fk = JSON.parse(now).graph.edges.filter((e: any) => e.kind === 'fk');
    const allowed = new Set(['1', '0..1', '0..*']);
    for (const e of fk) {
      for (const a of ['sourceCard', 'targetCard'])
        if (e.attrs?.[a] !== undefined) expect(allowed.has(e.attrs[a]), `${e.id} ${a}`).toBe(true);
    }
    // at least one fk edge of the fixture has resolvable columns, so it gets cards
    expect(fk.some((e: any) => e.attrs?.targetCard !== undefined)).toBe(true);
    expect(fk.some((e: any) => e.attrs?.sourceCard === '0..*')).toBe(true);
  });
  it('m7b.types.ts.ir.txt: targetCard on association edges, nothing else; the nullable field gives 0..1', (ctx) => {
    if (!haveRef(BASE)) return ctx.skip();
    const now = read('test/golden/m7b.types.ts.ir.txt');
    const base = git(['show', `${BASE}:test/golden/m7b.types.ts.ir.txt`]);
    const rest = (t: string) => {
      const j = JSON.parse(t);
      const g = j.graph ?? j;
      for (const e of g.edges) if (e.kind === 'association' && e.attrs) delete e.attrs.targetCard;
      return j;
    };
    expect(rest(now)).toEqual(rest(base));
    const g = JSON.parse(now);
    const edges: any[] = (g.graph ?? g).edges.filter((e: any) => e.kind === 'association');
    expect(edges.some((e) => e.attrs?.targetCard === '0..1')).toBe(true);
  });
});
