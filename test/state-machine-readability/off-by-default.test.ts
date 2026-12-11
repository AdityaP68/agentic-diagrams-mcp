/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec section 6 (R18) and the header: everything is opt-in. TRANSFER and the order fixtures render byte-identical SVG
// and IR to the existing goldens, also with `layout: {}` or both options false; the tool definitions do not change
// (cost stays 9,003 tokens, no lifecycle field reaches any input schema).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { goldenText, transfer } from '../helpers/authored-kind-fixes.ts';
import { clone, openLifecycle, orderSpec, type Lifecycle } from '../helpers/lifecycle.ts';

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

const OFF: (Record<string, unknown> | undefined)[] = [
  undefined,
  {},
  { spine: false, repeatFinals: false },
];
const withLayout = (spec: any, layout: Record<string, unknown> | undefined): any => {
  const c = clone(spec);
  if (layout !== undefined) c.layout = layout;
  return c;
};

describe('R18: old pictures are byte-identical', () => {
  for (const layout of OFF)
    it(`TRANSFER with layout ${JSON.stringify(layout)}: SVG and IR equal the goldens`, async () => {
      const d = await lc.drawn(withLayout(transfer(), layout), { theme: 'light' });
      expect(d.svg).toBe(goldenText('lifecycle.transfer.light.svg'));
      expect(d.irText).toBe(goldenText('lifecycle.transfer.ir.json'));
      expect(d.sc.stats).not.toHaveProperty('jumps');
      expect(d.sc.stats).not.toHaveProperty('spine');
    }, 240_000);

  for (const layout of OFF)
    it(`order fixtures with layout ${JSON.stringify(layout)}: SVG and IR equal the goldens`, async () => {
      const ext = await lc.drawn(withLayout(orderSpec('external'), layout), { theme: 'light' });
      expect(ext.svg).toBe(goldenText('lifecycle.order.light.svg'));
      expect(ext.irText).toBe(goldenText('lifecycle.order.ir.json'));
      const dark = await lc.drawn(withLayout(orderSpec('external'), layout), { theme: 'dark' });
      expect(dark.svg).toBe(goldenText('lifecycle.order.dark.svg'));
      const eng = await lc.drawn(withLayout(orderSpec('engineer'), layout), { theme: 'light' });
      expect(eng.svg).toBe(goldenText('lifecycle.order.engineer.light.svg'));
    }, 120_000);

  it('the checks of TRANSFER do not change with the options off', async () => {
    const a = (await lc.validate(transfer())).structuredContent;
    for (const layout of OFF.slice(1)) {
      const b = (await lc.validate(withLayout(transfer(), layout))).structuredContent;
      expect(b).toEqual(a);
    }
  });
});

describe('tool definitions are unchanged', () => {
  it('cost 9,003 tokens for 18 tools (the measure of test/styles/tool-surface.test.ts)', async () => {
    const tools = (await lc.server.client.listTools()).tools;
    expect(tools).toHaveLength(18);
    const tokens = tools.reduce(
      (sum, t) =>
        sum +
        Math.round(
          JSON.stringify({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
            annotations: t.annotations,
          }).length / 4,
        ),
      0,
    );
    expect(tokens).toBe(9003);
  }, 60_000);

  it('no tool definition mentions spine, repeatFinals or jump', async () => {
    const tools = (await lc.server.client.listTools()).tools;
    const text = JSON.stringify(tools);
    for (const word of ['spine', 'repeatFinals', '"jump"', '@jump'])
      expect(text).not.toContain(word);
  }, 60_000);
});
