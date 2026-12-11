// The PNG scale (config `pngScale`, 1 by default). Like the render style it is a property of the server process, set
// once at startup, not of a tool call, so the tool definitions do not change. At 2 the full PNG is written at twice
// the pixel size under doubled caps; the preview never changes. Contract: docs/knowledge/spec/png-scale.md 1-2.
// NOTE: render/* modules run inside worker threads under Node's type stripping: no enums, no parameter properties.

export type PngScale = 1 | 2;

let current: PngScale = 1;

/** Sets the PNG scale of the process; anything but 1 or 2 throws (the scale is left as it was). */
export const setPngScale = (s: PngScale): void => {
  if (s !== 1 && s !== 2) throw new Error('unknown PNG scale: must be 1 or 2');
  current = s;
};
export const getPngScale = (): PngScale => current;
