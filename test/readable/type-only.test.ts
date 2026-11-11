/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec test list 14 and 15: type-only imports are drawn dotted, never highlighted, left out of cycle highlighting;
// the ignored count and the cycles that exist only through them are reported (stats, summary, notes, legend).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  dashOf,
  edgeGroups,
  edgesWithToken,
  legendEntryText,
  legendKeys,
} from '../helpers/draw.ts';
import {
  TYPE_ONLY_FILES,
  UNRESOLVED_TYPE_ONLY_FILES,
  expectWholePicture,
  tsSpecifier,
  notesOf,
  openWorkspace,
  pictureOf,
  type Workspace,
} from '../helpers/readable-fixtures.ts';

let ws: Workspace;
beforeAll(async () => {
  ws = await openWorkspace();
});
afterAll(async () => ws.close());

const imports = async (
  name: string,
  files: Record<string, string>,
  extra: Record<string, unknown> = {},
) =>
  pictureOf(
    await ws.run('analyze_imports', {
      path: ws.tree(name, files),
      render: true,
      preview: false,
      ...extra,
    }),
  );

const ENGINES = ['auto', 'elk', 'graphviz'] as const;
const HIGHLIGHT_COLOUR = '#c62828';

describe.each(ENGINES)('runtime cycle and a cycle through import type (engine %s)', (engine) => {
  it('counts: 1 runtime cycle, 2 with the type-only edge; the summary names both numbers', async () => {
    const p = await imports('type-only-cycles', TYPE_ONLY_FILES, { engine });
    // what the analyzer itself says about the IR (unchanged)
    expect(p.sc.cycles).toMatchObject({ count: 2, countIgnoringTypeOnly: 1 });
    expect(p.ir.edges.filter((e: any) => e.attrs.typeOnly === true)).toHaveLength(1);
    const rd = expectWholePicture(p, {
      tool: 'imports',
      root: 'type-only-cycles',
      why: 'under-threshold',
    });
    expect(p.render.cycles).toBe(1);
    expect(p.render.highlighted).toEqual({ nodes: 2, edges: 2 });
    expect(rd.typeOnly).toEqual({ edges: 1, cyclesWithTypeOnly: 2 });
    expect(rd.summary).toBe(
      'not collapsed: under-threshold; cycle highlighting ignored 1 type-only edges (2 cycles with them)',
    );
  }, 120_000);

  it('the type-only line is dotted (1 5 / 1,5) and carries no highlight; the runtime cycle is highlighted', async () => {
    const p = await imports('type-only-cycles', TYPE_ONLY_FILES, { engine });
    const used = engine === 'graphviz' ? 'graphviz' : 'elk';
    expect(p.render.engine).toBe(used);
    expect(edgeGroups(p.svg)).toHaveLength(4);
    const dotted = edgesWithToken(p.svg, 'draw_style_dotted');
    expect(dotted).toHaveLength(1);
    const d = dotted[0]!;
    expect(dashOf(d.html)).toContain(used === 'elk' ? '1 5' : '1,5');
    expect(d.classes).not.toContain('draw_emph_highlight');
    expect(d.html).not.toContain(HIGHLIGHT_COLOUR);
    // the two edges of the runtime cycle are highlighted, the other edge is not
    const highlighted = edgesWithToken(p.svg, 'draw_emph_highlight');
    expect(highlighted).toHaveLength(2);
    for (const h of highlighted) expect(h.classes).not.toContain('draw_style_dotted');
  }, 120_000);

  it('the legend tells solid (import) from dotted (type-only); the notes name the highlight and the dotted lines', async () => {
    const p = await imports('type-only-cycles', TYPE_ONLY_FILES, { engine });
    expect(legendKeys(p.svg)).toEqual(['style:solid', 'style:dotted', 'emphasis:highlight']);
    expect(legendEntryText(p.svg, 'style:solid')).toContain('import');
    expect(legendEntryText(p.svg, 'style:dotted')).toContain('type-only');
    expect(notesOf(p.svg)).toBe(
      '1. Highlighted: 1 cycles. 2. Dotted lines are type-only imports, left out of cycle highlighting (2 cycles with them).',
    );
  }, 120_000);
});

describe('around the type-only rules', () => {
  it('detail full restores today: type-only edges count in cycles, nothing dotted, no readable block', async () => {
    const p = await imports('type-only-full', TYPE_ONLY_FILES, {
      detail: 'full',
      engine: 'graphviz',
    });
    expect(p.render.cycles).toBe(2);
    expect(p.render.highlighted).toEqual({ nodes: 4, edges: 4 });
    expect(p.readable).toBeUndefined();
    expect(p.svg).not.toContain('draw_style_dotted');
  }, 120_000);

  it('without cycle highlighting there is no typeOnly block and no cycle note; the dotted style stays', async () => {
    const p = await imports('type-only-nohl', TYPE_ONLY_FILES, { highlightCycles: false });
    expect(p.readable.typeOnly).toBeUndefined();
    expect(p.readable.summary).toBe('not collapsed: under-threshold');
    expect(p.render.highlighted).toEqual({ nodes: 0, edges: 0 });
    expect(edgesWithToken(p.svg, 'draw_style_dotted')).toHaveLength(1);
    expect(notesOf(p.svg)).toBeUndefined();
    expect(legendKeys(p.svg)).toEqual(['style:solid', 'style:dotted']);
  }, 120_000);

  it('a graph with no type-only edge has no typeOnly block, no dotted line and no dotted note', async () => {
    const p = await imports('no-type-only', {
      'a.ts': `import { b } from './b';\nexport const a = 1;\n`,
      'b.ts': `import { a } from './a';\nexport const b = 1;\n`,
    });
    expect(p.readable.typeOnly).toBeUndefined();
    expect(edgesWithToken(p.svg, 'draw_style_dotted')).toHaveLength(0);
    expect(notesOf(p.svg)).toBe('1. Highlighted: 1 cycles.');
    expect(p.readable.summary).toBe('not collapsed: under-threshold');
  }, 120_000);
});

