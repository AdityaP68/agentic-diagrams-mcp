// Shared group-label prefix: boxes show the label without the prefix, the prefix is written once as a caption.
import { describe, expect, it } from 'vitest';
import {
  PETCLINIC_PREFIX,
  labelledGroups,
  makeSandbox,
  petclinicSharedPrefix,
  renderSvg,
} from './fixtures.ts';
import { renderPng } from '../helpers/m6.ts';

const sb = makeSandbox();
const T = 60_000;
const count = (s: string, needle: string) => s.split(needle).length - 1;

describe.each(['graphviz', 'elk'] as const)('shared prefix (%s)', (engine) => {
  it(
    'shows short titles and writes the prefix once',
    async () => {
      const svg = await renderSvg(sb, petclinicSharedPrefix(), { engine });
      for (const n of ['owner', 'vet', 'model']) {
        expect(svg).toMatch(new RegExp(`>${n}</text>`));
        expect(svg).not.toContain(`>${PETCLINIC_PREFIX}${n}<`);
      }
      expect(count(svg, PETCLINIC_PREFIX)).toBe(1);
      expect(svg).toContain(`>${PETCLINIC_PREFIX}<`);
    },
    T,
  );

  it(
    'is deterministic',
    async () => {
      const a = await renderSvg(sb, petclinicSharedPrefix(), { engine });
      const b = await renderSvg(sb, petclinicSharedPrefix(), { engine });
      expect(a).toBe(b);
    },
    T,
  );

  it(
    'does nothing without a shared prefix',
    async () => {
      const svg = await renderSvg(sb, labelledGroups(['a/x', 'b/y']), { engine });
      expect(svg).toContain('>a/x<');
      expect(svg).toContain('>b/y<');
    },
    T,
  );

  it(
    'does nothing for a single group',
    async () => {
      const svg = await renderSvg(sb, labelledGroups(['org/a/b']), { engine });
      expect(svg).toContain('>org/a/b<');
      expect(svg).not.toContain('>org/<');
    },
    T,
  );

  it(
    'uses the strict prefix: org/a and org/a/b share only org/',
    async () => {
      const svg = await renderSvg(sb, labelledGroups(['org/a', 'org/a/b']), { engine });
      expect(svg).toMatch(/>a<\/text>/);
      expect(svg).toContain('>a/b<');
      expect(count(svg, '>org/<')).toBe(1);
      expect(svg).not.toContain('>org/a<');
    },
    T,
  );

  it(
    'stays valid with hostile label text',
    async () => {
      const bidi = String.fromCodePoint(0x202e);
      const c0 = String.fromCodePoint(1);
      const zw = String.fromCodePoint(0x200b);
      const cases = [
        [`org/x/<script>alert(1)</script>${bidi}`, `org/x/b${c0}${zw}ok`, `org/x/c&amp;"'`],
        ['<script>/a', '<script>/b', `<script>/c${bidi}`],
      ];
      for (const labels of cases) {
        const svg = await renderSvg(sb, labelledGroups(labels), { engine });
        expect(svg).not.toContain('<script');
        expect(svg).not.toContain(bidi);
        expect(svg).not.toContain(c0);
        await renderPng(svg); // throws when the SVG is not well-formed
      }
    },
    T,
  );
});
