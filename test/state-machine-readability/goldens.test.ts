// The two goldens of the readable transfer lifecycle (spec section 7): the light SVG and the saved IR of
// render_diagram on test/fixtures/lifecycle/transfer-readable.json, drawn as the existing transfer golden is.
import { afterAll, beforeAll, describe, it } from 'vitest';
import { expectGolden } from '../helpers/golden.ts';
import { openLifecycle, type Lifecycle } from '../helpers/lifecycle.ts';
import { renderPng } from '../helpers/m6.ts';
import { readable } from '../helpers/state-machine-readability.ts';

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

describe('readable transfer goldens', () => {
  it('[golden pending snapshots:update] lifecycle.transfer.readable.light.svg', async () => {
    const d = await lc.drawn(readable(), { theme: 'light' });
    await renderPng(d.svg);
    expectGolden('lifecycle.transfer.readable.light.svg', d.svg);
  }, 240_000);

  it('[golden pending snapshots:update] lifecycle.transfer.readable.ir.json', async () => {
    const d = await lc.drawn(readable(), { theme: 'light' });
    expectGolden('lifecycle.transfer.readable.ir.json', d.irText);
  }, 240_000);
});
