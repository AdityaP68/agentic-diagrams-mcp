/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec header and the W3 row: everything is opt-in. TRANSFER, the readable and panels fixtures and the order fixtures
// render byte-identical SVG and IR to the existing goldens, also with `finalShape: "bullseye"`, `toneArrows: false`
// and `densityReason` present or the keys absent; file names are those of the spec without the fields; the checks and
// stats keys do not change.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { goldenText, transfer } from '../helpers/authored-kind-fixes.ts';
import { clone, openLifecycle, orderSpec, type Lifecycle } from '../helpers/lifecycle.ts';
import { transferPanels } from '../helpers/panels-for-lifecycle-and-graph.ts';
import { readable } from '../helpers/state-machine-readability.ts';

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

/** The options that mean "off": absent, explicitly default, and both together. */
const OFF: (Record<string, unknown> | undefined)[] = [
  undefined,
  {},
  { finalShape: 'bullseye' },
  { toneArrows: false },
  { finalShape: 'bullseye', toneArrows: false },
];
const withOff = (spec: any, off: Record<string, unknown> | undefined): any => {
  const c = clone(spec);
  if (off !== undefined) c.layout = { ...(c.layout ?? {}), ...off };
  return c;
};

describe('W3: old pictures are byte-identical with the new options off', () => {
  for (const off of OFF)
    it(`TRANSFER with ${JSON.stringify(off)}: SVG and IR equal the goldens`, async () => {
      const d = await lc.drawn(withOff(transfer(), off), { theme: 'light' });
      expect(d.svg).toBe(goldenText('lifecycle.transfer.light.svg'));
      expect(d.irText).toBe(goldenText('lifecycle.transfer.ir.json'));
      expect(d.sc.stats).not.toHaveProperty('jumps');
      expect(d.sc.stats).not.toHaveProperty('spine');
    }, 240_000);

  for (const off of OFF)
    it(`the readable fixture with ${JSON.stringify(off)}: SVG and IR equal the goldens`, async () => {
      const d = await lc.drawn(withOff(readable(), off), { theme: 'light' });
      expect(d.svg).toBe(goldenText('lifecycle.transfer.readable.light.svg'));
      expect(d.irText).toBe(goldenText('lifecycle.transfer.readable.ir.json'));
      expect(d.sc.stats).toMatchObject({ jumps: 10, spine: 10 });
    }, 240_000);

  for (const off of OFF)
    it(`the panels fixture with ${JSON.stringify(off)}: SVG equals the golden`, async () => {
      const d = await lc.drawn(withOff(transferPanels(), off), { theme: 'light' });
      expect(d.svg).toBe(goldenText('lifecycle.transfer-panels.light.svg'));
    }, 240_000);

  for (const off of OFF)
    it(`order fixtures with ${JSON.stringify(off)}: SVG and IR equal the goldens`, async () => {
      const ext = await lc.drawn(withOff(orderSpec('external'), off), { theme: 'light' });
      expect(ext.svg).toBe(goldenText('lifecycle.order.light.svg'));
      expect(ext.irText).toBe(goldenText('lifecycle.order.ir.json'));
      const dark = await lc.drawn(withOff(orderSpec('external'), off), { theme: 'dark' });
      expect(dark.svg).toBe(goldenText('lifecycle.order.dark.svg'));
      const eng = await lc.drawn(withOff(orderSpec('engineer'), off), { theme: 'light' });
      expect(eng.svg).toBe(goldenText('lifecycle.order.engineer.light.svg'));
    }, 240_000);
});

describe('W3: file names, checks and stats do not see the options that are off', () => {
  it('the file names are those of the spec without the fields (the content hash is unchanged)', async () => {
    const a = await lc.drawn(readable(), { theme: 'light' });
    for (const off of OFF.slice(1)) {
      const b = await lc.drawn(withOff(readable(), off), { theme: 'light' });
      expect(b.names).toEqual(a.names);
    }
    const t = await lc.drawn(transfer(), { theme: 'light' });
    const u = await lc.drawn({ ...transfer(), densityReason: 'not needed' }, { theme: 'light' });
    expect(u.names).toEqual(t.names);
  }, 240_000);

  it('the checks of TRANSFER do not change with the options off', async () => {
    const a = (await lc.validate(transfer())).structuredContent;
    for (const off of OFF.slice(1)) {
      const b = (await lc.validate(withOff(transfer(), off))).structuredContent;
      expect(b).toEqual(a);
    }
  });

  it('a spec that uses none of the new fields renders the same with the keys listed but off, stat keys included', async () => {
    const a = await lc.drawn(readable(), { theme: 'light' });
    const b = await lc.drawn(withOff(readable(), { finalShape: 'bullseye', toneArrows: false }), {
      theme: 'light',
    });
    expect(Object.keys(b.sc.stats).sort()).toEqual(Object.keys(a.sc.stats).sort());
    expect(b.sc.checks).toEqual(a.sc.checks);
    expect(b.sc.warnings ?? []).toEqual(a.sc.warnings ?? []);
  }, 240_000);
});
