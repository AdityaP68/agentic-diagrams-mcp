/* eslint-disable @typescript-eslint/no-explicit-any */
// Lifecycle lowering of the new fields (spec section 4, rules A5-A9), the TRANSFER fixture, the density hint (A7),
// the canary words, hostile text, bounds and determinism. Results are read back from the saved IR and SVG.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DENSITY_HINT,
  HAPPY,
  OF_KEY,
  RAW_AMP,
  goldenText,
  pathsWithStroke,
  transfer,
} from '../helpers/authored-kind-fixes.ts';
import {
  callTool,
  edgesWithToken,
  frameGroup,
  groupsWith,
  hostileCodePoints,
  legendEntryText,
  legendKeys,
  strokeOf,
  textOf,
} from '../helpers/draw.ts';
import { expectGolden } from '../helpers/golden.ts';
import {
  AUDIENCES,
  allStrings,
  base,
  canary,
  chain,
  clone,
  itemsOf,
  noBy,
  openLifecycle,
  orderSpec,
  readRendered,
  reordered,
  withAudience,
  type Lifecycle,
} from '../helpers/lifecycle.ts';
import { renderPng } from '../helpers/m6.ts';

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

const startEdge = (ir: any): any => ir.edges.find((e: any) => e.source === '@start');
const transitionEdges = (ir: any): any[] => ir.edges.filter((e: any) => e.source !== '@start');
const stateNode = (ir: any, id: string): any => ir.nodes.find((n: any) => n.id === id);
const noEmphasis = (ir: any): string[] =>
  [...ir.nodes, ...ir.edges]
    .filter((x: any) => x.draw && 'emphasis' in x.draw)
    .map((x: any) => x.id ?? `${x.source}->${x.target}`);
const legendText = (svg: string): string =>
  legendKeys(svg)
    .map((k) => legendEntryText(svg, k))
    .join(' | ');

/** The stroke colour of a highlighted edge in the same server, theme and style (the alert colour). */
async function highlightColour(theme = 'light'): Promise<string> {
  const g = readRendered(
    await callTool(lc.server, 'render_graph', {
      graph: {
        version: 1,
        directed: true,
        nodes: [
          { id: 'a', label: 'A', kind: 'state' },
          { id: 'b', label: 'B', kind: 'state' },
        ],
        edges: [{ source: 'a', target: 'b', draw: { emphasis: 'highlight' } }],
      },
      engine: 'elk',
      rankdir: 'TB',
      theme,
      format: 'svg',
      preview: false,
    }),
  );
  const c = strokeOf(edgesWithToken(g.svg, 'draw_emph_highlight')[0]!.html);
  expect(c, 'no highlighted edge stroke found').toMatch(/^#[0-9a-fA-F]{6}$/);
  return c!;
}

describe('A5: tone, notes and happy in the lowered IR', () => {
  it('tone gives node draw.tone; untoned states have none; finals keep shape and badge', async () => {
    const s = base();
    s.states[0].tone = 'level-0';
    s.states[3].tone = 'good';
    const { ir, svg } = await lc.drawn(s);
    expect(stateNode(ir, 'pending').draw).toEqual({ shape: 'rounded', tone: 'level-0' });
    expect(stateNode(ir, 'delivered').draw).toEqual({
      shape: 'bullseye',
      badge: 'final',
      tone: 'good',
    });
    expect('tone' in stateNode(ir, 'paid').draw).toBe(false);
    expect(stateNode(ir, '@start').draw).toEqual({ shape: 'circle' });
    const marks = groupsWith(svg, 'draw_tone').map((g) => /data-tone="([^"]*)"/.exec(g.attrs)?.[1]);
    // node marks (legend samples may carry marks of the same tones)
    expect([...new Set(marks)].sort()).toEqual(['good', 'level-0']);
  });

  it('notes give graph draw.notes in spec order, with on when given', async () => {
    const s = base();
    s.notes = [
      { text: 'Second thoughts are fine', on: 'failed' },
      { text: 'Whole picture note' },
      { on: 'delivered', text: 'Driver photo kept' },
    ];
    const { ir, svg } = await lc.drawn(s);
    expect(ir.draw.notes).toEqual([
      { text: 'Second thoughts are fine', on: 'failed' },
      { text: 'Whole picture note' },
      { text: 'Driver photo kept', on: 'delivered' },
    ]);
    const notes = textOf(frameGroup(svg, 'frame-notes') ?? '');
    expect(notes).toContain('Whole picture note');
    expect(notes.indexOf('Second thoughts')).toBeLessThan(notes.indexOf('Whole picture'));
  });

  it('happy: kind "happy path", style thick; the start edge too; no emphasis anywhere', async () => {
    const s = base();
    s.transitions[0].happy = true;
    s.transitions[4].happy = true;
    const { ir } = await lc.drawn(s);
    const edges = transitionEdges(ir);
    for (const j of [0, 4]) {
      expect(edges[j].kind, `transition ${j}`).toBe('happy path');
      expect(edges[j].draw, `transition ${j}`).toEqual({ style: 'thick' });
    }
    expect(edges[1].kind).toBe('transition');
    expect(edges[1].draw).toBeUndefined();
    expect(edges[3].kind).toBe('timeout');
    expect(edges[3].draw).toEqual({ style: 'dashed' });
    expect(startEdge(ir).kind).toBe('happy path');
    expect(startEdge(ir).draw).toEqual({ style: 'thick' });
    expect(noEmphasis(ir)).toEqual([]);
  });

  it('happy with after: kind stays "happy path", style thick, the label keeps its after group', async () => {
    for (const audience of AUDIENCES) {
      const s = withAudience(base(), audience);
      s.transitions[3].happy = true;
      const { ir } = await lc.drawn(s);
      const e = transitionEdges(ir)[3];
      expect(e.kind, audience).toBe('happy path');
      expect(e.draw, audience).toEqual({ style: 'thick' });
      expect(e.label, audience).toBe(
        audience === 'engineer' ? 'no retry (after 30 min)' : 'no retry (system, after 30 min)',
      );
    }
  });

  it('without happy transitions the start edge stays a plain transition', async () => {
    const s = base();
    s.states[0].tone = 'good';
    s.notes = [{ text: 'n' }];
    const { ir } = await lc.drawn(s);
    expect(startEdge(ir).kind).toBe('transition');
    expect(startEdge(ir).draw).toBeUndefined();
  });

  it('the legend reads "happy path" from the kind without a legend field (K4)', async () => {
    const s = base();
    s.transitions[0].happy = true;
    s.transitions[4].happy = true;
    const { svg } = await lc.drawn(s);
    expect(legendKeys(svg)).toContain('style:thick');
    expect(legendEntryText(svg, 'style:thick')).toContain('happy path');
    expect(edgesWithToken(svg, 'draw_emph_highlight')).toEqual([]);
  });
});

