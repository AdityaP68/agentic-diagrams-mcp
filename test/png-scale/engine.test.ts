/* eslint-disable @typescript-eslint/no-explicit-any */
// PNG scale inside the renderer (contract: docs/knowledge/spec/png-scale.md sections 2.2, 2.3, 2.6), in-process:
// the engine fingerprint gains a scale part only at 2 (plan D3: suffix `-png2`, after the style suffix), and the PNG
// job's width formula and 5 MB byte cap at scale 2. The setter and the variant's `scale` key follow the plan (T2); the
// spec fixes only the observable sizes.
import { afterEach, describe, expect, it } from 'vitest';
import { engineFingerprint } from '../../src/render/index.ts';
import { runJob, type PngResult } from '../../src/render/jobs.ts';
import { setRenderStyle } from '../../src/render/style.ts';
import { ihdr, loadSetPngScale } from '../helpers/png-scale.ts';

const TODAY = engineFingerprint();

afterEach(async () => {
  setRenderStyle('classic' as any);
  try {
    (await loadSetPngScale())(1);
  } catch {
    // not implemented yet: nothing to reset
  }
});

describe('engine fingerprint (file names)', () => {
  it('scale 1 keeps today’s fingerprint (default style)', async () => {
    const set = await loadSetPngScale();
    set(1);
    expect(engineFingerprint()).toBe(TODAY);
  });
  it('scale 2 appends -png2, and back at 1 it is today’s again', async () => {
    const set = await loadSetPngScale();
    set(2);
    const two = engineFingerprint();
    expect(two).toBe(`${TODAY}-png2`);
    set(1);
    expect(engineFingerprint()).toBe(TODAY);
  });
  it('with a non-default style the scale part comes after the style part', async () => {
    const set = await loadSetPngScale();
    setRenderStyle('line' as any);
    const styled = engineFingerprint();
    expect(styled).not.toBe(TODAY);
    expect(styled.endsWith('-png2')).toBe(false);
    set(2);
    expect(engineFingerprint()).toBe(`${styled}-png2`);
  });
});

// ---------- the PNG job --------------------------------------------------------------------------------------------

const plain = (w: number, h: number): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
  `<rect x="0" y="0" width="${w}" height="${h}" fill="#ffffff"/>` +
  `<rect x="${w / 4}" y="${h / 4}" width="${w / 2}" height="${h / 2}" fill="#3366cc"/></svg>`;
/** Incompressible noise: a PNG of it is close to 4 bytes per pixel. */
const noise = (w: number, h: number): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
  `<filter id="n" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="4" seed="7"/></filter>` +
  `<rect x="0" y="0" width="${w}" height="${h}" filter="url(#n)"/></svg>`;

const FULL_2 = { maxWidth: 4800, maxHeight: 8000, maxBytes: 5_000_000, scale: 2 } as any;
const FULL_1 = { maxWidth: 2400, maxHeight: 4000, maxBytes: 5_000_000 };
const png = async (svg: string, variant: any): Promise<PngResult> =>
  ((await runJob({ kind: 'png', svg, variants: [variant] })) as PngResult[])[0]!;

describe('PNG job at scale 2: width = max(1, min(2 w, 4800, floor(8000 w / h)))', () => {
  const cases: [number, number, number][] = [
    [300, 200, 600],
    [1742, 591, 3484],
    [2400, 1000, 4800],
    [3000, 1000, 4800],
    [6869, 1148, 4800],
    [135, 5678, Math.floor((8000 * 135) / 5678)],
    [1000, 6000, Math.floor((8000 * 1000) / 6000)],
    [3000, 9000, Math.floor((8000 * 3000) / 9000)],
  ];
  for (const [w, h, want] of cases)
    it(`${w} x ${h} -> ${want} wide`, async () => {
      const r = await png(plain(w, h), FULL_2);
      expect(r.width).toBe(want);
      expect(Math.abs(r.height - (want * h) / w)).toBeLessThanOrEqual(1);
      expect(r.height).toBeLessThanOrEqual(8000);
      expect(ihdr(Buffer.from(r.png))).toEqual({ w: r.width, h: r.height });
      expect(r.overCap).toBe(false);
    }, 60_000);

  it('an uncapped picture is exactly twice the scale-1 width (height within 1 px)', async () => {
    const one = await png(plain(1742, 591), FULL_1);
    const two = await png(plain(1742, 591), FULL_2);
    expect(two.width).toBe(2 * one.width);
    expect(Math.abs(two.height - 2 * one.height)).toBeLessThanOrEqual(1);
  });

  it('a variant without the scale key keeps today’s formula', async () => {
    expect((await png(plain(3000, 1000), FULL_1)).width).toBe(2400);
    expect((await png(plain(1742, 591), FULL_1)).width).toBe(1742);
    expect((await png(plain(1000, 6000), FULL_1)).width).toBe(Math.floor((4000 * 1000) / 6000));
  });
});

describe('PNG job at scale 2: the byte cap stays 5,000,000 with 0.8x retries', () => {
  it('a noisy picture over the cap shrinks below the 2x width and fits under 5 MB', async () => {
    const r = await png(noise(1000, 1000), FULL_2);
    expect(r.overCap).toBe(false);
    expect(r.png.length).toBeLessThanOrEqual(5_000_000);
    expect(r.width).toBeLessThan(2000);
    expect(r.width).toBeGreaterThanOrEqual(120);
    // the width is one of the 0.8x steps from the 2x target (floor or round at each step)
    const steps = new Set<number>();
    for (const round of [Math.floor, Math.round]) {
      let w = 2000;
      for (let i = 0; i < 40 && w >= 120; i++) {
        steps.add(w);
        w = round(w * 0.8);
      }
    }
    expect(steps.has(r.width), `width ${r.width}`).toBe(true);
    expect(ihdr(Buffer.from(r.png))).toEqual({ w: r.width, h: r.height });
  }, 120_000);

  it('still over the cap at the minimum width is reported as over the cap', async () => {
    const r = await png(noise(400, 400), { ...FULL_2, maxBytes: 1_000 });
    expect(r.overCap).toBe(true);
  }, 120_000);
});
