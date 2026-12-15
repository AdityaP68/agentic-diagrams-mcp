// Every file in test/golden/ is compared by the tests that own it; this guard additionally checks, against the commit this
// work was cut from (`e473c5b`), that no existing golden was edited, renamed or deleted except the ones named in
// MOVED (the planned moves of shapes-and-ends, docs/plans/shapes-and-ends.md section 3): a change that only "updates
// the snapshots" cannot pass. New files are allowed only when matched by ADDED_PATTERN or listed in ADDED_NAMES.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repo } from '../helpers/styles.ts';

const BASE = 'e473c5b'; // product-review after milestones 1-9, the commit this work was cut from
// the five readable goldens (stable kind fills in draw mode), the classic dark heatmap (ramp end), the parity table and
// the spec-hash pin (entry "2"): shapes-and-ends, snapshot-changes.md
const MOVED = new Set([
  'test/golden/calls.ts-repo.readable.svg',
  'test/golden/imports.fastapi-shape.readable.svg',
  'test/golden/imports.nest-shape.readable.svg',
  'test/golden/imports.ts-repo.readable.svg',
  'test/golden/types.java-tree.readable.svg',
  'test/golden/m11.heatmap.dark.svg',
  // member rows (docs/plans/member-rows.md section 4): additive cardinality facts in two IR goldens; the java-tree
  // readable picture above moves again (rows, stereotypes, UML ends)
  'test/golden/m7a.schema.er.txt',
  'test/golden/m7b.types.ts.ir.txt',
]);
// the two pin tables are compared entry by entry below, not as whole files
const TABLES = ['test/golden/style-parity.json', 'test/golden/style-spec-hashes.json'];
const ADDED_PATTERN = /^test\/golden\/(shape|ends)-sheet\.[a-z0-9.-]+\.svg$/;
// member rows (docs/plans/member-rows.md section 4): exactly these new goldens, by name
const ADDED_NAMES = new Set([
  'test/golden/member-rows-sheet.elk.classic-dark.svg',
  'test/golden/member-rows-sheet.elk.classic-light.svg',
  'test/golden/member-rows-sheet.elk.line-dark.svg',
  'test/golden/member-rows-sheet.elk.line-light.svg',
  'test/golden/member-rows-sheet.graphviz.classic-light.svg',
  'test/golden/schema.shop.rows.svg',
  'test/golden/infra.compose-ports.rows.svg',
  // lifecycle kind (docs/plans/lifecycle-kind.md): exactly these new goldens, by name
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
const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

describe('existing goldens are untouched', () => {
  it(`no file under test/golden/ differs from ${BASE} (additions are allowed)`, (ctx) => {
    try {
      git('rev-parse', '--verify', '--quiet', `${BASE}^{commit}`);
    } catch {
      ctx.skip(); // another checkout without the tag: the golden tests themselves still compare bytes
      return;
    }
    const lines = git('diff', '--name-status', '--no-renames', BASE, '--', 'test/golden')
      .split('\n')
      .filter(Boolean);
    const touched = lines.filter(
      (l) => !l.startsWith('A') && ![...MOVED, ...TABLES].includes(l.split('\t')[1]!),
    );
    expect(touched, 'goldens change only through snapshots:update, and not in this change').toEqual(
      [],
    );
  });
  it('the only new goldens are the shape and ends sheets and the named member-rows goldens', () => {
    try {
      git('rev-parse', '--verify', '--quiet', `${BASE}^{commit}`);
    } catch {
      return;
    }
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
  it('style-parity.json: only draw entries and the classic dark heatmap differ from the base, the rest and all keys are kept', (ctx) => {
    let before: Record<string, string>;
    try {
      before = JSON.parse(git('show', `${BASE}:test/golden/style-parity.json`));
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
      before = JSON.parse(git('show', `${BASE}:test/golden/style-spec-hashes.json`));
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