describe('A6: legend gives graph draw.legendLabels', () => {
  it('in spec order, with the key mapping of the spec', async () => {
    const s = base();
    s.states[0].tone = 'level-0';
    s.transitions[0].happy = true;
    s.legend = [
      { of: 'transition', label: 'a step' },
      { of: 'level-0', label: 'no money held' },
      { of: 'happy', label: 'the usual way' },
      { of: 'timeout', label: 'after a wait' },
      { of: 'bad', label: 'needs people' },
    ];
    const { ir, svg } = await lc.drawn(s);
    expect(ir.draw.legendLabels).toEqual(
      s.legend.map((l: any) => ({ key: OF_KEY(l.of), label: l.label })),
    );
    expect(OF_KEY('happy')).toBe('style:thick');
    expect(legendEntryText(svg, 'style:thick')).toContain('the usual way');
    expect(legendEntryText(svg, 'style:dashed')).toContain('after a wait');
    expect(legendEntryText(svg, 'style:solid')).toContain('a step');
    expect(legendEntryText(svg, 'tone:level-0')).toContain('no money held');
    expect(legendText(svg)).not.toContain('level 0');
    // no bad state: its label has no entry and is not drawn
    expect(svg).not.toContain('needs people');
  });
});

describe('A7: the density hint', () => {
  const cases: [string, any][] = [
    ['engineer, 21 states', chain(21, 'engineer')],
    ['business, 13 states', noBy(chain(13, 'business'))],
    ['external, 11 states', noBy(chain(11, 'external'))],
  ];
  for (const [what, spec] of cases)
    it(`${what}: the new fixed text, code, severity and path unchanged`, async () => {
      const v = await lc.validate(spec);
      const items = itemsOf(v.structuredContent.checks, 'lifecycle-density');
      expect(items.map((i: any) => i.path)).toEqual(['states']);
      for (const i of items) {
        expect(i.hint).toBe(DENSITY_HINT);
        expect(i.severity).toBe('warn');
      }
    });
});

