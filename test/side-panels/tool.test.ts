/* eslint-disable @typescript-eslint/no-explicit-any */
// Side panels over stdio: section 3 through both tools (INVALID_INPUT, issues with path/expected/got, render_diagram
// prefixes `spec.`, nothing written), section 7 (T1 stats, T2 saved source, T3 validate_diagram, T4 tool cost), the
// process panels surviving the canvas worker, placement of the process kind (section 4), S1 for export_mermaid and the
// canary: no panel text reaches stats, checks or warnings.
import { existsSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { base as canvasBase } from '../helpers/canvas.ts';
import { callTool } from '../helpers/draw.ts';
import {
  KINDS,
  THEMES,
  errorOf,
  everyField,
  hostOf,
  keyvalue,
  modelExample,
  notes,
  okContent,
  openTools,
  panelBoxes,
  placementProblems,
  procSmall,
  purchase,
  seqTall,
  table,
  withPanels,
  type Tools,
} from '../helpers/side-panels.ts';

let t: Tools;
beforeAll(async () => {
  t = await openTools();
}, 60_000);
afterAll(async () => t?.close());

const outCount = (): number =>
  existsSync(t.server.out) ? readdirSync(t.server.out, { recursive: true }).length : 0;
const words = (i: any): string => `${i?.expected ?? ''} ${i?.hint ?? ''} ${i?.message ?? ''}`;
/** validate_diagram refused: either a tool error or `valid: false`; returns its issues. */
const validateIssues = (r: any): any[] => {
  if (r.isError) {
    expect(errorOf(r).code).toBe('INVALID_INPUT');
    return errorOf(r).issues;
  }
  expect(r.structuredContent.valid).toBe(false);
  return r.structuredContent.issues;
};

describe('section 3 through both tools', () => {
  const cases: [string, any[], string, string][] = [
    ['E1', 'notes' as any, 'panels', 'array'],
    ['E2', Array.from({ length: 7 }, () => notes(1)), 'panels', '6'],
    ['E3', [{ kind: 'box', items: ['a'] }], 'panels[0].kind', 'checklist'],
    ['E5', [notes(13)], 'panels[0].items', '12'],
    [
      'E6',
      [
        notes(1),
        { ...table(3, 4), rows: [['a', 'b', 'c'], ['a'], ['a', 'b', 'c'], ['a', 'b', 'c']] },
      ],
      'panels[1].rows[1]',
      'one cell per column (3)',
    ],
    ['E7', [table(3, 1, { align: ['left'] })], 'panels[0].align', 'one per column (3)'],
    ['E8', [{ kind: 'legend', items: [{ label: 'x' }] }], 'panels[0].items[0]', 'color or line'],
    [
      'E9',
      [notes(1, { title: `a${String.fromCodePoint(0x202e)}b` })],
      'panels[0].title',
      'must not contain control, bidi',
    ],
    ['E10', [notes(1, { title: '  ' })], 'panels[0].title', 'blank'],
    ['E11', [table(1, 24), table(1, 24), table(1, 24), notes(6)], 'panels', '80 items'],
    [
      'E12',
      [keyvalue(1, { items: [{ key: 'k', value: 'v', color: '#123456' }] })],
      'panels[0].items[0].color',
      'blue',
    ],
    ['E13', [notes(1, { items: ['x'.repeat(201)] })], 'panels[0].items[0]', '200'],
    ['E14', [notes(1, { side: 'top' })], 'panels[0].side', 'bottom'],
  ];
  for (const kind of KINDS)
    it.each(cases)(
      `${kind}: %s refused by validate_diagram and render_diagram, nothing written`,
      async (_e, panels, path, word) => {
        const spec = withPanels(hostOf(kind), panels);
        const vi = validateIssues(await t.validate(kind, spec));
        const hit = vi.find((i: any) => i.path === path);
        expect(hit, JSON.stringify(vi).slice(0, 400)).toBeTruthy();
        expect(words(hit)).toContain(word);
        for (const k of ['path', 'expected', 'got']) expect(Object.hasOwn(hit, k), k).toBe(true);
        const before = outCount();
        const r = await t.render(kind, spec, { preview: false });
        expect(r.isError, 'render_diagram accepted').toBe(true);
        expect(errorOf(r).code).toBe('INVALID_INPUT');
        expect(errorOf(r).issues.map((i: any) => i.path)).toContain(`spec.${path}`);
        expect(errorOf(r).issues[0].path).toBe(`spec.${path}`);
        expect(outCount(), 'a refused spec wrote files').toBe(before);
      },
      120_000,
    );

  it('validate_diagram and render_diagram give the same issues (render prefixes spec.)', async () => {
    const spec = withPanels(seqTall(), [
      notes(1, { side: 'left' }),
      { kind: 'legend', items: [{ label: 'x' }] },
    ]);
    const vi = validateIssues(await t.validate('sequence', spec));
    const r = await t.render('sequence', spec, { preview: false });
    expect(errorOf(r).issues.map((i: any) => i.path)).toEqual(vi.map((i: any) => `spec.${i.path}`));
  });
});

describe('S1: other tools and kinds', () => {
  it('export_mermaid of a sequence refuses panels as an unknown key', async () => {
    const r = await callTool(t.server, 'export_mermaid', {
      type: 'sequence',
      spec: withPanels(seqTall(), [notes(1)]),
    });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r.structuredContent ?? r.content)).toContain('panels');
  });
  it('render_diagram of a canvas refuses panels (lifecycle takes them since panels-for-lifecycle-and-graph)', async () => {
    const r = await t.render('canvas', { ...canvasBase(), panels: [notes(1)] }, { preview: false });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(errorOf(r))).toContain('panels');
  });
});

