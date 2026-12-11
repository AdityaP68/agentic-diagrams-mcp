// The fork scan: no painter asks "which style is this". Outside src/render/styles/* and src/config.ts, no source file
// under src/render, src/diagrams or src/fs/render reads a `line` flag from a theme or compares a style or theme name
// with "line", "line-light", "line-dark" or "classic". Contract: docs/knowledge/spec/style-registry.md, last bullet of
// "Rendering is unchanged". The scanner is checked against synthetic sources first (positive controls), then run on
// the real tree; the real run fails until the fork is removed, file by file.
import { describe, expect, it } from 'vitest';
import {
  FORK_DIRS,
  FORK_EXEMPT,
  forkFiles,
  LINE_READS_ALLOWED,
  SHAPE_COMPARES_ALLOWED,
  scanForkFiles,
  scanForkFilesUnlisted,
  scanForkSource,
  scanShapeCompares,
  scanShapeFiles,
} from '../helpers/styles.ts';

const scan = (src: string, file = 'src/render/x.ts') => scanForkSource(file, src);

describe('scanner positive controls: what must be found', () => {
  const MUST: [string, string][] = [
    ['reads t.line', 'const l = t.line;'],
    ['reads theme.line in a condition', 'if (theme.line) { draw(); }'],
    ['reads this.t.line in a template', 'const s = `${this.t.line && o.rx >= 6 ? 1 : 2}`;'],
    ['reads m.theme.line', 'const line = m.theme.line;'],
    ['reads theme["line"]', "const l = theme['line'];"],
    ['destructures line', 'const { line } = theme;'],
    ['destructures line with a rename', 'const { line: isLine } = theme;'],
    ['destructures line in a parameter', 'function f({ line }: Theme) { return line; }'],
    ['destructures line in an arrow parameter', 'const f = ({ line: l }: Theme) => l;'],
    ['style === "line"', "if (style === 'line') f();"],
    ['"line" === style', "if ('line' === style) f();"],
    ['getRenderStyle() !== "line"', "if (getRenderStyle() !== 'line') return;"],
    ['current !== "line"', "if (current !== 'line') return job;"],
    ['theme == "line-dark"', "const d = theme == 'line-dark';"],
    ['theme === "line-light"', "if (theme === 'line-light' || theme === 'line-dark') x();"],
    ['style === "classic"', "const c = styleName === 'classic';"],
    ['theme.startsWith("line")', "const l = theme.startsWith('line');"],
    ['name.endsWith("line-dark")', "const l = name.endsWith('line-dark');"],
    ['a list of style names .includes', "const l = ['line-light', 'line-dark'].includes(t);"],
    ['themeName.includes("line-dark")', "const l = themeName.includes('line-dark');"],
    ['switch (style) case "line"', "switch (style) { case 'line': return 1; default: return 2; }"],
    ['switch (theme) case "classic"', "switch (theme) { case 'classic': return 1; }"],
    ['switch (name) case "line-light"', "switch (name) { case 'line-light': return 1; }"],
  ];
  it.each(MUST)('%s', (_name, src) => {
    expect(scan(src).length).toBeGreaterThanOrEqual(1);
  });
  it('declares Theme.line in src/render/theme.ts (interface member and table values)', () => {
    expect(
      scanForkSource('src/render/theme.ts', 'export interface Theme { bg: string; line: boolean }')
        .length,
    ).toBe(1);
    expect(
      scanForkSource(
        'src/render/theme.ts',
        "export const T = { light: { bg: '#fff', line: false } };",
      ).length,
    ).toBe(1);
    // but a property named line elsewhere is a different thing
    expect(scanForkSource('src/diagrams/x.ts', 'export const o = { line: 1 };')).toEqual([]);
  });
  it('reports file and line', () => {
    const hits = scan('const a = 1;\n\nconst b = t.line;\n', 'src/render/foo.ts');
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ file: 'src/render/foo.ts', line: 3 });
  });
});

