/* eslint-disable @typescript-eslint/no-explicit-any */
// render_diagram with kind "process" (spec sections 3, 5, 7): result fields, files, the saved source, canvas layout
// findings under process paths, same bytes twice, hostile text, and the two PURCHASE goldens. The goldens do not exist
// yet: create them with `npm run snapshots:update -- --reason "process kind: purchase approval"` (never by hand).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { callTool, pngSize, textOf } from '../helpers/draw.ts';
import { expectGolden } from '../helpers/golden.ts';
import { renderPng } from '../helpers/m6.ts';
import {
  AUDIENCES,
  LAYOUT_CODES,
  N,
  THEMES,
  allTypes,
  atCaps,
  cp,
  edit,
  errorOf,
  hostile,
  itemsOf,
  okContent,
  openProcess,
  parsed,
  purchase,
  reordered,
  wellFormedChecks,
  www,
  type Process,
} from '../helpers/process.ts';

let pr: Process;
beforeAll(async () => {
  pr = await openProcess();
}, 60_000);
afterAll(async () => pr?.close());

const PNG_SIG = '89504e470d0a1a0a';
const STATS = [
  'boundaryEvents',
  'columns',
  'crossings',
  'durationMs',
  'flows',
  'height',
  'lanes',
  'nodes',
  'pngHeight',
  'pngWidth',
  'truncatedLabels',
  'width',
];

