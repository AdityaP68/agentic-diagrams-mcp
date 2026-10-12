#!/usr/bin/env node
// A page for people: every diagram the server wrote, day by day, newest first, with a thumbnail and links to the
// picture and its source. Built from the daily records (index.jsonl, failures.jsonl) in the output directory; the
// server and the agent are not involved and nothing leaves the machine. Usage:
//   npm run gallery -- [--dir <outDir>]       writes <outDir>/index.html
// The records are read as untrusted input: day and file names are checked against the names the server can produce,
// every text is escaped, the page has no script and a content security policy that allows only local images.
import {
  closeSync,
  constants,
  fstatSync,
  ftruncateSync,
  lstatSync,
  openSync,
  realpathSync,
  writeSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readUsageWithNotes, type UsageLine } from './usage-report.ts';

const MAX_DAYS = 60;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PER_DAY = 500;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/;
const TOOL = /^[a-z][a-z0-9_]{1,60}$/;
const SOURCE_KINDS = new Set(['json', 'dot', 'mmd']);

const esc = (s: string): string =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

interface Entry {
  time: string;
  tool: string;
  files: { name: string; kind: string; bytes: number }[];
}

/** A record line reduced to what the page shows; undefined when it is not usable. */
function entryOf(rec: Record<string, unknown>): Entry | undefined {
  const tool = typeof rec.tool === 'string' && TOOL.test(rec.tool) ? rec.tool : undefined;
  if (!tool || rec.ok === false || !Array.isArray(rec.files)) return undefined;
  const files = rec.files.slice(0, 20).flatMap((f: unknown) => {
    const o = f as { name?: unknown; kind?: unknown; bytes?: unknown } | null;
    return o &&
      typeof o.name === 'string' &&
      FILE_NAME.test(o.name) &&
      typeof o.kind === 'string' &&
      /^[a-z0-9]{1,6}$/.test(o.kind)
      ? [
          {
            name: o.name,
            kind: o.kind,
            bytes: typeof o.bytes === 'number' && Number.isFinite(o.bytes) ? o.bytes : 0,
          },
        ]
      : [];
  });
  if (!files.length) return undefined;
  const time = typeof rec.time === 'string' ? rec.time.slice(11, 19) : '';
  return { time: /^\d\d:\d\d:\d\d$/.test(time) ? time : '', tool, files };
}

