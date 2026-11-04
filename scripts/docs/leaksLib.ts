// Leak scanning (R5): secrets, personal data, absolute home paths, hidden characters. Never returns or prints a full match.
import { hostname, userInfo } from 'node:os';
import { lstatSync, readdirSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import {
  Cannot,
  HIDDEN_ANY,
  HIDDEN_FIELD,
  clean,
  codeUnit,
  isInside,
  readBounded,
  sha256,
} from './lib.ts';

export interface Hit {
  path: string;
  line: number;
  kind: string;
  len: number;
  head: string;
  match: string;
}
export interface Allow {
  names: string[];
  allow: { path: string; kind: string; sha256: string }[];
}

const MAX_FILES = 5000;
const MAX_BYTES = 2_000_000;
const MAX_LINE = 100_000;
const DEADLINE_MS = 60_000;
let deadline = Infinity;
/** Binary images are skipped only when their magic bytes say so; a text file with an image name is scanned. */
const isImage = (b: Buffer): boolean =>
  b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) ||
  b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ||
  b.subarray(0, 4).toString('latin1') === 'GIF8' ||
  (b.subarray(0, 4).toString('latin1') === 'RIFF' &&
    b.subarray(8, 12).toString('latin1') === 'WEBP');
const noHead = new Set(['private-key', 'hidden-char', 'hidden-char-name']);

const PATTERNS: [string, RegExp][] = [
  ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/g],
  ['aws-key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g],
  ['api-key', /\bsk-[A-Za-z0-9_-]{20,}/g],
  ['slack-token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
  ['jwt', /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g],
  ['bearer', /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/gi],
  [
    'assignment',
    /(?:^|[^A-Za-z0-9])[A-Za-z0-9_-]{0,40}(?:api[_-]?key|secret|token|passw(?:or)?d|authorization)[A-Za-z0-9_-]{0,40}["']?\s{0,4}[:=]\s{0,4}(?:"[^"]{8,200}"|'[^']{8,200}'|[^\s"']{8,200})/gi,
  ],
  ['email', /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,24}/g],
  [
    'home-path',
    /(?:\/Users\/|\/home\/)[^/\s"'`)]{1,100}|[A-Za-z]:(?:\\{1,2}|\/)Users(?:\\{1,2}|\/)[^\\/\s"'`)]{1,100}/g,
  ],
];

const SERVER_NAME = /^diagram-out\/\d{4}-\d{2}-\d{2}\/([a-z0-9]+(?:-[a-z0-9]+)*)-[0-9a-f]{12}$/;
const SERVER_EXT = /^\.(?:json|svg|png|pdf|dot|mmd|d2|md)(?![A-Za-z0-9])/;

/**
 * A file name the server generated (`diagram-out/<date>/<slug>-<12 hex>.<ext>`) is not a secret. The slug is
 * words of at most 24 characters, none of them a long hex run, so a key cannot hide in it.
 */
export function isServerFileName(token: string, rest: string): boolean {
  const m = SERVER_NAME.exec(token);
  if (!m || !SERVER_EXT.test(rest)) return false;
  return m[1]!.split('-').every((w) => w.length <= 24 && !/^[0-9a-f]{20,}$/.test(w));
}

function entropy(s: string): number {
  const f = new Map<string, number>();
  for (const c of s) f.set(c, (f.get(c) ?? 0) + 1);
  let h = 0;
  for (const n of f.values()) h -= (n / s.length) * Math.log2(n / s.length);
  return h;
}

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function ownNames(extra: string[]): string[] {
  const n = new Set(extra);
  const add = (v: string | undefined): void => {
    if (v && v.length >= 3) n.add(v);
  };
  try {
    add(userInfo().username);
  } catch {
    /* no user entry */
  }
  const h = hostname();
  add(h);
  add(h.split('.')[0]);
  return [...n].filter((x) => x.length >= 3);
}

