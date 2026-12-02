/* eslint-disable @typescript-eslint/no-explicit-any */
// Fixtures and readers for the readable code graph tests (contract: docs/knowledge/spec/readable-code-graphs.md).
// Everything is synthetic (no external packages, no randomness: a seeded generator and fixed lists), written to a
// temp folder that is the server's read root. The readers work on the tool result, the saved IR and the drawn SVG as
// plain data, so every expectation here comes from the spec's rules, not from the implementation.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { expect } from 'vitest';
import {
  callTool,
  cp,
  edgeGroups,
  frameGroup,
  groupsWith,
  nodeGroups,
  sliceGroup,
  startServer,
  textOf,
  type Server,
} from './draw.ts';

export { callTool, cp, edgeGroups, errorOf, groupsWith, nodeGroups, textOf } from './draw.ts';

export const THRESHOLD = 60;

// ---------- workspace: one server whose read root is a fresh temp folder -----------------------------------------

export interface Workspace {
  base: string;
  server: Server;
  /** Writes `files` (relative POSIX paths) under `<base>/<name>` and returns that folder (the analyzed root). */
  tree(name: string, files: Record<string, string>): string;
  /** Calls a tool; a tool error comes back as a result with `isError`, a transport failure throws. */
  run(tool: string, args: Record<string, unknown>): Promise<any>;
  close(): Promise<void>;
}

export async function openWorkspace(env: Record<string, string> = {}): Promise<Workspace> {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'readable-')));
  const server = await startServer({ DIAGRAM_MCP_READ_ROOTS: base, ...env });
  return {
    base,
    server,
    tree(name, files) {
      const root = join(base, name);
      rmSync(root, { recursive: true, force: true });
      mkdirSync(root, { recursive: true });
      for (const [rel, data] of Object.entries(files)) {
        const p = join(root, ...rel.split('/'));
        mkdirSync(dirname(p), { recursive: true });
        writeFileSync(p, data);
      }
      return root;
    },
    run: (tool, args) => callTool(server, tool, args, 240_000),
    async close() {
      await server.close();
      rmSync(base, { recursive: true, force: true });
    },
  };
}

// ---------- deterministic generators ----------------------------------------------------------------------------

/** Small seeded generator (LCG): the same seed always gives the same sequence. */
export function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const pad = (n: number, w = 2): string => String(n).padStart(w, '0');

/** Relative TypeScript specifier from the file `from` to the file `to` (both POSIX paths, `.ts` dropped). */
export function tsSpecifier(from: string, to: string): string {
  const rel = posix.relative(posix.dirname(from), to.replace(/\.ts$/, ''));
  return rel.startsWith('.') ? rel : `./${rel}`;
}

type Link = { to: string; mode: 'value' | 'type' | 'both' };
function tsSource(self: string, idx: number, links: Link[]): string {
  const lines: string[] = [];
  links.forEach((l, k) => {
    const spec = tsSpecifier(self, l.to);
    if (l.mode === 'value') lines.push(`import { value_${k} } from '${spec}';`);
    else if (l.mode === 'type') lines.push(`import type { Shape_${k} } from '${spec}';`);
    else {
      lines.push(`import { value_${k} } from '${spec}';`);
      lines.push(`import type { Shape_${k} } from '${spec}';`);
    }
  });
  return `${lines.join('\n')}${lines.length ? '\n' : ''}export const value_self = ${idx};\n`;
}

/**
 * Nest-shaped TypeScript tree: packages/<pkg>/<a>/<b>/*.ts, 6 packages x 4 x 3 folders, 252 files, relative imports
 * only (so no external package nodes and every IR edge is drawn), type-only and doubled imports included, one
 * runtime cycle and one cycle that exists only through `import type` across packages.
 * Folder depths: 4 segments hold 72 folders, 3 segments hold 24, so the deepest depth under 60 boxes is 3.
 */
