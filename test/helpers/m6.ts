// Shared helpers for the M6 tests: structural invariants of a drawn diagram, an SVG-only text extent check
// (independent of the Canvas bookkeeping), and a PNG render through resvg (the XML well-formedness check).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { expect } from 'vitest';
import {
  rectInside,
  rectsOverlap,
  type DiagramSvg,
  type PlacedBox,
} from '../../src/diagrams/common.ts';
import { FONT_FAMILY, SYSTEM_FONT_STACK, fontBytes, measureText } from '../../src/render/font.ts';

/** Text extents read back from the SVG text only (anchor, x, font-size, bold), not from the renderer's records. */
export function svgTextExtents(svg: string): { text: string; x0: number; x1: number; y: number }[] {
  const out: { text: string; x0: number; x1: number; y: number }[] = [];
  const re = /<text x="([-\d.]+)" y="([-\d.]+)" font-size="([\d.]+)"([^>]*)>([^<]*)<\/text>/g;
  const unesc = (s: string) =>
    s
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');
  for (const m of svg.matchAll(re)) {
    const x = Number(m[1]);
    const size = Number(m[3]);
    const attrs = m[4]!;
    const text = unesc(m[5]!);
    const w = measureText(text, size) * (attrs.includes('font-weight="700"') ? 1.12 : 1);
    const anchor = /text-anchor="(\w+)"/.exec(attrs)?.[1] ?? 'start';
    const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
    out.push({ text, x0, x1: x0 + w, y: Number(m[2]) });
  }
  return out;
}

export function checkInvariants(d: DiagramSvg): void {
  expect(d.svg).not.toMatch(/="[^"]*(?:NaN|Infinity)/);
  const root = /<svg [^>]*width="(\d+)" height="(\d+)" viewBox="0 0 (\d+) (\d+)"/.exec(d.svg);
  expect(root, 'svg root').toBeTruthy();
  expect([Number(root![1]), Number(root![2])]).toEqual([d.width, d.height]);
  expect([Number(root![3]), Number(root![4])]).toEqual([d.width, d.height]);
  const canvas = { x: 0, y: 0, w: d.width, h: d.height };
  for (const t of d.texts) {
    expect(rectInside(t.rect, canvas), `text "${t.text}" inside the canvas`).toBe(true);
    if (t.within) {
      expect(rectInside(t.rect, t.within), `text "${t.text}" inside its box`).toBe(true);
      expect(t.rect.w).toBeLessThanOrEqual(t.within.w + 0.01);
    }
  }
  // the same, measured again from the SVG markup alone (translation is applied by the group transform)
  const shift = /<g transform="translate\(([-\d.]+) ([-\d.]+)\)">/.exec(d.svg);
  const dx = shift ? Number(shift[1]) : 0;
  for (const e of svgTextExtents(d.svg)) {
    expect(e.x0 + dx, `"${e.text}" left edge`).toBeGreaterThanOrEqual(-0.01);
    expect(e.x1 + dx, `"${e.text}" right edge`).toBeLessThanOrEqual(d.width + 0.01);
  }
  const byGroup = new Map<string, PlacedBox[]>();
  for (const b of d.boxes) {
    expect(rectInside(b.rect, canvas, 1), `box ${b.id} inside the canvas`).toBe(true);
    (byGroup.get(b.group) ?? byGroup.set(b.group, []).get(b.group)!).push(b);
  }
  for (const [g, boxes] of byGroup)
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++)
        expect(
          rectsOverlap(boxes[i]!.rect, boxes[j]!.rect),
          `boxes ${boxes[i]!.id} and ${boxes[j]!.id} overlap in group ${g}`,
        ).toBe(false);
}

let wasm: Promise<void> | undefined;
/** Render with resvg and the bundled font; throws when the SVG is not well-formed. Returns the PNG size. */
export async function renderPng(svg: string): Promise<{ width: number; height: number }> {
  wasm ??= initWasm(
    readFileSync(createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm')),
  );
  await wasm;
  const r = new Resvg(svg.split(SYSTEM_FONT_STACK).join(FONT_FAMILY), {
    font: {
      fontBuffers: [fontBytes()],
      loadSystemFonts: false,
      defaultFontFamily: FONT_FAMILY,
      sansSerifFamily: FONT_FAMILY,
    },
  });
  const img = r.render();
  const out = { width: img.width, height: img.height };
  expect(img.asPng().length).toBeGreaterThan(100);
  img.free();
  r.free();
  return out;
}