describe('type-only imports that no dotted line stands for', () => {
  it('collapsed with every type-only import sharing a folder pair with a runtime import: the dotted note is absent', async () => {
    // 7 folders of 10 files; d(i)/f0 imports d(i+1)/f0 at runtime and d(i)/f1 imports d(i+1)/f1 as a type: each folder
    // pair has a mixed line, so no line of the collapsed picture is dotted
    const files: Record<string, string> = {};
    for (let d = 0; d < 7; d++)
      for (let k = 0; k < 10; k++) {
        const self = `d${d}/f${k}.ts`;
        const next = (f: number) => tsSpecifier(self, `d${d + 1}/f${f}.ts`);
        const lines: string[] = [];
        if (d < 6 && k === 0) lines.push(`import { v } from '${next(0)}';`);
        if (d < 6 && k === 1) lines.push(`import type { T } from '${next(1)}';`);
        files[self] = `${lines.join('\n')}\nexport const v = ${k};\nexport type T = number;\n`;
      }
    const p = await imports('type-only-mixed', files);
    expect(p.readable.collapsed).toMatchObject({ depth: 1, boxes: 7 });
    expect(edgesWithToken(p.svg, 'draw_style_dotted')).toHaveLength(0);
    expect(legendKeys(p.svg)).not.toContain('style:dotted');
    // the stat keeps the spec's meaning (the graph has type-only edges); nothing drawn is ignored
    expect(p.readable.typeOnly).toMatchObject({ edges: 0 });
    expect(notesOf(p.svg) ?? '').not.toContain('Dotted lines');
  }, 120_000);
});

describe.each(['elk', 'graphviz'] as const)('unresolved type-only edge (engine %s)', (engine) => {
  it('is dotted by class but keeps the unresolved dash and colour of a plain unresolved edge', async () => {
    const p = await imports('unresolved-type-only', UNRESOLVED_TYPE_ONLY_FILES, { engine });
    const typeOnlyUnresolved = p.ir.edges.filter(
      (e: any) => e.unresolved === true && e.attrs.typeOnly === true,
    );
    expect(typeOnlyUnresolved).toHaveLength(1); // the fixture does what it claims
    const control = await imports(
      'unresolved-plain',
      {
        'a.ts': `import { X } from './missing';\nimport { b } from './b';\nexport const a = 1;\n`,
        'b.ts': `export const b = 1;\n`,
      },
      { engine },
    );
    expect(edgeGroups(p.svg)).toHaveLength(2);

    const dotted = edgesWithToken(p.svg, 'draw_style_dotted');
    expect(dotted).toHaveLength(1);
    const unresolvedDash = engine === 'elk' ? '5 3' : '5,2';
    const typeOnlyDash = engine === 'elk' ? '1 5' : '1,5';
    expect(dashOf(dotted[0]!.html)).toContain(unresolvedDash);
    expect(dashOf(dotted[0]!.html)).not.toContain(typeOnlyDash);
    expect(dotted[0]!.classes).not.toContain('draw_emph_highlight');

    // the same line drawn for a plain unresolved import: same dash patterns, same stroke colours
    const plain = edgeGroups(control.svg).find((g) => dashOf(g.html).includes(unresolvedDash))!;
    expect(plain).toBeDefined();
    expect(dashOf(dotted[0]!.html)).toEqual(dashOf(plain.html));
    const strokes = (html: string) =>
      [...html.matchAll(/stroke="(#[0-9a-fA-F]{3,8})"/g)].map((m) => m[1]);
    expect(strokes(dotted[0]!.html)).toEqual(strokes(plain.html));
    expect(edgesWithToken(control.svg, 'draw_style_dotted')).toHaveLength(0);
  }, 120_000);

  it('the legend has the unresolved entry only: the type-only line is not a resolved style', async () => {
    const p = await imports('unresolved-type-only', UNRESOLVED_TYPE_ONLY_FILES, { engine });
    expect(legendKeys(p.svg)).toEqual(['unresolved']);
    expect(p.readable.typeOnly).toEqual({ edges: 1, cyclesWithTypeOnly: 0 });
    expect(p.readable.summary).toBe(
      'not collapsed: under-threshold; cycle highlighting ignored 1 type-only edges (0 cycles with them)',
    );
  }, 120_000);
});
