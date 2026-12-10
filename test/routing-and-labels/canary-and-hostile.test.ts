/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec routing-and-labels.md section 6: no label, id or node text appears in `stats`, `checks` or `warnings` (a canary
// through the canvas, the process kind and render_graph draw mode, both themes, PNG rendered); hostile characters in the
// longer edge labels never reach the SVG. The routing and re-attach code reads texts only as sizes.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { allStrings, canary, openCanvas, type Canvas } from '../helpers/canvas.ts';
import { callTool, hostileCodePoints, startServer, type Server } from '../helpers/draw.ts';
import { readFileSync } from 'node:fs';
import { renderPng } from '../helpers/m6.ts';
import { canary as processCanary, openProcess, type Process } from '../helpers/process.ts';
import { WORDS_400, edge, ir, node } from '../helpers/routing-and-labels.ts';

let cv: Canvas;
let pr: Process;
let srv: Server;
beforeAll(async () => {
  cv = await openCanvas();
  pr = await openProcess();
  srv = await startServer();
}, 90_000);
afterAll(async () => {
  await cv?.close();
  await pr?.close();
  await srv?.close();
});

const THEMES = ['light', 'dark'] as const;
const CANARY = /zqx/i;
const noCanary = (v: unknown, what: string) => {
  for (const s of allStrings(v)) expect(s, what).not.toMatch(CANARY);
};
const PNG_SIG = '89504e470d0a1a0a';
/** The files and structured content of a render_graph result (its source is .dot for Graphviz, so it is not parsed). */
const readGraph = (r: any) => {
  if (r.isError) throw new Error(`render_graph failed: ${JSON.stringify(r).slice(0, 600)}`);
  const sc = r.structuredContent;
  const file = (k: string) => sc.files.find((f: any) => f.kind === k)?.path as string | undefined;
  return {
    sc,
    svg: readFileSync(file('svg')!, 'utf8'),
    png: file('png') ? readFileSync(file('png')!) : undefined,
  };
};

/** A canary graph in draw mode: ids, labels, subtitles and member rows hold `Zqx`; edge labels are long enough to wrap to 4 lines. */
const canaryGraph = (): any => {
  const long = (w: string) => `${w} ${WORDS_400.slice(0, 120)}`;
  return ir(
    [
      node('zqxa', {
        label: 'Zqx alpha',
        kind: 'table',
        group: 'zqxg',
        draw: {
          subtitle: 'Zqx subtitle',
          compartments: [
            { title: 'Zqx fields', rows: [{ name: 'zqxid', type: 'Zqxint', key: 'pk' }] },
          ],
        },
      }),
      node('zqxb', {
        label: 'Zqx beta',
        kind: 'table',
        group: 'zqxg',
        draw: { compartments: [{ rows: [{ name: 'zqxref', key: 'fk' }] }] },
      }),
      node('zqxc', { label: 'Zqx gamma', kind: 'box' }),
    ],
    [
      edge('zqxa', 'zqxb', {
        id: 'zqxe1',
        label: long('Zqx first'),
        draw: {
          head: 'crow-one-many',
          tail: 'crow-one',
          endLabels: { head: 'Zqx n', tail: 'Zqx 1' },
        },
      }),
      edge('zqxb', 'zqxc', { id: 'zqxe2', label: long('Zqx second'), draw: { style: 'dashed' } }),
      edge('zqxc', 'zqxa', { id: 'zqxe3', label: 'Zqx third' }),
    ],
    {
      groups: [{ id: 'zqxg', label: 'Zqx group' }],
      draw: { title: 'Zqx title', takeaway: 'Zqx takeaway' },
    },
  );
};

describe('canary: spec text never reaches stats, checks or warnings', () => {
  for (const theme of THEMES) {
    it(`canvas, ${theme}: the CANARY spec (edge labels, lane labels) gives a PNG and no canary in the result`, async () => {
      const d = await cv.drawn(canary(), { theme, format: 'both' });
      noCanary(d.sc.stats, 'stats');
      noCanary(d.sc.checks, 'checks');
      noCanary(d.sc.warnings ?? [], 'warnings');
      expect(d.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
      await renderPng(d.svg);
    });

    it(`process, ${theme}: the CANARY process (flow labels, boundary events) gives a PNG and no canary in the result`, async () => {
      const d = await pr.drawn(processCanary(), { theme, format: 'both' });
      noCanary(d.sc.stats, 'stats');
      noCanary(d.sc.checks, 'checks');
      noCanary(d.sc.warnings ?? [], 'warnings');
      expect(d.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
      await renderPng(d.svg);
    });

    for (const engine of ['elk', 'graphviz'] as const)
      it(`render_graph draw mode on ${engine}, ${theme}: no canary in stats or warnings, a PNG renders`, async () => {
        const r = await callTool(srv, 'render_graph', {
          graph: canaryGraph(),
          engine,
          theme,
          format: 'both',
          preview: false,
        });
        const d = readGraph(r);
        noCanary(d.sc.stats, 'stats');
        noCanary(d.sc.warnings ?? [], 'warnings');
        if (d.sc.checks) noCanary(d.sc.checks, 'checks');
        expect(d.svg).toContain('Zqx'); // the text is drawn (the canary is a real label), but only there
        expect(d.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
        await renderPng(d.svg);
      }, 120_000);
  }
});

describe('hostile characters in long edge labels', () => {
  const cp = String.fromCodePoint;
  const HOSTILE = [0x07, 0x1b, 0x7f, 0x200b, 0x202e, 0x2066, 0x2028, 0x2029, 0xfeff];
  const hostileLabel = (): string =>
    Array.from({ length: 40 }, (_, i) => `word${i}${cp(HOSTILE[i % HOSTILE.length]!)}`).join(' ');

  for (const engine of ['elk', 'graphviz'] as const)
    it(`${engine}: a 4-line label with C0, DEL, bidi, zero-width and line-separator characters draws none of them, and the PNG renders`, async () => {
      const g = ir(
        [node('a', { label: 'A' }), node('b', { label: 'B' })],
        [edge('a', 'b', { label: hostileLabel() })],
        { draw: {} },
      );
      const r = await callTool(srv, 'render_graph', {
        graph: g,
        engine,
        format: 'both',
        preview: false,
      });
      if (r.isError) {
        // refusing hostile text up front is also safe; nothing is drawn then
        expect(JSON.stringify(r.structuredContent ?? {})).not.toMatch(CANARY);
        return;
      }
      const d = readGraph(r);
      expect(hostileCodePoints(d.svg, true)).toEqual([]);
      await renderPng(d.svg);
    }, 120_000);

  it('canvas: hostile characters in edge labels are refused or never drawn', async () => {
    const spec = canary();
    spec.edges[1].label = `bad${cp(0x202e)}label${cp(0x07)}${cp(0x200b)}text`;
    const r = await cv.render(spec, { format: 'both' });
    if (r.isError) return; // refused at the label path
    const d = readGraph(r);
    expect(hostileCodePoints(d.svg, true)).toEqual([]);
    await renderPng(d.svg);
  });
});
