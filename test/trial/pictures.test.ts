// The pictures page: one card per task with its score, escaped, offline, deterministic.
import { describe, expect, it } from 'vitest';
import { renderPictures } from '../../scripts/trial/pictures.mjs';

describe('renderPictures', () => {
  const page = renderPictures([
    {
      task: 'dia-order-flow',
      quality: 1,
      calls: 1,
      failed: 0,
      image: 'img/dia-order-flow.png',
      svg: 'img/dia-order-flow.svg',
    },
    { task: 'edit-flow-add-step', quality: NaN, calls: 1, failed: 0, image: undefined },
  ]);
  it('has a card per task with image, score and links', () => {
    expect(page).toContain('src="img/dia-order-flow.png"');
    expect(page).toContain('quality 1.00 · 1 calls · 0 failed');
    expect(page).toContain('href="img/dia-order-flow.svg"');
    expect(page).toContain('no picture');
    expect(page).toContain('quality - ');
  });
  it('escapes text, has no script and only local images, and is deterministic', () => {
    const hostile = renderPictures([
      { task: '<script>x</script>', quality: 0.5, calls: 0, failed: 0, image: 'a"b.png' },
    ]);
    expect(hostile).not.toContain('<script>x');
    expect(hostile).not.toMatch(/<script/i);
    expect(hostile).toContain("img-src 'self'");
    expect(renderPictures([])).toBe(renderPictures([]));
    expect(renderPictures([])).toContain('No runs selected');
  });
});
