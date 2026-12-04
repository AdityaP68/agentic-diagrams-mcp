/* eslint-disable @typescript-eslint/no-explicit-any */
// The two tools end to end (spec sections 2, 3, 6): old specs unchanged, what a rich result holds, hostile text,
// canary, same bytes twice (two processes, reordered keys, both worker orders) and the spec at the caps.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { drawDiagram } from '../../src/diagrams/index.ts';
import { SPECS as KIT } from '../fixtures/m6/specs.ts';
import { renderPng } from '../helpers/m6.ts';
import {
  KIND,
  NEGATIVES,
  NO_FINDINGS,
  THEMES,
  clone,
  cp,
  edit,
  largest,
  mx,
  okContent,
  openMatrix,
  oracle,
  parsed,
  plain,
  reordered,
  sortedFindings,
  styled,
  val,
  type Matrix,
} from '../helpers/matrix-styling.ts';
import { OLD, PINS } from './baseline.ts';

const repo = resolve(import.meta.dirname, '../..');
let srv: Matrix;
beforeAll(async () => {
  srv = await openMatrix();
}, 60_000);
afterAll(async () => srv?.close());

const sha = (s: string): string => createHash('sha256').update(s).digest('hex');
const noTime = (stats: any): any => {
  const rest = { ...stats };
  delete rest.durationMs;
  return rest;
};
const PNG = '89504e470d0a1a0a';

describe('old specs are unchanged', () => {
  for (const pin of PINS) {
    it(`${pin.name} (${pin.theme}): same file names, SVG, source and stats as before`, async () => {
      const r = await srv.drawn(OLD[pin.name], { theme: pin.theme });
      expect(r.names).toEqual([...pin.files]);
      expect(sha(r.svg)).toBe(pin.svgSha256);
      expect(sha(r.irText)).toBe(pin.sourceSha256);
      expect(noTime(r.sc.stats)).toStrictEqual(pin.stats);
    });
  }

  it.each(Object.keys(OLD))('%s: the result gains exactly empty checks', async (name) => {
    const r = await srv.drawn(OLD[name]);
    expect(
      Object.keys(r.sc)
        .sort()
        .filter((k) => k !== 'warnings'),
    ).toEqual(['checks', 'files', 'kind', 'stats']);
    expect(r.sc.checks).toStrictEqual(NO_FINDINGS);
  });

  it.each(Object.keys(OLD))('validate_diagram on %s: valid, kind, empty checks', async (name) => {
    expect(okContent(await srv.validate(OLD[name]))).toStrictEqual({
      valid: true,
      kind: KIND,
      checks: NO_FINDINGS,
    });
  });

  for (const theme of THEMES)
    it(`the existing m6 golden (${theme}) is still what the kit draws`, () => {
      const golden = readFileSync(join(repo, `test/golden/m6.${KIND}.${theme}.svg`), 'utf8');
      expect(drawDiagram(KIND, (KIT as any)[KIND], theme).svg).toBe(golden);
    });
});

describe('a rich result', () => {
  for (const theme of THEMES)
    it(`STYLED (${theme}): files, source, stats and PNG`, async () => {
      const r = await srv.drawn(styled(), { theme });
      await renderPng(r.svg);
      expect(r.png!.subarray(0, 8).toString('hex')).toBe(PNG);
      expect(r.sc.kind).toBe(KIND);
      expect(r.names).toHaveLength(3);
      for (const n of r.names)
        expect(n).toMatch(/^comparison-matrix-[0-9a-f]{12}\.(svg|png|json)$/);
      expect(r.ir.diagram).toBe(KIND);
      expect(r.ir.spec).toStrictEqual(styled());
      expect(r.sc.stats.drawn).toBe(18);
      expect(r.svg).toMatch(
        new RegExp(`<svg[^>]*width="${r.sc.stats.width}" height="${r.sc.stats.height}"`),
      );
      expect(r.svg).not.toMatch(/NaN|Infinity|<script|<foreignObject/);
      expect(r.svg).toBe(drawDiagram(KIND, styled(), theme).svg);
      expect(r.sc.checks).toStrictEqual(NO_FINDINGS);
    });

  it('with the preview, an image block and the preview size', async () => {
    const r = await srv.render(styled());
    const sc = okContent(r);
    expect(sc.preview.width).toBeGreaterThan(0);
    expect(sc.preview.width).toBeLessThanOrEqual(800);
    expect(r.content.some((c: any) => c.type === 'image')).toBe(true);
    expect(JSON.stringify(r)).not.toContain('<svg');
  });

  it('drawn counts the grid and the distinct pairs only', async () => {
    const dup = edit(styled(), NEGATIVES[3]![3]);
    expect((await srv.drawn(dup, { format: 'svg' })).sc.stats.drawn).toBe(18);
    const none = edit(styled(), (s) => delete s.pairs);
    expect((await srv.drawn(none, { format: 'svg' })).sc.stats.drawn).toBe(16);
  });

  it('clipped text counts in truncatedLabels and warns as today', async () => {
    const r = await srv.drawn(mx([['x']], { takeaway: 'W'.repeat(200) }), { format: 'svg' });
    expect(r.sc.stats.truncatedLabels).toBeGreaterThanOrEqual(1);
    expect(r.sc.warnings?.join(' ')).toContain('shortened');
    expect(r.svg).toContain(cp(0x2026));
  });
});

