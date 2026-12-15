/* eslint-disable @typescript-eslint/no-explicit-any */
// Graph IR `draw.panels` through the tools (contract section 2: G1, G2, G8, G9; tests T14-T16, T18-T20 and H2).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  callTool,
  edge,
  errorOf,
  ir,
  node,
  small,
  startServer,
  type Server,
} from '../helpers/draw.ts';
import { cp, everyField, keyvalue, notes, panelBoxes, table } from '../helpers/side-panels.ts';
import {
  accessFlow,
  atDraw,
  clone,
  flow,
  outCount,
  withDrawPanels,
} from '../helpers/panels-for-lifecycle-and-graph.ts';

let s: Server;
beforeAll(async () => {
  s = await startServer();
  mkdirSync(s.out, { recursive: true });
}, 60_000);
afterAll(async () => s?.close());

const said = (i: any): string => JSON.stringify(i);
const render = (args: Record<string, unknown>) =>
  callTool(s, 'render_graph', { preview: false, ...args }, 240_000);
const svgOf = (r: any): string =>
  readFileSync(r.structuredContent.files.find((f: any) => f.kind === 'svg').path, 'utf8');
let fileN = 0;
/** A saved graph in the output folder (graphFile names a file there). */
function saved(body: string): string {
  const name = `panels-${process.pid}-${fileN++}.json`;
  writeFileSync(join(s.out, name), body);
  return name;
}

describe('T14: panel errors keep their paths through every entry', () => {
  const cases: [string, unknown, string, string][] = [
    ['panels not an array', 'notes', '', 'array'],
    ['unknown kind', [notes(1), { kind: 'chart', items: ['a'] }], '[1].kind', 'flow'],
    ['flow with one step', [flow(1)], '[0].steps', 'at least 2'],
    ['flow with nine steps', [flow(9)], '[0].steps', 'at most 8'],
    [
      'hostile flow note',
      [flow(2, { steps: [{ text: 'a', note: `x${cp(0x202e)}y` }, { text: 'b' }] })],
      '[0].steps[0].note',
      'must not contain control, bidi',
    ],
    [
      'colour not named',
      [keyvalue(1, { items: [{ key: 'k', value: 'v', color: '#fff' }] })],
      '[0].items[0].color',
      'blue',
    ],
    ['unknown key', [{ ...notes(1), x: 1 }], '[0]', 'x'],
  ];

  it.each(cases)(
    '%s: render_graph inline, graphFile and a batch item',
    async (_n, panels, tail, word) => {
      const bad = withDrawPanels(panels);
      const before = outCount(s.out);
      const inline = await render({ graph: bad });
      expect(inline.isError).toBe(true);
      expect(errorOf(inline).code).toBe('INVALID_INPUT');
      const hit = errorOf(inline).issues.find((i: any) => atDraw(tail).test(i.path));
      expect(hit, said(errorOf(inline).issues)).toBeTruthy();
      expect(said(hit)).toContain(word);
      expect(errorOf(inline).issues[0].path).toBe(hit.path);
      expect(outCount(s.out)).toBe(before);

      const file = saved(JSON.stringify(bad));
      const afterFile = outCount(s.out);
      const fromFile = await render({ graphFile: file });
      expect(fromFile.isError).toBe(true);
      expect(errorOf(fromFile).code).toBe('INVALID_INPUT');
      expect(errorOf(fromFile).issues.some((i: any) => atDraw(tail).test(i.path))).toBe(true);
      expect(outCount(s.out)).toBe(afterFile);

      const batch = await render({ items: [{ graph: small() }, { graph: bad }] });
      const res = batch.structuredContent.results;
      expect(res[0].ok).toBe(true);
      expect(res[1].ok).toBe(false);
      expect(res[1].error.code).toBe('INVALID_INPUT');
      expect(res[1].error.issues.some((i: any) => atDraw(tail).test(i.path))).toBe(true);
    },
    240_000,
  );

  it.each(cases)(
    '%s: validate_diagram kind graph reports draw.panels paths',
    async (_n, panels, tail, word) => {
      const r = await callTool(s, 'validate_diagram', {
        kind: 'graph',
        source: withDrawPanels(panels),
      });
      const issues = r.isError ? errorOf(r).issues : r.structuredContent.issues;
      if (!r.isError) expect(r.structuredContent.valid).toBe(false);
      const hit = issues.find((i: any) => atDraw(tail).test(i.path));
      expect(hit, said(issues)).toBeTruthy();
      expect(said(hit)).toContain(word);
    },
    120_000,
  );

  it('validate_diagram accepts valid panels (six kinds) with no text-cut and no new check', async () => {
    const panels = [...everyField(), accessFlow()];
    const a = await callTool(s, 'validate_diagram', {
      kind: 'graph',
      source: withDrawPanels(panels),
    });
    const b = await callTool(s, 'validate_diagram', {
      kind: 'graph',
      source: small({ draw: { title: 'Three parts' } }),
    });
    expect(a.isError).toBeFalsy();
    expect(a.structuredContent.valid).toBe(true);
    expect(JSON.stringify(a.structuredContent)).not.toContain('text-cut');
    expect(Object.keys(a.structuredContent).sort()).toEqual(
      Object.keys(b.structuredContent).sort(),
    );
    const cut = await callTool(s, 'validate_diagram', {
      kind: 'graph',
      source: withDrawPanels([notes(1, { items: ['W'.repeat(200)] })]),
    });
    expect(JSON.stringify(cut.structuredContent)).not.toContain('text-cut');
  }, 120_000);
});

