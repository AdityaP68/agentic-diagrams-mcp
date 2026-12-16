// The guard of the lifecycle weight and colour row (W23, W24 and the Conventions of the spec): exactly the three
// weighted goldens are added and no existing golden moves (through the registry of test/helpers/golden-moves.ts, which
// the implementer extends with one appended entry); the tool surface, the always-loaded docs, the dependencies and the
// lockfile are unchanged. The goldens themselves are created only with
//   npm run snapshots:update -- --reason "lifecycle weight and colour: ..." (see the worked-example tests).
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  GOLDEN_MOVES,
  allowedSince,
  baseOf,
  gitRunner,
  goldenProblems,
  haveRef,
  readGoldenChanges,
  registryProblems,
} from '../helpers/golden-moves.ts';
import { startServer, type Server } from '../helpers/draw.ts';
import { packageFacts } from '../helpers/package-facts.ts';
import { COUNTS, ITEMS } from '../harness-efficiency/support.ts';
import { ADDED_GOLDENS, BASE_TAG, ITEM, TOOLS_SHA, repo } from './support.ts';

const git = gitRunner();

describe('W24: the registry entry of this row', () => {
  it('is appended right after harness-efficiency, based on its tag, with no moved golden', () => {
    const i = GOLDEN_MOVES.findIndex((m) => m.item === ITEM);
    expect(
      i,
      `no registry entry for ${ITEM} in test/helpers/golden-moves.ts`,
    ).toBeGreaterThanOrEqual(0);
    expect(i).toBe(GOLDEN_MOVES.findIndex((m) => m.item === 'harness-efficiency') + 1);
    const own = GOLDEN_MOVES[i]!;
    expect(own.base).toBe(BASE_TAG);
    expect(baseOf(ITEM)).toBe(BASE_TAG);
    expect(own.moved).toEqual([]);
    expect([...own.added].sort()).toEqual(ADDED_GOLDENS);
    expect(own.added).toHaveLength(3);
  });

  it('the registry stays consistent and the 25 earlier entries are untouched', () => {
    expect(registryProblems(GOLDEN_MOVES)).toEqual([]);
    expect(GOLDEN_MOVES.slice(0, 25).map((m) => m.item)).toEqual([...ITEMS]);
    for (const m of GOLDEN_MOVES.slice(0, 25))
      expect([m.moved.length, m.added.length], m.item).toEqual(
        COUNTS[m.item as keyof typeof COUNTS],
      );
  });

  it('every earlier golden is as it was at the base tag: nothing moved, nothing deleted, three added', (ctx) => {
    const head = 'refs/tags/lifecycle-weight-and-colour';
    if (!haveRef(BASE_TAG) || !haveRef(head)) return ctx.skip();
    // read at this item's own tag, so later items moving other goldens never changes this answer
    const changes = readGoldenChanges(BASE_TAG, { head });
    expect(goldenProblems(ITEM, changes, { exact: true })).toEqual([]);
    expect(changes.filter((c) => c.status !== 'A')).toEqual([]);
    expect(changes.map((c) => c.path)).toEqual(ADDED_GOLDENS);
  });

  it('the working tree still holds this row: its three goldens are added, later items only move what the registry lists', (ctx) => {
    if (!haveRef(BASE_TAG)) return ctx.skip();
    // later rows' goldens are in the registry too (allowedSince); a deletion or an unlisted change is still a problem
    const changes = readGoldenChanges(BASE_TAG);
    expect(goldenProblems(ITEM, changes, { exact: true })).toEqual([]);
    const may = allowedSince(ITEM);
    expect(changes.filter((c) => may.get(c.path) !== c.status)).toEqual([]);
    for (const p of ADDED_GOLDENS)
      expect(changes.some((c) => c.path === p && c.status === 'A')).toBe(true);
  });

  it('the two style tables did not move (no style token was added, so no spec hash changes)', (ctx) => {
    if (!haveRef(BASE_TAG)) return ctx.skip();
    const out = git([
      'diff',
      '--name-only',
      BASE_TAG,
      '--',
      'test/golden/style-spec-hashes.json',
      'test/golden/style-parity.json',
    ]).trim();
    expect(out).toBe('');
  });
});

describe('W23: the tool surface and the always-loaded docs are unchanged', () => {
  let srv: Server;
  beforeAll(async () => {
    srv = await startServer();
  }, 60_000);
  afterAll(async () => srv?.close());

  it('18 tools, 9,003 tokens, definitions byte-identical, none of the new words in them', async () => {
    const tools = (await srv.client.listTools()).tools;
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
    expect(createHash('sha256').update(text).digest('hex')).toBe(TOOLS_SHA);
    for (const word of ['finalShape', 'toneArrows', 'jumpsInto', 'densityReason', 'draw_tone'])
      expect(text, word).not.toContain(word);
  }, 60_000);

  it('always-loaded docs keep their byte sizes; dependency tables and hook scripts and the lockfile are unchanged', (ctx) => {
    if (!haveRef(BASE_TAG)) return ctx.skip();
    for (const rel of [
      'CLAUDE.md',
      'docs/rules.md',
      'docs/knowledge/ir-schema.md',
      'docs/knowledge/pitfalls.md',
    ]) {
      const was = Number(git(['cat-file', '-s', `${BASE_TAG}:${rel}`]).trim());
      expect(statSync(join(repo, rel)).size, rel).toBe(was);
    }
    expect(packageFacts(readFileSync(join(repo, 'package.json'), 'utf8'))).toEqual(
      packageFacts(git(['show', `${BASE_TAG}:package.json`])),
    );
    expect(git(['diff', '--name-only', BASE_TAG, '--', 'package-lock.json']).trim()).toBe('');
  });

  it('the exported JSON Schema names the edge tone (schema:export was run)', () => {
    const schema = JSON.parse(readFileSync(join(repo, 'schema/graph-ir.schema.json'), 'utf8'));
    expect(schema.properties.edges.items.properties.draw.properties.tone.enum).toEqual([
      'warn',
      'bad',
    ]);
  });
});
