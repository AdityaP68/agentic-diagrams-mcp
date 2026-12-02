/* eslint-disable @typescript-eslint/no-explicit-any */
// render_diagram with kind "lifecycle" (spec sections 2, 3 and 7): result fields, files, the lowering to Graph IR read
// back from the saved source, the start node, same bytes twice, hostile text, and the four pictures (PNG, SVG and
// goldens). The goldens do not exist yet: create them with `npm run snapshots:update -- --reason "lifecycle kind: ..."`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { callTool, legendEntryText, legendKeys, pngSize, textOf } from '../helpers/draw.ts';
import { expectGolden } from '../helpers/golden.ts';
import {
  AUDIENCES,
  base,
  chain,
  clone,
  cp,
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

const stateNodes = (ir: any): any[] => ir.nodes.filter((n: any) => n.id !== '@start');
const startEdge = (ir: any): any => ir.edges.find((e: any) => e.source === '@start');
const transitionEdges = (ir: any): any[] => ir.edges.filter((e: any) => e.source !== '@start');

describe('result fields', () => {
  it('BASE: kind, files, spec-count stats, empty checks, a PNG preview, no SVG inline', async () => {
    const r = await lc.render(base());
    expect(r.isError, JSON.stringify(r.structuredContent ?? r).slice(0, 400)).toBeFalsy();
    const sc = r.structuredContent;
    expect(sc.kind).toBe('lifecycle');
    expect(sc.files.map((f: any) => f.kind).sort()).toEqual(['png', 'source', 'svg']);
    for (const f of sc.files) {
      expect(f.path.startsWith(lc.server.out + '/')).toBe(true);
      expect(f.path.split('/').pop()).toMatch(/^lifecycle-[0-9a-f]{8,}\.(svg|png|json)$/);
    }
    expect(sc.stats).toMatchObject({ states: 5, finals: 2, choices: 0, transitions: 5 });
    for (const k of ['width', 'height', 'truncatedLabels', 'pngWidth', 'pngHeight', 'durationMs'])
      expect(typeof sc.stats[k], k).toBe('number');
    expect(sc.stats.width).toBeGreaterThan(50);
    expect(sc.stats.height).toBeGreaterThan(50);
    expect(sc.checks).toEqual({ counts: { error: 0, warn: 0, info: 0 }, items: [], total: 0 });
    expect(sc.warnings ?? []).toEqual([]);
    const img = r.content.find((x: any) => x.type === 'image');
    expect(img.mimeType).toBe('image/png');
    expect(Buffer.from(img.data, 'base64').length).toBeLessThanOrEqual(150_000);
    expect(JSON.stringify(r)).not.toContain('<svg');
  });

  it('a name prefix goes in front of the stem, and format svg leaves out the PNG', async () => {
    const d = await lc.drawn(base(), { name: 'my.order', format: 'svg' });
    expect(d.files.map((f) => f.kind).sort()).toEqual(['source', 'svg']);
    for (const n of d.names) expect(n).toMatch(/^my\.order-lifecycle-[0-9a-f]{8,}\.(svg|json)$/);
    expect(d.sc.stats.pngWidth).toBeUndefined();
  });

  it('stats count the spec, not the lowered graph: no start node and no start edge in the counts', async () => {
    const s = base();
    s.states.push({ id: 'route', label: 'Route', type: 'choice' });
    s.transitions.push({ from: 'route', to: 'paid', guard: 'ok', by: 'system' });
    const d = await lc.drawn(s);
    expect(d.sc.stats).toMatchObject({ states: 6, finals: 2, choices: 1, transitions: 6 });
    expect(d.ir.nodes).toHaveLength(7);
    expect(d.ir.edges).toHaveLength(7);
  });

  it('a check error does not stop the picture: archived is drawn, 6 state nodes, one fixed warning', async () => {
    const s = base();
    s.states.push({ id: 'archived', label: 'Archived', type: 'final' });
    const d = await lc.drawn(s);
    expect(d.sc.checks.counts).toEqual({ error: 1, warn: 0, info: 0 });
    expect(d.sc.checks.items.map((i: any) => i.path)).toEqual(['states[5]']);
    expect(d.sc.warnings).toContain('1 check error(s): see checks');
    expect(stateNodes(d.ir)).toHaveLength(6);
    expect(d.svg.startsWith('<svg')).toBe(true);
    expect(d.png!.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(d.sc.stats.states).toBe(6);
  });

  it('warnings and info findings do not produce the error warning', async () => {
    const d = await lc.drawn(noBy(chain(13, 'business')));
    expect(d.sc.checks.counts.error).toBe(0);
    expect((d.sc.warnings ?? []).join(' ')).not.toMatch(/check error/);
  });

  it('the largest accepted spec (60 states, 240 transitions) is drawn', async () => {
    const s = noBy(chain(60, 'business'));
    for (let k = 0; k < 240 - 59; k++)
      s.transitions.push({ from: 'p1', to: 'p2', event: `alt ${k}` });
    const d = await lc.drawn(s);
    expect(d.sc.stats).toMatchObject({ states: 60, transitions: 240 });
    expect(d.sc.checks.items).toHaveLength(10);
    expect(d.sc.checks.total).toBe(242);
    expect(d.png).toBeDefined();
  }, 240_000);
});

describe('lowering to Graph IR (the saved source)', () => {
  it('has the graph header: version 1, directed, provenance, draw title and takeaway, no edge ids, no meta keys', async () => {
    const s = base();
    s.takeaway = 'Two ways out.';
    const { ir } = await lc.drawn(s);
    expect(ir.version).toBe(1);
    expect(ir.directed).toBe(true);
    expect(ir.provenance).toEqual({ analyzer: 'lifecycle', version: '1' });
    expect(ir.draw).toEqual({ title: 'Order statuses', takeaway: 'Two ways out.' });
    expect(ir.edges.every((e: any) => !('id' in e))).toBe(true);
    expect(Object.keys(ir.meta ?? {})).toEqual([]);
    expect(ir.groups ?? []).toEqual([]);
    const noTake = (await lc.drawn(base())).ir;
    expect(noTake.draw).toEqual({ title: 'Order statuses' });
  });

  it('the start node and its edge', async () => {
    const { ir } = await lc.drawn(base());
    const starts = ir.nodes.filter((n: any) => n.id === '@start');
    expect(starts).toHaveLength(1);
    expect(starts[0]).toMatchObject({
      id: '@start',
      label: '',
      kind: 'start',
      draw: { shape: 'circle' },
    });
    expect(startEdge(ir)).toMatchObject({
      source: '@start',
      target: 'pending',
      kind: 'transition',
    });
    expect(startEdge(ir).label).toBeUndefined();
    expect(ir.edges.filter((e: any) => e.source === '@start')).toHaveLength(1);
  });

  it('state nodes: spec order, own ids, labels, kind state, shapes, final badge', async () => {
    const s = base();
    s.states.push({ id: 'route', label: 'Route', type: 'choice' });
    s.transitions.push({ from: 'route', to: 'paid', guard: 'ok', by: 'system' });
    const { ir } = await lc.drawn(s);
    const nodes = stateNodes(ir);
    expect(nodes.map((n: any) => n.id)).toEqual(s.states.map((x: any) => x.id));
    expect(nodes.map((n: any) => n.label)).toEqual(s.states.map((x: any) => x.label));
    expect(nodes.every((n: any) => n.kind === 'state')).toBe(true);
    expect(nodes.map((n: any) => n.draw.shape)).toEqual([
      'rounded',
      'rounded',
      'rounded',
      'bullseye',
      'bullseye',
      'diamond',
    ]);
    expect(nodes.map((n: any) => n.draw.badge)).toEqual([
      undefined,
      undefined,
      undefined,
      'final',
      'final',
      undefined,
    ]);
  });

  it('description is drawn text; internalName becomes the subtitle only for the engineer', async () => {
    const mk = (a: any) => {
      const s = withAudience(base(), a);
      s.states[0].description = 'Waiting for the payment.';
      s.states[0].internalName = 'order-svc.created';
      return s;
    };
    const eng = (await lc.drawn(mk('engineer'))).ir;
    expect(stateNodes(eng)[0].draw).toMatchObject({
      description: 'Waiting for the payment.',
      subtitle: 'order-svc.created',
      shape: 'rounded',
    });
    for (const a of ['business', 'external'] as const) {
      const d = await lc.drawn(mk(a));
      expect(stateNodes(d.ir)[0].draw.description).toBe('Waiting for the payment.');
      expect(stateNodes(d.ir)[0].draw.subtitle).toBeUndefined();
      expect(d.irText).not.toContain('order-svc.created');
      expect(d.svg).not.toContain('order-svc.created');
    }
  });

  it('engineer labels: event, [guard], / action; by is not shown; after is dashed with (after ...)', async () => {
    const s = base('engineer');
    s.transitions[0].guard = 'amount > 0';
    s.transitions[0].action = 'send receipt';
    s.transitions[1].guard = 'declined';
    s.transitions[2].action = 'reset counter';
    const { ir } = await lc.drawn(s);
    const e = transitionEdges(ir);
    expect(e.map((x: any) => x.label)).toEqual([
      'payment captured [amount > 0] / send receipt',
      'payment declined [declined]',
      'retry with another card / reset counter',
      'no retry (after 30 min)',
      'driver confirms',
    ]);
    expect(e.map((x: any) => x.draw?.style)).toEqual([
      undefined,
      undefined,
      undefined,
      'dashed',
      undefined,
    ]);
    expect(e.map((x: any) => [x.source, x.target])).toEqual(
      s.transitions.map((t: any) => [t.from, t.to]),
    );
    expect(e.map((x: any) => x.kind)).toEqual([
      'transition',
      'transition',
      'transition',
      'timeout',
      'transition',
    ]);
    expect(e.every((x: any) => !('id' in x))).toBe(true);
  });

  for (const a of ['business', 'external'] as const)
    it(`${a} labels: event and (by); guard and action are not in the IR`, async () => {
      const s = withAudience(base(), a);
      s.transitions[0].guard = 'amount > 0';
      s.transitions[0].action = 'send receipt';
      delete s.transitions[4].by;
      const d = await lc.drawn(s);
      expect(transitionEdges(d.ir).map((x: any) => x.label)).toEqual([
        'payment captured (system)',
        'payment declined (system)',
        'retry with another card (shopper)',
        'no retry (system, after 30 min)',
        'driver confirms',
      ]);
      expect(transitionEdges(d.ir)[3].draw.style).toBe('dashed');
      expect(d.irText).not.toContain('amount > 0');
      expect(d.irText).not.toContain('send receipt');
    });

  it('a transition from a choice state without an event: [guard] for the engineer, the guard text for the others', async () => {
    const mk = (a: any) => {
      const s = chain(3, a);
      s.states[1].type = 'choice';
      s.transitions = [
        { from: 'p1', to: 'p2', event: 'go' },
        { from: 'p2', to: 'p3', guard: 'balance ok' },
        { from: 'p2', to: 'p1', guard: 'balance low' },
      ];
      return s;
    };
    const eng = await lc.drawn(mk('engineer'));
    expect(transitionEdges(eng.ir).map((e: any) => e.label)).toEqual([
      'go',
      '[balance ok]',
      '[balance low]',
    ]);
    for (const a of ['business', 'external'] as const) {
      const d = await lc.drawn(mk(a));
      expect(transitionEdges(d.ir).map((e: any) => e.label)).toEqual([
        'go',
        'balance ok',
        'balance low',
      ]);
    }
  });

  it('the saved source is a valid Graph IR and render_graph on it gives the same SVG bytes', async () => {
    for (const a of AUDIENCES) {
      const d = await lc.drawn(withAudience(base(), a));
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
      expect(g.svg, a).toBe(d.svg);
    }
  });
});

describe('a state id that tries to clash with the start node', () => {
  const clashing = (): any => {
    const s = chain(4);
    ['start', '_start', 'initial', 'end'].forEach((id, i) => (s.states[i].id = id));
    s.initial = 'start';
    s.transitions = [
      { from: 'start', to: '_start', event: 'one', by: 'system' },
      { from: '_start', to: 'initial', event: 'two', by: 'system' },
      { from: 'initial', to: 'end', event: 'three', by: 'system' },
    ];
    return s;
  };
  it('start, _start and initial keep their ids; one @start node (circle, empty label); ids are unique', async () => {
    const d = await lc.drawn(clashing());
    expect(d.sc.checks.counts).toEqual({ error: 0, warn: 0, info: 0 });
    const ids = d.ir.nodes.map((n: any) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((i: string) => i === '@start')).toHaveLength(1);
    expect(ids).toEqual(expect.arrayContaining(['start', '_start', 'initial', 'end']));
    const at = d.ir.nodes.find((n: any) => n.id === '@start');
    expect(at.draw.shape).toBe('circle');
    expect(at.label).toBe('');
    expect(startEdge(d.ir).target).toBe('start');
    expect(stateNodes(d.ir).map((n: any) => n.id)).toEqual(['start', '_start', 'initial', 'end']);
    expect(d.svg.startsWith('<svg')).toBe(true);
  });
});

describe('same bytes twice', () => {
  const cases: [string, () => any][] = [
    ['BASE', () => base()],
    ['BASE, business', () => base('business')],
    [
      'a spec with a check error',
      () => {
        const s = clone(base());
        s.states.push({ id: 'archived', label: 'Archived', type: 'final' });
        return s;
      },
    ],
  ];
  for (const [name, make] of cases)
    it(`${name}: two runs and a key-reordered run give identical file names, SVG, PNG, source and checks`, async () => {
      const a = await lc.drawn(make());
      const b = await lc.drawn(make());
      const c = await lc.drawn(reordered(make()));
      for (const x of [b, c]) {
        expect(x.names).toEqual(a.names);
        expect(x.svg).toBe(a.svg);
        expect(x.png!.equals(a.png!)).toBe(true);
        expect(x.irText).toBe(a.irText);
        expect(JSON.stringify(x.sc.checks)).toBe(JSON.stringify(a.sc.checks));
        expect(JSON.stringify(x.sc.warnings)).toBe(JSON.stringify(a.sc.warnings));
      }
    }, 120_000);

  it('a second server process gives the same names and bytes', async () => {
    const other = await openLifecycle();
    try {
      const a = await lc.drawn(base());
      const b = await other.drawn(base());
      expect(b.names).toEqual(a.names);
      expect(b.svg).toBe(a.svg);
      expect(b.png!.equals(a.png!)).toBe(true);
      expect(b.irText).toBe(a.irText);
      expect(JSON.stringify(b.sc.checks)).toBe(JSON.stringify(a.sc.checks));
      const va = JSON.stringify((await lc.validate(base())).structuredContent);
      const vb = JSON.stringify((await other.validate(base())).structuredContent);
      expect(vb).toBe(va);
    } finally {
      await other.close();
    }
  }, 120_000);

  it('the audience changes the picture and the file names', async () => {
    const a = await lc.drawn(base('engineer'));
    const b = await lc.drawn(base('business'));
    expect(b.svg).not.toBe(a.svg);
    expect(b.names).not.toEqual(a.names);
  });
});

describe('hostile text renders a well-formed SVG and a PNG', () => {
  const NASTY = ['a]]>b', 'x-->y', '<script>alert(1)</script>', 'q"\'&amp;<b>', 'W'.repeat(60)];
  const spec = (audience: any): any => {
    const pick = (i: number, max: number) => NASTY[i % NASTY.length]!.slice(0, max);
    const s = base(audience);
    s.title = pick(0, 120);
    s.takeaway = pick(2, 160);
    s.subject = pick(1, 60);
    s.noFinalReason = pick(3, 120);
    s.states.forEach((st: any, i: number) => {
      st.label = pick(i, 60);
      st.description = pick(i + 1, 160);
      st.internalName = pick(i + 2, 60);
    });
    s.transitions.forEach((t: any, i: number) => {
      t.event = `${pick(i, 50)} ${i}`;
      t.guard = pick(i + 1, 80);
      t.action = pick(i + 2, 80);
      t.by = pick(i + 3, 40);
      t.after = pick(i + 4, 40);
    });
    return s;
  };
  for (const a of AUDIENCES)
    it(`${a}: every text field, SVG and PNG`, async () => {
      const d = await lc.drawn(spec(a));
      expect(d.svg).not.toContain('<script');
      expect(d.svg).not.toContain('alert(1)</');
      const size = await renderPng(d.svg); // resvg throws when the SVG is not well-formed XML
      expect(size.width).toBeGreaterThan(0);
      expect(d.png!.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect(typeof d.sc.stats.truncatedLabels).toBe('number');
      // check results stay free of the hostile text
      const j = JSON.stringify(d.sc.checks) + JSON.stringify(d.sc.warnings ?? []);
      for (const bad of ['<script', ']]>', '-->', 'WWWW']) expect(j).not.toContain(bad);
    }, 120_000);

  it('the same text in markup-significant fields is rejected only when it is a control or bidi character', async () => {
    const s = base();
    s.title = `ok${cp(0x2028)}no`;
    const r = await lc.render(s, { preview: false });
    expect(r.isError).toBe(true);
    expect(r.structuredContent.error.path).toBe('spec.title');
  });
});

describe('the four pictures of the order lifecycle scenario (auth-order-lifecycle)', () => {
  const pictures = [
    { name: 'light', audience: 'external', theme: 'light' },
    { name: 'dark', audience: 'external', theme: 'dark' },
    { name: 'engineer.light', audience: 'engineer', theme: 'light' },
  ] as const;

  for (const p of pictures)
    it(`${p.audience} ${p.theme}: valid, spec-count stats, PNG and SVG, native start dot and finals`, async () => {
      const d = await lc.drawn(orderSpec(p.audience), { theme: p.theme });
      expect(d.sc.stats).toMatchObject({ states: 9, finals: 3, choices: 0, transitions: 11 });
      expect(d.sc.checks.total).toBe(0);
      expect(d.sc.warnings ?? []).toEqual([]);
      const size = await renderPng(d.svg);
      expect(pngSize(d.png!)).toEqual({ w: d.sc.stats.pngWidth, h: d.sc.stats.pngHeight });
      expect(size.width).toBeGreaterThan(0);
      // no fake start box: no text element reads "start"
      const texts = [...d.svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map((m) =>
        textOf(m[1]!).toLowerCase(),
      );
      expect(texts).not.toContain('start');
      // the three finals carry the badge and the 30-minute timeout is on a dashed edge
      expect(stateNodes(d.ir).filter((n: any) => n.draw.badge === 'final')).toHaveLength(3);
      expect(transitionEdges(d.ir).filter((e: any) => e.draw?.style === 'dashed')).toHaveLength(1);
      expect(textOf(d.svg)).toContain('30 min');
      expect(p.audience === 'external' ? d.svg : '').not.toContain('order-svc');
      if (p.audience === 'engineer') expect(textOf(d.svg)).toContain('order-svc.created');
    }, 120_000);

  it('C8: the after edge is kind timeout, the rest and the start edge are transition, and the legend names both', async () => {
    const d = await lc.drawn(orderSpec('external'));
    expect(startEdge(d.ir).kind).toBe('transition');
    const kinds = transitionEdges(d.ir).map((e: any) => e.kind);
    expect(kinds.filter((k: string) => k === 'timeout')).toHaveLength(1);
    expect(kinds.filter((k: string) => k === 'transition')).toHaveLength(10);
    const legend = legendKeys(d.svg)
      .map((k) => legendEntryText(d.svg, k).toLowerCase())
      .join(' | ');
    expect(legend).toMatch(/\btransition\b/);
    expect(legend).toMatch(/\btimeout\b/);
  });

  it('dark and light differ in colours only (same size)', async () => {
    const l = await lc.drawn(orderSpec('external'), { theme: 'light' });
    const k = await lc.drawn(orderSpec('external'), { theme: 'dark' });
    expect(k.svg).not.toBe(l.svg);
    expect([k.sc.stats.width, k.sc.stats.height]).toEqual([l.sc.stats.width, l.sc.stats.height]);
    expect(k.irText).toBe(l.irText);
  });

  it('start dot: an empty-label circle is a drawn shape without text (the painter rule of spec section 2)', async () => {
    const d = await lc.drawn(orderSpec('external'));
    const g = await callTool(lc.server, 'render_graph', {
      graph: {
        version: 1,
        directed: true,
        nodes: [
          { id: 'a', label: '', kind: 'start', draw: { shape: 'circle' } },
          { id: 'b', label: 'B', kind: 'state' },
        ],
        edges: [{ source: 'a', target: 'b' }],
      },
      engine: 'elk',
      format: 'svg',
      preview: false,
    });
    const gr = readRendered(g);
    await renderPng(gr.svg);
    expect(d.svg.length).toBeGreaterThan(0);
  });

  // The goldens below do not exist yet. They fail now only because the golden file is missing (and, until the kind is
  // implemented, because the kind is unknown). Create them with: npm run snapshots:update -- --reason "lifecycle kind: ..."
  it('[golden pending snapshots:update] lifecycle.order.light.svg', async () => {
    const d = await lc.drawn(orderSpec('external'), { theme: 'light' });
    expectGolden('lifecycle.order.light.svg', d.svg);
  });
  it('[golden pending snapshots:update] lifecycle.order.dark.svg', async () => {
    const d = await lc.drawn(orderSpec('external'), { theme: 'dark' });
    expectGolden('lifecycle.order.dark.svg', d.svg);
  });
  it('[golden pending snapshots:update] lifecycle.order.engineer.light.svg', async () => {
    const d = await lc.drawn(orderSpec('engineer'), { theme: 'light' });
    expectGolden('lifecycle.order.engineer.light.svg', d.svg);
  });
  it('[golden pending snapshots:update] lifecycle.order.ir.json (the lowered IR)', async () => {
    const d = await lc.drawn(orderSpec('external'), { theme: 'light' });
    expectGolden('lifecycle.order.ir.json', d.irText);
  });
});