describe('T15: panel text is rejected, other draw text is cleaned', () => {
  it('a hostile character in a panel text is INVALID_INPUT, nothing written', async () => {
    const before = outCount(s.out);
    for (const ch of [cp(0x07), cp(0x202e), cp(0x200b), cp(0x2028), cp(0xfeff)]) {
      const r = await render({ graph: withDrawPanels([notes(1, { items: [`a${ch}b`] })]) });
      expect(r.isError, `U+${ch.codePointAt(0)!.toString(16)} accepted`).toBe(true);
      expect(errorOf(r).code).toBe('INVALID_INPUT');
    }
    expect(outCount(s.out)).toBe(before);
  }, 120_000);

  it('the same character in a node draw.subtitle is cleaned and drawn, beside valid panels', async () => {
    const g = ir(
      [node('a', { label: 'Alpha', draw: { subtitle: `one${cp(0x200b)}two` } }), node('b')],
      [edge('a', 'b')],
      { draw: { title: 'T', panels: [notes(1)] } },
    );
    const r = await render({ graph: g, engine: 'elk' });
    expect(r.isError, JSON.stringify(r.structuredContent).slice(0, 300)).toBeFalsy();
    const svg = svgOf(r);
    expect(svg).not.toContain(cp(0x200b));
    expect(panelBoxes(svg)).toHaveLength(1);
  }, 120_000);
});