describe('scanner positive controls: what must not be found', () => {
  const ALLOWED: [string, string][] = [
    ['drawing a line: c.line(...)', 'c.line(0, 0, 10, 10, { stroke: t.edge });'],
    ['drawing a line: doc.line(...)', 'doc.line(a, b, 1, 2, 3, 4, { rel: "next" });'],
    ['drawing a line: this.line(...)', 'this.line(1, 2, 3, 4);'],
    ['a legend sample type', "if (s.t === 'line') draw(s);"],
    ['a chart kind', "const k = { kind: 'line', id: 'line' };"],
    ['a kind compare', "if (spec.kind === 'line') f();"],
    ['a local called line', 'const line = 3; const x = line + 1;'],
    ['a parameter called line', 'const snap = (v: number, line: boolean) => (line ? v : v + 1);'],
    ['a variant name', "const base = t.endsWith('dark') ? 'dark' : 'light';"],
    ['a token read', "const p = tokens.shape.node === 'pill';"],
    ['a layout token', 'const e = tokens.layout.preferElk;'],
    ['a string that only mentions it', "const s = 'the line style';"],
    ['a comment', "// style === 'line' and theme.line are old forks\nconst a = 1;"],
    ['theme names that are not style names', "const d = theme === 'dark' || theme === 'light';"],
    ['classic in an object key', 'const o = { classic: 1 };'],
  ];
  it.each(ALLOWED)('%s', (_name, src) => {
    expect(scan(src)).toEqual([]);
  });
});

describe('what is scanned', () => {
  const files = forkFiles();
  it('covers src/render, src/diagrams and src/fs/render', () => {
    expect(FORK_DIRS).toEqual(['src/render', 'src/diagrams', 'src/fs/render']);
    for (const f of [
      'src/render/dot.ts',
      'src/render/elk.ts',
      'src/render/model.ts',
      'src/render/style.ts',
      'src/render/theme.ts',
      'src/render/index.ts',
      'src/render/draw/frame.ts',
      'src/render/draw/tokens.ts',
      'src/render/m5/kit.ts',
      'src/diagrams/common.ts',
      'src/diagrams/chart-common.ts',
      'src/diagrams/chart-grid.ts',
      'src/fs/render/treemap.ts',
      'src/fs/render/sunburst.ts',
    ])
      expect(files, f).toContain(f);
    expect(files.length).toBeGreaterThan(50);
  });
  it('exempts only src/render/styles/* and src/config.ts', () => {
    expect(FORK_EXEMPT('src/render/styles/registry.ts')).toBe(true);
    expect(FORK_EXEMPT('src/render/styles/classic.ts')).toBe(true);
    expect(FORK_EXEMPT('src/config.ts')).toBe(true);
    expect(FORK_EXEMPT('src/render/style.ts')).toBe(false);
    expect(FORK_EXEMPT('src/render/styles.ts')).toBe(false);
    expect(FORK_EXEMPT('src/render/theme.ts')).toBe(false);
    expect(FORK_EXEMPT('src/diagrams/styles/x.ts')).toBe(false);
    expect(files.some((f) => f.startsWith('src/render/styles/'))).toBe(false);
  });
});

describe('the real tree', () => {
  it('every LINE_READS_ALLOWED entry has a reason and still matches a read (no stale entry)', () => {
    const found = scanForkFiles().map((h) => `${h.file}: ${h.text}`);
    for (const a of LINE_READS_ALLOWED) {
      expect(a.reason.length, a.text).toBeGreaterThan(10);
      expect(found, 'stale entry in LINE_READS_ALLOWED').toContain(`${a.file}: ${a.text}`);
    }
  });
  it('has no read of a line flag and no comparison with a style or theme name outside the registry', () => {
    const hits = scanForkFilesUnlisted();
    expect(
      hits.map((h) => `${h.file}:${h.line} ${h.why}: ${h.text}`),
      'every painter reads tokens, none asks which style it is',
    ).toEqual([]);
  });
});