export const NEST_PACKAGES = [
  'common',
  'core',
  'microservices',
  'websockets',
  'testing',
  'platform-express',
];
const NEST_A = ['decorators', 'interfaces', 'services', 'utils'];
const NEST_B = ['http', 'internal', 'enums'];
const NEST_NAMES = ['alpha', 'beta', 'gamma', 'delta'];
export function nestShapeFiles(): Record<string, string> {
  const paths: string[] = [];
  const pkgOf: number[] = [];
  NEST_PACKAGES.forEach((p, pi) =>
    NEST_A.forEach((a, ai) =>
      NEST_B.forEach((b, bi) => {
        const count = 3 + ((pi + ai + bi) % 2);
        for (let k = 0; k < count; k++) {
          paths.push(`packages/${p}/${a}/${b}/${NEST_NAMES[k]}.ts`);
          pkgOf.push(pi);
        }
      }),
    ),
  );
  const rnd = lcg(250);
  const links = new Map<number, Link[]>();
  const add = (i: number, j: number, mode: Link['mode']) => {
    if (i === j) return;
    const list = links.get(i) ?? [];
    if (list.some((l) => l.to === paths[j])) return;
    list.push({ to: paths[j]!, mode });
    links.set(i, list);
  };
  const modeOf = (): Link['mode'] => {
    const r = rnd();
    return r < 0.15 ? 'type' : r < 0.27 ? 'both' : 'value';
  };
  paths.forEach((_, i) => {
    // imports only point to earlier files (no accidental cycles), except the two explicit cycles below
    if (i > 0 && dirname(paths[i]!) === dirname(paths[i - 1]!)) add(i, i - 1, modeOf());
    const samePkg = paths.map((_, j) => j).filter((j) => j < i && pkgOf[j] === pkgOf[i]);
    if (samePkg.length) add(i, samePkg[Math.floor(rnd() * samePkg.length)]!, modeOf());
    if (i > 0 && rnd() < 0.4) add(i, Math.floor(rnd() * i), modeOf());
  });
  const idx = (p: string) => paths.indexOf(p);
  // runtime cycle across packages
  const c1 = idx('packages/common/decorators/http/alpha.ts');
  const c2 = idx('packages/core/services/internal/alpha.ts');
  add(c1, c2, 'value');
  add(c2, c1, 'value');
  // a cycle that exists only through `import type`
  const t1 = idx('packages/microservices/utils/enums/alpha.ts');
  const t2 = idx('packages/websockets/utils/enums/alpha.ts');
  add(t1, t2, 'value');
  add(t2, t1, 'type');
  const files: Record<string, string> = {};
  paths.forEach((p, i) => (files[p] = tsSource(p, i, links.get(i) ?? [])));
  return files;
}

/**
 * Fastapi-shaped Python package: fastapi/ with __init__.py, subpackages security, dependencies, openapi (with a
 * models subpackage), middleware; about 120 modules; absolute (`from fastapi.x.y import n`) and relative
 * (`from .y import n`, `from ..x.y import n`, `from . import y`) imports, none to the standard library.
 * Folder depths: 3 segments (openapi/models) at most, so the deepest depth under 60 boxes is 3.
 */
const PY_PACKAGES: [string, number][] = [
  ['fastapi', 40],
  ['fastapi/security', 14],
  ['fastapi/dependencies', 14],
  ['fastapi/openapi', 18],
  ['fastapi/openapi/models', 18],
  ['fastapi/middleware', 12],
];
export function fastapiShapeFiles(): Record<string, string> {
  const mods: { dir: string; name: string }[] = [];
  for (const [dir, n] of PY_PACKAGES)
    for (let i = 0; i < n; i++) mods.push({ dir, name: `${dir.split('/').pop()}_${pad(i)}` });
  const rnd = lcg(120);
  const files: Record<string, string> = {};
  const importLine = (
    from: { dir: string; name: string },
    to: { dir: string; name: string },
    mode: number,
  ) => {
    const target = [...to.dir.split('/'), to.name];
    const own = from.dir.split('/');
    if (mode === 0) return `from ${target.join('.')} import ${to.name}`;
    let common = 0;
    while (common < own.length && common < target.length - 1 && own[common] === target[common])
      common++;
    const dots = '.'.repeat(own.length - common + 1);
    const rest = target.slice(common);
    if (mode === 2 && rest.length === 1 && common === own.length) return `from . import ${to.name}`;
    return `from ${dots}${rest.join('.')} import ${to.name}`;
  };
  mods.forEach((m, i) => {
    const lines: string[] = [];
    const seen = new Set<number>();
    const want = 2 + Math.floor(rnd() * 2);
    for (let k = 0; k < want; k++) {
      const j = Math.floor(rnd() * mods.length);
      if (j === i || seen.has(j)) continue;
      seen.add(j);
      lines.push(importLine(m, mods[j]!, Math.floor(rnd() * 3)));
    }
    files[`${m.dir}/${m.name}.py`] =
      `${lines.join('\n')}\n\n\ndef ${m.name}_main():\n    return ${i}\n`;
  });
  for (const [dir] of PY_PACKAGES) {
    const first = mods.find((m) => m.dir === dir)!;
    files[`${dir}/__init__.py`] = `from .${first.name} import ${first.name}_main\n`;
  }
  return files;
}

