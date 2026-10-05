/* eslint-disable @typescript-eslint/no-explicit-any */
// Black-box helpers for the M5 render_data_structure / render_algorithm_trace e2e tests.
// Written from docs/knowledge/spec/*.md only: a tiny XML reader for the drawn SVG, the documented
// invariants ("Drawn-result contract"), server spawning over stdio, and hostile-string fixtures.
import { mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { expect } from 'vitest';
import { measureText } from '../../src/render/font.ts';

export const repo = resolve(import.meta.dirname, '../..');
export const launcher = join(repo, 'bin/diagram-mcp.mjs');
export const PNG_SIG = '89504e470d0a1a0a';
export const HAS_SANDBOX = process.platform === 'darwin';

// ---- server ------------------------------------------------------------------------------------

function cleanEnv(extra: Record<string, string>) {
  const e: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') e[k] = v;
  return { ...e, ...extra };
}

const open: Client[] = [];

/** Spawns the real server over stdio; `sandbox` wraps it in macOS sandbox-exec with network denied. */
export async function connect(outDir: string, opts: { sandbox?: boolean } = {}): Promise<Client> {
  const transport = new StdioClientTransport({
    command: opts.sandbox ? '/usr/bin/sandbox-exec' : process.execPath,
    args: opts.sandbox
      ? ['-p', '(version 1)(allow default)(deny network*)', process.execPath, launcher]
      : [launcher],
    env: cleanEnv({ DIAGRAM_MCP_OUT_DIR: outDir, DIAGRAM_MCP_READ_ROOTS: repo }),
    cwd: repo,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'e2e', version: '0.0.0' });
  await client.connect(transport);
  open.push(client);
  return client;
}

export async function closeAll(): Promise<void> {
  await Promise.all(open.splice(0).map((c) => c.close().catch(() => undefined)));
}

export const freshOut = (): string =>
  join(realpathSync(mkdtempSync(join(tmpdir(), 'm5bb-'))), 'out');

export const callTool = (
  c: Client,
  name: string,
  args: Record<string, unknown>,
  timeout = 120_000,
): Promise<any> => c.callTool({ name, arguments: args }, undefined, { timeout }) as Promise<any>;

/** For inputs the MCP layer may reject (thrown protocol error or an isError result). */
export async function callRaw(
  c: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<{ rejected: boolean; text: string; result?: any }> {
  try {
    const result = await callTool(c, name, args);
    return { rejected: result.isError === true, text: JSON.stringify(result), result };
  } catch (e) {
    return { rejected: true, text: String(e) };
  }
}

export function errOf(r: any): any {
  expect(r.isError, JSON.stringify(r).slice(0, 400)).toBe(true);
  const e = r.structuredContent?.error;
  expect(e, 'structuredContent.error').toBeDefined();
  expect(typeof e.code).toBe('string');
  expect(typeof e.message).toBe('string');
  return e;
}

export interface Loaded {
  svg: string | undefined;
  png: Buffer | undefined;
  source: any;
  paths: Record<string, string>;
}

export function loadFiles(sc: any): Loaded {
  const paths: Record<string, string> = {};
  for (const f of sc.files) paths[f.kind] = f.path;
  return {
    svg: paths.svg ? readFileSync(paths.svg, 'utf8') : undefined,
    png: paths.png ? readFileSync(paths.png) : undefined,
    source: paths.source ? JSON.parse(readFileSync(paths.source, 'utf8')) : undefined,
    paths,
  };
}

export function pngSize(buf: Buffer): { width: number; height: number } {
  expect(buf.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/** Inline preview image block: PNG, <= 150 KB, <= 800 px wide, consistent with the reported size. */
export function expectPreview(r: any): void {
  const img = r.content.find((x: any) => x.type === 'image');
  expect(img, 'image content block').toBeDefined();
  expect(img.mimeType).toBe('image/png');
  const bytes = Buffer.from(img.data, 'base64');
  expect(bytes.length).toBeLessThanOrEqual(150_000);
  const size = pngSize(bytes);
  expect(size.width).toBeLessThanOrEqual(800);
  if (r.structuredContent.preview) {
    expect(r.structuredContent.preview).toEqual(size);
  }
  expect(JSON.stringify(r)).not.toContain('<svg');
}

// ---- tiny XML reader ------------------------------------------------------------------------------

export interface XEl {
  tag: string;
  attrs: Record<string, string>;
  kids: (XEl | string)[];
}

const TOKEN =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[A-Za-z_:][\w.:-]*\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/y;
const ATTR = /([A-Za-z_:][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const ENTITY_OK = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;

function xmlChar(cp: number): boolean {
  return (
    cp === 9 ||
    cp === 10 ||
    cp === 13 ||
    (cp >= 0x20 && cp <= 0xd7ff) ||
    (cp >= 0xe000 && cp <= 0xfffd) ||
    (cp >= 0x10000 && cp <= 0x10ffff)
  );
}

function decode(s: string): string {
  if (ENTITY_OK.test(s)) throw new Error(`unescaped & near ${JSON.stringify(s.slice(0, 60))}`);
  return s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (_m, e: string) => {
    if (e === 'amp') return '&';
    if (e === 'lt') return '<';
    if (e === 'gt') return '>';
    if (e === 'quot') return '"';
    if (e === 'apos') return "'";
    const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    if (!xmlChar(cp)) throw new Error(`illegal XML character reference ${e}`);
    return String.fromCodePoint(cp);
  });
}

/** Strict-enough parser: throws on malformed markup, unescaped `&`, raw `<` in attributes, bad chars. */
export function parseXml(src: string): XEl {
  const root: XEl = { tag: '#root', attrs: {}, kids: [] };
  const stack: XEl[] = [root];
  let pos = 0;
  while (pos < src.length) {
    TOKEN.lastIndex = pos;
    const m = TOKEN.exec(src);
    if (!m) throw new Error(`malformed XML at ${pos}: ${JSON.stringify(src.slice(pos, pos + 50))}`);
    pos = TOKEN.lastIndex;
    const top = stack[stack.length - 1]!;
    if (m[6] !== undefined) {
      const t = decode(m[6]);
      for (const ch of t)
        if (!xmlChar(ch.codePointAt(0)!)) throw new Error('illegal XML char in text');
      top.kids.push(t);
    } else if (m[1] !== undefined) {
      top.kids.push(m[1]);
    } else if (m[3] !== undefined) {
      if (m[2] === '/') {
        const open = stack.pop();
        if (!open || open.tag !== m[3]) throw new Error(`mismatched </${m[3]}>`);
      } else {
        const attrs: Record<string, string> = {};
        for (const a of (m[4] ?? '').matchAll(ATTR)) {
          const raw = a[2] ?? a[3] ?? '';
          if (a[1]! in attrs) throw new Error(`duplicate attribute ${a[1]}`);
          attrs[a[1]!] = decode(raw);
          for (const ch of attrs[a[1]!]!)
            if (!xmlChar(ch.codePointAt(0)!)) throw new Error('illegal XML char in attribute');
        }
        const el: XEl = { tag: m[3], attrs, kids: [] };
        top.kids.push(el);
        if (m[5] !== '/') stack.push(el);
      }
    }
  }
  if (stack.length !== 1) throw new Error(`unclosed <${stack[stack.length - 1]!.tag}>`);
  const els = root.kids.filter((k): k is XEl => typeof k !== 'string');
  if (els.length !== 1) throw new Error('expected exactly one root element');
  return els[0]!;
}

const elKids = (e: XEl): XEl[] => e.kids.filter((k): k is XEl => typeof k !== 'string');
const textOf = (e: XEl): string =>
  e.kids.map((k) => (typeof k === 'string' ? k : textOf(k))).join('');
const classes = (e: XEl): string[] => (e.attrs.class ?? '').split(/\s+/).filter(Boolean);
function descendants(e: XEl, out: XEl[] = []): XEl[] {
  for (const k of elKids(e)) {
    out.push(k);
    descendants(k, out);
  }
  return out;
}

// ---- drawn model ----------------------------------------------------------------------------------

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface TextEl {
  text: string;
  x: number;
  y: number;
  size: number;
  anchor: string;
}
export interface Item {
  kind: 'node' | 'cell';
  id: string;
  classes: string[];
  a: Record<string, string>;
  box: Box;
  parts: Box[];
  texts: TextEl[];
  title: string;
  frame?: number;
}
export interface EdgeEl {
  from: string;
  to: string;
  rel?: string;
  a: Record<string, string>;
  frame?: number;
}
export interface FrameEl {
  index: number;
  step: number;
  a: Record<string, string>;
  title: string;
  texts: TextEl[];
  items: Item[];
  edges: EdgeEl[];
}
export interface Drawn {
  width: number;
  height: number;
  viewBox: string;
  items: Item[];
  edges: EdgeEl[];
  frames: FrameEl[];
  allTexts: TextEl[];
  root: XEl;
}

const num = (s: string | undefined): number => (s === undefined ? NaN : parseFloat(s));

function textEl(e: XEl, inherited: string | undefined): TextEl {
  return {
    text: textOf(e),
    x: num(e.attrs.x),
    y: num(e.attrs.y),
    size: num(e.attrs['font-size'] ?? inherited),
    anchor: e.attrs['text-anchor'] ?? 'start',
  };
}

function boxOf(r: XEl): Box {
  return { x: num(r.attrs.x), y: num(r.attrs.y), w: num(r.attrs.width), h: num(r.attrs.height) };
}

export function parseSvg(raw: string): Drawn {
  const root = parseXml(raw);
  if (root.tag !== 'svg') throw new Error(`root element is <${root.tag}>`);
  const d: Drawn = {
    width: num(root.attrs.width),
    height: num(root.attrs.height),
    viewBox: root.attrs.viewBox ?? '',
    items: [],
    edges: [],
    frames: [],
    allTexts: [],
    root,
  };
  const visit = (el: XEl, frame: FrameEl | undefined, fs: string | undefined): void => {
    for (const k of elKids(el)) {
      const c = classes(k);
      const size = k.attrs['font-size'] ?? fs;
      if (k.tag === 'g' && c.includes('frame') && !frame) {
        const f: FrameEl = {
          index: num(k.attrs['data-index']),
          step: num(k.attrs['data-step']),
          a: k.attrs,
          title: elKids(k).find((x) => x.tag === 'title')
            ? textOf(elKids(k).find((x) => x.tag === 'title')!)
            : '',
          texts: [],
          items: [],
          edges: [],
        };
        d.frames.push(f);
        visit(k, f, size);
      } else if (k.tag === 'g' && (c.includes('node') || c.includes('cell'))) {
        const all = descendants(k);
        const boxEl = all.find((x) => x.tag === 'rect' && classes(x).includes('box'));
        if (!boxEl) throw new Error(`${k.attrs['data-id']}: no rect.box`);
        const t = elKids(k).find((x) => x.tag === 'title');
        const item: Item = {
          kind: c.includes('node') ? 'node' : 'cell',
          id: k.attrs['data-id'] ?? '',
          classes: c,
          a: k.attrs,
          box: boxOf(boxEl),
          parts: all.filter((x) => x.tag === 'rect' && classes(x).includes('part')).map(boxOf),
          texts: all.filter((x) => x.tag === 'text').map((x) => textEl(x, size)),
          title: t ? textOf(t) : '',
          frame: frame?.index,
        };
        d.items.push(item);
        d.allTexts.push(...item.texts);
        frame?.items.push(item);
      } else if (k.tag === 'path' && c.includes('edge')) {
        const e: EdgeEl = {
          from: k.attrs['data-from'] ?? '',
          to: k.attrs['data-to'] ?? '',
          rel: k.attrs['data-rel'],
          a: k.attrs,
          frame: frame?.index,
        };
        d.edges.push(e);
        frame?.edges.push(e);
      } else {
        if (k.tag === 'text') {
          const t = textEl(k, size);
          d.allTexts.push(t);
          frame?.texts.push(t);
        }
        visit(k, frame, size);
      }
    }
  };
  visit(root, undefined, root.attrs['font-size']);
  return d;
}

// ---- documented invariants --------------------------------------------------------------------------

const EPS = 1e-6;
const overlapArea = (a: Box, b: Box): boolean =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.01 &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.01;
const separated = (a: Box, b: Box): boolean =>
  a.x + a.w < b.x - EPS || b.x + b.w < a.x - EPS || a.y + a.h < b.y - EPS || b.y + b.h < a.y - EPS;

/** Every documented geometric/structural invariant of a drawn SVG; returns human-readable problems. */
export function drawnProblems(d: Drawn, cap = 40): string[] {
  const p: string[] = [];
  const add = (s: string) => {
    if (p.length < cap) p.push(s);
  };
  if (!(d.width > 0 && d.height > 0)) add(`bad root size ${d.width}x${d.height}`);
  if (d.viewBox.trim().split(/\s+/).join(' ') !== `0 0 ${d.width} ${d.height}`)
    add(`viewBox "${d.viewBox}" != "0 0 ${d.width} ${d.height}"`);
  for (const el of descendants(d.root)) {
    if (['script', 'foreignObject', 'iframe', 'image'].includes(el.tag))
      add(`forbidden <${el.tag}>`);
    for (const [k, v] of Object.entries(el.attrs)) {
      if (/^on/i.test(k)) add(`event attribute ${k}`);
      if (/(^|:)href$/.test(k) && !v.startsWith('#')) add(`external reference ${k}=${v}`);
      if (/url\(\s*['"]?(?!#)/.test(v)) add(`external url() in ${k}`);
    }
  }
  const ids = new Set<string>();
  for (const it of d.items) {
    if (!it.id) add('item without data-id');
    if (ids.has(it.id)) add(`duplicate data-id ${it.id}`);
    ids.add(it.id);
    const b = it.box;
    if (![b.x, b.y, b.w, b.h].every(Number.isFinite) || b.w <= 0 || b.h <= 0)
      add(`${it.id}: bad box ${JSON.stringify(b)}`);
    if (!d.frames.length) {
      if (b.x < -0.5 || b.y < -0.5 || b.x + b.w > d.width + 0.5 || b.y + b.h > d.height + 0.5)
        add(`${it.id}: box outside canvas`);
    }
    for (const t of it.texts) {
      if (!Number.isFinite(t.x) || !Number.isFinite(t.size)) {
        add(`${it.id}: text without numeric x/font-size`);
        continue;
      }
      const w = measureText(t.text, t.size);
      const left = t.anchor === 'middle' ? t.x - w / 2 : t.anchor === 'end' ? t.x - w : t.x;
      if (left < b.x - 0.5 || left + w > b.x + b.w + 0.5)
        add(
          `${it.id}: text ${JSON.stringify(t.text)} [${left.toFixed(1)},${(left + w).toFixed(1)}] outside box [${b.x},${b.x + b.w}]`,
        );
    }
  }
  for (const t of d.allTexts)
    if (!(t.size >= 11)) add(`font-size ${t.size} < 11 (${JSON.stringify(t.text)})`);
  const groups = d.frames.length ? d.frames.map((f) => f.items) : [d.items];
  for (const g of groups) {
    for (let i = 0; i < g.length; i++)
      for (let j = i + 1; j < g.length; j++) {
        const a = g[i]!;
        const b = g[j]!;
        if (overlapArea(a.box, b.box)) add(`boxes ${a.id} and ${b.id} overlap`);
        else if (a.kind === 'node' && b.kind === 'node' && !separated(a.box, b.box))
          add(`node boxes ${a.id} and ${b.id} touch`);
      }
  }
  const edgeGroups = d.frames.length
    ? d.frames.map((f) => ({ ids: new Set(f.items.map((i) => i.id)), edges: f.edges }))
    : [{ ids, edges: d.edges }];
  for (const g of edgeGroups)
    for (const e of g.edges) {
      if (!g.ids.has(e.from)) add(`edge from unknown id ${e.from}`);
      if (!g.ids.has(e.to)) add(`edge to unknown id ${e.to}`);
    }
  return p;
}

export const expectDrawnOk = (d: Drawn): void => expect(drawnProblems(d)).toEqual([]);

export const center = (it: Item): number => it.box.x + it.box.w / 2;
export const byClass = (items: Item[], ...cls: string[]): Item[] =>
  items.filter((i) => cls.every((c) => i.classes.includes(c)));

// ---- forests ------------------------------------------------------------------------------------------

export interface TNode {
  item: Item;
  id: string;
  key: string;
  kids: TNode[];
  parent?: TNode;
}

/** Reconstructs the forest from `data-parent`; children sorted left to right by box centre. */
export function buildForest(items: Item[]): { roots: TNode[]; byId: Map<string, TNode> } {
  const byId = new Map<string, TNode>();
  for (const item of items)
    byId.set(item.id, { item, id: item.id, key: item.a['data-key'] ?? '', kids: [] });
  const roots: TNode[] = [];
  for (const n of byId.values()) {
    const pid = n.item.a['data-parent'];
    if (pid === undefined || pid === '') roots.push(n);
    else {
      const parent = byId.get(pid);
      if (!parent) throw new Error(`${n.id}: data-parent ${pid} does not exist`);
      n.parent = parent;
      parent.kids.push(n);
    }
  }
  for (const n of byId.values()) n.kids.sort((a, b) => center(a.item) - center(b.item));
  return { roots, byId };
}

// ---- hostile strings -------------------------------------------------------------------------------------

const chr = (...cp: number[]) => String.fromCharCode(...cp);
/** Strings that must render safely; the first three survive cleaning unchanged. */
export const HOSTILE_PLAIN: string[] = [
  '<script>alert(1)</script>',
  `q"u'o&amp;t & <b>`,
  '</title><g onload="x()">',
];
export const HOSTILE_INVISIBLE: string[] = [
  'new' + chr(10) + 'line',
  'nul' + chr(0) + 'x',
  'ls' + chr(0x2028) + 'ps',
  'bidi' + chr(0x202e) + 'evil',
  'bad' + chr(0xfffe) + 'fe',
  'lone' + chr(0xd800) + 'sur',
  'zw' + chr(0x200b) + 'j',
];
export const HOSTILE: string[] = [...HOSTILE_PLAIN, ...HOSTILE_INVISIBLE];

const NP_RANGES: [number, number][] = [
  [0, 0x1f],
  [0x7f, 0x9f],
  [0x200b, 0x200f],
  [0x2028, 0x202e],
  [0x2060, 0x206f],
  [0xfeff, 0xfeff],
  [0xfffe, 0xffff],
];
/** True when `s` has a control, zero-width, bidi, non-character or lone-surrogate code unit. */
function hasNonPrinting(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (NP_RANGES.some(([a, b]) => c >= a && c <= b)) return true;
    if (c >= 0xd800 && c <= 0xdbff) {
      const n = s.charCodeAt(i + 1);
      if (n >= 0xdc00 && n <= 0xdfff) i++;
      else return true;
    } else if (c >= 0xdc00 && c <= 0xdfff) return true;
  }
  return false;
}
const NON_PRINTING = { test: hasNonPrinting };

/** Hostile-label safety of a drawn SVG (raw text and parsed). Returns problems. */
export function safetyProblems(svg: string): string[] {
  const p: string[] = [];
  if (/<script/i.test(svg)) p.push('raw <script');
  if (ENTITY_OK.test(svg)) p.push('unescaped &');
  let d: Drawn;
  try {
    d = parseSvg(svg);
  } catch (e) {
    return [...p, `not well-formed: ${(e as Error).message}`];
  }
  for (const el of descendants(d.root)) {
    if (el.tag === 'script') p.push('<script> element');
    for (const k of Object.keys(el.attrs)) if (/^on/i.test(k)) p.push(`injected ${k} attribute`);
  }
  for (const it of d.items) {
    for (const [k, v] of Object.entries(it.a))
      if (/^data-(key|char|keys|value|owner)$/.test(k) && NON_PRINTING.test(v))
        p.push(`${it.id}: ${k} has a non-printing char`);
    for (const t of it.texts)
      if (NON_PRINTING.test(t.text)) p.push(`${it.id}: text has non-printing char`);
    if (NON_PRINTING.test(it.title)) p.push(`${it.id}: title has non-printing char`);
  }
  for (const t of d.allTexts) if (NON_PRINTING.test(t.text)) p.push('non-printing char in text');
  return p;
}

/** Every `data-*`-free text/title string of the SVG (for frame captions etc.). */
export const allText = (d: Drawn): string => d.allTexts.map((t) => t.text).join('\n');
