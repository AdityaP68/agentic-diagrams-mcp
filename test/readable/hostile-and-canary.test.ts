// Spec test list 16 and 17: a hostile analyzed-folder name and hostile folder names give a well-formed SVG, a PNG and
// escaped text (the title is cut with an ellipsis); text from source files (a unique canary in comments, string
// literals and default values) never reaches the picture, the summary or the notes.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PNG_SIG, cp, hostileCodePoints, pngSize } from '../helpers/draw.ts';
import { parseXml } from '../helpers/m5bb-svg.ts';
import {
  canaryFiles,
  hostileRootNames,
  refusedRootNames,
  linkedTree,
  notesOf,
  oneFolderFiles,
  openWorkspace,
  pictureOf,
  smallFiles,
  takeawayOf,
  tinyFilesFor,
  titleOf,
  typesProjectFiles,
  type Picture,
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

/** Well-formed SVG (the tiny XML reader throws on malformed input or illegal characters), a real PNG, nothing hostile. */
function expectSafe(p: Picture): void {
  expect(() => parseXml(p.svg)).not.toThrow();
  expect(hostileCodePoints(p.svg, true)).toEqual([]);
  expect(p.svg).not.toContain('<script');
  expect(p.svg).not.toContain('<![CDATA[');
  expect(p.svg).not.toContain(']]>');
  expect(p.svg).not.toContain('-->');
  expect(p.png, 'PNG').toBeDefined();
  expect(p.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
  const { w, h } = pngSize(p.png!);
  expect(w).toBeGreaterThan(0);
  expect(h).toBeGreaterThan(0);
}

describe('hostile analyzed-folder name (spec test 16)', () => {
  it.each([
    ['not collapsed', smallFiles, undefined],
    ['collapsed', () => oneFolderFiles(61), 1],
  ] as const)(
    'C1 controls, U+061C, a tag character and markup: %s',
    async (_label, files, depth) => {
      const p = await imports(hostileRootNames.mixed, files());
      expectSafe(p);
      const title = titleOf(p.svg)!;
      // invisible characters become spaces, the markup stays as (escaped) text
      expect(
        title.startsWith(`Imports${depth === undefined ? '' : ` (depth ${depth})`}: evil`),
      ).toBe(true);
      expect(title).toContain('<script>');
      expect(hostileCodePoints(title, true)).toEqual([]);
      expect(
        [...title].some((c) => c.codePointAt(0)! >= 0xe0000 && c.codePointAt(0)! <= 0xe007f),
      ).toBe(false);
      if (depth === undefined) expect(p.readable.notCollapsed).toBe('under-threshold');
      expect(p.svg).toContain('&lt;script&gt;');
    },
    240_000,
  );

  it.each([
    ['not collapsed', smallFiles, undefined],
    ['collapsed', () => oneFolderFiles(61), 1],
  ] as const)(
    'a 200 code point name is cut with an ellipsis: %s',
    async (_label, files, depth) => {
      const p = await imports(hostileRootNames.long, files());
      expectSafe(p);
      const title = titleOf(p.svg)!;
      // the facts (tool word, depth) come first: only the root name is ever cut
      expect(title.startsWith(`Imports${depth === undefined ? '' : ` (depth ${depth})`}: y`)).toBe(
        true,
      );
      expect(title).toContain(cp(0x2026));
      expect(title).not.toMatch(/y{61,}/);
      if (depth !== undefined) expect(p.readable.collapsed.depth).toBe(depth);
    },
    240_000,
  );

  it('a name that is empty after cleaning gives the word alone', async () => {
    const p = await imports(hostileRootNames.onlyInvisible, smallFiles());
    expectSafe(p);
    expect(titleOf(p.svg)).toBe('Imports');
  }, 240_000);

  it('the same holds for calls and types', async () => {
    const calls = pictureOf(
      await ws.run('analyze_calls', {
        path: ws.tree(hostileRootNames.mixed, tinyFilesFor('analyze_calls')),
        render: true,
        preview: false,
      }),
    );
    expectSafe(calls);
    expect(titleOf(calls.svg)!.startsWith('Calls: evil')).toBe(true);
    const types = pictureOf(
      await ws.run('analyze_types', {
        path: ws.tree(hostileRootNames.mixed, tinyFilesFor('analyze_types')),
        render: true,
        preview: false,
      }),
    );
    expectSafe(types);
    expect(titleOf(types.svg)!.startsWith('Types: evil')).toBe(true);
  }, 240_000);

  it.each(Object.entries(refusedRootNames))(
    'C0, DEL, bidi, line separator and zero-width characters in the path are refused (%s): no title can carry them',
    async (_k, name) => {
      const root = ws.tree(name, smallFiles());
      for (const tool of ['analyze_imports', 'analyze_calls', 'analyze_types']) {
        const r = await ws.run(tool, { path: root, render: true });
        expect(r.isError).toBe(true);
        expect(r.structuredContent.error.code).toBe('PATH_DENIED');
      }
    },
    120_000,
  );
});

describe('hostile folder names inside the tree (spec test 16)', () => {
  const HOSTILE_DIRS = [
    '<script>x',
    'a&b"c',
    ']]>',
    '-->',
    '<!--x',
    ` lead${cp(0x202e)}rtl`,
    `ctl${cp(1)}${cp(0x1b)}x`,
    `ls${cp(0x2028)}x`,
    '<img src=x onerror=y>',
  ];
  const files = () =>
    linkedTree([
      ...Array.from(
        { length: 62 },
        (_, i) => [`d${String(i).padStart(2, '0')}`, 1] as [string, number],
      ),
      ...HOSTILE_DIRS.map((d) => [d, 1] as [string, number]),
    ]);

  it('a collapsed picture draws them escaped and cleaned: well-formed SVG, PNG, no hostile code points', async () => {
    const p = await imports('hostile-dirs', files());
    expectSafe(p);
    expect(p.readable.collapsed).toBeDefined();
    expect(titleOf(p.svg)).toMatch(/^Imports \(depth 1\): hostile-dirs$/);
  }, 240_000);

  it('the same names in a picture that is not collapsed', async () => {
    const small = linkedTree(HOSTILE_DIRS.map((d) => [d, 2] as [string, number]));
    const p = await imports('hostile-dirs-small', small);
    expectSafe(p);
    expect(p.readable.notCollapsed).toBe('under-threshold');
  }, 240_000);
});

describe('canary: file text never reaches the picture (spec test 17)', () => {
  const CANARY = 'ZQXCANARY7f3a9c1e';
  const everything = (p: Picture): string[] => {
    const out = [
      p.svg,
      JSON.stringify(p.render),
      titleOf(p.svg) ?? '',
      takeawayOf(p.svg) ?? '',
      notesOf(p.svg) ?? '',
    ];
    for (const f of p.render.files) if (f.kind !== 'png') out.push(readFileSync(f.path, 'utf8'));
    return out;
  };
  const expectClean = (p: Picture) => {
    expect(p.render.status).toBe('rendered');
    for (const text of everything(p))
      expect(text.toLowerCase()).not.toContain(CANARY.toLowerCase());
    expect(p.png!.includes(Buffer.from(CANARY))).toBe(false);
  };
  it('imports, not collapsed: a comment and a string literal carrying the canary', async () => {
    const p = await imports('canary-small', canaryFiles(CANARY));
    expectClean(p);
    expect(p.readable.notCollapsed).toBe('under-threshold');
  }, 240_000);

  it('imports, collapsed: the canary in 70 files', async () => {
    const files = oneFolderFiles(70);
    for (const k of Object.keys(files))
      files[k] = `// ${CANARY}_comment\nconst s = "${CANARY}_literal";\n${files[k]}`;
    const p = await imports('canary-big', files);
    expect(p.readable.collapsed).toBeDefined();
    expectClean(p);
  }, 240_000);

  it('calls and types', async () => {
    const calls = pictureOf(
      await ws.run('analyze_calls', {
        path: ws.tree('canary-calls', canaryFiles(CANARY)),
        render: true,
        preview: false,
      }),
    );
    expectClean(calls);
    const types = pictureOf(
      await ws.run('analyze_types', {
        path: ws.tree('canary-types', canaryFiles(CANARY)),
        render: true,
        preview: false,
      }),
    );
    expectClean(types);
    const bigTypes = typesProjectFiles();
    for (const k of Object.keys(bigTypes))
      bigTypes[k] = `// ${CANARY}\n${bigTypes[k]!.replace('{ ', `{ x = "${CANARY}"; `)}`;
    const collapsed = pictureOf(
      await ws.run('analyze_types', {
        path: ws.tree('canary-types-big', bigTypes),
        render: true,
        preview: false,
      }),
    );
    expect(collapsed.readable.collapsed).toBeDefined();
    expectClean(collapsed);
  }, 240_000);
});