/**
 * A tree of folders with `count` files each: file k imports file k-1 of its folder, and the first file of each folder
 * imports the first file of the previous folder (so boxes are linked) and, in the first folder with two or more
 * files, imports one target twice (an edge with `attrs.count` 2). `extra` appends raw lines to a file.
 * A folder named '' puts its files in the analyzed root.
 */
export function linkedTree(
  dirs: [string, number][],
  extra: Record<string, string[]> = {},
): Record<string, string> {
  const path = (dir: string, k: number) => `${dir ? `${dir}/` : ''}f${pad(k)}.ts`;
  const files: Record<string, string> = {};
  let prevDir: string | undefined;
  let doubled = false;
  for (const [dir, count] of dirs) {
    for (let k = 0; k < count; k++) {
      const self = path(dir, k);
      const lines: string[] = [];
      if (k > 0) lines.push(`import { value_a } from '${tsSpecifier(self, path(dir, k - 1))}';`);
      if (k === 0 && prevDir !== undefined)
        lines.push(`import { value_a } from '${tsSpecifier(self, path(prevDir, 0))}';`);
      if (k === 1 && !doubled) {
        doubled = true;
        lines.push(`import { value_b } from '${tsSpecifier(self, path(dir, 0))}';`);
      }
      lines.push(...(extra[self] ?? []));
      files[self] =
        `${lines.join('\n')}${lines.length ? '\n' : ''}export const value_self = ${k};\n`;
    }
    prevDir = dir;
  }
  return files;
}

export interface RandomShape {
  tops: number;
  subs: number;
  perLeaf: number;
  roots: number;
  edges: [number, number, number][];
}
/** A tree of `tops` folders (each with `subs` subfolders when subs > 0), `perLeaf` files per leaf folder and `roots` root files; edges are index pairs taken modulo the file count. */
export function randomTreeFiles(s: RandomShape): Record<string, string> {
  const paths: string[] = [];
  for (let k = 0; k < s.roots; k++) paths.push(`r${pad(k)}.ts`);
  for (let t = 0; t < s.tops; t++)
    for (let u = 0; u < Math.max(s.subs, 1); u++)
      for (let k = 0; k < s.perLeaf; k++)
        paths.push(`${s.subs > 0 ? `t${t}/u${u}` : `t${t}`}/f${pad(k)}.ts`);
  const links = new Map<number, Link[]>();
  const modes: Link['mode'][] = ['value', 'type', 'both'];
  for (const [a, b, m] of s.edges) {
    const i = a % paths.length;
    const j = b % paths.length;
    if (i === j) continue;
    const list = links.get(i) ?? [];
    if (list.some((l) => l.to === paths[j])) continue;
    list.push({ to: paths[j]!, mode: modes[m % 3]! });
    links.set(i, list);
  }
  const files: Record<string, string> = {};
  paths.forEach((p, i) => (files[p] = tsSource(p, i, links.get(i) ?? [])));
  return files;
}

