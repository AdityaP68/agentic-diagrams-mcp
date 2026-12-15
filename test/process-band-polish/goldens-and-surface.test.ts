/* eslint-disable @typescript-eslint/no-explicit-any */
// Goldens, determinism, bounds and the unchanged surface of the process band polish (contract:
// docs/knowledge/spec/process-band-polish.md sections 5 and 7, tests T13, T15, T16 and T17).
//
// The two moved goldens (process.dispute-wrap.light.svg and process.dispute-panels-wrap.light.svg) are compared by the
// existing tests of test/png-scale/wrap-render.test.ts and are re-recorded by `snapshots:update`; the new golden of
// this item is registered here. Create it only with
//   npm run snapshots:update -- --reason "process-band-polish: thin empty lanes, one link-circle size"
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectGolden } from '../helpers/golden.ts';
import { renderPng } from '../helpers/m6.ts';
import { openProcess, reordered, type Process } from '../helpers/process.ts';
import { worstCase, purchase, disputePanels } from '../helpers/png-scale.ts';
import {
  BASE_TAG,
  WRAPPED_FIXTURES,
  bandRects,
  disputePolish,
  gitLines,
  haveRef,
  hintsOf,
  linkCircles,
  lowered,
  polylines,
  repo,
  showAt,
  textLines,
} from '../helpers/process-band-polish.ts';

const LONG = 240_000;
let pr: Process;
let pr2: Process;
beforeAll(async () => {
  [pr, pr2] = await Promise.all([openProcess(), openProcess({ DIAGRAM_MCP_PNG_SCALE: '2' })]);
}, 60_000);
afterAll(async () => {
  await pr?.close();
  await pr2?.close();
});

describe('T13: exactly the goldens of section 7 move or are added', () => {
  const MOVED = [
    'test/golden/process.dispute-panels-wrap.light.svg',
    'test/golden/process.dispute-wrap.light.svg',
  ];
  const ADDED = [
    'test/golden/process.dispute-polish.light.svg',
    // panels for lifecycle and graph (docs/plans/panels-for-lifecycle-and-graph.md): added later, by name
    'test/golden/lifecycle.transfer-panels.light.svg',
    'test/golden/schema.ledger.dressed-panels.svg',
    'test/golden/comparison-matrix.access-rules-flow.light.svg',
  ];
  const inScope = (p: string): boolean => p.startsWith('test/golden/') || /\/expected\//.test(p);

  it('the lists name six distinct goldens of test/golden/', () => {
    expect(new Set([...MOVED, ...ADDED]).size).toBe(6);
    for (const f of [...MOVED, ...ADDED]) expect(f).toMatch(/^test\/golden\/[A-Za-z0-9._-]+\.svg$/);
  });

  it(`git diff --name-status ${BASE_TAG} (tracked and untracked) lists the two moved and the four added files`, (ctx) => {
    if (!haveRef(BASE_TAG)) return ctx.skip();
    const tracked = gitLines(
      'diff',
      '--name-status',
      '--no-renames',
      BASE_TAG,
      '--',
      'test/golden',
      'fixtures',
    )
      .map((l) => l.split('\t') as [string, string])
      .filter(([, p]) => inScope(p))
      .map(([s, p]) => `${s} ${p}`);
    const untracked = gitLines(
      'ls-files',
      '--others',
      '--exclude-standard',
      '--',
      'test/golden',
      'fixtures',
    )
      .filter(inScope)
      .map((p) => `A ${p}`);
    expect([...tracked, ...untracked].sort()).toEqual(
      [...MOVED.map((p) => `M ${p}`), ...ADDED.map((p) => `A ${p}`)].sort(),
    );
  });
});

