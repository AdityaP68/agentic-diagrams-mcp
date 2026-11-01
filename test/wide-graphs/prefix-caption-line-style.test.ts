// The shared-prefix caption in the line style (a property of the process: set it back after each test).
import { afterEach, describe, expect, it } from 'vitest';
import { setRenderStyle } from '../../src/render/style.ts';
import { PETCLINIC_PREFIX, makeSandbox, petclinicSharedPrefix, renderSvg } from './fixtures.ts';
import { renderPng } from '../helpers/m6.ts';

const sb = makeSandbox();
afterEach(() => setRenderStyle('classic'));

describe.each(['graphviz', 'elk'] as const)('shared prefix in the line style (%s)', (engine) => {
  it('shows short titles and one caption, and the PNG renders', async () => {
    setRenderStyle('line');
    const svg = await renderSvg(sb, petclinicSharedPrefix(), { engine });
    for (const n of ['owner', 'vet', 'model']) {
      expect(svg).toMatch(new RegExp(`>${n}</text>`));
      expect(svg).not.toContain(`>${PETCLINIC_PREFIX}${n}<`);
    }
    expect(svg.split(PETCLINIC_PREFIX).length - 1).toBe(1);
    await renderPng(svg);
  }, 60_000);
});