export function scanText(path: string, text: string, names: string[]): Hit[] {
  const hits: Hit[] = [];
  const nameRes = names.map((n) => new RegExp(`(?<![A-Za-z0-9])${esc(n)}(?![A-Za-z0-9])`, 'giu'));
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if ((i & 63) === 0 && Date.now() > deadline) throw new Cannot('R5', 'scan deadline exceeded');
    const l = lines[i]!.replace(/\r$/, '');
    if (l.length > MAX_LINE)
      throw new Cannot('R5', `line over ${MAX_LINE} characters in ${clean(path)}`);
    const found: { kind: string; m: string; at: number }[] = [];
    const add = (kind: string, m: string, at: number): void => {
      found.push({ kind, m, at });
    };
    for (const [kind, re] of PATTERNS) for (const m of l.matchAll(re)) add(kind, m[0], m.index);
    for (const re of nameRes) for (const m of l.matchAll(re)) add('name', m[0], m.index);
    for (const m of l.matchAll(/[A-Za-z0-9+/=_-]{32,}/g))
      if (entropy(m[0]) >= 4.5 && !isServerFileName(m[0], l.slice(m.index + m[0].length)))
        add('entropy', m[0], m.index);
    // a match inside a larger match on the same line is the same leak: keep the larger (earlier on a tie)
    found.forEach((f, idx) => {
      const covered = found.some(
        (o, j) =>
          j !== idx &&
          o.at <= f.at &&
          o.at + o.m.length >= f.at + f.m.length &&
          (o.m.length > f.m.length || j < idx),
      );
      if (covered) return;
      hits.push({
        path,
        line: i + 1,
        kind: f.kind,
        len: f.m.length,
        head:
          noHead.has(f.kind) || f.kind === 'name' || f.m.length < 16
            ? ''
            : Array.from(f.m).slice(0, 4).join(''),
        match: f.m,
      });
    });
    if (HIDDEN_ANY.test(l)) {
      const cps = [...l.matchAll(new RegExp(HIDDEN_ANY.source, 'gu'))].map((m) =>
        m[0].codePointAt(0)!.toString(16),
      );
      hits.push({
        path,
        line: i + 1,
        kind: 'hidden-char',
        len: cps.length,
        head: '',
        match: cps.join(','),
      });
    }
  }
  return hits;
}

function walk(abs: string, root: string, out: string[], skip?: string): void {
  if (abs === skip) return;
  const st = lstatSync(abs);
  if (st.isSymbolicLink()) throw new Cannot('R5', `symlink in scan: ${clean(relative(root, abs))}`);
  if (st.isDirectory()) {
    for (const e of readdirSync(abs).sort(codeUnit)) walk(join(abs, e), root, out, skip);
  } else if (st.isFile()) {
    out.push(abs);
    if (out.length > MAX_FILES) throw new Cannot('R5', `more than ${MAX_FILES} files`);
  } else throw new Cannot('R5', `not a regular file: ${clean(relative(root, abs))}`);
}

export function scanPaths(
  root: string,
  named: string[],
  allow: Allow,
  extraNames: string[],
): { hits: Hit[]; files: number } {
  const files: string[] = [];
  deadline = Date.now() + DEADLINE_MS;
  if (named.length === 0) {
    const base = resolve(root, 'docs/site');
    try {
      lstatSync(base);
    } catch {
      return { hits: [], files: 0 };
    }
    const skip = resolve(base, '_trace');
    walk(base, root, files, skip);
  } else {
    for (const n of named) {
      const abs = resolve(root, n);
      if (!isInside(root, abs)) throw new Cannot('R5', `path outside the root: ${clean(n)}`);
      try {
        lstatSync(abs);
      } catch {
        throw new Cannot('R5', `path not found: ${clean(n)}`);
      }
      walk(abs, root, files);
    }
  }
  const names = ownNames([...extraNames, ...allow.names]);
  const hits: Hit[] = [];
  for (const f of files) {
    const rel = relative(root, f).split(sep).join('/');
    if (HIDDEN_FIELD.test(rel))
      hits.push({
        path: clean(rel),
        line: 0,
        kind: 'hidden-char-name',
        len: rel.length,
        head: '',
        match: '',
      });
    if (Date.now() > deadline) throw new Cannot('R5', 'scan deadline exceeded');
    const buf = readBounded(f, MAX_BYTES, 'R5');
    if (isImage(buf)) continue;
    if (buf.subarray(0, 5).toString('latin1') === '%PDF-')
      throw new Cannot('R5', `PDF cannot be verified: ${clean(rel)}`);
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      throw new Cannot('R5', `not UTF-8 text, cannot verify: ${clean(rel)}`);
    }
    hits.push(...scanText(rel, text, names));
  }
  const ok = new Set(allow.allow.map((a) => `${a.path}\0${a.kind}\0${a.sha256}`));
  const kept = hits.filter((h) => !ok.has(`${h.path}\0${h.kind}\0${sha256(h.match)}`));
  kept.sort((a, b) => codeUnit(a.path, b.path) || a.line - b.line || codeUnit(a.kind, b.kind));
  return { hits: kept, files: files.length };
}

export const hitLine = (h: Hit): string =>
  `R5 ${clean(h.path)}:${h.line} ${h.kind} len=${h.len}${h.head ? ` head=${clean(h.head, 8)}` : ''}`;
