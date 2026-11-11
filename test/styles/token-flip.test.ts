// The token flip test: every token of every built-in style is flipped in a scratch copy, the same small set of pictures
// is drawn again, and a token that changes no byte must be on the spec's list of tokens no painter draws yet (and the
// other way round: a listed token that now changes bytes has to leave the list). A token a painter silently ignores can
// no longer hide behind the style registry. Contract: docs/knowledge/spec/style-registry.md ("Tokens no painter draws").
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { drawDiagram } from '../../src/diagrams/index.ts';
import { GraphSchema } from '../../src/ir/schema.ts';
import { chooseEngine } from '../../src/render/index.ts';
import { runJob } from '../../src/render/jobs.ts';
import { getRenderStyle, setRenderStyle } from '../../src/render/style.ts';
import { resolveTokens } from '../../src/render/styles/registry.ts';
import { THEMES, type ThemeName } from '../../src/render/theme.ts';
import { PARITY_CASES } from '../helpers/style-cases.ts';
import { NOT_DRAWN, expandBraces, flipped, leafPaths, withTokens } from '../helpers/style-flip.ts';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
type Draw = (theme: ThemeName) => string | Promise<string>;
const parity = (key: string): Draw => {
  const [kind, engine] = key.split('|');
  const c = PARITY_CASES.find((x) => x.kind === kind && x.engine === engine);
  if (!c) throw new Error(`no parity case ${key}`);
  return c.draw;
};

// A graph with eight kinds (every `fills.kind` slot), a pie with 24 slices (every series colour and the later passes), and the engine choice (`layout.preferElk`).
const kindsGraph = GraphSchema.parse({
  version: 1,
  directed: true,
  nodes: Array.from({ length: 8 }, (_, i) => ({ id: `n${i}`, label: `Node ${i}`, kind: `k${i}` })),
  edges: Array.from({ length: 7 }, (_, i) => ({ source: `n${i}`, target: `n${i + 1}` })),
  groups: [],
  meta: {},
});
const manySlices = {
  slices: Array.from({ length: 24 }, (_, i) => ({ label: `s${i}`, value: 30 - i })),
};
const plain = GraphSchema.parse({
  version: 1,
  directed: true,
  nodes: [{ id: 'a' }, { id: 'b' }],
  edges: [{ source: 'a', target: 'b' }],
  groups: [],
  meta: {},
});
const graphDraw =
  (engine: 'graphviz' | 'elk'): Draw =>
  async (theme) =>
    (
      (await runJob({
        kind: engine,
        graph: kindsGraph,
        opts: { theme, rankdir: 'LR' },
      } as never)) as {
        svg: string;
      }
    ).svg;

/** The pictures: a set chosen so that their union draws every token the full parity set draws (see the spec). */
const CASES: { name: string; draw: Draw }[] = [
  ...[
    'graph-modules|elk',
    'draw|elk',
    'sorting-frames|-',
    'dp-table|-',
    'red-black-tree|-',
    'sankey|-',
    'heatmap|-',
    'pyramid|-',
    'folder-treemap|-',
  ].map((k) => ({ name: k, draw: parity(k) })),
  { name: 'kinds|graphviz', draw: graphDraw('graphviz') },
  { name: 'kinds|elk', draw: graphDraw('elk') },
  // the shape, tone, role and end sheets (spec "Sheets"): they draw `node.fill`, `arrow`, `fills.tone`, group titles
  ...(['shape-sheet', 'ends-sheet'] as const).flatMap((sheet) =>
    (['elk', 'graphviz'] as const).map((engine) => ({
      name: `${sheet}|${engine}`,
      draw: async (theme: ThemeName) =>
        (
          (await runJob({
            kind: engine,
            graph: GraphSchema.parse(
              JSON.parse(
                readFileSync(join(import.meta.dirname, `../fixtures/shapes/${sheet}.json`), 'utf8'),
              ),
            ),
            opts: { theme, rankdir: 'LR' },
          } as never)) as { svg: string }
        ).svg,
    })),
  ),
  { name: 'pie-24|-', draw: (theme) => drawDiagram('pie', manySlices, theme).svg },
  { name: 'choose-engine', draw: () => chooseEngine(plain, 'auto') },
];

const COMBOS: { style: string; variant: 'light' | 'dark'; theme: ThemeName }[] = [
  { style: 'classic', variant: 'light', theme: 'light' },
  { style: 'line', variant: 'light', theme: 'line-light' },
  { style: 'classic', variant: 'dark', theme: 'dark' },
  { style: 'line', variant: 'dark', theme: 'line-dark' },
];