/** Few files in three folders: not collapsed (3 + 2 + 2 files). Has one edge with count 2. */
export const smallFiles = (): Record<string, string> =>
  linkedTree([
    ['src', 3],
    ['lib', 2],
    ['test', 2],
  ]);

/** 61 files, depth 3 gives 61 boxes (21 folders with two leaf folders, 19 with one), depth 2 gives 40. */
export function depthChoiceFiles(): Record<string, string> {
  const dirs: [string, number][] = [];
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 5; j++) {
      const n = i * 5 + j;
      dirs.push([`p${i}/q${j}/r0`, 1]);
      if (n < 21) dirs.push([`p${i}/q${j}/r1`, 1]);
    }
  return linkedTree(dirs);
}
/**
 * 70 top-level folders with one file each: over 60 boxes at every depth. A chain (each file imports the one before it), so
 * the picture is narrow and the frame's 3-line takeaway has to hold the whole text (the over-threshold advice comes first).
 */
export function overThresholdFiles(): Record<string, string> {
  const files: Record<string, string> = {};
  for (let i = 0; i < 70; i++) {
    const self = `d${pad(i)}/s/f00.ts`;
    const link =
      i > 0 ? `import { value_a } from '${tsSpecifier(self, `d${pad(i - 1)}/s/f00.ts`)}';\n` : '';
    files[self] = `${link}export const value_self = ${i};\n`;
  }
  return files;
}
/** 61 files in one folder, no subfolders. */
export const oneFolderFiles = (n = 61): Record<string, string> => linkedTree([['src', n]]);
/** 61 files in the analyzed root: nothing to collapse by. */
export const rootFiles = (n = 61): Record<string, string> => linkedTree([['', n]]);
/** 70 files in 7 folders plus 3 imports of files that do not exist (3 unresolved sink nodes). */
export function unresolvedFiles(): Record<string, string> {
  const dirs: [string, number][] = Array.from({ length: 7 }, (_, i) => [`d${i}`, 10]);
  return linkedTree(dirs, {
    'd0/f00.ts': [`import { x } from './missing-a';`],
    'd1/f03.ts': [`import { y } from '../nowhere/missing-b';`],
    'd2/f05.ts': [`import { z } from './missing-c';`],
  });
}

/** A runtime cycle (a, b) and a cycle that exists only through `import type` (c, d). */
export const TYPE_ONLY_FILES: Record<string, string> = {
  'a.ts': `import { b } from './b';\nexport const a = 1;\n`,
  'b.ts': `import { a } from './a';\nexport const b = 2;\n`,
  'c.ts': `import { d } from './d';\nexport type C = number;\n`,
  'd.ts': `import type { C } from './c';\nexport const d = 1;\n`,
};
/** A type-only import of a file that does not exist, next to a normal import. */
export const UNRESOLVED_TYPE_ONLY_FILES: Record<string, string> = {
  'a.ts': `import type { X } from './missing';\nimport { b } from './b';\nexport const a = 1;\n`,
  'b.ts': `export const b = 1;\n`,
};

/** Calls: 9 files x 8 functions (a chain, recursion, cross-file calls) and a class with two methods. */
export function callsProjectFiles(): Record<string, string> {
  const files: Record<string, string> = {};
  for (let m = 0; m < 9; m++) {
    const lines: string[] = [];
    if (m > 0) lines.push(`import { m${m - 1}_f0 } from './m${m - 1}';`);
    for (let f = 0; f < 8; f++) {
      const body: string[] = [];
      if (f < 7) body.push(`m${m}_f${f + 1}();`);
      if (f === 3) body.push(`m${m}_f3();`); // recursion
      if (f === 7 && m > 0) body.push(`m${m - 1}_f0();`);
      lines.push(`export function m${m}_f${f}() { ${body.join(' ')} }`);
    }
    if (m === 1)
      lines.push(`export class Svc { run() { m1_f0(); this.stop(); } stop() { m1_f1(); } }`);
    files[`src/m${m}.ts`] = `${lines.join('\n')}\n`;
  }
  return files;
}
/** Calls: three functions in one file that call 62 functions that exist nowhere (unresolved sinks). */
export function callsUnresolvedFiles(): Record<string, string> {
  const calls = Array.from({ length: 62 }, (_, i) => `missing_${pad(i)}();`);
  const lines = [
    `export function first() { ${calls.slice(0, 21).join(' ')} second(); }`,
    `export function second() { ${calls.slice(21, 42).join(' ')} third(); }`,
    `export function third() { ${calls.slice(42).join(' ')} }`,
  ];
  return { 'src/only.ts': `${lines.join('\n')}\n` };
}
/** Calls: 61 functions in one file (one group). */
export function callsOneFileFiles(): Record<string, string> {
  const lines = Array.from(
    { length: 61 },
    (_, i) => `export function fn_${pad(i)}() { ${i < 60 ? `fn_${pad(i + 1)}();` : ''} }`,
  );
  return { 'only.ts': `${lines.join('\n')}\n` };
}

