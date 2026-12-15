/* eslint-disable @typescript-eslint/no-explicit-any */
// Goldens, determinism and the unchanged surface of the panels item (contract sections 5 and 6: T1, T2, T27 and the
// three new goldens). Create the goldens only with
//   npm run snapshots:update -- --reason "panels for lifecycle and graph: ..."
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { drawDiagram, validateCustomDiagram } from '../../src/diagrams/index.ts';
import { expectGolden } from '../helpers/golden.ts';
import { openLifecycle, type Lifecycle } from '../helpers/lifecycle.ts';
import { renderPng } from '../helpers/m6.ts';
import {
  openServer,
  renderVia,
  schemaIrOf,
  hasCompartments,
  type Server,
} from '../helpers/schema-to-dressed-er.ts';
import {
  nestedHost,
  panelBoxes,
  placementProblems,
  textsOf,
  validate,
} from '../helpers/side-panels.ts';
import { accessRules, accessRulesPanels } from '../helpers/side-panels.ts';
import {
  BASE_TAG,
  TOOLS_SHA,
  accessRulesFlow,
  ledgerPanels,
  ledgerPanelsPicture,
  readable,
  repo,
  squash,
  stepsOf,
  transferPanels,
} from '../helpers/panels-for-lifecycle-and-graph.ts';

const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const haveBase = (): boolean => {
  try {
    git('rev-parse', '--verify', '--quiet', `${BASE_TAG}^{commit}`);
    return true;
  } catch {
    return false;
  }
};

let lc: Lifecycle;
let srv: Server;
beforeAll(async () => {
  [lc, srv] = await Promise.all([openLifecycle(), openServer()]);
}, 60_000);
afterAll(async () => {
  await lc?.close();
  await srv?.close();
});

const ADDED = [
  'test/golden/lifecycle.transfer-panels.light.svg',
  'test/golden/schema.ledger.dressed-panels.svg',
  'test/golden/comparison-matrix.access-rules-flow.light.svg',
];

describe('the fixtures', () => {
  it('transfer-panels is transfer-readable plus two panels; access-rules-flow is access-rules-panels plus a flow', () => {
    const { panels, ...rest } = transferPanels();
    expect(rest).toStrictEqual(readable());
    expect(panels.map((p: any) => p.kind)).toEqual(['notes', 'keyvalue']);

    const s = accessRulesFlow();
    const own = accessRulesPanels();
    expect(s.panels.slice(0, 2)).toStrictEqual(own.panels);
    expect(s.panels).toHaveLength(3);
    const f = s.panels[2];
    expect(f.kind).toBe('flow');
    expect(f.numbered).toBe(true);
    expect(f.title).toBeTruthy();
    expect(f.steps).toHaveLength(5);
    expect(f.steps.filter((x: any) => x.color !== undefined)).toHaveLength(2);
    expect(f.steps.filter((x: any) => x.note !== undefined)).toHaveLength(3);
    const host = (x: any): any => {
      const c = JSON.parse(JSON.stringify(x));
      delete c.panels;
      return c;
    };
    expect(host(s)).toStrictEqual(host(own));
    expect(host(s)).toStrictEqual(host(accessRules()));
    expect(validate('comparison-matrix', s).issues).toEqual([]);
    expect((validateCustomDiagram('lifecycle', transferPanels()) as any).valid).toBe(true);
  });
});

describe('the three new pictures', () => {
  it('[golden pending snapshots:update] lifecycle.transfer-panels.light.svg', async () => {
    const spec = transferPanels();
    const d = await lc.drawn(spec, { theme: 'light' });
    expect(d.sc.stats.panels).toBe(2);
    expect(placementProblems(d.svg, spec.panels)).toEqual([]);
    const h = nestedHost(d.svg)!;
    for (const b of panelBoxes(d.svg)) expect(b.x).toBeCloseTo(h.width + 8, 1);
    expect(textsOf(panelBoxes(d.svg)[0]!.html).join(' ')).toContain('1.');
    await renderPng(d.svg);
    expectGolden('lifecycle.transfer-panels.light.svg', d.svg);
  }, 240_000);

  it('[golden pending snapshots:update] schema.ledger.dressed-panels.svg', async () => {
    const ir = await schemaIrOf(srv, 'ledger');
    const picture = ledgerPanelsPicture(ir);
    expect(picture.draw.notes).toBeUndefined();
    expect(picture.draw.dress).toEqual({ numbers: true });
    expect(picture.draw.panels).toStrictEqual(ledgerPanels());
    expect(picture.draw.panels.map((p: any) => p.kind)).toEqual(['notes', 'keyvalue']);
    expect(picture.draw.panels[0].items).toHaveLength(3);
    const r = await renderVia(srv, picture, { engine: 'elk', theme: 'light' });
    expect(r.rows).toMatchObject({ shown: true, nodes: 11 });
    expect(hasCompartments(r.svg)).toBe(true);
    expect(placementProblems(r.svg, ledgerPanels())).toEqual([]);
    expect(panelBoxes(r.svg).map((b) => b.kind)).toEqual(['notes', 'keyvalue']);
    await renderPng(r.svg);
    expectGolden('schema.ledger.dressed-panels.svg', r.svg);
  }, 240_000);

  it('[golden pending snapshots:update] comparison-matrix.access-rules-flow.light.svg', async () => {
    const spec = accessRulesFlow();
    const d = drawDiagram('comparison-matrix', spec, 'light');
    expect(placementProblems(d.svg, spec.panels)).toEqual([]);
    const h = nestedHost(d.svg)!;
    const boxes = panelBoxes(d.svg);
    expect(boxes.map((b) => b.kind)).toEqual(['table', 'notes', 'flow']);
    for (const b of boxes) expect(b.y).toBeGreaterThanOrEqual(h.height + 8 - 0.01);
    const steps = stepsOf(boxes[2]!);
    expect(steps).toHaveLength(5);
    expect(squash(steps[0]!.texts.join(''))).toMatch(/^1\./);
    await renderPng(d.svg);
    expectGolden('comparison-matrix.access-rules-flow.light.svg', d.svg);
  }, 240_000);
});