// ---------- hostile text -----------------------------------------------------------------------------------------

const NASTY = `<>&"' ]]> --> <script> ${cp(0x1f600, 0x10400, 0x1d11e)} `;
/** NASTY repeated up to `max` UTF-16 units, cut between code points. */
const full = (max: number): string => {
  let out = '';
  for (const ch of NASTY.repeat(20)) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out.trim();
};
const KEYS = ['<&"\'>', ']]>', '<b>', '&amp;', '"/>', cp(0x1f600).repeat(6)];
const hostile = (): any => {
  const columns = [0, 1].map((i) => `${i}${full(58)}`);
  const labels = [0, 1, 2].map((i) => `${i}${full(78)}`);
  return {
    title: full(120),
    takeaway: full(200),
    corner: full(60),
    columns,
    columnGroups: [{ label: full(60), columns }],
    values: KEYS.map((key, i) => ({
      key,
      label: full(60),
      color: ['blue', 'red', 'green', 'teal', 'grey', 'orange'][i],
      ...(i % 3 === 2 ? { symbol: 'warn' } : {}),
    })),
    rows: labels.map((label, i) => ({
      label,
      group: i < 2 ? full(60) : `x${full(58)}`,
      cells: [`${KEYS[2 * i]} ${full(140)}`, `${KEYS[2 * i + 1]} ${full(140)}`],
    })),
    pairs: {
      title: full(60),
      list: [
        { rows: [labels[0], labels[1]], value: KEYS[0] },
        { rows: [labels[2], labels[0]], value: KEYS[1] },
        { rows: [labels[2], labels[1]], value: KEYS[2] },
      ],
    },
  };
};

