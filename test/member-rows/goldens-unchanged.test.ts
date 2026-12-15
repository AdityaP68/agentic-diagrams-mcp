/* eslint-disable @typescript-eslint/no-explicit-any */
// Guard for the goldens (spec: docs/knowledge/spec/member-rows.md test list 13; plan docs/plans/member-rows.md section 4).
// Against the commit this work was cut from, only the goldens the plan names may move, and the IR goldens only by the
// additive card attrs; every other byte stays, and the new goldens are only the member rows ones.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repo } from '../helpers/styles.ts';

const BASE = '0dd744f'; // the commit this work was cut from
const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const haveBase = (): boolean => {
  try {
    git('rev-parse', '--verify', '--quiet', `${BASE}^{commit}`);
    return true;
  } catch {
    return false;
  }
};
const read = (rel: string): string => readFileSync(join(repo, rel), 'utf8');

// the plan, section 4: these move by default, through snapshots:update with a reason
const MOVED = new Set([
  'test/golden/types.java-tree.readable.svg', // rows, stereotypes, UML ends (9 boxes)
  'test/golden/m7a.schema.er.txt', // sourceCard / targetCard on the fk edges
  'test/golden/m7b.types.ts.ir.txt', // targetCard on association edges (its fixture has a nullable field)
  // routing and labels (docs/plans/routing-and-labels.md, spec section 6): crow ends 12/7, ELK thoroughness for labelled
  // draw graphs; the full list of that item's moves is pinned in test/routing-and-labels/goldens-moved.test.ts
  'test/golden/ends-sheet.elk.classic-dark.svg',
  'test/golden/ends-sheet.elk.classic-light.svg',
  'test/golden/ends-sheet.elk.line-dark.svg',
  'test/golden/ends-sheet.elk.line-light.svg',
  'test/golden/ends-sheet.graphviz.classic-light.svg',
]);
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
const ADDED_PATTERN =
  /^test\/golden\/(member-rows-sheet\.(elk\.(classic|line)-(light|dark)|graphviz\.classic-light)\.svg|schema\.shop\.rows\.svg|infra\.compose-ports\.rows\.svg)$/;
// lifecycle kind (docs/plans/lifecycle-kind.md): exactly these new goldens, by name
const ADDED_NAMES = new Set([
  'test/golden/lifecycle.order.light.svg',
  'test/golden/lifecycle.order.dark.svg',
  'test/golden/lifecycle.order.engineer.light.svg',
  'test/golden/lifecycle.order.ir.json',
  // authoring canvas (docs/plans/authoring-canvas.md): exactly these new goldens, by name
  'test/golden/canvas.base.light.svg',
  'test/golden/canvas.base.dark.svg',
  // canvas routing: the two brief pictures
  'test/golden/canvas.dispute.light.svg',
  'test/golden/canvas.dispute.dark.svg',
  'test/golden/canvas.transfer-states.light.svg',
  // sequence frames (docs/plans/sequence-frames.md section 5): exactly these new goldens, by name
  'test/golden/sequence.frames.light.svg',
  'test/golden/sequence.frames.dark.svg',
  'test/golden/sequence.card-authorization.light.svg',
  // matrix styling (docs/plans/matrix-styling.md section 5): exactly these new goldens, by name
  'test/golden/comparison-matrix.styled.light.svg',
  'test/golden/comparison-matrix.styled.dark.svg',
  'test/golden/comparison-matrix.access-map.light.svg',
  // process kind (docs/plans/process-kind.md): exactly these new goldens, by name
  'test/golden/process.purchase.light.svg',
  'test/golden/process.purchase.dark.svg',
  // authored kind fixes (docs/plans/authored-kind-fixes.md section 5): exactly these new goldens, by name
  'test/golden/comparison-matrix.access-rules.light.svg',
  'test/golden/lifecycle.transfer.light.svg',
  'test/golden/lifecycle.transfer.ir.json',
  // side panels (docs/plans/side-panels.md section 5): exactly these new goldens, by name
  'test/golden/sequence.card-authorization-panels.light.svg',
  'test/golden/comparison-matrix.access-rules-panels.light.svg',
  'test/golden/process.dispute-panels.light.svg',
  // png scale (docs/plans/png-scale.md section 5): exactly these new goldens, by name
  'test/golden/process.dispute-wrap.light.svg',
  'test/golden/process.dispute-panels-wrap.light.svg',
  // state machine readability (docs/plans/state-machine-readability.md): exactly these new goldens, by name
  'test/golden/lifecycle.transfer.readable.light.svg',
  'test/golden/lifecycle.transfer.readable.ir.json',
  // schema to dressed ER (docs/plans/schema-to-dressed-er.md): exactly this new golden, by name
  'test/golden/schema.ledger.dressed.svg',
  // process band polish (docs/plans/process-band-polish.md): exactly this new golden, by name
  'test/golden/process.dispute-polish.light.svg',
  // panels for lifecycle and graph (docs/plans/panels-for-lifecycle-and-graph.md): exactly these new goldens, by name
  'test/golden/lifecycle.transfer-panels.light.svg',
  'test/golden/schema.ledger.dressed-panels.svg',
  'test/golden/comparison-matrix.access-rules-flow.light.svg',
]);