describe('T27: each new picture twice gives the same bytes', () => {
  it('lifecycle: SVG, PNG and names', async () => {
    const [a, b] = [await lc.drawn(transferPanels()), await lc.drawn(transferPanels())];
    expect(b.svg).toBe(a.svg);
    expect(b.png!.equals(a.png!)).toBe(true);
    expect(b.names).toEqual(a.names);
  }, 240_000);
  it('dressed ER with panels: SVG, PNG and names', async () => {
    const ir = await schemaIrOf(srv, 'ledger');
    const run = () => renderVia(srv, ledgerPanelsPicture(ir), { engine: 'elk', format: 'both' });
    const [a, b] = [await run(), await run()];
    expect(b.svg).toBe(a.svg);
    expect(b.png!.equals(a.png!)).toBe(true);
    expect(b.names).toEqual(a.names);
  }, 240_000);
  it('matrix with a flow: SVG', () => {
    const spec = accessRulesFlow();
    expect(drawDiagram('comparison-matrix', spec, 'light').svg).toBe(
      drawDiagram('comparison-matrix', spec, 'light').svg,
    );
  });
});

describe('T2: exactly the three new goldens are added, none moves', () => {
  const inScope = (p: string): boolean => p.startsWith('test/golden/') || /\/expected\//.test(p);
  it('the list names three distinct goldens of test/golden/', () => {
    expect(new Set(ADDED).size).toBe(3);
    for (const f of ADDED) expect(f).toMatch(/^test\/golden\/[A-Za-z0-9._-]+\.svg$/);
  });
  it(`git diff --name-status ${BASE_TAG} (tracked and untracked) lists only the three added files`, (ctx) => {
    if (!haveBase()) return ctx.skip();
    const tracked = git(
      'diff',
      '--name-status',
      '--no-renames',
      BASE_TAG,
      '--',
      'test/golden',
      'fixtures',
    )
      .split('\n')
      .filter(Boolean)
      .map((l) => l.split('\t') as [string, string])
      .filter(([, p]) => inScope(p))
      .map(([s, p]) => `${s} ${p}`);
    const untracked = git(
      'ls-files',
      '--others',
      '--exclude-standard',
      '--',
      'test/golden',
      'fixtures',
    )
      .split('\n')
      .filter((p) => p !== '' && inScope(p))
      .map((p) => `A ${p}`);
    expect([...tracked, ...untracked].sort()).toEqual(ADDED.map((p) => `A ${p}`).sort());
  });
});

describe('T1: the tool surface and the always-loaded docs are unchanged', () => {
  it('18 tools, 9,003 tokens, definitions byte-identical, no panel word added', async () => {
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
    expect(text).not.toMatch(/\bpanels\b/);
  }, 60_000);

  it('always-loaded docs keep their byte sizes; package.json and the lockfile are unchanged', (ctx) => {
    if (!haveBase()) return ctx.skip();
    for (const rel of [
      'CLAUDE.md',
      'docs/rules.md',
      'docs/knowledge/ir-schema.md',
      'docs/knowledge/pitfalls.md',
    ]) {
      const was = Number(git('cat-file', '-s', `${BASE_TAG}:${rel}`).trim());
      expect(statSync(join(repo, rel)).size, rel).toBe(was);
    }
    expect(
      git('diff', '--name-only', BASE_TAG, '--', 'package.json', 'package-lock.json').trim(),
    ).toBe('');
  });
});