describe('T16, H2 and G2: the raw pre-check', () => {
  const only = (r: any, tail: string, word: string) => {
    expect(r.isError, 'accepted').toBe(true);
    const e = errorOf(r);
    expect(e.code).toBe('INVALID_INPUT');
    expect(e.issues, said(e.issues).slice(0, 400)).toHaveLength(1);
    expect(e.issues[0].path).toMatch(atDraw(tail));
    expect(said(e.issues[0])).toContain(word);
  };

  it('7 panels: one issue at draw.panels naming 6, with any other defect not reported', async () => {
    const g = withDrawPanels(Array.from({ length: 7 }, () => notes(1)));
    g.nodes[0].bogus = true; // a second defect: the pre-check wins alone
    only(await render({ graph: g }), '', '6');
    only(await render({ graphFile: saved(JSON.stringify(g)) }), '', '6');
  }, 120_000);

  it('1,000,000 panels in a saved file are refused within the call budget', async () => {
    const body = `{"version":1,"directed":true,"nodes":[{"id":"a","label":"a","kind":"file"}],"edges":[],"groups":[],"meta":{},"draw":{"panels":[${Array(1_000_000).fill('{}').join(',')}]}}`;
    const file = saved(body);
    const t0 = Date.now();
    const r = await render({ graphFile: file, timeoutMs: 30_000 });
    expect(Date.now() - t0).toBeLessThan(20_000);
    only(r, '', '6');
  }, 120_000);

  const big = (n: number) => Array.from({ length: n }, () => 'x');
  const arrays: [string, any, string][] = [
    ['notes items', { kind: 'notes', items: big(100_000) }, '[0].items'],
    [
      'keyvalue items',
      { kind: 'keyvalue', items: Array.from({ length: 65 }, () => ({ key: 'k', value: 'v' })) },
      '[0].items',
    ],
    [
      'flow steps',
      { kind: 'flow', steps: Array.from({ length: 65 }, () => ({ text: 'x' })) },
      '[0].steps',
    ],
    ['table columns', { kind: 'table', columns: big(65), rows: [big(65)] }, '[0].columns'],
    [
      'table rows',
      { kind: 'table', columns: ['a'], rows: Array.from({ length: 65 }, () => ['x']) },
      '[0].rows',
    ],
    ['table row', { kind: 'table', columns: ['a'], rows: [big(65)] }, '[0].rows[0]'],
    [
      'table align',
      { kind: 'table', columns: ['a'], rows: [['x']], align: Array(65).fill('left') },
      '[0].align',
    ],
    [
      'checklist items',
      { kind: 'checklist', items: Array.from({ length: 65 }, () => ({ text: 'x' })) },
      '[0].items',
    ],
    [
      'legend items',
      { kind: 'legend', items: Array.from({ length: 65 }, () => ({ label: 'x', color: 'blue' })) },
      '[0].items',
    ],
  ];
  it.each(arrays)(
    '%s of 65 or more: one issue at its path naming 64 (inline and saved)',
    async (_n, panel, tail) => {
      const g = withDrawPanels([panel]);
      only(await render({ graph: g }), tail, '64');
      only(await render({ graphFile: saved(JSON.stringify(g)) }), tail, '64');
    },
    120_000,
  );

  it('exactly 64 is not the pre-check: the panel caps answer (12 for notes items)', async () => {
    const r = await render({ graph: withDrawPanels([{ kind: 'notes', items: big(64) }]) });
    expect(r.isError).toBe(true);
    const hit = errorOf(r).issues.find((i: any) => atDraw('[0].items').test(i.path));
    expect(hit).toBeTruthy();
    expect(said(hit)).toContain('12');
    // the pre-check says "at most 64"; the panel cap says the notes limit instead
    expect(said(hit)).not.toMatch(/at most 64/);
  }, 120_000);

  it('a panel, item or step that is not a plain object: one issue at its path', async () => {
    const cases: [any, string][] = [
      [['notes'], '[0]'],
      [[null], '[0]'],
      [[[{ kind: 'notes' }]], '[0]'],
      [[{ kind: 'keyvalue', items: ['a'] }], '[0].items[0]'],
      [[{ kind: 'keyvalue', items: [[]] }], '[0].items[0]'],
      [[{ kind: 'checklist', items: [null] }], '[0].items[0]'],
      [[{ kind: 'legend', items: [['x']] }], '[0].items[0]'],
      [[{ kind: 'flow', steps: [{ text: 'a' }, 'b'] }], '[0].steps[1]'],
      [[{ kind: 'flow', steps: [null, { text: 'b' }] }], '[0].steps[0]'],
    ];
    for (const [panels, tail] of cases) {
      const r = await render({ graph: withDrawPanels(panels) });
      expect(r.isError, JSON.stringify(panels)).toBe(true);
      const issues = errorOf(r).issues;
      expect(
        issues.some((i: any) => atDraw(tail).test(i.path)),
        JSON.stringify(panels) + said(issues),
      ).toBe(true);
    }
  }, 240_000);

  it('a panel with 1,000,000 items is refused at once', async () => {
    const body = JSON.stringify(withDrawPanels([{ kind: 'notes', items: ['x'] }])).replace(
      '["x"]',
      `[${Array(1_000_000).fill('"x"').join(',')}]`,
    );
    const t0 = Date.now();
    const r = await render({ graphFile: saved(body), timeoutMs: 30_000 });
    expect(Date.now() - t0).toBeLessThan(20_000);
    only(r, '[0].items', '64');
  }, 120_000);
});