describe('the dispute-polish picture', () => {
  it(
    '[golden pending snapshots:update] process.dispute-polish.light.svg',
    async () => {
      const d = await pr.drawn(disputePolish(), { theme: 'light' });
      expect(d.sc.stats.bands).toBe(2);
      await renderPng(d.svg);
      expectGolden('process.dispute-polish.light.svg', d.svg);
    },
    LONG,
  );

  it(
    'all four rules are in the picture: one thin lane, 40 px circles, the cut diamond uncut',
    async () => {
      const raw = disputePolish();
      const h = await hintsOf(raw);
      const { canvas } = await lowered(raw);
      expect(h.thinRows.map((i) => canvas.rows[i].id)).toEqual(['lane-merch']);
      expect(h.smallCircles).toHaveLength(6);
      expect(h.labelLines3).toHaveLength(8);

      const d = await pr.drawn(raw, { theme: 'light' });
      // thin lane: the Merchant lane in band 0 is the shortest band of the picture
      const bands = bandRects(d.svg);
      expect(bands).toHaveLength(12);
      expect(Math.min(...bands.map((b) => b.h))).toBe(bands[5]!.h);
      expect(bands[5]!.h).toBeLessThan(bands[4]!.h);
      // circles
      const circles = linkCircles(d.svg);
      expect(circles).toHaveLength(6);
      for (const c of circles) expect([Math.round(c.w), Math.round(c.h)]).toEqual([40, 40]);
      // the diamond question is not cut
      expect(d.sc.stats.truncatedLabels).toBe(0);
      const lines = textLines(d.svg);
      const first = lines.indexOf('Go to');
      expect(lines.slice(first, first + 3).join(' ')).toBe('Go to arbitration (fee 500)?');
    },
    LONG,
  );
});

describe('T15: determinism', () => {
  for (const theme of ['light', 'dark'] as const)
    it(
      `dispute-polish, ${theme}: twice gives the same SVG and PNG bytes, and reversed keys too`,
      async () => {
        const [a, b, c] = await Promise.all([
          pr.drawn(disputePolish(), { theme }),
          pr.drawn(disputePolish(), { theme }),
          pr.drawn(reordered(disputePolish()), { theme }),
        ]);
        for (const x of [b, c]) {
          expect(x.svg).toBe(a.svg);
          expect(x.png!.equals(a.png!)).toBe(true);
          expect(x.names).toEqual(a.names);
        }
      },
      LONG,
    );

  it(
    'at PNG scale 2 the SVG is the same and twice gives the same PNG bytes',
    async () => {
      const [one, a, b] = await Promise.all([
        pr.drawn(disputePolish(), { theme: 'light' }),
        pr2.drawn(disputePolish(), { theme: 'light' }),
        pr2.drawn(disputePolish(), { theme: 'light' }),
      ]);
      expect(a.svg).toBe(one.svg);
      expect(b.svg).toBe(a.svg);
      expect(b.png!.equals(a.png!)).toBe(true);
    },
    LONG,
  );

  it(
    'light and dark give the same thin rows, circle rects and arrow routes',
    async () => {
      const [l, d] = await Promise.all([
        pr.drawn(disputePolish(), { theme: 'light' }),
        pr.drawn(disputePolish(), { theme: 'dark' }),
      ]);
      const geo = (svg: string) => ({
        bands: bandRects(svg).map(({ x, y, w, h, label }) => ({ x, y, w, h, label })),
        circles: linkCircles(svg).map(({ text, minX, minY, w, h }) => ({ text, minX, minY, w, h })),
        routes: polylines(svg),
      });
      expect(geo(d.svg)).toEqual(geo(l.svg));
    },
    LONG,
  );

  it(
    'the hints are the same for the same spec in any key order (a pure function of the spec)',
    async () => {
      expect(await hintsOf(reordered(disputePolish()))).toEqual(await hintsOf(disputePolish()));
    },
    LONG,
  );
});