describe('A8 and A9: the saved IR and the unchanged pictures', () => {
  it('the saved IR with every new field passes validate_diagram graph; render_graph gives the same SVG bytes', async () => {
    const s = transfer();
    const d = await lc.drawn(s);
    const v = await callTool(lc.server, 'validate_diagram', { kind: 'graph', source: d.ir });
    expect(v.isError, JSON.stringify(v.structuredContent).slice(0, 300)).toBeFalsy();
    expect(v.structuredContent.valid).toBe(true);
    const g = readRendered(
      await callTool(lc.server, 'render_graph', {
        graph: d.ir,
        engine: 'elk',
        rankdir: 'TB',
        theme: 'light',
        format: 'both',
        preview: false,
      }),
    );
    expect(g.svg).toBe(d.svg);
  }, 240_000);

  it('without the new fields the order goldens and the order IR are byte-identical', async () => {
    const ext = await lc.drawn(orderSpec('external'), { theme: 'light' });
    expect(ext.svg).toBe(goldenText('lifecycle.order.light.svg'));
    expect(ext.irText).toBe(goldenText('lifecycle.order.ir.json'));
    const dark = await lc.drawn(orderSpec('external'), { theme: 'dark' });
    expect(dark.svg).toBe(goldenText('lifecycle.order.dark.svg'));
    const eng = await lc.drawn(orderSpec('engineer'), { theme: 'light' });
    expect(eng.svg).toBe(goldenText('lifecycle.order.engineer.light.svg'));
  }, 120_000);

  it('the new fields add no check codes', async () => {
    const s = orderSpec('external');
    s.states[0].tone = 'warn';
    s.transitions[0].happy = true;
    s.notes = [{ text: 'n', on: 'paid' }];
    s.legend = [{ of: 'warn', label: 'w' }];
    const a = (await lc.validate(orderSpec('external'))).structuredContent.checks;
    const b = (await lc.validate(s)).structuredContent.checks;
    expect(b).toEqual(a);
  });
});

