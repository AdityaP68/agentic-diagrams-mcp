// Style parity: the bytes of every picture, in both styles and both variants, through both engines, are the same before
// and after the style registry. One sha256 per (kind, engine, style, variant) for the showcase kinds (charts and
// specs, data structures, traces, folder pictures, graphs) and one `draw` graph, kept in
// `test/golden/style-parity.json`.
//
// The golden is written ONCE, on the code as it was before the refactor, and never changes in it:
//   npm run snapshots:update -- --reason "style registry baseline"
// (the helper in test/helpers/golden.ts writes it only when SNAPSHOT_REASON is set). Do not edit it by hand.
// Contract: docs/knowledge/spec/style-registry.md ("Rendering is unchanged").
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ThemeName } from '../../src/render/theme.ts';
import { expectGolden } from '../helpers/golden.ts';
import { PARITY_CASES } from '../helpers/style-cases.ts';
import { sha256 } from '../helpers/styles.ts';

const FILE = 'style-parity.json';
const STYLES = ['classic', 'line'] as const;
const VARIANTS = ['light', 'dark'] as const;
const themeOf = (style: (typeof STYLES)[number], v: (typeof VARIANTS)[number]): ThemeName =>
  style === 'line' ? (`line-${v}` as ThemeName) : v;

const golden: Record<string, string> | undefined =
  !process.env.SNAPSHOT_REASON && existsSync(join(import.meta.dirname, '../golden', FILE))
    ? (JSON.parse(readFileSync(join(import.meta.dirname, '../golden', FILE), 'utf8')) as Record<
        string,
        string
      >)
    : undefined;
const computed = new Map<string, string>();

/** One case: for every style and variant, the SVG (async for the engines) is hashed under its key. */
function parityCase(
  kind: string,
  engine: string,
  draw: (theme: ThemeName) => string | Promise<string>,
) {
  it(`${kind} (${engine})`, async () => {
    const mismatched: string[] = [];
    for (const style of STYLES)
      for (const variant of VARIANTS) {
        const key = `${kind}|${engine}|${style}|${variant}`;
        const svg = await draw(themeOf(style, variant));
        expect(svg.length, key).toBeGreaterThan(100);
        const h = sha256(svg);
        computed.set(key, h);
        if (golden && golden[key] !== h) mismatched.push(key);
      }
    if (!process.env.SNAPSHOT_REASON)
      expect(
        golden !== undefined,
        `missing golden ${FILE}; it is created once, before the refactor, with npm run snapshots:update -- --reason "style registry baseline"`,
      ).toBe(true);
    expect(mismatched, 'bytes changed in these (kind, engine, style, variant)').toEqual([]);
  }, 90_000);
}

for (const group of [...new Set(PARITY_CASES.map((c) => c.group))])
  describe(group, () => {
    for (const c of PARITY_CASES.filter((x) => x.group === group))
      parityCase(c.kind, c.engine, c.draw);
  });

// ---- the table itself --------------------------------------------------------------------------------------------------
describe('the parity table', () => {
  it('has the same keys as test/golden/style-parity.json (written once, before the refactor)', () => {
    expect(computed.size, 'run the whole file').toBeGreaterThan(200);
    const table = Object.fromEntries(
      [...computed].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    );
    if (!process.env.SNAPSHOT_REASON) {
      expect(golden, `missing golden ${FILE}`).toBeDefined();
      expect(Object.keys(golden!).sort()).toEqual(Object.keys(table));
    }
    expectGolden(FILE, `${JSON.stringify(table, null, 2)}\n`);
  });
});