describe('T16: bounds', () => {
  it(
    'the png-scale worst case (60 nodes, 120 flows, 1 lane, maxAspect 1) renders within the default budget',
    async () => {
      const t0 = Date.now();
      const r = await pr.render(worstCase(), { preview: false });
      expect(r.isError, JSON.stringify(r).slice(0, 300)).toBeFalsy();
      expect(Date.now() - t0).toBeLessThan(30_000);
      expect(r.structuredContent.stats.bands).toBe(8);
      expect(r.structuredContent.stats.columns).toBe(24);
    },
    LONG,
  );

  it(
    'every wrapped fixture still draws a PNG, with no new stats key and no hint in the result or the saved source',
    async () => {
      const STATS = [
        'boundaryEvents',
        'bands',
        'columns',
        'crossings',
        'durationMs',
        'flows',
        'height',
        'lanes',
        'links',
        'nodes',
        'pngHeight',
        'pngWidth',
        'truncatedLabels',
        'width',
      ];
      for (const [name, make] of WRAPPED_FIXTURES) {
        const d = await pr.drawn(make());
        const keys = Object.keys(d.sc.stats)
          .filter((k) => k !== 'panels')
          .sort();
        expect(keys, name).toEqual(STATS.filter((k) => k !== 'panels').sort());
        const text = JSON.stringify(d.sc) + d.irText;
        expect(text, name).not.toMatch(/thinRows|smallCircles|labelLines3|"hints"/);
        expect(d.png, name).toBeDefined();
      }
    },
    LONG,
  );
});

describe('T17: the tool surface and the always-loaded docs are unchanged', () => {
  // sha256 of JSON.stringify(listTools().tools) on the build this item was cut from (tag end-label-layer)
  const TOOLS_SHA = 'f619b187ac8a226d42df6e047aa6094b9a258219e87f1e5c36caad4284df6773';
  it('tool definitions: 18 tools, 9,003 tokens, byte-identical, no new key named', async () => {
    const tools = (await pr.server.client.listTools()).tools;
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
    for (const word of ['thinRows', 'smallCircles', 'labelLines3', 'hints'])
      expect(text).not.toContain(word);
  }, 60_000);

  // sha256 of JSON.stringify(structuredContent) of validate_diagram on the build before this item
  const VALIDATE_SHA: Record<string, string> = {
    purchase: '5b81e10b73a62be7418e51479cf725dd896d94285bc2b3a39996ed5691cfca32',
    'dispute-panels': '30ce1c6510cc0f889ee64f55fafaa81258186da5d68807c3667db1ff468cdc77',
    'dispute-wrap': '9fc13a245875a6ca92de9c88cf65bd13d21b8c35bdaccad3ae88cea3063786a5',
    'dispute-panels-wrap': 'cbece9f36cb351de9032a13464e3ab64f0b4a8d263d90853fdea08001d7da855',
    'dispute-polish': '9e3ba27e606fc1dd070d53bf3dade440796428b7072833ab4ade5749661c2d5c',
  };
  it('validate_diagram of every process fixture is the result of before (process: no drawing, no change)', async () => {
    const specs: [string, any][] = [
      ['purchase', purchase()],
      ['dispute-panels', disputePanels()],
      ...WRAPPED_FIXTURES.map(([n, f]) => [n, f()] as [string, any]),
    ];
    for (const [name, spec] of specs) {
      const r = await pr.validate(spec);
      expect(r.isError, name).toBeFalsy();
      const sha = createHash('sha256').update(JSON.stringify(r.structuredContent)).digest('hex');
      expect(sha, name).toBe(VALIDATE_SHA[name]);
    }
  }, 120_000);

  it('always-loaded docs keep their byte sizes', (ctx) => {
    if (!haveRef(BASE_TAG)) return ctx.skip();
    for (const rel of [
      'CLAUDE.md',
      'docs/rules.md',
      'docs/knowledge/ir-schema.md',
      'docs/knowledge/pitfalls.md',
    ]) {
      const was = showAt(BASE_TAG, rel);
      expect(was, rel).toBeDefined();
      expect(statSync(join(repo, rel)).size, rel).toBe(Buffer.byteLength(was!, 'utf8'));
    }
  });
});
