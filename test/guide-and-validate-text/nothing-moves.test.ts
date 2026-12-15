// Nothing else moves (contract: docs/knowledge/spec/guide-and-validate-text.md rule 6): the tool definitions cost
// 9,003 tokens and name none of the new keys, no golden or expected fixture changes against the tag this work was cut
// from, and the always-loaded docs keep their byte sizes.
import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer, type Server } from '../helpers/draw.ts';
import { repo } from '../helpers/guide-and-validate-text.ts';

const BASE = 'authored-retest-3'; // the tag this branch was cut from (plan)
// Moved later by `end-label-layer` (end labels painted after nodes, nudged clear of boxes); no other golden may move.
const MOVED_LATER = new Set([
  'test/golden/member-rows-sheet.elk.classic-dark.svg',
  'test/golden/member-rows-sheet.elk.classic-light.svg',
  'test/golden/member-rows-sheet.elk.line-dark.svg',
  'test/golden/member-rows-sheet.elk.line-light.svg',
  'test/golden/member-rows-sheet.graphviz.classic-light.svg',
  'test/golden/schema.ledger.dressed.svg',
  // process band polish (docs/plans/process-band-polish.md): two moved goldens and one added one
  'test/golden/process.dispute-wrap.light.svg',
  'test/golden/process.dispute-panels-wrap.light.svg',
  'test/golden/process.dispute-polish.light.svg',
  // panels for lifecycle and graph (docs/plans/panels-for-lifecycle-and-graph.md): exactly these new goldens, by name
  'test/golden/lifecycle.transfer-panels.light.svg',
  'test/golden/schema.ledger.dressed-panels.svg',
  'test/golden/comparison-matrix.access-rules-flow.light.svg',
]);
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

describe('tool definitions unchanged', () => {
  let server: Server;
  beforeAll(async () => {
    server = await startServer();
  }, 60_000);
  afterAll(async () => server?.close());

  it('9,003 tokens over 18 tools (measured as scripts/tool-cost.mjs does)', async () => {
    const tools = (await server.client.listTools()).tools;
    const tokens = tools.reduce(
      (sum, x) =>
        sum +
        Math.round(
          JSON.stringify({
            name: x.name,
            description: x.description,
            inputSchema: x.inputSchema,
            annotations: x.annotations,
          }).length / 4,
        ),
      0,
    );
    expect(tools).toHaveLength(18);
    expect(tokens).toBe(9003);
    const text = JSON.stringify(tools);
    expect(text).not.toContain('text-cut');
    expect(text).not.toContain('linkFlows');
  }, 60_000);
});

describe.runIf(haveBase())(`no golden moves against ${BASE}`, () => {
  it('test/golden and fixtures/**/expected are unchanged (tracked and untracked)', () => {
    const changed = git('diff', '--name-only', BASE, '--', 'test/golden', 'fixtures')
      .split('\n')
      .filter(
        (p) =>
          p !== '' &&
          (p.startsWith('test/golden/') || /\/expected\//.test(p)) &&
          !MOVED_LATER.has(p),
      );
    expect(changed).toEqual([]);
    const untracked = git(
      'ls-files',
      '--others',
      '--exclude-standard',
      '--',
      'test/golden',
      'fixtures',
    )
      .split('\n')
      .filter(
        (p) =>
          p !== '' &&
          (p.startsWith('test/golden/') || /\/expected\//.test(p)) &&
          !MOVED_LATER.has(p),
      );
    expect(untracked).toEqual([]);
  });

  it('always-loaded docs keep their byte sizes', () => {
    for (const rel of [
      'CLAUDE.md',
      'docs/rules.md',
      'docs/knowledge/ir-schema.md',
      'docs/knowledge/pitfalls.md',
    ]) {
      const was = Number(git('cat-file', '-s', `${BASE}:${rel}`).trim());
      expect(statSync(join(repo, rel)).size, rel).toBe(was);
    }
  });
});