describe('TRANSFER', () => {
  it('is valid: 22 states, 52 transitions, engineer', async () => {
    const s = transfer();
    expect(s.states).toHaveLength(22);
    expect(s.transitions).toHaveLength(52);
    expect(s.audience).toBe('engineer');
    const v = await lc.validate(s);
    expect(v.isError, JSON.stringify(v.structuredContent).slice(0, 400)).toBeFalsy();
    expect(v.structuredContent.valid).toBe(true);
    const density = itemsOf(v.structuredContent.checks, 'lifecycle-density');
    expect(density.map((i: any) => i.path)).toEqual(['states', 'transitions']);
    for (const i of density) expect(i.hint).toBe(DENSITY_HINT);
  });

  it('one render_diagram call: happy edges thick ink, no emphasis, tones, notes, legend words', async () => {
    const s = transfer();
    const d = await lc.drawn(s, { preview: true });
    expect(d.sc.checks.counts.error).toBe(0);
    expect(d.png!.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    const edges = transitionEdges(d.ir);
    edges.forEach((e: any, j: number) => {
      if (HAPPY.includes(j)) {
        expect(e.kind, `transition ${j}`).toBe('happy path');
        expect(e.draw, `transition ${j}`).toEqual({ style: 'thick' });
      } else expect(['transition', 'timeout'], `transition ${j}`).toContain(e.kind);
    });
    expect(edges[39].label).toContain('(after 10 business days)');
    expect(startEdge(d.ir).kind).toBe('happy path');
    expect(noEmphasis(d.ir)).toEqual([]);
    for (const st of s.states)
      if (st.tone) expect(stateNode(d.ir, st.id).draw.tone, st.id).toBe(st.tone);
    expect(d.ir.draw.notes).toHaveLength(7);
    expect(d.ir.draw.legendLabels).toEqual(
      s.legend.map((l: any) => ({ key: OF_KEY(l.of), label: l.label })),
    );
    const words = legendText(d.svg);
    for (const l of s.legend) expect(words).toContain(l.label);
    for (const bad of ['level 0', 'level 1', 'level 2', 'warning', 'highlighted'])
      expect(words, bad).not.toContain(bad);
    expect(legendEntryText(d.svg, 'style:thick')).toContain('happy path');
  }, 240_000);

  it('no path in the SVG uses the theme highlight colour', async () => {
    const hl = await highlightColour('light');
    const d = await lc.drawn(transfer(), { theme: 'light' });
    expect(pathsWithStroke(d.svg, hl)).toEqual([]);
    expect(edgesWithToken(d.svg, 'draw_emph_highlight')).toEqual([]);
    expect(edgesWithToken(d.svg, 'draw_style_thick').length).toBeGreaterThanOrEqual(HAPPY.length);
  }, 240_000);

  it('same bytes twice, and with every object key order reversed', async () => {
    const a = await lc.drawn(transfer());
    const b = await lc.drawn(transfer());
    const c = await lc.drawn(reordered(transfer()));
    expect(b.svg).toBe(a.svg);
    expect(b.irText).toBe(a.irText);
    expect(c.svg).toBe(a.svg);
    expect(c.names).toEqual(a.names);
  }, 240_000);

  it('[golden pending snapshots:update] lifecycle.transfer.light.svg', async () => {
    const d = await lc.drawn(transfer(), { theme: 'light' });
    await renderPng(d.svg);
    expectGolden('lifecycle.transfer.light.svg', d.svg);
  }, 240_000);

  it('[golden pending snapshots:update] lifecycle.transfer.ir.json', async () => {
    const d = await lc.drawn(transfer(), { theme: 'light' });
    expectGolden('lifecycle.transfer.ir.json', d.irText);
  }, 240_000);
});

describe('canary words and hostile text', () => {
  for (const audience of AUDIENCES)
    it(`${audience}: zqxnote and zqxlegend reach only the SVG text and the saved IR draw text`, async () => {
      const s = canary(audience);
      s.notes = [{ text: 'zqxnote' }];
      s.legend = [{ of: 'transition', label: 'zqxlegend' }];
      const v = await lc.validate(s);
      expect(v.isError, JSON.stringify(v.structuredContent).slice(0, 300)).toBeFalsy();
      for (const word of ['zqxnote', 'zqxlegend'])
        expect(JSON.stringify(v.structuredContent), word).not.toContain(word);
      const d = await lc.drawn(s);
      for (const word of ['zqxnote', 'zqxlegend']) {
        expect(JSON.stringify(d.sc), word).not.toContain(word);
        for (const item of d.sc.checks.items)
          for (const x of allStrings(item)) expect(x, word).not.toContain(word);
        expect(d.svg, word).toContain(word);
        const { draw, ...rest } = d.ir;
        expect(JSON.stringify(rest), word).not.toContain(word);
        expect(JSON.stringify(draw), word).toContain(word);
        for (const n of d.ir.nodes) expect(n.id).not.toContain(word);
      }
    }, 120_000);

  it('markup in a note and a legend label is drawn escaped; the SVG renders a PNG', async () => {
    const s = base();
    s.transitions[0].happy = true;
    s.notes = [{ text: '<script>alert(1)</script> ]]> salt & pepper', on: 'paid' }];
    s.legend = [{ of: 'happy', label: '<b>main</b> & ]]>' }];
    const plain = await lc.drawn(base());
    const d = await lc.drawn(s);
    expect(d.svg).not.toContain('<script');
    expect(d.svg).not.toContain('<b>');
    expect(d.svg).not.toMatch(RAW_AMP);
    expect(d.svg.split(']]>').length).toBe(plain.svg.split(']]>').length);
    expect(hostileCodePoints(d.svg)).toEqual([]);
    expect(textOf(frameGroup(d.svg, 'frame-notes') ?? '')).toContain('salt & pepper');
    expect(legendEntryText(d.svg, 'style:thick')).toContain('<b>main</b>');
    await renderPng(d.svg);
  });
});

describe('bounds', () => {
  it('60 states, 240 transitions, 30 notes and 12 legend items render under the render timeout', async () => {
    const s = noBy(chain(60, 'business'));
    for (let k = 0; k < 240 - 59; k++)
      s.transitions.push({ from: 'p1', to: 'p2', event: `alt ${k}` });
    const tones = [
      'good',
      'warn',
      'bad',
      'neutral',
      'level-0',
      'level-1',
      'level-2',
      'level-3',
      'level-4',
    ];
    s.states.forEach((st: any, i: number) => (st.tone = tones[i % tones.length]));
    for (let j = 0; j < 59; j++) s.transitions[j].happy = true;
    s.notes = Array.from({ length: 30 }, (_, i) => ({
      text: `Note ${i} `.padEnd(200, 'w'),
      ...(i % 2 ? { on: `p${i + 1}` } : {}),
    }));
    s.legend = [...tones, 'happy', 'timeout', 'transition'].map((of) => ({
      of,
      label: `meaning of ${of}`.padEnd(60, '.'),
    }));
    const d = await lc.drawn(clone(s));
    expect(d.sc.stats).toMatchObject({ states: 60, transitions: 240 });
    expect(d.ir.draw.notes).toHaveLength(30);
    expect(d.ir.draw.legendLabels).toHaveLength(12);
    expect(d.svg.startsWith('<svg')).toBe(true);
  }, 240_000);
});
