// Claim tables (R1): parse a page's `Claim | Source | Identifier` table and verify each row against the code.
import { lstatSync, realpathSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { Cannot, HIDDEN_FIELD, clean, isInside, normRel, readBounded } from './lib.ts';

export interface ClaimRow {
  row: number;
  claim: string;
  path: string | null;
  start: number;
  end: number;
  ident: string;
}
export interface PageClaims {
  table: boolean;
  rows: ClaimRow[];
}
export interface Miss {
  row: number;
  reason: string;
}

const MAX_ROWS = 5000;
const MAX_CITED = 2_000_000;

function cells(line: string): string[] {
  const t = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const out: string[] = [];
  let cur = '';
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '\\' && t[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (t[i] === '|') {
      out.push(cur.trim());
      cur = '';
    } else cur += t[i];
  }
  out.push(cur.trim());
  return out;
}
const unquote = (s: string): string => s.replace(/^`+|`+$/g, '').trim();

export function parseClaims(text: string): PageClaims {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (!l.trim().startsWith('|')) continue;
    const h = cells(l).map((c) => c.toLowerCase());
    if (h.length !== 3 || h[0] !== 'claim' || h[1] !== 'source' || h[2] !== 'identifier') continue;
    const rows: ClaimRow[] = [];
    let j = i + 1;
    if (j < lines.length && /^\s*\|[\s:|-]+\|?\s*$/.test(lines[j]!)) j++;
    for (; j < lines.length && lines[j]!.trim().startsWith('|'); j++) {
      if (rows.length >= MAX_ROWS) throw new Cannot('R1', `more than ${MAX_ROWS} claim rows`);
      const c = cells(lines[j]!);
      const src = unquote(c[1] ?? '');
      const m = /^(.+):(\d+)(?:-(\d+))?$/.exec(src);
      rows.push({
        row: rows.length + 1,
        claim: c[0] ?? '',
        path: m ? m[1]! : null,
        start: m ? Number(m[2]) : 0,
        end: m ? Number(m[3] ?? m[2]) : 0,
        ident: unquote(c[2] ?? ''),
      });
    }
    return { table: true, rows };
  }
  return { table: false, rows: [] };
}

const WORD = /^[\w$]+$/;
export function identOnLines(ident: string, lines: string[]): boolean {
  if (WORD.test(ident)) {
    const re = new RegExp(`(?<![\\w$])${ident.replace(/\$/g, '\\$')}(?![\\w$])`, 'u');
    return lines.some((l) => re.test(l));
  }
  return lines.some((l) => l.includes(ident));
}

/** Why a row does not verify, or null when it does. `line` is set to the first cited line when it verifies. */
export function checkRow(root: string, r: ClaimRow, out?: { line?: string }): string | null {
  if (r.path === null) return 'source is not path:line';
  if (r.ident === '' || r.claim === '') return 'empty claim or identifier';
  if (HIDDEN_FIELD.test(r.ident) || HIDDEN_FIELD.test(r.claim)) return 'hidden character in cell';
  if (isAbsolute(r.path) || r.path.split(/[\\/]/).includes('..'))
    return 'path outside the root or invalid';
  const rel = normRel(r.path, root);
  if (rel === null) return 'path outside the root or invalid';
  const abs = resolve(root, rel);
  let real: string;
  try {
    real = realpathSync(abs);
    if (!isInside(realpathSync(root), real)) return 'path resolves outside the root';
    if (!lstatSync(real).isFile()) return 'not a regular file';
  } catch {
    return 'file not found';
  }
  const text = readBounded(real, MAX_CITED, 'R1').toString('utf8');
  const lines = text.split('\n');
  if (text.endsWith('\n')) lines.pop();
  if (r.start < 1 || r.end < r.start || r.end > lines.length) return 'line out of range';
  const range = lines.slice(r.start - 1, r.end);
  if (!identOnLines(r.ident, range)) return 'identifier not on the cited line';
  if (out) out.line = range.find((l) => l.includes(r.ident)) ?? range[0] ?? '';
  return null;
}

export function readPage(root: string, page: string): { rel: string; text: string } {
  const rel = normRel(page, root);
  if (rel === null) throw new Cannot('R1', `page outside the root: ${clean(page)}`);
  const abs = resolve(root, rel);
  let real: string;
  try {
    real = realpathSync(abs);
  } catch {
    throw new Cannot('R1', `page not found: ${clean(rel)}`);
  }
  if (!isInside(realpathSync(root), real))
    throw new Cannot('R1', `page resolves outside the root: ${clean(rel)}`);
  return { rel, text: readBounded(real, MAX_CITED, 'R1').toString('utf8') };
}

export function verifyPage(
  root: string,
  page: string,
): { rel: string; total: number; verified: number; misses: Miss[]; claims: PageClaims } {
  const { rel, text } = readPage(root, page);
  const claims = parseClaims(text);
  if (!claims.table)
    return { rel, total: 0, verified: 0, misses: [{ row: 0, reason: 'no claim table' }], claims };
  if (claims.rows.length === 0)
    return {
      rel,
      total: 0,
      verified: 0,
      misses: [{ row: 0, reason: 'empty claim table' }],
      claims,
    };
  const misses: Miss[] = [];
  for (const r of claims.rows) {
    const why = checkRow(root, r);
    if (why) misses.push({ row: r.row, reason: why });
  }
  return {
    rel,
    total: claims.rows.length,
    verified: claims.rows.length - misses.length,
    misses,
    claims,
  };
}