/** Types: 8 folders x 9 classes (one file each): inheritance inside a folder, one association across folders. */
export function typesProjectFiles(): Record<string, string> {
  const files: Record<string, string> = {};
  for (let d = 0; d < 8; d++)
    for (let c = 0; c < 9; c++) {
      const self = `t${d}/C${pad(c)}.ts`;
      const lines: string[] = [];
      let head = `export class T${d}_C${pad(c)}`;
      if (c > 0) {
        lines.push(`import { T${d}_C${pad(c - 1)} } from './C${pad(c - 1)}';`);
        head += ` extends T${d}_C${pad(c - 1)}`;
      }
      let body = '';
      if (c === 0 && d > 0) {
        lines.push(`import { T${d - 1}_C00 } from '../t${d - 1}/C00';`);
        body = `link: T${d - 1}_C00; other: T${d - 1}_C00;`;
      }
      files[self] = `${lines.join('\n')}\n${head} { ${body} }\n`;
    }
  return files;
}
/** Types: 61 classes in the analyzed root (no folder, so no group in folder mode). */
export function typesRootFiles(n = 61): Record<string, string> {
  const files: Record<string, string> = {};
  for (let c = 0; c < n; c++) {
    const lines: string[] = [];
    let head = `export class R${pad(c)}`;
    if (c > 0) {
      lines.push(`import { R${pad(c - 1)} } from './r${pad(c - 1)}';`);
      head += ` extends R${pad(c - 1)}`;
    }
    files[`r${pad(c)}.ts`] = `${lines.join('\n')}\n${head} { }\n`;
  }
  return files;
}

/** Sources that all carry the canary in a comment and in a string literal. */
export function canaryFiles(canary: string): Record<string, string> {
  const body = (name: string, extra = '') =>
    `// ${canary}_comment\nconst secret_${name} = "${canary}_literal";\n${extra}export function ${name}() { return secret_${name}; }\n`;
  return {
    'src/a.ts': body('alpha', `import { beta } from './b';\n`),
    'src/b.ts': body('beta', `import { gamma } from '../lib/c';\n`),
    'lib/c.ts': body('gamma', `import type { Shape } from '../src/a';\n`),
    'lib/d.ts': `export class Box { size = "${canary}_default"; // ${canary}_member\n  grow() { return 1; } }\n`,
  };
}

// ---------- reading the results ---------------------------------------------------------------------------------

export interface Picture {
  /** structuredContent of the tool result */
  sc: any;
  render: any;
  /** render.readable (undefined under detail "full") */
  readable: any;
  svg: string;
  png: Buffer | undefined;
  /** file names (not paths) of the render files, sorted */
  names: string[];
  /** the saved IR as parsed JSON and as text */
  ir: any;
  irText: string;
}

