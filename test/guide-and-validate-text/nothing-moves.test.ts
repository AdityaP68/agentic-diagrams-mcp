// Nothing else moves (contract: docs/knowledge/spec/guide-and-validate-text.md rule 6): the tool definitions cost
// 9,003 tokens and name none of the new keys, no golden or expected fixture changes against the tag this work was cut
// from, and the always-loaded docs keep their byte sizes.
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer, type Server } from '../helpers/draw.ts';
import {
  baseOf,
  gitRunner,
  goldenProblems,
  haveRef,
  readGoldenChanges,
} from '../helpers/golden-moves.ts';
import { repo } from '../helpers/guide-and-validate-text.ts';

const ITEM = 'guide-and-validate-text';
const BASE = baseOf(ITEM); // the tag this branch was cut from (plan): refs/tags/authored-retest-3
const git = gitRunner();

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

describe.runIf(haveRef(BASE))(`no golden moves against ${BASE}`, () => {
  // Moved later (end label layer, process band polish, panels): the registry lists them; no other golden may move.
  it('test/golden and fixtures/**/expected are unchanged (tracked and untracked)', () => {
    expect(goldenProblems(ITEM, readGoldenChanges(BASE), { exact: false })).toEqual([]);
  });

  it('always-loaded docs keep their byte sizes', () => {
    for (const rel of [
      'CLAUDE.md',
      'docs/rules.md',
      'docs/knowledge/ir-schema.md',
      'docs/knowledge/pitfalls.md',
    ]) {
      const was = Number(git(['cat-file', '-s', `${BASE}:${rel}`]).trim());
      expect(statSync(join(repo, rel)).size, rel).toBe(was);
    }
  });
});