afterAll(() => setRenderStyle('classic'));

const baseline = async (c: (typeof COMBOS)[number]): Promise<Map<string, string>> => {
  setRenderStyle(c.style);
  const m = new Map<string, string>();
  for (const k of CASES) m.set(k.name, sha(String(await k.draw(c.theme))));
  return m;
};

/** Does flipping `path` in this style and variant change a byte of any picture? */
async function moves(c: (typeof COMBOS)[number], base: Map<string, string>, path: string) {
  setRenderStyle(c.style);
  const f = flipped(resolveTokens(c.style, c.variant), path);
  return withTokens(c.theme, f, async () => {
    for (const k of CASES)
      if (sha(String(await k.draw(c.theme))) !== base.get(k.name)) return k.name;
    return undefined;
  });
}

describe('the flip harness itself', () => {
  it('draws the same bytes twice, so a changed byte means a changed token', async () => {
    for (const c of COMBOS) {
      const a = await baseline(c);
      const b = await baseline(c);
      expect([...b], c.theme).toEqual([...a]);
    }
  }, 120_000);
  it('a drawn token moves bytes, the real tables are put back, and the style is as it was', async () => {
    const c = COMBOS[0]!;
    const base = await baseline(c);
    const before = THEMES.light;
    expect(await moves(c, base, 'colour.muted')).toBeDefined();
    expect(await moves(c, base, 'fills.kind.6')).toBeDefined();
    expect(await moves(c, base, 'series.colours.7')).toBeDefined();
    expect(await moves(c, base, 'layout.preferElk')).toBe('choose-engine');
    expect(THEMES.light).toBe(before);
    expect([...(await baseline(c))]).toEqual([...base]);
    expect(getRenderStyle()).toBe('classic');
  }, 120_000);
  it('a token nothing draws moves nothing', async () => {
    const c = COMBOS[0]!;
    const base = await baseline(c);
    expect(await moves(c, base, 'shadow')).toBeUndefined();
    expect(await moves(c, base, 'colour.accentText')).toBeUndefined();
  }, 120_000);
  it('expandBraces expands every group of a spec path', () => {
    expect(expandBraces('a.b')).toEqual(['a.b']);
    expect(expandBraces('t.{x,y}.{p,q}')).toEqual(['t.x.p', 't.x.q', 't.y.p', 't.y.q']);
  });
  it('flips one token at a time and gives a value of the same kind', () => {
    const t = resolveTokens('line', 'light');
    const f = flipped(t, 'tones.hatch.mark') as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(f.tones.hatch.mark).not.toBe(t.tones.hatch!.mark);
    expect(JSON.stringify(t)).toBe(JSON.stringify(resolveTokens('line', 'light')));
    expect(leafPaths(t).length).toBeGreaterThan(100);
    expect(new Set(leafPaths(t)).size).toBe(leafPaths(t).length);
  });
});

describe('the spec lists exactly the tokens that move no byte', () => {
  const spec = readFileSync(
    join(import.meta.dirname, '../../docs/knowledge/spec/style-registry.md'),
    'utf8',
  );
  const listed = (): string[] => {
    const m = /<!-- not-drawn:start -->([\s\S]*?)<!-- not-drawn:end -->/.exec(spec);
    expect(m, 'the spec has no not-drawn block').not.toBeNull();
    return [...m![1]!.matchAll(/`([^`]+)`/g)].flatMap((x) => expandBraces(x[1]!)).sort();
  };
  it('the list in the spec is the list in the test', () => {
    expect(listed()).toEqual([...NOT_DRAWN].sort());
  });
  it('every token of both built-ins that no picture shows is on the list, and nothing else is', async () => {
    const paths = new Set<string>();
    for (const c of COMBOS)
      for (const p of leafPaths(resolveTokens(c.style, c.variant))) paths.add(p);
    const bases = new Map<string, Map<string, string>>();
    for (const c of COMBOS) bases.set(c.theme, await baseline(c));
    const undrawn: string[] = [];
    for (const p of [...paths].sort()) {
      let drawn = false;
      for (const c of COMBOS) {
        if (!leafPaths(resolveTokens(c.style, c.variant)).includes(p)) continue;
        if ((await moves(c, bases.get(c.theme)!, p)) !== undefined) {
          drawn = true;
          break;
        }
      }
      if (!drawn) undrawn.push(p);
    }
    expect(
      undrawn,
      'a token that changes no byte: wire it into a painter, or list it as not drawn (spec and NOT_DRAWN)',
    ).toEqual([...NOT_DRAWN].sort());
  }, 280_000);
});
