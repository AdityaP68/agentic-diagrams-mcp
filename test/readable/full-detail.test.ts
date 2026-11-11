/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec test list 2 and 3: `detail: "full"` draws exactly what the analyzers drew before the feature (existing goldens,
// file names, no `render.readable`), and the saved IR is the same bytes for "readable" and "full" and never carries
// presentation (draw, count labels, collapsed boxes).
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectGolden } from '../helpers/golden.ts';
import { TS_REPO } from '../helpers/m4-fixtures.ts';
import { TS_CALLS } from '../helpers/m7b.ts';
import { TS_TYPES } from '../helpers/m7b-types.ts';
import {
  callsProjectFiles,
  linkedTree,
  openWorkspace,
  pictureOf,
  typesProjectFiles,
  type Workspace,
} from '../helpers/readable-fixtures.ts';

let ws: Workspace;
beforeAll(async () => {
  ws = await openWorkspace();
});
afterAll(async () => ws.close());

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const PNG_SIG = '89504e470d0a1a0a';

describe('detail "full" is the picture from before the feature (spec test 2)', () => {
  it('analyze_imports: the existing golden, the same file names, no render.readable', async () => {
    const root = ws.tree('repo', TS_REPO.files as Record<string, string>);
    const r = await ws.run('analyze_imports', {
      path: root,
      render: true,
      format: 'both',
      engine: 'graphviz',
      detail: 'full',
    });
    const p = pictureOf(r);
    expectGolden('m4.imports.ts-repo.graph.svg', p.svg);
    expect(p.names).toEqual([
      'imports-hl30f9c0b3-graph-97aa951e338c.dot',
      'imports-hl30f9c0b3-graph-97aa951e338c.png',
      'imports-hl30f9c0b3-graph-97aa951e338c.svg',
    ]);
    expect(p.render.readable).toBeUndefined();
    expect(Object.keys(p.render)).not.toContain('readable');
    expect(JSON.stringify(p.sc)).not.toContain('"readable"');
    expect(p.render).toMatchObject({
      status: 'rendered',
      highlighted: { nodes: 5, edges: 6 },
      cycles: 2,
    });
    expect(p.render.collapsedToDepth).toBeUndefined();
    const img = r.content.find((x: any) => x.type === 'image');
    expect(Buffer.from(img.data, 'base64').subarray(0, 8).toString('hex')).toBe(PNG_SIG);
    // no frame: the picture is the engine's alone
    expect(p.svg).not.toContain('frame-title');
    expect(p.svg).not.toContain('frame-body');
  });

  it('analyze_calls: the existing golden, the same file names, no render.readable', async () => {
    const root = ws.tree('repo-calls', TS_CALLS.files as Record<string, string>);
    const p = pictureOf(
      await ws.run('analyze_calls', {
        path: root,
        render: true,
        format: 'both',
        engine: 'graphviz',
        renderUnresolved: true,
        detail: 'full',
      }),
    );
    expectGolden('m7b.calls.ts.graph.svg', p.svg);
    expect(p.names).toEqual([
      'graph-hlf907308f-graph-95546a63af05.dot',
      'graph-hlf907308f-graph-95546a63af05.png',
      'graph-hlf907308f-graph-95546a63af05.svg',
    ]);
    expect(p.render.readable).toBeUndefined();
    expect(Object.keys(p.render).sort()).toEqual([
      'cycles',
      'engine',
      'files',
      'highlighted',
      'preview',
      'shown',
      'stats',
      'status',
    ]);
  });

  it('analyze_types: the same file names and SVG bytes as before (no golden file, pinned hash)', async () => {
    const root = ws.tree('repo-types', TS_TYPES.files as Record<string, string>);
    const p = pictureOf(
      await ws.run('analyze_types', {
        path: root,
        render: true,
        format: 'both',
        engine: 'graphviz',
        detail: 'full',
      }),
    );
    expect(p.names).toEqual([
      'graph-a7c558d9b34d.dot',
      'graph-a7c558d9b34d.png',
      'graph-a7c558d9b34d.svg',
    ]);
    expect(sha(p.svg)).toBe('cb24f2bb2549c1ffdd403333cc4e2244698963f5ba299a9e8601adfe7df03e33');
    expect(p.render.readable).toBeUndefined();
  });

  it('a big graph under "full" is not collapsed at 60 nodes (only at the render caps, as before)', async () => {
    const root = ws.tree('full-big', linkedTree([['src', 70]]));
    const p = pictureOf(
      await ws.run('analyze_imports', {
        path: root,
        render: true,
        engine: 'graphviz',
        format: 'svg',
        detail: 'full',
      }),
    );
    expect(p.render.collapsedToDepth).toBeUndefined();
    expect(p.render.shown.nodes).toBe(70);
    expect(p.svg).not.toContain('frame-title');
  });
});

describe('the saved IR does not depend on detail (spec test 3)', () => {
  const cases: [string, string, () => Record<string, string>, Record<string, unknown>][] = [
    [
      'analyze_imports',
      'one folder of 70 files (collapsed when readable)',
      () => linkedTree([['src', 70]]),
      {},
    ],
    [
      'analyze_imports',
      'a small tree (not collapsed)',
      () =>
        linkedTree([
          ['a', 3],
          ['b', 2],
        ]),
      {},
    ],
    ['analyze_calls', 'calls project of 74 functions', callsProjectFiles, {}],
    ['analyze_types', 'types project of 72 classes', typesProjectFiles, {}],
  ];
  it.each(cases)('%s, %s', async (tool, label, files, extra) => {
    const root = ws.tree(`ir-${tool}-${label.length}`, files());
    const run = (detail: string) =>
      ws.run(tool, { path: root, render: true, format: 'svg', preview: false, detail, ...extra });
    const readable = pictureOf(await run('readable'));
    const full = pictureOf(await run('full'));
    expect(readable.irText).toBe(full.irText);
    expect(readable.sc.graphFile.name).toBe(full.sc.graphFile.name);
    expect(readable.sc.graphFile.bytes).toBe(full.sc.graphFile.bytes);
    // presentation never reaches the saved IR
    expect(readable.irText).not.toContain('"draw"');
    for (const e of readable.ir.edges) expect(e.label).toBeUndefined();
    for (const n of readable.ir.nodes) {
      expect(n.kind).not.toBe('folder');
      expect(n.attrs?.collapsed).toBeUndefined();
      expect(n.draw).toBeUndefined();
    }
    expect(readable.ir.draw).toBeUndefined();
    expect(readable.ir.meta?.collapsedBy).toBeUndefined();
  });
});