describe('T1: stats', () => {
  for (const kind of KINDS)
    it(`${kind}: panels present only when drawn; width and height are the final root size`, async () => {
      const plain = await t.drawn(kind, hostOf(kind));
      const empty = await t.drawn(kind, withPanels(hostOf(kind), []));
      const drawn = await t.drawn(kind, withPanels(hostOf(kind), modelExample()));
      expect(Object.hasOwn(plain.sc.stats, 'panels')).toBe(false);
      expect(Object.hasOwn(empty.sc.stats, 'panels')).toBe(false);
      expect(drawn.sc.stats.panels).toBe(5);
      expect(Object.keys(drawn.sc.stats).sort()).toEqual(
        [...Object.keys(plain.sc.stats), 'panels'].sort(),
      );
      expect(drawn.svg).toMatch(
        new RegExp(
          `^<svg\\b[^>]*\\swidth="${drawn.sc.stats.width}"[^>]*\\sheight="${drawn.sc.stats.height}"`,
        ),
      );
      expect(drawn.sc.stats.width).toBeGreaterThan(plain.sc.stats.width);
      if (drawn.sc.stats.pngWidth !== undefined) {
        expect(drawn.sc.stats.pngWidth / drawn.sc.stats.pngHeight).toBeCloseTo(
          drawn.sc.stats.width / drawn.sc.stats.height,
          1,
        );
      }
    }, 120_000);
  for (const kind of KINDS)
    it(`${kind}: truncatedLabels counts panel cuts once per text`, async () => {
      const W = 'W'.repeat(200);
      const fit = await t.drawn(kind, withPanels(hostOf(kind), [notes(2)]));
      const cut = await t.drawn(
        kind,
        withPanels(hostOf(kind), [notes(2, { items: [W, W], title: 'W'.repeat(60) })]),
      );
      expect(cut.sc.stats.truncatedLabels - fit.sc.stats.truncatedLabels).toBe(3);
    }, 120_000);
  it('process: panel cuts are added to the canvas-text-clipped count; the checks stay the same', async () => {
    const plain = await t.drawn('process', purchase());
    const cut = await t.drawn(
      'process',
      withPanels(purchase(), [notes(1, { items: ['W'.repeat(200)] })]),
    );
    const clipped = (sc: any) =>
      sc.checks.items.filter((i: any) => i.code === 'canvas-text-clipped').length;
    expect(plain.sc.stats.truncatedLabels).toBe(clipped(plain.sc));
    expect(cut.sc.stats.truncatedLabels).toBe(clipped(cut.sc) + 1);
    expect(cut.sc.checks).toEqual(plain.sc.checks);
  }, 120_000);
});