describe('T18: transform_graph keeps draw.panels', () => {
  const graph = () =>
    ir(
      [
        node('src/a/x.ts', { group: 'src/a', draw: { subtitle: 'x' } }),
        node('src/a/y.ts', { group: 'src/a' }),
        node('src/b/z.ts', { group: 'src/b', draw: { description: 'z' } }),
        node('root.ts'),
      ],
      [
        edge('src/a/x.ts', 'src/a/y.ts', { id: 'e1', draw: { style: 'dashed' } }),
        edge('src/a/x.ts', 'src/b/z.ts', { id: 'e2' }),
        edge('root.ts', 'src/a/x.ts', { id: 'e3' }),
      ],
      {
        groups: [
          { id: 'src/a', label: 'a' },
          { id: 'src/b', label: 'b' },
        ],
        draw: { title: 'Title', notes: [{ text: 'on x', on: 'src/a/x.ts' }] },
      },
    );
  const withPanels = (): any => {
    const g = graph();
    g.draw.panels = [...everyField(), accessFlow()];
    return g;
  };
  const ops: [string, any[]][] = [
    ['filter', [{ op: 'filter', exclude: ['src/b/**'] }]],
    ['collapse', [{ op: 'collapse', depth: 1 }]],
    [
      'filter then collapse',
      [
        { op: 'filter', exclude: ['root.ts'] },
        { op: 'collapse', depth: 1 },
      ],
    ],
    ['focus', [{ op: 'focus', node: 'src/a/y.ts', hops: 1, direction: 'both' }]],
  ];
  it.each(ops)(
    '%s: the panels come out deep-equal and droppedDraw is as without panels',
    async (_n, operations) => {
      const a = await callTool(s, 'transform_graph', { graph: graph(), operations });
      const b = await callTool(s, 'transform_graph', { graph: withPanels(), operations });
      expect(a.isError, JSON.stringify(a.structuredContent).slice(0, 300)).toBeFalsy();
      expect(b.isError, JSON.stringify(b.structuredContent).slice(0, 300)).toBeFalsy();
      expect(b.structuredContent.graph.draw.panels).toStrictEqual(withPanels().draw.panels);
      expect(b.structuredContent.steps.map((x: any) => x.droppedDraw)).toEqual(
        a.structuredContent.steps.map((x: any) => x.droppedDraw),
      );
      const strip = (g: any) => {
        const c = clone(g);
        delete c.draw.panels;
        return c;
      };
      expect(strip(b.structuredContent.graph)).toEqual(a.structuredContent.graph);
    },
    120_000,
  );

  it('the rendered transform result draws the kept panels', async () => {
    const r = await callTool(
      s,
      'transform_graph',
      {
        graph: withPanels(),
        operations: [{ op: 'collapse', depth: 1 }],
        render: true,
        preview: false,
      },
      240_000,
    );
    expect(r.isError, JSON.stringify(r.structuredContent).slice(0, 300)).toBeFalsy();
    const svg = readFileSync(
      r.structuredContent.render.files.find((f: any) => f.kind === 'svg').path,
      'utf8',
    );
    expect(panelBoxes(svg)).toHaveLength(6);
  }, 240_000);
});

describe('T19: query_graph and export_mermaid', () => {
  const plain = () => small({ draw: { title: 'T' } });
  const panelled = () => withDrawPanels([...everyField(), accessFlow()], { title: 'T' });
  it('query_graph accepts and ignores panels', async () => {
    const q = { type: 'cycles' };
    const a = await callTool(s, 'query_graph', { graph: plain(), query: q });
    const b = await callTool(s, 'query_graph', { graph: panelled(), query: q });
    expect(b.isError).toBeFalsy();
    expect(b.structuredContent).toEqual(a.structuredContent);
  });
  it('export_mermaid: the same output and its existing draw-ignored warning', async () => {
    const run = (g: any) =>
      callTool(s, 'export_mermaid', { type: 'flowchart', spec: g, direction: 'LR' });
    const a = await run(plain());
    const b = await run(panelled());
    expect(b.isError, JSON.stringify(b.structuredContent).slice(0, 300)).toBeFalsy();
    expect(b.structuredContent.warnings).toEqual(a.structuredContent.warnings);
    expect(b.structuredContent.warnings).toContain(
      'draw block ignored (export_mermaid does not draw titles, legends or line styles)',
    );
    expect(readFileSync(b.structuredContent.path, 'utf8')).toBe(
      readFileSync(a.structuredContent.path, 'utf8'),
    );
  });
});

