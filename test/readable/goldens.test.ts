// The default (readable) analyzer renders, kept as goldens: a small TypeScript repo (title and dotted/plain lines, not
// collapsed), a small calls project, the Nest-like and FastAPI-like shapes (collapsed), and a Java type tree.
// Change them only through `npm run snapshots:update -- --reason "..."`.
import { afterAll, beforeAll, describe, it } from 'vitest';
import { expectGolden } from '../helpers/golden.ts';
import { TS_REPO } from '../helpers/m4-fixtures.ts';
import { TS_CALLS } from '../helpers/m7b.ts';
import {
  fastapiShapeFiles,
  nestShapeFiles,
  openWorkspace,
  pictureOf,
  type Workspace,
} from '../helpers/readable-fixtures.ts';
import { JAVA_FILES } from '../wide-graphs/fixtures.ts';

let ws: Workspace;
beforeAll(async () => {
  ws = await openWorkspace();
});
afterAll(async () => ws.close());

const draw = async (tool: string, name: string, files: Record<string, string>) =>
  pictureOf(
    await ws.run(tool, { path: ws.tree(name, files), render: true, format: 'svg', preview: false }),
  );

describe('readable renders (goldens)', () => {
  it('imports, TypeScript repo', async () => {
    expectGolden(
      'imports.ts-repo.readable.svg',
      (await draw('analyze_imports', 'repo', TS_REPO.files as Record<string, string>)).svg,
    );
  }, 240_000);

  it('calls, TypeScript project', async () => {
    expectGolden(
      'calls.ts-repo.readable.svg',
      (await draw('analyze_calls', 'repo-calls', TS_CALLS.files as Record<string, string>)).svg,
    );
  }, 240_000);

  it('imports, Nest-like shape (collapsed)', async () => {
    expectGolden(
      'imports.nest-shape.readable.svg',
      (await draw('analyze_imports', 'nest-shape', nestShapeFiles())).svg,
    );
  }, 240_000);

  it('imports, FastAPI-like shape (collapsed)', async () => {
    expectGolden(
      'imports.fastapi-shape.readable.svg',
      (await draw('analyze_imports', 'fastapi-shape', fastapiShapeFiles())).svg,
    );
  }, 240_000);

  it('types, Java tree', async () => {
    expectGolden(
      'types.java-tree.readable.svg',
      (await draw('analyze_types', 'java-tree', JAVA_FILES)).svg,
    );
  }, 240_000);
});