describe('T2: the saved source is the spec as given', () => {
  for (const kind of ['sequence', 'comparison-matrix'])
    it(`${kind}: the source holds the panels exactly`, async () => {
      const spec = withPanels(hostOf(kind as any), everyField());
      const d = await t.drawn(kind, spec);
      expect(d.ir.spec).toStrictEqual(spec);
    }, 120_000);
  it('process: the source holds the panels (every text, in order)', async () => {
    const spec = withPanels(procSmall(), everyField());
    const d = await t.drawn('process', spec);
    expect(d.ir.diagram).toBe('process');
    expect(d.ir.spec.panels.map((p: any) => p.kind)).toEqual(everyField().map((p) => p.kind));
    expect(d.ir.spec.panels.map((p: any) => p.title)).toEqual(everyField().map((p) => p.title));
    expect(d.ir.spec.panels[2].rows).toEqual(everyField()[2].rows);
    const again = await t.drawn('process', d.ir.spec);
    expect(again.svg).toBe(d.svg);
  }, 120_000);
  it('the file names differ with panels (the spec differs)', async () => {
    const a = await t.drawn('sequence', seqTall());
    const b = await t.drawn('sequence', withPanels(seqTall(), [notes(1)]));
    expect(b.names).not.toEqual(a.names);
  }, 120_000);
});

describe('T3: validate_diagram accepts valid panels with no new findings', () => {
  for (const kind of KINDS)
    it(`${kind}`, async () => {
      const a = okContent(await t.validate(kind, hostOf(kind)));
      const b = okContent(await t.validate(kind, withPanels(hostOf(kind), modelExample())));
      expect(b.valid).toBe(true);
      expect(b.checks).toEqual(a.checks);
      expect(JSON.stringify(b.checks)).not.toContain('panel');
    }, 120_000);
});

describe('process panels survive the worker path and place by section 4', () => {
  for (const theme of THEMES)
    for (const [name, spec] of [
      ['small', procSmall],
      ['PURCHASE', purchase],
    ] as const)
      it(`${name} (${theme})`, async () => {
        const panels = [
          notes(2),
          keyvalue(2, { side: 'right' }),
          table(3, 3),
          notes(1, { side: 'bottom' }),
        ];
        const d = await t.drawn('process', withPanels(spec(), panels), { theme });
        expect(panelBoxes(d.svg).map((b) => b.kind)).toEqual(panels.map((p) => p.kind));
        expect(placementProblems(d.svg, panels)).toEqual([]);
        expect(d.sc.stats.panels).toBe(4);
      }, 120_000);
});

describe('canary: no panel text reaches stats, checks or warnings', () => {
  for (const kind of KINDS)
    it(`${kind}`, async () => {
      const canary = 'Qzpanelcanary';
      const p = everyField();
      p.forEach((x: any) => (x.title = `${canary} ${x.kind}`));
      p[0].items = [`${canary} ${'W'.repeat(186)}`]; // at the 200-character notes cap (S3)
      const r = await t.render(kind, withPanels(hostOf(kind), p), { preview: true });
      const sc = okContent(r);
      expect(
        JSON.stringify({ stats: sc.stats, checks: sc.checks, warnings: sc.warnings }),
      ).not.toContain(canary);
      const text = r.content
        .filter((c: any) => c.type === 'text')
        .map((c: any) => c.text)
        .join('\n');
      expect(text).not.toContain(canary);
      expect(JSON.stringify(r)).not.toContain('<svg');
      const v = okContent(await t.validate(kind, withPanels(hostOf(kind), p)));
      expect(JSON.stringify(v.checks ?? {})).not.toContain(canary);
    }, 120_000);
});

describe('T4: tool-definition cost unchanged', () => {
  it('9,003 tokens over 18 tools (the tool-surface method)', async () => {
    const tools = (await t.server.client.listTools()).tools;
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
    expect(JSON.stringify(tools)).not.toMatch(/\bpanels\b/);
  });
});