// ---- shape tokens: a compare of shape.* still selects a whole look bundle, so each one is listed -------------------
// `shape.node === 'pill'` selects unfilled nodes and open arrowheads, `shape.group === 'dotted'` the group title band
// and the tile stroke: the painters still read the one-word token where they should read explicit tokens (`node.fill`,
// `arrow`, `tile.stroke`, `group.title`; the shapes-and-ends milestone, docs/decisions.md). Until then a NEW compare of a
// `shape.*` token outside the allowed list fails: write an explicit token instead.
describe('shape.* compares: only the listed ones', () => {
  const shape = (src: string, file = 'src/render/x.ts') => scanShapeCompares(file, src);
  it.each([
    ['=== a string', "if (t.tokens.shape.node === 'pill') draw();"],
    ['!== a string', "const f = k.shape.group !== 'solid';"],
    ['the string on the left', "const f = 'round' === k.shape.edgeCorner;"],
    ['== and !=', "if (k.shape.node == 'rect' || k.shape.node != 'pill') draw();"],
    ['a switch case', "switch (k.shape.node) { case 'pill': draw(); break; }"],
    ['element access', "if (k['shape'].node === 'pill') draw();"],
    ['includes on a list', "if (['pill', 'rect'].includes(k.shape.node)) draw();"],
  ])('finds %s', (_n, src) => {
    expect(shape(src).length).toBeGreaterThan(0);
  });
  it.each([
    ['a read that is not a compare', 'const kind = k.shape.node; draw(kind);'],
    ['a radius compare', 'if (k.radius.node === 0) draw();'],
    ['a comment', "// k.shape.node === 'pill'"],
    ['a string', 'const s = "k.shape.node === \'pill\'";'],
  ])('does not find %s', (_n, src) => {
    expect(shape(src)).toEqual([]);
  });
  it('reports the file, the line and the compare text', () => {
    const [h] = shape("const a = 1;\nif (k.shape.node === 'pill') draw();");
    expect(h).toMatchObject({ file: 'src/render/x.ts', line: 2 });
    expect(h!.text).toBe("k.shape.node === 'pill'");
  });
  it('a compare in the real tree that is not on the allowed list fails; a listed one that is gone is stale', () => {
    const found = scanShapeFiles().map((h) => `${h.file}: ${h.text}`);
    const allowed = SHAPE_COMPARES_ALLOWED.map((a) => `${a.file}: ${a.text}`);
    expect(
      found.filter((x) => !allowed.includes(x)),
      'new compare of a shape.* token: add an explicit token instead (docs/decisions.md, shapes-and-ends)',
    ).toEqual([]);
    expect(
      allowed.filter((x) => !found.includes(x)),
      'stale entry in SHAPE_COMPARES_ALLOWED',
    ).toEqual([]);
  });
  it('the allowed list is empty: every look is an explicit token read as a value', () => {
    expect(SHAPE_COMPARES_ALLOWED).toEqual([]);
  });
  it.each([
    ['node.fill', "if (k.node.fill === 'outline') draw();"],
    ['arrow', "if (k.arrow === 'open') draw();"],
    ['group.title', "switch (k.group.title) { case 'band': draw(); break; }"],
    ['tile.stroke', "const s = k.tile.stroke !== 'page';"],
  ])('finds a compare of %s', (_n, src) => {
    expect(shape(src).length).toBeGreaterThan(0);
  });
  it('a compare added to any scanned file is caught and not excused by an allowed list', () => {
    const hits = shape("const z = k.shape.edgeCorner === 'sharp';\n", 'src/render/elk.ts');
    expect(hits.map((h) => h.text)).toEqual(["k.shape.edgeCorner === 'sharp'"]);
  });
  it('the vocabulary files of the shapes and the ends are the only exemption of this scan', () => {
    const files = forkFiles();
    expect(files).toContain('src/render/elk.ts');
    // they hold the switch over Shape and End; the scan skips them (and only them) on purpose
    const hits = scanShapeFiles().map((h) => h.file);
    expect(hits).not.toContain('src/render/draw/shapes.ts');
    expect(hits).not.toContain('src/render/draw/ends.ts');
  });
});
