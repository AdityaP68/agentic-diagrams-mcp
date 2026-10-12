// The gallery: a static page built from the daily records, safe against hostile records, deterministic, offline.
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderGallery, writeGallery } from '../../scripts/gallery.ts';
import type { UsageLine } from '../../scripts/usage-report.ts';

const rec = (day: string, over: Record<string, unknown> = {}): UsageLine => ({
  day,
  kind: 'record',
  rec: {
    v: 1,
    time: `${day}T09:30:05+05:30`,
    tool: 'render_graph',
    ok: true,
    files: [
      { name: 'orders-0123456789ab.svg', kind: 'svg', bytes: 4000 },
      { name: 'orders-0123456789ab.png', kind: 'png', bytes: 20_480 },
      { name: 'orders-0123456789ab.json', kind: 'json', bytes: 900 },
    ],
    ...over,
  },
});

describe('renderGallery', () => {
  const page = renderGallery([
    rec('2026-10-12'),
    rec('2026-10-11'),
    { day: '2026-10-12', kind: 'failure', rec: { tool: 'render_graph' } },
  ]);

  it('lists days newest first with a thumbnail, links to the picture and its source, and the failures', () => {
    expect(page.indexOf('2026-10-12')).toBeLessThan(page.indexOf('2026-10-11'));
    expect(page).toContain('src="2026-10-12/orders-0123456789ab.png"');
    expect(page).toContain('href="2026-10-12/orders-0123456789ab.svg"');
    expect(page).toContain('href="2026-10-12/orders-0123456789ab.json"');
    expect(page).toContain('1 failed call');
    expect(page).toContain('09:30:05');
    expect(page).toContain('<b>orders</b>');
  });

  it('is offline and static: no script, a policy that allows only local images, no absolute URL', () => {
    expect(page).not.toMatch(/<script/i);
    expect(page).toContain('Content-Security-Policy');
    expect(page).toContain("img-src 'self'");
    expect(page).not.toMatch(/https?:\/\//);
    expect(page).not.toMatch(/src="\//);
  });

  it('is deterministic: the same records, the same bytes', () => {
    expect(renderGallery([rec('2026-10-12')])).toBe(renderGallery([rec('2026-10-12')]));
  });

  it('says so when there is nothing', () => {
    expect(renderGallery([])).toContain('No diagrams recorded yet');
  });
});

describe('hostile records', () => {
  it('file names that are not names the server makes are dropped, never put in a link', () => {
    const bad = [
      '../../etc/passwd',
      'a"onerror="x',
      '<img src=x>.png',
      'a b.png',
      '.hidden.png',
      '',
      'x'.repeat(400) + '.png',
      'a/b.png',
    ];
    const p = renderGallery([
      rec('2026-10-12', { files: bad.map((name) => ({ name, kind: 'png', bytes: 1 })) }),
    ]);
    expect(p).not.toMatch(/passwd|onerror|<img src=x>|hidden/);
    expect(p).toContain('0 diagrams');
  });

  it('text is escaped: a hostile tool, time or kind cannot add markup', () => {
    const p = renderGallery([
      rec('2026-10-12', { tool: '<script>alert(1)</script>' }),
      rec('2026-10-12', { time: '2026-10-12T<b>x</b>' }),
      rec('2026-10-12', { files: [{ name: 'ok-0123456789ab.png', kind: '"><svg', bytes: 1 }] }),
    ]);
    expect(p).not.toMatch(/<script>alert|<b>x|"><svg/);
  });

  it('a day name that is not a date is never used, bytes that are not numbers are shown as 0', () => {
    const p = renderGallery([
      { day: '../x', kind: 'record', rec: rec('2026-10-12').rec },
      rec('2026-10-12', { files: [{ name: 'a-0123456789ab.png', kind: 'png', bytes: 'big' }] }),
    ]);
    expect(p).toContain('0 B');
  });

  it('past the cap the newest are kept and the page says how many were cut', () => {
    const many: UsageLine[] = [];
    for (let i = 0; i < 520; i++)
      many.push(
        rec('2026-10-12', { files: [{ name: `d${i}-0123456789ab.png`, kind: 'png', bytes: 1 }] }),
      );
    const p = renderGallery(many);
    expect(p).toContain('the 20 oldest are not shown');
    expect(p).toContain('d519-0123456789ab.png');
    expect(p).not.toContain('d0-0123456789ab.png');
  });

  it('is bounded: at most 500 diagrams a day and 60 days', () => {
    const many: UsageLine[] = [];
    for (let i = 0; i < 700; i++) many.push(rec('2026-10-12'));
    expect((renderGallery(many).match(/<li>/g) ?? []).length).toBe(500);
    const days: UsageLine[] = [];
    for (let i = 0; i < 90; i++)
      days.push(
        rec(
          `2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`,
        ),
      );
    expect((renderGallery(days).match(/<section>/g) ?? []).length).toBe(60);
  });
});

describe('writeGallery', () => {
  const tmp = () => realpathSync(mkdtempSync(join(tmpdir(), 'gallery-')));
  it('writes index.html next to the day folders', () => {
    const out = tmp();
    mkdirSync(join(out, '2026-10-12'));
    writeFileSync(
      join(out, '2026-10-12', 'index.jsonl'),
      `${JSON.stringify(rec('2026-10-12').rec)}\n`,
    );
    const r = writeGallery(out);
    expect(r.days).toBe(1);
    expect(readFileSync(join(out, 'index.html'), 'utf8')).toContain('orders');
  });
  it('refuses a hard-linked index.html without destroying the other name', () => {
    const out = tmp();
    const elsewhere = tmp();
    writeFileSync(join(elsewhere, 'precious.txt'), 'keep me');
    linkSync(join(elsewhere, 'precious.txt'), join(out, 'index.html'));
    expect(() => writeGallery(out)).toThrow();
    expect(readFileSync(join(elsewhere, 'precious.txt'), 'utf8')).toBe('keep me');
  });
  it('refuses to write through a symlink at index.html', () => {
    const out = tmp();
    const elsewhere = tmp();
    symlinkSync(join(elsewhere, 'target.html'), join(out, 'index.html'));
    expect(() => writeGallery(out)).toThrow();
  });
});