describe('hostile text', () => {
  for (const theme of THEMES)
    it(`${theme}: markup in every field and in keys is escaped; the PNG renders`, async () => {
      const r = await srv.drawn(hostile(), { theme });
      await renderPng(r.svg);
      expect(r.png!.subarray(0, 8).toString('hex')).toBe(PNG);
      expect(r.svg).not.toContain('<script');
      expect(r.svg).not.toContain('<b>');
      expect(r.svg).not.toContain(']]>');
      expect(r.svg).toContain('&lt;');
      expect(r.svg).not.toMatch(/\p{Surrogate}/u);
      expect(r.sc.checks).toStrictEqual(NO_FINDINGS);
      expect(JSON.stringify(r.sc.stats)).not.toContain('script');
    });

  it('names that look like prototype members draw like any other', async () => {
    const s = {
      columns: ['__proto__', 'constructor'],
      columnGroups: [{ label: 'toString', columns: ['__proto__', 'constructor'] }],
      values: [val('X')],
      rows: [
        { label: '__proto__', group: '__proto__', cells: ['X', 'X __proto__'] },
        { label: 'constructor', group: '__proto__', cells: ['X constructor', 'X'] },
      ],
      pairs: { list: [{ rows: ['__proto__', 'constructor'], value: 'X' }] },
    };
    const r = await srv.drawn(s);
    await renderPng(r.svg);
    expect(r.sc.checks).toStrictEqual(NO_FINDINGS);
    expect(r.sc.stats.drawn).toBe(5);
    expect(r.svg).toContain('__proto__');
    expect(r.svg).not.toMatch(/\[object |function /);
  });
});

// ---------- canary -----------------------------------------------------------------------------------------------

const z = (s: string) => `zqx${s}`;
/** Every text field, key and group carries `zqx`; the findings stay the same. */
function canaryOf(spec: any): any {
  const s = clone(spec);
  const cell = (c: string) => {
    if (c === '') return c;
    const at = c.indexOf(' ');
    return at < 0 ? z(c) : `${z(c.slice(0, at))} ${z(c.slice(at + 1))}`;
  };
  s.title = z(' title');
  s.takeaway = z(' takeaway');
  s.corner = z(' corner');
  s.columns = s.columns.map(z);
  for (const g of s.columnGroups) {
    g.label = z(g.label);
    g.columns = g.columns.map(z);
  }
  for (const v of s.values) {
    v.key = z(v.key);
    v.label = z(v.label);
  }
  for (const r of s.rows) {
    r.label = z(r.label);
    r.group = z(r.group);
    r.cells = r.cells.map(cell);
  }
  s.pairs.title = z(' pairs');
  for (const p of s.pairs.list) {
    p.rows = p.rows.map(z);
    p.value = z(p.value);
  }
  return s;
}

describe('canary: no key, label, title, group, column name or cell text reaches the result', () => {
  const cases: [string, string | undefined, any][] = [
    ['STYLED', undefined, canaryOf(styled())],
    ...NEGATIVES.map(([code, , , change]): [string, string, any] => [
      code,
      code,
      canaryOf(edit(styled(), change)),
    ]),
  ];
  it.each(cases)(
    '%s: both tools, both themes',
    async (_n, code, spec) => {
      const v = okContent(await srv.validate(spec));
      expect(JSON.stringify(v)).not.toMatch(/zqx/i);
      expect(plain(v.checks.items).map((f) => f.code)).toEqual(code ? [code] : []);
      expect(sortedFindings(plain(v.checks.items))).toEqual(sortedFindings(oracle(parsed(spec))));
      for (const theme of THEMES) {
        const r = await srv.render(spec, { theme });
        const sc = okContent(r);
        expect(sc.checks).toStrictEqual(v.checks);
        const said = JSON.stringify([sc, r.content.filter((c: any) => c.type !== 'image')]);
        expect(said).not.toMatch(/zqx/i);
      }
    },
    120_000,
  );
});

// ---------- determinism ------------------------------------------------------------------------------------------

describe('same bytes twice', () => {
  const withFindings = () =>
    edit(styled(), (s) => {
      s.values.push({ key: 'J', label: 'later', color: 'blue' });
      s.rows[0].cells[2] = 'm:';
      s.rows[3].cells[0] = 'odd';
      s.pairs.list.push(s.pairs.list[0]);
      s.rows.push(...s.rows.splice(1, 1));
    });

  it('two processes, reordered keys, opposite and concurrent render orders', async () => {
    const other = await openMatrix();
    try {
      const jobs = [styled(), withFindings()].flatMap((spec) =>
        THEMES.map((theme) => ({ spec, theme })),
      );
      const a: any[] = [];
      for (const j of jobs) a.push(await srv.drawn(j.spec, { theme: j.theme }));
      const b = (
        await Promise.all(
          [...jobs].reverse().map((j) => other.drawn(reordered(j.spec), { theme: j.theme })),
        )
      ).reverse();
      jobs.forEach((_, i) => {
        expect(b[i]!.names).toEqual(a[i].names);
        expect(b[i]!.svg).toBe(a[i].svg);
        expect(b[i]!.png!.equals(a[i].png)).toBe(true);
        expect(JSON.stringify(b[i]!.sc.checks)).toBe(JSON.stringify(a[i].sc.checks));
      });
      expect(
        JSON.stringify((await other.validate(reordered(withFindings()))).structuredContent),
      ).toBe(JSON.stringify((await srv.validate(withFindings())).structuredContent));
    } finally {
      await other.close();
    }
  }, 240_000);
});

// ---------- bounds -----------------------------------------------------------------------------------------------

describe('the largest valid spec', () => {
  it('60 x 12, 16 values, 12 column groups, 200 pairs: checked and drawn, same bytes twice', async () => {
    const other = await openMatrix();
    try {
      expect(okContent(await srv.validate(largest()))).toStrictEqual({
        valid: true,
        kind: KIND,
        checks: NO_FINDINGS,
      });
      const [a, b] = await Promise.all([
        srv.drawn(largest(), { preview: true }),
        other.drawn(largest(), { preview: true }),
      ]);
      expect(a.sc.stats.drawn).toBe(920);
      expect(a.sc.checks).toStrictEqual(NO_FINDINGS);
      expect(a.sc.preview.width).toBeLessThanOrEqual(800);
      expect(a.png!.subarray(0, 8).toString('hex')).toBe(PNG);
      expect(b.names).toEqual(a.names);
      expect(b.svg).toBe(a.svg);
      expect(b.png!.equals(a.png!)).toBe(true);
    } finally {
      await other.close();
    }
  }, 240_000);
});
