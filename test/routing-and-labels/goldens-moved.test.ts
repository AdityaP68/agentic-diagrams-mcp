// Guard for this change (spec routing-and-labels.md section 6, plan section 5): against the commit this work was cut
// from (`6b331ef`), every file under test/golden/ is unchanged except the files named in MOVED. The list is exactly the
// plan's list, written out file by file: no patterns, no additions. A change that only "updates the snapshots" cannot
// pass, and neither can a new or deleted golden. Goldens move only through
// `npm run snapshots:update -- --reason "routing and labels: ..."`.
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { repo } from '../helpers/styles.ts';

const BASE = '6b331ef';

const MOVED: ReadonlySet<string> = new Set([
  // canvas pictures
  'test/golden/canvas.base.light.svg',
  'test/golden/canvas.base.dark.svg',
  'test/golden/canvas.dispute.light.svg',
  'test/golden/canvas.dispute.dark.svg',
  'test/golden/canvas.transfer-states.light.svg',
  // the process picture
  'test/golden/process.purchase.light.svg',
  'test/golden/process.purchase.dark.svg',
  // crow ends: member-rows-sheet.* (5)
  'test/golden/member-rows-sheet.elk.classic-dark.svg',
  'test/golden/member-rows-sheet.elk.classic-light.svg',
  'test/golden/member-rows-sheet.elk.line-dark.svg',
  'test/golden/member-rows-sheet.elk.line-light.svg',
  'test/golden/member-rows-sheet.graphviz.classic-light.svg',
  // crow ends: ends-sheet.* (5)
  'test/golden/ends-sheet.elk.classic-dark.svg',
  'test/golden/ends-sheet.elk.classic-light.svg',
  'test/golden/ends-sheet.elk.line-dark.svg',
  'test/golden/ends-sheet.elk.line-light.svg',
  'test/golden/ends-sheet.graphviz.classic-light.svg',
  // crow ends: default code-derived ER output (owner point OP3)
  'test/golden/schema.shop.rows.svg',
  // draw-mode ELK, only if a label was detached or the ELK option set changes
  'test/golden/shape-sheet.elk.classic-dark.svg',
  'test/golden/shape-sheet.elk.classic-light.svg',
  'test/golden/shape-sheet.elk.line-dark.svg',
  'test/golden/shape-sheet.elk.line-light.svg',
  'test/golden/line-style.graph.elk.line-dark.svg',
  'test/golden/line-style.graph.elk.line-light.svg',
  'test/golden/lifecycle.order.light.svg',
  'test/golden/lifecycle.order.dark.svg',
  'test/golden/lifecycle.order.engineer.light.svg',
  // the pin tables, if their inputs move
  'test/golden/style-parity.json',
  'test/golden/style-spec-hashes.json',
]);

// later items add new goldens by name; they are not moves of this item (authored kind fixes, 2026-12-11)
const ADDED_LATER: ReadonlySet<string> = new Set([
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
const baseExists = (): boolean => {
  try {
    git('rev-parse', '--verify', '--quiet', `${BASE}^{commit}`);
    return true;
  } catch {
    return false;
  }
};

describe('goldens move only as named', () => {
  it('MOVED is the plan list: 29 names, each a file of test/golden/, no pattern characters', () => {
    expect(MOVED.size).toBe(29);
    for (const f of MOVED) {
      expect(f, f).toMatch(/^test\/golden\/[A-Za-z0-9._-]+$/);
      expect(f, `${f} has a pattern character`).not.toMatch(/[*?[\]{}()|^$+]/);
    }
  });

  it('plain-graph goldens are not in MOVED (B6): flat, modules, imports, calls, m4, m7b, types', () => {
    for (const f of MOVED)
      expect(f).not.toMatch(/^test\/golden\/(flat|modules|imports|calls|m4|m7b|types)\./);
  });

  it(`every name in MOVED is a golden of ${BASE}`, (ctx) => {
    if (!baseExists()) return ctx.skip();
    const files = new Set(
      git('ls-tree', '-r', '--name-only', BASE, '--', 'test/golden').split('\n').filter(Boolean),
    );
    expect([...MOVED].filter((f) => !files.has(f))).toEqual([]);
  });

  it(`no file under test/golden/ differs from ${BASE}, is added or is deleted, except the names in MOVED`, (ctx) => {
    if (!baseExists()) return ctx.skip(); // another checkout without the commit: the golden tests still compare bytes
    const changed = git('diff', '--name-status', '--no-renames', BASE, '--', 'test/golden')
      .split('\n')
      .filter(Boolean)
      .map((l) => l.split('\t')[1]!);
    const untracked = git('ls-files', '--others', '--exclude-standard', 'test/golden')
      .split('\n')
      .filter(Boolean);
    expect(
      [...changed, ...untracked].filter((f) => !MOVED.has(f) && !ADDED_LATER.has(f)),
      'goldens change only through snapshots:update, and only those named in MOVED',
    ).toEqual([]);
  });
});