describe('result fields', () => {
  it('PURCHASE: kind, three files named process-<hash>, stats, empty checks, a small preview, no SVG inline', async () => {
    const r = await pr.render(purchase());
    const sc = okContent(r);
    expect(sc.kind).toBe('process');
    expect(sc.files.map((f: any) => f.kind).sort()).toEqual(['png', 'source', 'svg']);
    for (const f of sc.files) {
      expect(f.path.startsWith(pr.server.out + '/')).toBe(true);
      expect(f.path.split('/').pop()).toMatch(/^process-[0-9a-f]{8,}\.(svg|png|json)$/);
    }
    expect(Object.keys(sc.stats).sort()).toEqual(STATS);
    expect(sc.stats).toMatchObject({
      lanes: 3,
      nodes: 12,
      flows: 11,
      boundaryEvents: 2,
      columns: 7,
      truncatedLabels: 0,
    });
    for (const k of ['width', 'height', 'pngWidth', 'pngHeight'])
      expect(sc.stats[k], k).toBeGreaterThan(0);
    expect(sc.checks).toEqual({ counts: { error: 0, warn: 0, info: 0 }, items: [], total: 0 });
    expect(sc.warnings ?? []).toEqual([]);
    const img = r.content.find((x: any) => x.type === 'image');
    expect(img.mimeType).toBe('image/png');
    expect(Buffer.from(img.data, 'base64').length).toBeLessThanOrEqual(150_000);
    expect(JSON.stringify(r)).not.toContain('<svg');
  });

  for (const theme of THEMES)
    for (const audience of AUDIENCES)
      it(`PURCHASE ${audience} ${theme}: zero findings (no canvas code either) and a PNG`, async () => {
        const d = await pr.drawn({ ...purchase(), audience }, { theme });
        expect(d.sc.checks.items).toEqual([]);
        expect(d.sc.checks.total).toBe(0);
        expect(d.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
        expect(pngSize(d.png!)).toEqual({ w: d.sc.stats.pngWidth, h: d.sc.stats.pngHeight });
        await renderPng(d.svg);
      });

  it('name prefix and format svg', async () => {
    const d = await pr.drawn(purchase(), { name: 'my.flow', format: 'svg' });
    expect(d.files.map((f) => f.kind).sort()).toEqual(['source', 'svg']);
    for (const n of d.names) expect(n).toMatch(/^my\.flow-process-[0-9a-f]{8,}\.(svg|json)$/);
    expect(d.sc.stats.pngWidth).toBeUndefined();
    expect(d.sc.stats.pngHeight).toBeUndefined();
  });

  it('the saved source is { diagram: "process", spec: the parsed spec }', async () => {
    const d = await pr.drawn(purchase());
    expect(Object.keys(d.ir).sort()).toEqual(['diagram', 'spec']);
    expect(d.ir.diagram).toBe('process');
    expect(d.ir.spec).toEqual(await parsed(purchase()));
    const again = await pr.drawn(d.ir.spec);
    expect(again.svg).toBe(d.svg);
    expect(again.names).toEqual(d.names);
  });

  it('a canvas patch with a process source as base is refused at spec.base', async () => {
    const d = await pr.drawn(purchase());
    const source = d.files
      .find((f) => f.kind === 'source')!
      .path.split('/')
      .pop()!;
    const r = await callTool(pr.server, 'render_diagram', {
      kind: 'canvas',
      spec: { base: source, ops: [{ op: 'delete', id: 'f0' }] },
    });
    expect(r.isError).toBe(true);
    expect(errorOf(r).code).toBe('INVALID_INPUT');
    expect(errorOf(r).path).toBe('spec.base');
  });

  it('a process patch form is not accepted', async () => {
    const r = await pr.render({ base: 'x.json', ops: [] });
    expect(r.isError).toBe(true);
    expect(errorOf(r).code).toBe('INVALID_INPUT');
  });

  it('the picture draws title, lane labels, node labels, SLA, question, boundary label and legend words', async () => {
    const d = await pr.drawn({ ...purchase(), takeaway: 'Approve first' });
    const text = textOf(d.svg);
    for (const t of [
      'Purchase approval',
      'Approve first',
      'Requester',
      'Manager',
      'Place order',
      'SLA: 1 day',
      'Approve the purchase?',
      'continues',
      'Supplier refuses',
      'needs changes',
      'Ends in success',
      'Done by a person',
      'Goes back for rework',
      'Exception path (boundary event)',
    ])
      expect(text, t).toContain(t);
    expect(text).not.toContain('Subprocess');
    expect(text).not.toContain('Waits in a queue');
  });

  it('every node type renders', async () => {
    const d = await pr.drawn(allTypes());
    expect(d.sc.stats).toMatchObject({ lanes: 3, nodes: 19, flows: 18, boundaryEvents: 3 });
    expect(wellFormedChecks(d.sc.checks, 10, true)).toEqual([]);
    await renderPng(d.svg);
  });

  it('the largest accepted spec is drawn inside the time limit', async () => {
    const d = await pr.drawn(atCaps(), { format: 'svg' });
    expect(d.sc.stats).toMatchObject({ lanes: 12, nodes: 60, flows: 120 });
    expect(d.svg.startsWith('<svg')).toBe(true);
    expect(d.sc.checks.items.length).toBeLessThanOrEqual(10);
    expect(wellFormedChecks(d.sc.checks, 10, true)).toEqual([]);
  }, 240_000);
});

describe('canvas layout findings carry canvas codes and process paths', () => {
  it('a 59 character label: canvas-text-clipped at nodes[1].label, the shortened warning, none in validate', async () => {
    const s = edit(purchase(), (c) => (c.nodes[N.submit].label = www(12)));
    const d = await pr.drawn(s);
    const clipped = itemsOf(d.sc.checks, 'canvas-text-clipped');
    expect(clipped.map((i) => [i.path, i.severity])).toEqual([['nodes[1].label', 'warn']]);
    expect(d.sc.stats.truncatedLabels).toBe(1);
    expect((d.sc.warnings ?? []).join(' ')).toMatch(/shortened/);
    for (const w of d.sc.warnings) expect(w).not.toContain('WWWW');
    expect(wellFormedChecks(d.sc.checks, 10, true)).toEqual([]);
    const v = okContent(await pr.validate(s));
    expect(v.checks.items.filter((i: any) => LAYOUT_CODES.includes(i.code))).toEqual([]);
  });

  it('a clipped lane label is at lanes[i].label', async () => {
    const d = await pr.drawn(edit(purchase(), (c) => (c.lanes[1].label = 'W'.repeat(40))));
    expect(itemsOf(d.sc.checks, 'canvas-text-clipped').map((i) => i.path)).toContain(
      'lanes[1].label',
    );
  });

  it('a clipped gateway question is at nodes[5].question', async () => {
    const d = await pr.drawn(edit(purchase(), (c) => (c.nodes[N.ok].question = www(16))));
    expect(itemsOf(d.sc.checks, 'canvas-text-clipped').map((i) => i.path)).toEqual([
      'nodes[5].question',
    ]);
  });

  it('a clipped boundary arrow label is at the event label, not at the flow', async () => {
    const d = await pr.drawn(
      edit(purchase(), (c) => {
        c.nodes[N.esc].label = 'W'.repeat(36);
        c.nodes[N.esc].after = 'W'.repeat(24);
      }),
    );
    const paths = itemsOf(d.sc.checks, 'canvas-text-clipped').map((i) => i.path);
    expect(paths).toContain('nodes[3].label');
    expect(paths).not.toContain('flows[7].label');
  });

  it('process findings and layout findings are counted and sorted together', async () => {
    const d = await pr.drawn(
      edit(purchase(), (c) => {
        c.nodes[N.submit].label = www(12);
        c.nodes.push({ id: 'lost', lane: 'fin', type: 'task', label: 'Archive file' });
      }),
    );
    expect(d.sc.checks.counts.error).toBe(1);
    expect(d.sc.checks.items[0].code).toBe('process-end-reachable');
    expect(itemsOf(d.sc.checks, 'canvas-text-clipped')).toHaveLength(1);
    expect(d.sc.warnings).toContain('1 check error(s): see checks');
    expect(d.sc.warnings).toHaveLength(2);
    expect(wellFormedChecks(d.sc.checks, 10, true)).toEqual([]);
  });
});

describe('same bytes twice', () => {
  const make: [string, () => any][] = [
    ['PURCHASE', purchase],
    ['every type', allTypes],
  ];
  for (const [name, spec] of make)
    it(`${name}: two runs, a second process and reordered keys give identical files and checks`, async () => {
      const other = await openProcess();
      try {
        const a = await pr.drawn(spec());
        for (const b of [
          await pr.drawn(spec()),
          await other.drawn(spec()),
          await other.drawn(reordered(spec())),
        ]) {
          expect(b.names).toEqual(a.names);
          expect(b.svg).toBe(a.svg);
          expect(b.irText).toBe(a.irText);
          expect(b.png!.equals(a.png!)).toBe(true);
          expect(JSON.stringify(b.sc.checks)).toBe(JSON.stringify(a.sc.checks));
        }
        const va = okContent(await pr.validate(spec()));
        const vb = okContent(await other.validate(reordered(spec())));
        expect(JSON.stringify(vb)).toBe(JSON.stringify(va));
      } finally {
        await other.close();
      }
    }, 120_000);

  it('the file name depends on the theme and the spec; the source does not depend on the theme', async () => {
    const light = await pr.drawn(purchase(), { theme: 'light' });
    const dark = await pr.drawn(purchase(), { theme: 'dark' });
    const other = await pr.drawn({ ...purchase(), title: 'Another title' });
    expect(dark.names).not.toEqual(light.names);
    expect(other.names).not.toEqual(light.names);
    expect(dark.svg).not.toBe(light.svg);
    expect(dark.irText).toBe(light.irText);
  });
});

describe('hostile text', () => {
  const NASTY: [string, string][] = [
    ['markup characters', '<>&"\''],
    ['cdata end', ']]>'],
    ['comment end', '-->'],
    ['script', '<script>'],
    ['astral', cp(0x1f600, 0x10400, 0x1d11e)],
  ];
  for (const [what, unit] of NASTY)
    it(`${what} in every text field at its maximum: well-formed SVG and a PNG`, async () => {
      const d = await pr.drawn(hostile(unit));
      expect(d.svg).not.toContain('<script');
      await renderPng(d.svg);
      expect(d.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
      expect(wellFormedChecks(d.sc.checks, 10, true)).toEqual([]);
    }, 120_000);
});

describe('goldens (PURCHASE)', () => {
  for (const theme of THEMES)
    it(`process.purchase.${theme}.svg`, async () => {
      const d = await pr.drawn(purchase(), { theme });
      await renderPng(d.svg);
      expectGolden(`process.purchase.${theme}.svg`, d.svg);
    });
});