/** Reads the files named in a tool result; throws a readable message when the call failed. */
export function pictureOf(r: any): Picture {
  if (r.isError) throw new Error(`tool error: ${JSON.stringify(r.structuredContent?.error)}`);
  const sc = r.structuredContent;
  const files: any[] = sc.render?.files ?? [];
  const svgFile = files.find((f) => f.kind === 'svg');
  const pngFile = files.find((f) => f.kind === 'png');
  // the code tools report the saved IR as `graphFile`, the pipeline tools (schema, infra, ...) as `ir`
  const irPath: string | undefined = sc.graphFile?.path ?? sc.ir?.path;
  const irText = irPath ? readFileSync(irPath, 'utf8') : '';
  return {
    sc,
    render: sc.render,
    readable: sc.render?.readable,
    svg: svgFile ? readFileSync(svgFile.path, 'utf8') : '',
    png: pngFile ? readFileSync(pngFile.path) : undefined,
    names: files.map((f) => String(f.path).split('/').pop()!).sort(),
    ir: irText ? JSON.parse(irText) : undefined,
    irText,
  };
}

/** Weight of an edge (spec): `attrs.count` when a positive safe integer, else 1. */
export const weightOf = (e: any): number => {
  const c = e?.attrs?.count;
  return Number.isSafeInteger(c) && c > 0 ? c : 1;
};

/**
 * D as the spec defines it, from the saved IR: externals hidden (they are by default), unresolved nodes hidden only
 * when `hideUnresolved` (calls and types hide them unless `renderUnresolved`; imports keep them).
 */
export function drawnPart(
  ir: any,
  opts: { hideUnresolved?: boolean } = {},
): { nodes: any[]; edges: any[] } {
  const hidden = new Set<string>();
  for (const n of ir.nodes) {
    const ext = n.kind === 'package' || n.kind === 'external' || String(n.id).startsWith('ext:');
    const unres = n.kind === 'unresolved' || String(n.id).startsWith('unresolved:');
    if (ext || (opts.hideUnresolved && unres)) hidden.add(n.id);
  }
  return {
    nodes: ir.nodes.filter((n: any) => !hidden.has(n.id)),
    edges: ir.edges.filter((e: any) => !hidden.has(e.source) && !hidden.has(e.target)),
  };
}

/** Count labels of the edges drawn in an SVG: the visible text of each edge group (step badges left out). */
export function edgeLabels(svg: string): string[] {
  return edgeGroups(svg).map((g) => {
    let html = g.html;
    for (const step of groupsWith(html, 'draw_step').reverse())
      html = html.slice(0, step.index) + html.slice(step.index + step.html.length);
    return [...html.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)]
      .map((m) => textOf(m[1]!))
      .join(' ')
      .trim();
  });
}

export const frameText = (svg: string, name: string): string | undefined => {
  const g = frameGroup(svg, name);
  return g === undefined ? undefined : textOf(g);
};
export const titleOf = (svg: string) => frameText(svg, 'frame-title');
export const takeawayOf = (svg: string) => frameText(svg, 'frame-takeaway');
export const notesOf = (svg: string) => frameText(svg, 'frame-notes');
export const legendText = (svg: string) => frameText(svg, 'frame-legend');
export const drawnNodeCount = (svg: string): number => nodeGroups(svg).length;
export const drawnEdgeCount = (svg: string): number => edgeGroups(svg).length;
export { sliceGroup };

// ---------- the spec's templates, as functions -------------------------------------------------------------------

export type Tool = 'imports' | 'calls' | 'types';
const WORD: Record<Tool, string> = { imports: 'Imports', calls: 'Calls', types: 'Types' };
const UNIT: Record<Tool, string> = {
  imports: 'import statements',
  calls: 'call sites',
  types: 'relations',
};
export const titleTemplate = (tool: Tool, root: string, depth?: number): string =>
  `${WORD[tool]}${depth === undefined ? '' : ` (depth ${depth})`}: ${root}`;

export function takeawayTemplate(tool: Tool, rd: any): string | undefined {
  const c = rd.collapsed;
  if (c) {
    const over =
      c.overThreshold === true
        ? tool === 'imports'
          ? 'Over 60 boxes: use collapseDepth or transform_graph focus. '
          : 'Over 60 boxes. '
        : '';
    return `${over}${c.from.nodes} nodes shown as ${c.to.nodes}: ${c.merged} merged into ${c.boxes} boxes; numbers on lines count ${UNIT[tool]}.`;
  }
  return undefined;
}

