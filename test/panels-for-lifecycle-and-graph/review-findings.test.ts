/* eslint-disable @typescript-eslint/no-explicit-any */
// Regression tests from the review of "panels for lifecycle and graph".
// 1. Graph panel issue paths use the plain convention, exactly: `draw.panels[i]...` for inline render_graph, graphFile and
//    validate_diagram, and the same unprefixed path inside results[k].error of a batch (the entry carries its index k).
//    No `graph.` or `items[k].` group anywhere.
// 2. A numbered flow step that is cut keeps the author's cleaned text, without the "3. " prefix, as its <title> tooltip.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { drawDiagram } from '../../src/diagrams/index.ts';
import { callTool, errorOf, small, startServer, type Server } from '../helpers/draw.ts';
import {
  cp,
  hostOf,
  notes,
  panelBoxes,
  textsOf,
  titlesOf,
  withPanels,
} from '../helpers/side-panels.ts';
import { flow, stepsOf, withDrawPanels } from '../helpers/panels-for-lifecycle-and-graph.ts';

let s: Server;
beforeAll(async () => {
  s = await startServer();
  mkdirSync(s.out, { recursive: true });
}, 60_000);
afterAll(async () => s?.close());

let n = 0;
const saved = (g: unknown): string => {
  const name = `review-${process.pid}-${n++}.json`;
  writeFileSync(join(s.out, name), JSON.stringify(g));
  return name;
};
const render = (args: Record<string, unknown>) =>
  callTool(s, 'render_graph', { preview: false, ...args }, 240_000);

const cases: [string, unknown[] | string, string][] = [
  [
    'pre-check: 65 items',
    [{ kind: 'notes', items: Array.from({ length: 65 }, () => 'x') }],
    '[0].items',
  ],
  ['pre-check: 7 panels', Array.from({ length: 7 }, () => notes(1)), ''],
  ['schema: a flow with one step', [flow(1)], '[0].steps'],
  ['schema: hostile item text', [notes(1, { items: [`a${cp(0x202e)}b`] })], '[0].items[0]'],
  ['schema: unknown kind', [notes(1), { kind: 'chart', items: ['a'] }], '[1].kind'],
];

describe('exact paths of graph panel issues, per entry point', () => {
  it.each(cases)(
    '%s',
    async (_name, panels, tail) => {
      const bad = withDrawPanels(panels);
      const want = `draw.panels${tail}`;

      const inline = await render({ graph: bad });
      expect(inline.isError).toBe(true);
      expect(errorOf(inline).code).toBe('INVALID_INPUT');
      expect(errorOf(inline).issues[0].path).toBe(want);
      expect(errorOf(inline).issues.map((i: any) => i.path)).toContain(want);

      const file = await render({ graphFile: saved(bad) });
      expect(file.isError).toBe(true);
      expect(errorOf(file).issues[0].path).toBe(want);

      const v = await callTool(s, 'validate_diagram', { kind: 'graph', source: bad });
      const issues = v.isError ? errorOf(v).issues : v.structuredContent.issues;
      expect(issues[0].path).toBe(want);
    },
    240_000,
  );

  it.each(cases)(
    'batch item: %s',
    async (_name, panels, tail) => {
      const want = `draw.panels${tail}`;
      const batch = await render({
        items: [{ graph: small() }, { graph: withDrawPanels(panels) }],
      });
      const res = batch.structuredContent.results;
      expect(res[0].ok).toBe(true);
      expect(res[1]).toMatchObject({ index: 1, ok: false });
      expect(res[1].error.code).toBe('INVALID_INPUT');
      expect(res[1].error.issues[0].path).toBe(want);
    },
    240_000,
  );

  it('a batch item at index 0 carries index 0 and the unprefixed path', async () => {
    const r = await render({ items: [{ graph: withDrawPanels([flow(1)]) }] });
    const res = r.structuredContent.results;
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ index: 0, ok: false });
    expect(res[0].error.issues[0].path).toBe('draw.panels[0].steps');
  }, 120_000);
});

describe('F5: a cut numbered flow step keeps the author text as its tooltip', () => {
  const W19 = 'W'.repeat(19);
  const long = `${W19} ${W19} ${W19}`;
  const flowWith = (numbered: boolean): any => ({
    kind: 'flow',
    numbered,
    steps: [{ text: 'first' }, { text: 'second' }, { text: long }, { text: 'fourth' }],
  });
  const draw = (numbered: boolean) =>
    drawDiagram('sequence', withPanels(hostOf('sequence'), [flowWith(numbered)]), 'light').svg;

  it('the third step (prefix "3. ") is cut, and its <title> is exactly the cleaned text', () => {
    const box = panelBoxes(draw(true))[0]!;
    const third = stepsOf(box)[2]!;
    expect(textsOf(third.html).join('')).toContain(cp(0x2026));
    expect(titlesOf(third.html)).toEqual([long]);
    for (const t of titlesOf(box.html)) expect(t).not.toMatch(/^\d+\.\s/);
  });

  it('the tooltip is the same with and without numbering', () => {
    const a = titlesOf(panelBoxes(draw(true))[0]!.html);
    const b = titlesOf(panelBoxes(draw(false))[0]!.html);
    expect(a).toEqual([long]);
    expect(b).toEqual([long]);
  });

  it('whichever step is cut (index 0 to 7, prefixes "1. " to "8. "), the tooltip is the author text', () => {
    for (let i = 0; i < 8; i++) {
      const steps = Array.from({ length: 8 }, (_, k) => ({ text: k === i ? long : `step ${k}` }));
      const spec = withPanels(hostOf('sequence'), [{ kind: 'flow', numbered: true, steps }]);
      const box = panelBoxes(drawDiagram('sequence', spec, 'light').svg)[0]!;
      expect(titlesOf(box.html), `step index ${i}`).toEqual([long]);
      expect(titlesOf(stepsOf(box)[i]!.html), `step index ${i}`).toEqual([long]);
    }
  });

  it('a cut note on a numbered step has its own exact tooltip', () => {
    const note = `${'W'.repeat(29)} ${'W'.repeat(29)} ${'W'.repeat(29)}`;
    const spec = withPanels(hostOf('sequence'), [
      { kind: 'flow', numbered: true, steps: [{ text: 'a' }, { text: 'b' }, { text: 'c', note }] },
    ]);
    const box = panelBoxes(drawDiagram('sequence', spec, 'light').svg)[0]!;
    expect(titlesOf(stepsOf(box)[2]!.html)).toEqual([note]);
  });
});
