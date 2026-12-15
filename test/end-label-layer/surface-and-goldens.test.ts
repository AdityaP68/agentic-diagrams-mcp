/* eslint-disable @typescript-eslint/no-explicit-any */
// What moves and what stays (spec: docs/knowledge/spec/end-label-layer.md sections 6 and 7, tests T12 to T14): exactly
// six goldens change against the tag this work was cut from, the tool definitions and always-loaded docs are byte for
// byte as before, no result field is added, and the re-recorded dressed ER picture passes the placement checks.
import { execFileSync } from 'node:child_process';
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
import { repo } from '../helpers/styles.ts';

const BASE = 'ca05a6c'; // the commit this work was cut from (tag guide-and-validate-text)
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

/** Spec section 6: the only goldens that move, each by `snapshots:update` with the reason in the plan. */
const MOVED = [
  'test/golden/member-rows-sheet.elk.classic-dark.svg',
  'test/golden/member-rows-sheet.elk.classic-light.svg',
  'test/golden/member-rows-sheet.elk.line-dark.svg',
  'test/golden/member-rows-sheet.elk.line-light.svg',
  'test/golden/member-rows-sheet.graphviz.classic-light.svg',
  'test/golden/schema.ledger.dressed.svg',
];

/** Goldens later items moved or added (docs/plans/process-band-polish.md): outside this item's own range. */
const LATER = new Set([
  'test/golden/process.dispute-wrap.light.svg',
  'test/golden/process.dispute-panels-wrap.light.svg',
  'test/golden/process.dispute-polish.light.svg',
  // panels for lifecycle and graph (docs/plans/panels-for-lifecycle-and-graph.md): exactly these new goldens, by name
  'test/golden/lifecycle.transfer-panels.light.svg',
  'test/golden/schema.ledger.dressed-panels.svg',
  'test/golden/comparison-matrix.access-rules-flow.light.svg',
]);

describe('T12: exactly six goldens move', () => {
  it('the list names six distinct files of test/golden/', () => {
    expect(new Set(MOVED).size).toBe(6);
    for (const f of MOVED) expect(f).toMatch(/^test\/golden\/[A-Za-z0-9._-]+\.svg$/);
  });

  it(`git diff --name-status ${BASE} lists exactly these six, each M; nothing untracked or deleted`, (ctx) => {
    if (!haveBase()) return ctx.skip();
    const changed = git(
      'diff',
      '--name-status',
      '--no-renames',
      BASE,
      '--',
      'test/golden',
      'fixtures',
    )
      .split('\n')
      .filter(Boolean)
      .map((l) => l.split('\t') as [string, string])
      .filter(([, p]) => (p.startsWith('test/golden/') || /\/expected\//.test(p)) && !LATER.has(p));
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
          p !== '' && (p.startsWith('test/golden/') || /\/expected\//.test(p)) && !LATER.has(p),
      );
    expect(untracked, 'new goldens are not part of this item').toEqual([]);
    expect(changed.map(([s, p]) => `${s} ${p}`).sort()).toEqual(MOVED.map((p) => `M ${p}`).sort());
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
      const was = Number(git('cat-file', '-s', `${BASE}:${rel}`).trim());
      expect(statSync(join(repo, rel)).size, rel).toBe(was);
    }
  });

  it('no new dependency: package.json and the lockfile are unchanged', (ctx) => {
    if (!haveBase()) return ctx.skip();
    const diff = git('diff', '--name-only', BASE, '--', 'package.json', 'package-lock.json');
    expect(diff.trim()).toBe('');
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
