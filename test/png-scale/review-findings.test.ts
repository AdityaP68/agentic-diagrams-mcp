// Regressions for the independent review of the PNG scale item (docs/knowledge/spec/png-scale.md 2.3): the byte-cap
// retry stops at the job's deadline (M2), never skips the scale-1 width at scale 2 (L3), and the env refusal cuts the
// echoed value on code points (L4).
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.ts';
import { DiagramError } from '../../src/errors.ts';
import { nextPngWidth, runJob, type PngResult } from '../../src/render/jobs.ts';

const noise = (w: number, h: number): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
  `<filter id="n" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="4" seed="7"/></filter>` +
  `<rect x="0" y="0" width="${w}" height="${h}" filter="url(#n)"/></svg>`;

const FULL_2 = { maxWidth: 4800, maxHeight: 8000, maxBytes: 5_000_000, scale: 2 };

describe('M2: the byte-cap retry has a deadline', () => {
  it('an expired deadline stops after one render and reports it', async () => {
    const [r] = (await runJob({
      kind: 'png',
      svg: noise(400, 400),
      variants: [{ ...FULL_2, maxBytes: 1_000 }],
      endAt: Date.now() - 1,
    })) as PngResult[];
    // one render: the first (2x) width, never a retry step
    expect(r!.width).toBe(800);
    expect(r!.overCap).toBe(true);
    expect(r!.timedOut).toBe(true);
  }, 60_000);

  it('without a deadline the retries run to the 120 px floor as before', async () => {
    const [r] = (await runJob({
      kind: 'png',
      svg: noise(400, 400),
      variants: [{ ...FULL_2, maxBytes: 1_000 }],
    })) as PngResult[];
    expect(r!.overCap).toBe(true);
    expect(r!.timedOut).toBeUndefined();
    expect(r!.width).toBeLessThan(160);
  }, 120_000);

  it('a picture under the cap is unaffected by an expired deadline', async () => {
    const [r] = (await runJob({
      kind: 'png',
      svg: noise(100, 100),
      variants: [FULL_2],
      endAt: Date.now() - 1,
    })) as PngResult[];
    expect(r!.overCap).toBe(false);
    expect(r!.timedOut).toBeUndefined();
    expect(r!.width).toBe(200);
  }, 60_000);
});

describe('L3: at scale 2 the retry tries the scale-1 width before going below it', () => {
  const sequence = (start: number, scale1?: number): number[] => {
    const out = [start];
    for (let w = start; out.length < 40;) {
      w = nextPngWidth(w, scale1);
      if (w < 120) break;
      out.push(w);
    }
    return out;
  };
  it('4800 with scale-1 width 2400: 3840, 3072, 2457, then exactly 2400, then 0.8x', () => {
    expect(sequence(4800, 2400).slice(0, 7)).toEqual([4800, 3840, 3072, 2457, 2400, 1920, 1536]);
  });
  it('a step that lands on the scale-1 width is kept as is', () => {
    expect(sequence(2000, 1600).slice(0, 4)).toEqual([2000, 1600, 1280, 1024]);
  });
  it('scale 1 (no scale-1 width): the old 0.8x floor sequence', () => {
    expect(sequence(2400).slice(0, 5)).toEqual([2400, 1920, 1536, 1228, 982]);
  });
  it('the scale-1 width is tried exactly once', () => {
    const s = sequence(4800, 2400);
    expect(s.filter((w) => w === 2400)).toHaveLength(1);
    for (let i = 1; i < s.length; i++) expect(s[i]).toBeLessThan(s[i - 1]!);
  });
});

describe('L4: the refused env value is cut on code points', () => {
  it('an emoji across positions 39-40 leaves no lone surrogate', () => {
    const d = realpathSync(mkdtempSync(join(tmpdir(), 'png-scale-review-')));
    const raw = `${'x'.repeat(39)}${String.fromCodePoint(0x1f600)}${'y'.repeat(20)}`;
    let err: DiagramError | undefined;
    try {
      loadConfig({ cwd: d, env: { DIAGRAM_MCP_PNG_SCALE: raw } });
    } catch (e) {
      err = e as DiagramError;
    }
    expect(err).toBeInstanceOf(DiagramError);
    expect(err!.code).toBe('INVALID_INPUT');
    const text = JSON.stringify([err!.message, err!.detail, err!.issues]);
    expect(text).toContain('DIAGRAM_MCP_PNG_SCALE');
    // JSON.stringify writes a lone surrogate as a \ud83d-style escape; a whole pair stays a raw character
    expect(text).not.toMatch(/\\ud[89ab][0-9a-f]{2}(?!\\ud[c-f])/i);
    expect(text).not.toContain('yyy');
    // the value is echoed, cut after 40 code points: the emoji (code point 40) stays whole
    expect(text).toContain(`${'x'.repeat(39)}${String.fromCodePoint(0x1f600)}`);
  });
});