describe('T20: panel cuts in render_graph', () => {
  const fit = () => withDrawPanels([notes(2), flow(2, { title: 'Chain' })]);
  const W19 = 'W'.repeat(19);
  const cutting = () =>
    withDrawPanels([
      notes(2, { title: 'W'.repeat(60) }), // title cut
      notes(1, { items: ['W'.repeat(200)] }), // item cut
      flow(2, { steps: [{ text: `${W19} ${W19} ${W19}` }, { text: 'b' }] }), // step text cut
    ]);
  it('truncatedLabels counts one per cut text, with the shortened-labels warning and no new field', async () => {
    const a = await render({ graph: fit(), engine: 'elk' });
    const b = await render({ graph: cutting(), engine: 'elk' });
    expect(a.isError).toBeFalsy();
    expect(b.isError, JSON.stringify(b.structuredContent).slice(0, 300)).toBeFalsy();
    expect(a.structuredContent.stats.truncatedLabels).toBe(0);
    expect(b.structuredContent.stats.truncatedLabels).toBe(3);
    expect(b.structuredContent.warnings.join(' ')).toMatch(/3 label\(s\) were shortened/);
    expect(a.structuredContent.warnings ?? []).toEqual([]);
    // the field sets are those of a draw cut without panels
    const draw = await render({
      graph: small({ draw: { title: 'Three parts', takeaway: 'W'.repeat(200) } }),
      engine: 'elk',
    });
    expect(Object.keys(b.structuredContent).sort()).toEqual(
      Object.keys(draw.structuredContent).sort(),
    );
    expect(Object.keys(b.structuredContent.stats).sort()).toEqual(
      Object.keys(draw.structuredContent.stats).sort(),
    );
    expect(Object.hasOwn(b.structuredContent.stats, 'panels')).toBe(false);
  }, 240_000);

  it('the preview and the PNG stats follow the final SVG', async () => {
    const r = await callTool(
      s,
      'render_graph',
      { graph: withDrawPanels([notes(3), flow(4)]), engine: 'elk' },
      240_000,
    );
    expect(r.isError).toBeFalsy();
    const root = /<svg\b[^>]*>/.exec(svgOf(r))![0];
    const w = Number(/\swidth="(\d+)"/.exec(root)![1]);
    const h = Number(/\sheight="(\d+)"/.exec(root)![1]);
    expect([r.structuredContent.stats.pngWidth, r.structuredContent.stats.pngHeight]).toEqual([
      w,
      h,
    ]);
    expect(r.structuredContent.preview.width / r.structuredContent.preview.height).toBeCloseTo(
      w / h,
      1,
    );
  }, 240_000);
});

describe('H3: determinism over the tool', () => {
  for (const engine of ['elk', 'graphviz'])
    it(`${engine}: the same graph twice gives the same file names, SVG and PNG`, async () => {
      const g = withDrawPanels([...everyField(), accessFlow()], { legend: 'none' });
      const [a, b] = [
        await render({ graph: g, engine }),
        await render({ graph: clone(g), engine }),
      ];
      expect(a.isError, JSON.stringify(a.structuredContent).slice(0, 300)).toBeFalsy();
      const files = (r: any) => r.structuredContent.files.map((f: any) => f.path.split('/').pop());
      expect(files(b)).toEqual(files(a));
      for (const k of ['svg', 'png']) {
        const at = (r: any) =>
          readFileSync(r.structuredContent.files.find((f: any) => f.kind === k).path);
        expect(at(b).equals(at(a)), k).toBe(true);
      }
    }, 240_000);
});

describe('G9: analyzers never emit panels', () => {
  it('table() and keyvalue() builders are valid panels (control for the helpers used above)', async () => {
    const r = await render({ graph: withDrawPanels([table(2, 2), keyvalue(2)]), engine: 'elk' });
    expect(r.isError, JSON.stringify(r.structuredContent).slice(0, 300)).toBeFalsy();
    expect(panelBoxes(svgOf(r))).toHaveLength(2);
  }, 120_000);
});