export function summaryTemplate(rd: any): string {
  const c = rd.collapsed;
  const head = c
    ? `collapsed from ${c.from.nodes} to ${c.to.nodes} nodes (by ${c.by}, depth ${c.depth})`
    : `not collapsed: ${rd.notCollapsed}`;
  const t = rd.typeOnly;
  const tail = t
    ? `; cycle highlighting ignored ${t.edges} type-only edges (${t.cyclesWithTypeOnly} cycles with them)`
    : '';
  return head + tail;
}

/** The notes the spec lists, in order, numbered as the frame numbers them; undefined when there are none. */
export function notesTemplate(render: any, rd: any): string | undefined {
  const notes: string[] = [];
  if (render.cycles > 0) notes.push(`Highlighted: ${render.cycles} cycles.`);
  if (rd.typeOnly && rd.typeOnly.edges > 0)
    notes.push(
      `Dotted lines are type-only imports, left out of cycle highlighting (${rd.typeOnly.cyclesWithTypeOnly} cycles with them).`,
    );
  return notes.length ? notes.map((n, i) => `${i + 1}. ${n}`).join(' ') : undefined;
}

// ---------- shared assertions ------------------------------------------------------------------------------------

/**
 * Everything the spec promises about a collapsed picture: result shape, the two sums, one count label per line,
 * title, takeaway, summary. `hide` says which hidden kinds D leaves out (see drawnPart).
 */
export function expectCollapsedPicture(
  p: Picture,
  o: { tool: Tool; root: string; hideUnresolved?: boolean; expectOver?: boolean },
): any {
  const { render, readable: rd, svg } = p;
  expect(render.status).toBe('rendered');
  expect(rd).toBeDefined();
  expect(rd.threshold).toBe(THRESHOLD);
  expect(rd.collapsed, 'collapsed').toBeDefined();
  expect(rd.notCollapsed).toBeUndefined();
  const c = rd.collapsed;
  expect(c.by).toBe(o.tool === 'imports' ? 'path' : 'group');
  expect(render.collapsedToDepth).toBe(c.depth);
  expect(render.shown).toEqual(c.to);
  if (o.expectOver === true) expect(c.overThreshold).toBe(true);
  else {
    expect(c.overThreshold).toBeUndefined();
    expect(c.to.nodes).toBeLessThanOrEqual(THRESHOLD);
  }
  // nothing dropped: every node of D is merged into a box or kept
  expect(c.merged + c.kept).toBe(c.from.nodes);
  expect(c.boxes + c.kept).toBe(c.to.nodes);
  const d = drawnPart(p.ir, { hideUnresolved: o.hideUnresolved });
  expect(c.from.nodes).toBe(d.nodes.length);
  expect(c.from.edges).toBe(d.edges.length);
  expect(c.from.weight).toBe(d.edges.reduce((a: number, e: any) => a + weightOf(e), 0));
  // the picture
  expect(drawnNodeCount(svg)).toBe(c.to.nodes);
  expect(drawnEdgeCount(svg)).toBe(c.to.edges);
  const labels = edgeLabels(svg);
  expect(labels).toHaveLength(c.to.edges);
  for (const l of labels) expect(l).toMatch(/^[0-9]+$/);
  const drawn = labels.reduce((a, l) => a + Number(l), 0);
  expect(drawn + c.internalWeight, 'count invariant').toBe(c.from.weight);
  // texts
  expect(titleOf(svg)).toBe(titleTemplate(o.tool, o.root, c.depth));
  const wantTakeaway = takeawayTemplate(o.tool, rd)!;
  const gotTakeaway = takeawayOf(svg)!;
  if (c.overThreshold === true && gotTakeaway !== wantTakeaway) {
    // a narrow picture: the frame cuts the takeaway at its third line (draw spec) and the end goes, so the over-60 advice,
    // which comes first, always survives in full
    const advice = wantTakeaway
      .slice(0, wantTakeaway.indexOf(`${c.from.nodes} nodes shown as`))
      .trim();
    expect(gotTakeaway.startsWith(advice)).toBe(true);
    expect(gotTakeaway.endsWith(cp(0x2026))).toBe(true);
    expect(wantTakeaway.startsWith(gotTakeaway.slice(0, -1))).toBe(true);
  } else expect(gotTakeaway).toBe(wantTakeaway);
  expect(rd.summary).toBe(summaryTemplate(rd));
  expect(notesOf(svg)).toBe(notesTemplate(render, rd));
  return rd;
}

