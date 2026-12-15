/* eslint-disable @typescript-eslint/no-explicit-any */
// Helpers for the style registry tests (contract: docs/knowledge/spec/style-registry.md). Everything here works on
// plain JSON, so the tests derive their expectations from the spec and not from the registry's own code:
//  - an independent WCAG contrast function and a hand-built StyleSpec that passes the gate (and the fixtures that
//    must fail it),
//  - an independent canonical-JSON hash and FNV-1a,
//  - a scanner for the "no style fork" rule (TypeScript AST, no type information needed).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';

export const repo = resolve(import.meta.dirname, '../..');

/** Hostile strings are built from code points (a write hook rewrites unicode escapes in literals). */
export const cp = (...n: number[]): string => String.fromCodePoint(...n);

export type Json = any;
export const VARIANTS = ['light', 'dark'] as const;
export type Variant = (typeof VARIANTS)[number];

// ---------- colour maths (WCAG 2.x), independent of the module under test --------------------------------------

export const rgbOf = (hex: string): [number, number, number] =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const lin = (v: number) => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};
export const luminance = (hex: string): number => {
  const [r, g, b] = rgbOf(hex);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
export const ratio = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

// ---------- hashing, independent of the module under test ------------------------------------------------------

/** Canonical JSON: compact, object keys sorted by UTF-16 code units. */
export const canonical = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(canonical).join(',')}]`
    : v !== null && typeof v === 'object'
      ? `{${Object.keys(v)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
          .join(',')}}`
      : JSON.stringify(v);
export const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');

/** FNV-1a, 32 bit, over the UTF-16 code units of `s`. */
export function fnv1a32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** The same value with every object's keys in the opposite order (key order must not matter to a hash). */
export function reverseKeys(v: Json): Json {
  if (Array.isArray(v)) return v.map(reverseKeys);
  if (v !== null && typeof v === 'object')
    return Object.fromEntries(
      Object.keys(v)
        .reverse()
        .map((k) => [k, reverseKeys(v[k])]),
    );
  return v;
}

// ---------- a hand-built style that passes the gate --------------------------------------------------------------

const type = (size = 14) => ({ size, family: 'sans', weight: 'regular' });
const commonTokens = {
  type: {
    node: type(),
    nodeSmall: type(12),
    edgeLabel: type(12),
    group: type(),
    title: type(18),
    takeaway: type(14),
    legend: type(12),
    tick: type(12),
  },
  stroke: { node: 1.2, edge: 1.2, highlight: 2, zone: 1, unresolvedDash: '5 3' },
  shape: { node: 'rect' },
  node: { fill: 'solid' },
  group: { title: 'inline' },
  tile: { stroke: 'page' },
  radius: { node: 4, zone: 4, edgeCorner: 0 },
  layout: {
    grid: 0,
    groupPad: 16,
    groupHead: 24,
    nodeGap: 24,
    minNodeHeight: 30,
    pillPad: 12,
    preferElk: false,
  },
  halo: { opacity: 0.8 },
  shadow: 'none',
  icon: 'none',
  arrow: 'filled',
  tones: {},
};

const kit = (c: string, text: string) => ({
  hl: c,
  hlStroke: c,
  dep: c,
  path: c,
  sorted: c,
  pivot: c,
  range: c,
  redFill: c,
  redStroke: c,
  blackFill: c,
  blackText: text,
  mutedFill: c,
  head: c,
  bar: c,
});

/** Light: black ink on white; every kit entry is #8a8a8a (3.4:1 against white as a line, at least 4.8:1 under near-black text). */
const LIGHT = () => ({
  colour: {
    page: '#ffffff',
    ink: '#000000',
    muted: '#0a0a0a',
    soft: '#808080',
    outline: '#000000',
    edge: '#444444',
    zoneFill: '#f5f5f5',
    zoneStroke: '#767676',
    unresolvedFill: '#ffffff',
    unresolvedStroke: '#b45309',
    highlight: '#1c4e80',
    accent: '#1c4e80',
    accentText: '#000000',
    onAccent: '#ffffff',
    halo: '#ffffff',
  },
  fills: {
    kind: ['#ffffff', '#a5d8ff', '#5f9fd0'],
    tone: { good: '#ffffff', warn: '#ffffff', bad: '#ffffff' },
  },
  kit: kit('#8a8a8a', '#000000'),
  series: { colours: ['#1c4e80', '#b45309'], repeat: 'cycle' },
  ramp: ['#8c8c8c', '#0f2f55'],
  ...structuredClone(commonTokens),
});

/** Dark: white ink on black; kit entries are #707070 (white text 4.9:1, 4.2:1 against the black page). */
const DARK = () => ({
  colour: {
    page: '#000000',
    ink: '#ffffff',
    muted: '#ffffff',
    soft: '#808080',
    outline: '#ffffff',
    edge: '#bbbbbb',
    zoneFill: '#0a0a0a',
    zoneStroke: '#888888',
    unresolvedFill: '#000000',
    unresolvedStroke: '#ffb347',
    highlight: '#ffb347',
    accent: '#ffb347',
    accentText: '#ffffff',
    onAccent: '#000000',
    halo: '#000000',
  },
  fills: {
    kind: ['#000000', '#1c4e80', '#2e6da4'],
    tone: { good: '#000000', warn: '#000000', bad: '#000000' },
  },
  kit: kit('#707070', '#ffffff'),
  series: { colours: ['#ffb347', '#7dd3fc'], repeat: 'cycle' },
  ramp: ['#8c8c8c', '#a5d8ff'],
  ...structuredClone(commonTokens),
});

/**
 * A complete StyleSpec that passes the contrast gate (shapeBacked, so the colour-vision rule is skipped; tests that
 * need it set `shapeBacked` to false). `patch` edits the fresh copy before it is returned.
 */
export function probeSpec(patch?: (s: Json) => void): Json {
  const s: Json = {
    id: 'probe',
    shapeBacked: true,
    variants: { light: LIGHT(), dark: DARK() },
  };
  patch?.(s);
  return s;
}

/** The text/background pairs of the spec's `text` rule that a painter draws (ink and muted on the light surfaces,
 *  blackText on blackFill; accentText is not drawn, bar and the heatmap ends carry no text). */
export function textPairs(t: Json): [string, string, string, string][] {
  const fg: [string, string][] = [
    ['colour.ink', t.colour.ink],
    ['colour.muted', t.colour.muted],
  ];
  const bg: [string, string][] = [
    ['colour.page', t.colour.page],
    ...(t.fills.kind as string[]).map((c, i): [string, string] => [`fills.kind.${i}`, c]),
    ['colour.zoneFill', t.colour.zoneFill],
    ['colour.unresolvedFill', t.colour.unresolvedFill],
    ['kit.mutedFill', t.kit.mutedFill],
  ];
  return [
    ...fg.flatMap(([fn, fc]) =>
      bg.map(([bn, bc]): [string, string, string, string] => [fn, fc, bn, bc]),
    ),
    ['kit.blackText', t.kit.blackText, 'kit.blackFill', t.kit.blackFill],
  ];
}

// ---------- the fork scan --------------------------------------------------------------------------------------

export const FORK_DIRS = ['src/render', 'src/diagrams', 'src/fs/render'];
/** Single files outside those folders that are scanned as well (the panel schema lives in the IR folder). */
export const FORK_FILES = ['src/ir/panels.ts'];
/** Allowed to read and compare styles: the registry itself and the config loader (spec, "Rendering is unchanged"). */
export const FORK_EXEMPT = (rel: string): boolean =>
  rel.startsWith('src/render/styles/') || rel === 'src/config.ts';

const STYLE_NAMES = new Set(['line', 'line-light', 'line-dark', 'classic']);
/** Strings that are only ever style or theme names. `'line'` is also a legend sample type and a chart kind. */
const ALWAYS_STYLE = new Set(['line-light', 'line-dark', 'classic']);
/** An operand that names a style, a theme or a variant (so a comparison with `'line'` is about the style). */
const STYLEISH = /style|theme|variant|current|getRenderStyle/i;

export interface ForkHit {
  file: string;
  line: number;
  why: string;
  text: string;
}

const isStr = (n: ts.Node | undefined): n is ts.StringLiteralLike =>
  !!n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n));

/**
 * Finds, in one source text, what the spec forbids outside the registry: a read of a `line` flag from a theme
 * (a property access `.line` that is not the callee of a call; `doc.line(...)` and `c.line(...)` draw a line), and a
 * comparison (`===`, `!==`, `==`, `!=`, `switch`/`case`, `startsWith`, `endsWith`, `includes`) of a style or theme
 * name with `"line"`, `"line-light"`, `"line-dark"` or `"classic"`. Also a declaration of a `line` property in
 * `src/render/theme.ts` (the `Theme.line` flag itself).
 */
export function scanForkSource(file: string, text: string): ForkHit[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const hits: ForkHit[] = [];
  const hit = (n: ts.Node, why: string) =>
    hits.push({
      file,
      line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1,
      why,
      text: n.getText(sf).slice(0, 100),
    });
  const styleOperand = (lit: ts.StringLiteralLike, other: ts.Node): boolean =>
    ALWAYS_STYLE.has(lit.text) || (lit.text === 'line' && STYLEISH.test(other.getText(sf)));
  const visit = (n: ts.Node): void => {
    // theme.line, t.line, this.t.line, theme['line']  (not c.line(...))
    if (ts.isPropertyAccessExpression(n) && n.name.text === 'line') {
      const callee = ts.isCallExpression(n.parent) && n.parent.expression === n;
      if (!callee) hit(n, 'reads a line flag');
    }
    if (
      ts.isElementAccessExpression(n) &&
      isStr(n.argumentExpression) &&
      n.argumentExpression.text === 'line'
    )
      hit(n, 'reads a line flag');
    // const { line } = theme, and the same pattern in a parameter: function f({ line }: Theme)
    if (ts.isBindingElement(n) && ts.isObjectBindingPattern(n.parent)) {
      const key = n.propertyName ?? n.name;
      const holder = n.parent.parent;
      if (
        ts.isIdentifier(key) &&
        key.text === 'line' &&
        (ts.isVariableDeclaration(holder) || ts.isParameter(holder))
      )
        hit(n, 'destructures a line flag');
    }
    // the flag declared on the theme type or in a theme table
    if (
      /(^|\/)src\/render\/theme\.ts$/.test(file) &&
      (ts.isPropertySignature(n) ||
        ts.isPropertyAssignment(n) ||
        ts.isShorthandPropertyAssignment(n)) &&
      ts.isIdentifier(n.name) &&
      n.name.text === 'line'
    )
      hit(n, 'declares Theme.line');
    if (ts.isBinaryExpression(n)) {
      const op = n.operatorToken.kind;
      if (
        op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        op === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
        op === ts.SyntaxKind.EqualsEqualsToken ||
        op === ts.SyntaxKind.ExclamationEqualsToken
      ) {
        if (isStr(n.right) && styleOperand(n.right, n.left)) hit(n, 'compares with a style name');
        else if (isStr(n.left) && styleOperand(n.left, n.right))
          hit(n, 'compares with a style name');
      }
    }
    if (ts.isCaseClause(n) && isStr(n.expression)) {
      const sw = n.parent.parent;
      if (ts.isSwitchStatement(sw) && styleOperand(n.expression, sw.expression))
        hit(n, 'switches on a style name');
    }
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      ['startsWith', 'endsWith', 'includes', 'indexOf'].includes(n.expression.name.text)
    ) {
      const recv = n.expression.expression;
      const arg = n.arguments[0];
      const method = n.expression.name.text;
      if (isStr(arg) && (method === 'startsWith' || method === 'endsWith')) {
        if (STYLE_NAMES.has(arg.text) || arg.text.startsWith('line-'))
          hit(n, `${method} with a style name`);
      } else if (isStr(arg) && STYLE_NAMES.has(arg.text) && styleOperand(arg, recv))
        hit(n, `${method} with a style name`);
      if (
        ts.isArrayLiteralExpression(recv) &&
        recv.elements.some((e) => isStr(e) && ALWAYS_STYLE.has(e.text))
      )
        hit(n, `${n.expression.name.text} on a list of style names`);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hits;
}

/** Every .ts file under the scanned directories, as repo-relative paths with `/`, sorted. */
export function forkFiles(root = repo): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('.ts')) out.push(relative(root, full).split('\\').join('/'));
    }
  };
  for (const d of FORK_DIRS) walk(join(root, d));
  out.push(...FORK_FILES);
  return out.filter((f) => !FORK_EXEMPT(f)).sort();
}

/**
 * Reads of a property named `line` that are not a style flag, by file and exact text: each is listed with what it is.
 * Keep it narrow: a new entry needs a reason, and an entry that no longer matches anything is stale.
 */
export const LINE_READS_ALLOWED: readonly { file: string; text: string; reason: string }[] = [
  {
    file: 'src/ir/panels.ts',
    text: 'l.line',
    reason:
      'side-panel legend item: its `line` field (solid, dashed, dotted, thick) is the sample dash',
  },
  {
    file: 'src/render/draw/panels.ts',
    text: 'item.line',
    reason: 'side-panel legend item: the painter reads the sample dash of the item',
  },
];
const lineReadAllowed = (h: ForkHit): boolean =>
  h.why === 'reads a line flag' &&
  LINE_READS_ALLOWED.some((a) => a.file === h.file && a.text === h.text);

/** Every hit of the real tree minus the listed legend-item reads. */
export function scanForkFilesUnlisted(root = repo): ForkHit[] {
  return scanForkFiles(root).filter((h) => !lineReadAllowed(h));
}

export function scanForkFiles(root = repo): ForkHit[] {
  return forkFiles(root).flatMap((f) => scanForkSource(f, readFileSync(join(root, f), 'utf8')));
}

// ---------- shape.* compares ------------------------------------------------------------------------------------------

/**
 * A style token that selects a look: `shape.node`, `shape.group`, `shape.edgeCorner` (also `x['shape'].node`), and the
 * explicit tokens of the shapes-and-ends milestone `node.fill`, `group.title`, `tile.stroke` and `arrow`.
 */
const isShapeToken = (n: ts.Node, sf: ts.SourceFile): boolean => {
  if (!ts.isPropertyAccessExpression(n)) return false;
  const o = n.expression;
  const owner = (name: string) =>
    (ts.isPropertyAccessExpression(o) && o.name.text === name) ||
    (ts.isElementAccessExpression(o) &&
      isStr(o.argumentExpression) &&
      o.argumentExpression.text === name) ||
    (ts.isIdentifier(o) && o.getText(sf) === name);
  if (['node', 'group', 'edgeCorner'].includes(n.name.text) && owner('shape')) return true;
  if (n.name.text === 'fill' && owner('node')) return true;
  if (n.name.text === 'title' && owner('group')) return true;
  if (n.name.text === 'stroke' && owner('tile')) return true;
  return n.name.text === 'arrow';
};
/**
 * Finds every compare of a `shape.*` token with a string: `===`, `!==`, `==`, `!=` against a string literal, a
 * `switch` on one, and `includes` of one in a list. Each still selects a whole look bundle (see SHAPE_COMPARES_ALLOWED).
 */
export function scanShapeCompares(file: string, text: string): ForkHit[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const hits: ForkHit[] = [];
  const hit = (n: ts.Node) =>
    hits.push({
      file,
      line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1,
      why: 'compares a shape token',
      text: n.getText(sf).replace(/\s+/g, ' ').slice(0, 160),
    });
  const visit = (n: ts.Node): void => {
    if (ts.isBinaryExpression(n)) {
      const op = n.operatorToken.kind;
      const eq =
        op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        op === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
        op === ts.SyntaxKind.EqualsEqualsToken ||
        op === ts.SyntaxKind.ExclamationEqualsToken;
      if (
        eq &&
        ((isStr(n.right) && isShapeToken(n.left, sf)) ||
          (isStr(n.left) && isShapeToken(n.right, sf)))
      )
        hit(n);
    }
    if (ts.isSwitchStatement(n) && isShapeToken(n.expression, sf)) hit(n.expression);
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      n.expression.name.text === 'includes' &&
      n.arguments[0] !== undefined &&
      isShapeToken(n.arguments[0], sf)
    )
      hit(n);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hits;
}

/** Where a `switch` over the Shape and End vocabularies is the point (spec "Style tokens", fork scan). */
const SHAPE_SCAN_EXEMPT = (rel: string): boolean =>
  rel === 'src/render/draw/shapes.ts' || rel === 'src/render/draw/ends.ts';

export function scanShapeFiles(root = repo): ForkHit[] {
  return forkFiles(root)
    .filter((f) => !SHAPE_SCAN_EXEMPT(f))
    .flatMap((f) => scanShapeCompares(f, readFileSync(join(root, f), 'utf8')));
}

/**
 * The compares of style tokens that select a look and are allowed outside the registry: none. The shapes-and-ends
 * milestone replaced every one by an explicit token (`node.fill`, `arrow`, `group.title`, `tile.stroke`,
 * `radius.edgeCorner`) read as a value, never compared with a string.
 */
export const SHAPE_COMPARES_ALLOWED: readonly { file: string; text: string; selects: string }[] =
  [];
