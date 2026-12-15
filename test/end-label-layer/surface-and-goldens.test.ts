/* eslint-disable @typescript-eslint/no-explicit-any */
// What moves and what stays (spec: docs/knowledge/spec/end-label-layer.md sections 6 and 7, tests T12 to T14): exactly
// six goldens change against the tag this work was cut from, the tool definitions and always-loaded docs are byte for
// byte as before, no result field is added, and the re-recorded dressed ER picture passes the placement checks.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { callTool, startServer, type Server } from '../helpers/draw.ts';
import {
  boxProblems,
  edgeGroups,
  hub,
  labelProblems,
  labelsOf,
  layersOf,
  type Label,
} from '../helpers/end-label-layer.ts';
import {
  GOLDEN_MOVES,
  allowedSince,
  baseOf,
  gitRunner,
  goldenProblems,
  haveRef,
  readGoldenChanges,
} from '../helpers/golden-moves.ts';
import { packageFacts } from '../helpers/package-facts.ts';
import { repo } from '../helpers/styles.ts';

const ITEM = 'end-label-layer';
const BASE = baseOf(ITEM); // the commit this work was cut from (tag guide-and-validate-text)
const git = gitRunner();
const haveBase = (): boolean => haveRef(BASE);

/** Spec section 6: the only goldens that move, each by `snapshots:update` with the reason in the plan (the registry's entry). */
const MOVED = GOLDEN_MOVES.find((m) => m.item === ITEM)!.moved;

describe('T12: exactly six goldens move', () => {
  it('the list names six distinct files of test/golden/', () => {
    expect(new Set(MOVED).size).toBe(6);
    for (const f of MOVED) expect(f).toMatch(/^test\/golden\/[A-Za-z0-9._-]+\.svg$/);
  });

  it(`git diff --name-status ${BASE} lists exactly these six, each M; nothing untracked or deleted`, (ctx) => {
    if (!haveBase()) return ctx.skip();
    // later items' goldens (process band polish, panels) are in the registry too: outside this item's own range
    expect(goldenProblems(ITEM, readGoldenChanges(BASE), { exact: true })).toEqual([]);
    expect(MOVED.every((p) => allowedSince(ITEM).get(p) === 'M')).toBe(true);
  });

  it('each of the six holds the layer (the byte move is the layer plus nudged positions)', () => {
    for (const f of MOVED) {
      const svg = readFileSync(join(repo, f), 'utf8');
      expect(layersOf(svg), f).toHaveLength(1);
      expect(labelsOf(svg).length, f).toBeGreaterThan(0);
    }
  });
});

describe('T13: the tool surface and always-loaded docs are unchanged', () => {
  let server: Server;
  beforeAll(async () => {
    server = await startServer();
  }, 60_000);
  afterAll(async () => server?.close());

  it('tools:cost stays 9,003 tokens over 18 tools and no definition names the new mark', async () => {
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
    for (const word of ['end-label-layer', 'data-crowded', 'crowded', 'unchecked'])
      expect(text, word).not.toContain(word);
  }, 60_000);

  it('a render_graph result carries no crowding field or count (owner default O2)', async () => {
    const r = await callTool(server, 'render_graph', {
      graph: hub(),
      engine: 'elk',
      format: 'svg',
      preview: false,
    });
    expect(r.isError).not.toBe(true);
    const text = JSON.stringify(r);
    expect(text).not.toMatch(/crowded|end-label-layer|endLabel/i);
    expect(r.structuredContent.files.some((f: any) => f.kind === 'svg')).toBe(true);
  }, 120_000);

  it.runIf(haveBase())('always-loaded docs keep their byte sizes', () => {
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

  it('no new dependency: every dependency table, the install and pre/post hook scripts and the lockfile are unchanged (npm script lines may be added)', (ctx) => {
    if (!haveBase()) return ctx.skip();
    expect(packageFacts(readFileSync(join(repo, 'package.json'), 'utf8'))).toEqual(
      packageFacts(git(['show', `${BASE}:package.json`])),
    );
    expect(git(['diff', '--name-only', BASE, '--', 'package-lock.json']).trim()).toBe('');
  });
});

describe('T14: the dressed ER golden', () => {
  const file = 'test/golden/schema.ledger.dressed.svg';
  const svg = () => readFileSync(join(repo, file), 'utf8');

  it('has all 28 labels in the one layer', () => {
    const s = svg();
    const labels = labelsOf(s);
    expect(labels).toHaveLength(28);
    const layers = layersOf(s);
    expect(layers).toHaveLength(1);
    const inside = (l: Label) =>
      l.index > layers[0]!.index &&
      l.index + l.html.length <= layers[0]!.index + layers[0]!.html.length;
    expect(labels.filter((l) => !inside(l))).toEqual([]);
    for (const g of edgeGroups(s)) expect(g.html).not.toContain('end-label');
  });

  it('passes the box checks: every label is clear of every table box, badge and tone mark', () => {
    expect(boxProblems(svg())).toEqual([]);
  });

  it('every data-crowded mark is true (mid-edge labels are obstacles, so some are marked)', () => {
    const s = svg();
    expect(labelProblems(s)).toEqual([]);
    for (const l of labelsOf(s)) expect([undefined, 'label']).toContain(l.crowded);
  });
});
