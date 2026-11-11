// Spec test list 18: the same call twice gives identical SVG, PNG, file names and render.readable, also from a fresh
// server (nothing depends on time, order of arrival or process state).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  callsProjectFiles,
  depthChoiceFiles,
  expectSamePicture,
  nestShapeFiles,
  openWorkspace,
  pictureOf,
  typesProjectFiles,
  unresolvedFiles,
  type Workspace,
} from '../helpers/readable-fixtures.ts';

let ws: Workspace;
let other: Workspace;
beforeAll(async () => {
  ws = await openWorkspace();
  other = await openWorkspace();
});
afterAll(async () => {
  await ws.close();
  await other.close();
});

const cases: [string, string, () => Record<string, string>][] = [
  ['analyze_imports', 'nest-shape', nestShapeFiles],
  ['analyze_imports', 'depth-choice', depthChoiceFiles],
  ['analyze_imports', 'unresolved', unresolvedFiles],
  ['analyze_calls', 'calls-project', callsProjectFiles],
  ['analyze_types', 'types-project', typesProjectFiles],
];

describe('determinism (spec test 18)', () => {
  it.each(cases)(
    '%s on %s: two calls and a fresh server give the same bytes',
    async (tool, name, files) => {
      const a = ws.tree(name, files());
      const run = (w: Workspace, root: string) =>
        w.run(tool, { path: root, render: true, format: 'both', preview: false });
      const first = pictureOf(await run(ws, a));
      const second = pictureOf(await run(ws, a));
      expectSamePicture(first, second);
      const third = pictureOf(await run(other, other.tree(name, files())));
      expectSamePicture(first, third);
      expect(first.readable).toBeDefined();
      expect(first.irText).toBe(third.irText);
    },
    280_000,
  );

  it('the default, detail readable and the explicit engine auto are one picture', async () => {
    const root = ws.tree('same-defaults', depthChoiceFiles());
    const base = { path: root, render: true, format: 'both', preview: false };
    const a = pictureOf(await ws.run('analyze_imports', base));
    const b = pictureOf(
      await ws.run('analyze_imports', { ...base, detail: 'readable', engine: 'auto' }),
    );
    expectSamePicture(a, b);
  }, 240_000);
});