describe('existing goldens', () => {
  it(`only the planned goldens differ from ${BASE}; the four already-moved readable goldens keep their bytes`, (ctx) => {
    if (!haveBase()) return ctx.skip();
    const names = git('diff', '--name-status', '--no-renames', BASE, '--', 'test/golden')
      .split('\n')
      .filter((l) => l && !l.startsWith('A'))
      .map((l) => l.split('\t')[1]!);
    const unplanned = names.filter((f) => !MOVED.has(f) && !(f in PINNED_AT_START));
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
    if (!haveBase()) return ctx.skip();
    const lines = git('diff', '--name-status', BASE, '--', 'test/golden')
      .split('\n')
      .filter((l) => /^[DR]/.test(l));
    expect(lines).toEqual([]);
  });
  it('the only new goldens are the member rows sheet and the two analyzer pictures', (ctx) => {
    if (!haveBase()) return ctx.skip();
    const added = git('diff', '--name-status', '--no-renames', BASE, '--', 'test/golden')
      .split('\n')
      .filter((l) => l.startsWith('A'))
      .map((l) => l.split('\t')[1]!);
    const untracked = git('ls-files', '--others', '--exclude-standard', 'test/golden')
      .split('\n')
      .filter(Boolean);
    expect(
      [...added, ...untracked].filter((f) => !ADDED_PATTERN.test(f) && !ADDED_NAMES.has(f)),
    ).toEqual([]);
  });
  it('style-parity.json and style-spec-hashes.json are identical to the base (rows add no style tokens)', (ctx) => {
    if (!haveBase()) return ctx.skip();
    for (const f of ['test/golden/style-parity.json', 'test/golden/style-spec-hashes.json'])
      expect(read(f), f).toBe(git('show', `${BASE}:${f}`));
  });
  it('every other golden, Mermaid exports and m7a.infra.txt included, is byte-identical', (ctx) => {
    if (!haveBase()) return ctx.skip();
    const same = git('ls-tree', '-r', '--name-only', BASE, 'test/golden')
      .split('\n')
      .filter(Boolean)
      .filter((f) => !MOVED.has(f) && !(f in PINNED_AT_START));
    expect(same.length).toBeGreaterThan(100);
    expect(same).toContain('test/golden/m7a.infra.txt');
    expect(same).toContain('test/golden/m8.er-diagram.mmd');
    for (const f of same) expect(read(f), f).toBe(git('show', `${BASE}:${f}`));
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
    if (!haveBase()) return ctx.skip();
    const now = read('test/golden/m7a.schema.er.txt');
    const base = git('show', `${BASE}:test/golden/m7a.schema.er.txt`);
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
    if (!haveBase()) return ctx.skip();
    const now = read('test/golden/m7b.types.ts.ir.txt');
    const base = git('show', `${BASE}:test/golden/m7b.types.ts.ir.txt`);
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