/** A picture with nothing collapsed: no count labels, `render.shown` equals D. */
export function expectWholePicture(
  p: Picture,
  o: {
    tool: Tool;
    root: string;
    why: 'under-threshold' | 'no-folders' | 'no-groups';
    hideUnresolved?: boolean;
  },
): any {
  const { render, readable: rd, svg } = p;
  expect(render.status).toBe('rendered');
  expect(rd.threshold).toBe(THRESHOLD);
  expect(rd.notCollapsed).toBe(o.why);
  expect(rd.collapsed).toBeUndefined();
  expect(render.collapsedToDepth).toBeUndefined();
  const d = drawnPart(p.ir, { hideUnresolved: o.hideUnresolved });
  expect(render.shown).toEqual({ nodes: d.nodes.length, edges: d.edges.length });
  expect(drawnNodeCount(svg)).toBe(d.nodes.length);
  for (const l of edgeLabels(svg)) expect(l).toBe('');
  expect(titleOf(svg)).toBe(titleTemplate(o.tool, o.root));
  if (o.why === 'under-threshold')
    // a small picture says what it shows: counts of the drawn nodes and lines, and unresolved lines when there are any
    expect(takeawayOf(svg)).toMatch(
      new RegExp(`^${d.nodes.length} nodes, ${d.edges.length} lines(, [0-9]+ unresolved)?\\.$`),
    );
  else
    expect(takeawayOf(svg)).toBe(
      `${d.nodes.length} nodes, not collapsed: ${o.why === 'no-folders' ? 'no folders' : 'no groups'}.`,
    );
  expect(rd.summary).toBe(summaryTemplate(rd));
  expect(notesOf(svg)).toBe(notesTemplate(render, rd));
  return rd;
}

/** Same call, same bytes: SVG, PNG, file names and `render.readable`. */
export function expectSamePicture(a: Picture, b: Picture): void {
  expect(b.svg).toBe(a.svg);
  expect(b.png!.equals(a.png!)).toBe(true);
  expect(b.names).toEqual(a.names);
  expect(b.readable).toEqual(a.readable);
}

/**
 * Hostile analyzed-folder names that the path check lets through: markup, C1 controls, U+061C and a tag character (all
 * become spaces or stay escaped text in the title), and 200 characters. C0, DEL, bidi controls, line separators and
 * zero-width characters in the path are refused with PATH_DENIED before any analysis (see hostile-and-canary.test.ts).
 */
export const hostileRootNames = {
  mixed: `evil${cp(0x85)}${cp(0x61c)}${cp(0xe0041)}<script>]]>-->&"'`,
  onlyInvisible: `${cp(0x85)}${cp(0x61c)}${cp(0xe0041)}`,
  long: 'y'.repeat(200),
};
/** Names the path check refuses (the spec's C0, bidi and line-separator cases cannot reach a title through `path`). */
export const refusedRootNames = {
  c0: `evil${cp(1)}${cp(0x1b)}x`,
  del: `evil${cp(0x7f)}x`,
  bidi: `evil${cp(0x202e)}x`,
  lineSeparator: `evil${cp(0x2028)}x`,
  zeroWidth: `evil${cp(0x200b)}x`,
};

/** The smallest tree each tool draws: two connected nodes. */
export function tinyFilesFor(
  tool: 'analyze_imports' | 'analyze_calls' | 'analyze_types',
): Record<string, string> {
  if (tool === 'analyze_calls')
    return { 'a.ts': 'export function a() { b(); }\nexport function b() {}\n' };
  if (tool === 'analyze_types')
    return { 'a.ts': 'export class A {}\nexport class B extends A {}\n' };
  return smallFiles();
}