const kb = (n: number): string => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(0)} KB`);

/** The page. Pure: the same records give the same bytes (no clock, no randomness). */
export function renderGallery(lines: readonly UsageLine[], notes: readonly string[] = []): string {
  const days = new Map<string, { entries: Entry[]; failed: number; cut: number }>();
  for (const { day, kind, rec } of lines) {
    if (!DAY.test(day)) continue;
    const d = days.get(day) ?? { entries: [], failed: 0, cut: 0 };
    days.set(day, d);
    if (kind === 'failure') d.failed++;
    else {
      const e = entryOf(rec);
      if (e) {
        d.entries.push(e);
        // the newest are kept: when a day passes the cap the oldest go, and the page says so
        if (d.entries.length > MAX_PER_DAY) {
          d.entries.shift();
          d.cut++;
        }
      }
    }
  }
  const shown = [...days.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, MAX_DAYS);
  const body: string[] = [];
  for (const [day, d] of shown) {
    const items = [...d.entries].reverse().map((e) => {
      const png = e.files.find((f) => f.kind === 'png');
      const svg = e.files.find((f) => f.kind === 'svg');
      const thumb = png ?? svg;
      const link = (f: { name: string }, text: string) =>
        `<a href="${esc(`${day}/${f.name}`)}">${esc(text)}</a>`;
      const sources = e.files.filter((f) => SOURCE_KINDS.has(f.kind));
      const title = (svg ?? png ?? e.files[0]!).name.replace(/-[0-9a-f]{12}\.[a-z0-9]+$/, '');
      return `<li><a class="t" href="${esc(`${day}/${(svg ?? png ?? e.files[0]!).name}`)}">${
        thumb ? `<img loading="lazy" src="${esc(`${day}/${thumb.name}`)}" alt="">` : ''
      }</a><div><b>${esc(title)}</b><br><small>${esc(e.time)} · ${esc(e.tool)}${
        png ? ` · ${esc(kb(png.bytes))}` : ''
      }</small><br>${[
        svg && link(svg, 'svg'),
        png && link(png, 'png'),
        ...sources.map((s) => link(s, s.kind)),
      ]
        .filter(Boolean)
        .join(' · ')}</div></li>`;
    });
    body.push(
      `<section><h2>${esc(day)} <small>${d.entries.length} diagram${d.entries.length === 1 ? '' : 's'}${
        d.failed ? `, ${d.failed} failed call${d.failed === 1 ? '' : 's'}` : ''
      }${d.cut ? `, the ${d.cut} oldest are not shown` : ''}</small></h2><ul>${items.join('')}</ul></section>`,
    );
  }
  if (!body.length) body.push('<p>No diagrams recorded yet.</p>');
  const extra = notes.length
    ? `<footer>${notes.map((n) => `<p>${esc(n)}</p>`).join('')}</footer>`
    : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'unsafe-inline'">
<title>Diagrams</title>
<style>
:root{--bg:#fff;--fg:#111;--mute:#555;--line:#ddd}
@media (prefers-color-scheme:dark){:root{--bg:#000;--fg:#eee;--mute:#aaa;--line:#333}}
body{margin:0 auto;max-width:1100px;padding:24px 16px;background:var(--bg);color:var(--fg);font:14px/1.5 system-ui,sans-serif}
h1{font-size:20px}h2{font-size:16px;border-bottom:1px solid var(--line);padding-bottom:4px}small{color:var(--mute);font-weight:400}
ul{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}
li{display:flex;gap:10px;border:1px solid var(--line);border-radius:8px;padding:8px}
.t{flex:0 0 96px;display:block}img{width:96px;height:72px;object-fit:contain;background:#fff;border:1px solid var(--line)}
a{color:inherit}footer{color:var(--mute);margin-top:24px}
</style></head><body>
<h1>Diagrams</h1>
${body.join('\n')}
${extra}
</body></html>
`;
}

/** Write <outDir>/index.html, refusing a symlink or a non-file at that name. */
export function writeGallery(outDir: string): { path: string; days: number; notes: string[] } {
  const { lines, notes } = readUsageWithNotes(outDir, MAX_DAYS);
  const html = renderGallery(lines, notes);
  const path = join(outDir, 'index.html');
  try {
    const st = lstatSync(path);
    if (!st.isFile()) throw new Error(`${path} is not a regular file`);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  // no O_TRUNC at open: a hard-linked or replaced file is detected before anything is destroyed
  const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_NOFOLLOW, 0o644);
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.nlink > 1) throw new Error(`${path} is not a plain file with one link`);
    ftruncateSync(fd, 0);
    writeSync(fd, html);
  } finally {
    closeSync(fd);
  }
  return { path, days: new Set(lines.map((l) => l.day)).size, notes };
}

function main(): void {
  const i = process.argv.indexOf('--dir');
  const dir = resolve(
    (i > 0 ? process.argv[i + 1] : undefined) ??
      process.env['DIAGRAM_MCP_OUT_DIR'] ??
      'diagram-out',
  );
  try {
    if (!lstatSync(dir).isDirectory()) throw new Error('not a directory');
  } catch {
    console.log(`No output directory at ${dir}: nothing to show yet.`);
    return;
  }
  const r = writeGallery(dir);
  console.log(`Wrote ${r.path} (${r.days} day${r.days === 1 ? '' : 's'}). Open it in a browser.`);
  for (const n of r.notes) console.log(`note: ${n}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)
  main();
