// M11 batch C: chart-treemap, chart-sunburst, sankey, chord. Goldens, invariants, PNG render, numbers recomputed
// from the specs, structural validation (cycles, references, depth) and hostile input.
import { describe, expect, it } from 'vitest';
import { drawDiagram, validateCustomDiagram } from '../../src/diagrams/index.ts';
import { buildForest } from '../../src/diagrams/chart-tree.ts';
import { topoLayers } from '../../src/diagrams/chart-network.ts';
import { SPECS } from '../fixtures/m11/specs.ts';
import { expectGolden } from '../helpers/golden.ts';
import { checkChart } from '../helpers/m11.ts';
import { renderPng } from '../helpers/m6.ts';

const C = ['chart-treemap', 'chart-sunburst', 'sankey', 'chord'];
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const titles = (svg: string): string[] =>
  [...svg.matchAll(/<title>([^<]*)<\/title>/g)].map((m) => m[1]!);
const valid = (kind: string, spec: unknown) => validateCustomDiagram(kind, spec).valid;
const issue = (kind: string, spec: unknown) => {
  const v = validateCustomDiagram(kind, spec);
  expect(v.valid).toBe(false);
  return v.valid ? undefined : v.issues[0]!;
};
const run = async (kind: string, spec: unknown) => {
  for (const theme of ['light', 'dark'] as const) {
    const d = drawDiagram(kind, spec, theme);
    checkChart(d);
    await renderPng(d.svg);
  }
};

describe('M11 batch C goldens', () => {
  for (const name of C)
    for (const theme of ['light', 'dark'] as const)
      it(`${name} (${theme})`, async () => {
        const d = drawDiagram(name, SPECS[name], theme);
        checkChart(d);
        await renderPng(d.svg);
        expectGolden(`m11.${name}.${theme}.svg`, d.svg);
      });
  it('is deterministic', () => {
    for (const name of C)
      expect(drawDiagram(name, clone(SPECS[name]), 'light').svg).toBe(
        drawDiagram(name, clone(SPECS[name]), 'light').svg,
      );
  });
});

describe('hierarchy numbers', () => {
  const nodes = (
    SPECS['chart-treemap'] as { nodes: { id: string; parent?: string; value?: number }[] }
  ).nodes;

  it('inner values are the sums of their leaves, shares are of the grand total (757)', () => {
    const forest = buildForest(nodes);
    expect(forest.map((f) => [f.id, f.value])).toEqual([
      ['src', 470],
      ['docs', 160],
      ['assets', 115],
      ['README.md', 12],
    ]);
    for (const kind of ['chart-treemap', 'chart-sunburst']) {
      const tips = titles(drawDiagram(kind, SPECS[kind], 'light').svg);
      expect(tips).toContain('src: 470KB (62.1% of total)');
      expect(tips).toContain('src / lib / parser.ts: 210KB (27.7% of total)');
      expect(tips).toContain('assets: 115KB (15.2% of total)');
      expect(tips).toHaveLength(nodes.length + 1); // one per node and the svg title
    }
  });

  it('treemap: sibling tile areas are proportional to their values', () => {
    const svg = drawDiagram('chart-treemap', SPECS['chart-treemap'], 'light').svg;
    const area = (tip: string): number => {
      const m = new RegExp(
        `<title>${tip.replace(/[()/.]/g, '\\$&')}[^<]*</title><rect x="[-\\d.]+" y="[-\\d.]+" width="([\\d.]+)" height="([\\d.]+)"`,
      ).exec(svg);
      expect(m, tip).toBeTruthy();
      return Number(m![1]) * Number(m![2]);
    };
    expect(area('src / lib / parser.ts') / area('src / lib / lexer.ts')).toBeCloseTo(210 / 95, 1);
    expect(area('src / app / main.ts') / area('src / app / util.ts')).toBeCloseTo(120 / 45, 1);
    expect(area('assets / logo.png') / area('assets / font.woff')).toBeCloseTo(80 / 35, 1);
  });

  it('sunburst: the top-level table lists every branch with its value and share', () => {
    const d = drawDiagram('chart-sunburst', SPECS['chart-sunburst'], 'light');
    const texts = d.texts.map((t) => t.text);
    for (const s of [
      'src',
      'docs',
      'assets',
      'README.md',
      '470KB',
      '160KB',
      '115KB',
      '12KB',
      '62.1%',
      '21.1%',
      '15.2%',
      '1.6%',
    ])
      expect(texts).toContain(s);
    expect(d.drawn).toBe(nodes.length);
  });

  it('a forest, a single leaf and a depth-6 chain render', async () => {
    await run('chart-treemap', {
      nodes: [
        { id: 'a', value: 1 },
        { id: 'b', value: 2 },
      ],
    });
    await run('chart-sunburst', { nodes: [{ id: 'only', value: 5 }] });
    const chain = Array.from({ length: 6 }, (_, i) => ({
      id: `n${i}`,
      ...(i ? { parent: `n${i - 1}` } : {}),
      ...(i === 5 ? { value: 3 } : {}),
    }));
    await run('chart-treemap', { nodes: chain });
    await run('chart-sunburst', { nodes: chain });
  });
});

describe('hierarchy validation', () => {
  const base = () =>
    clone(SPECS['chart-treemap']) as { nodes: { id: string; parent?: string; value?: number }[] };
  for (const kind of ['chart-treemap', 'chart-sunburst']) {
    it(`${kind}: ids, parents, cycles, depth, leaf values`, () => {
      let s = base();
      s.nodes.push({ id: 'src', value: 1 });
      expect(issue(kind, s)?.path).toBe(`nodes[${s.nodes.length - 1}].id`);
      s = base();
      s.nodes[2]!.parent = 'missing';
      expect(issue(kind, s)?.path).toBe('nodes[2].parent');
      s = base();
      s.nodes[0]!.parent = 'app'; // src -> app -> src
      expect(valid(kind, s)).toBe(false);
      s = base();
      s.nodes[2]!.value = undefined;
      expect(issue(kind, s)?.path).toBe('nodes[2].value');
      s = base();
      s.nodes[0]!.value = 5;
      expect(issue(kind, s)?.path).toBe('nodes[0].value');
      s = base();
      s.nodes[2]!.value = 0;
      expect(valid(kind, s)).toBe(false);
      const deep = Array.from({ length: 7 }, (_, i) => ({
        id: `n${i}`,
        ...(i ? { parent: `n${i - 1}` } : {}),
        ...(i === 6 ? { value: 1 } : {}),
      }));
      expect(issue(kind, { nodes: deep })?.path).toBe('nodes[6].parent');
      expect(
        valid(kind, { nodes: Array.from({ length: 501 }, (_, i) => ({ id: `n${i}`, value: 1 })) }),
      ).toBe(false);
      expect(valid(kind, { nodes: [{ id: 'a', value: 1, extra: 1 }] })).toBe(false);
    });
  }
  it('a self-parent and a long cycle are rejected in linear time', () => {
    expect(valid('chart-treemap', { nodes: [{ id: 'a', parent: 'a' }] })).toBe(false);
    const ring = Array.from({ length: 500 }, (_, i) => ({
      id: `n${i}`,
      parent: `n${(i + 1) % 500}`,
    }));
    const t0 = Date.now();
    expect(valid('chart-sunburst', { nodes: ring })).toBe(false);
    expect(Date.now() - t0).toBeLessThan(1500);
  });
});

describe('maximum hierarchies', () => {
  it('500 leaves under 10 parents render within the canvas', async () => {
    const nodes = [
      ...Array.from({ length: 10 }, (_, p) => ({ id: `group ${p}` })),
      ...Array.from({ length: 490 }, (_, i) => ({
        id: `item ${i}`,
        parent: `group ${i % 10}`,
        value: 1 + ((i * 7) % 13),
      })),
    ];
    for (const kind of ['chart-treemap', 'chart-sunburst']) {
      const t0 = Date.now();
      await run(kind, { nodes });
      expect(Date.now() - t0).toBeLessThan(20000);
    }
  });
  it('tiny tiles are reported in the parent tooltip, not dropped', () => {
    const nodes = [
      { id: 'big', value: 1e9 },
      { id: 'pack' },
      ...Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, parent: 'pack', value: 1 })),
    ];
    const svg = drawDiagram('chart-treemap', { nodes, width: 240, height: 160 }, 'light').svg;
    expect(svg).toMatch(/contains 30 items too small to draw/);
  });
});

describe('sankey', () => {
  const spec = SPECS.sankey as {
    nodes: string[];
    links: { source: string; target: string; value: number }[];
  };

  it('layers are longest paths; a cycle gives undefined', () => {
    expect(
      topoLayers(3, [
        [0, 1],
        [1, 2],
        [0, 2],
      ]),
    ).toEqual([0, 1, 2]);
    expect(
      topoLayers(2, [
        [0, 1],
        [1, 0],
      ]),
    ).toBeUndefined();
    expect(topoLayers(1, [[0, 0]])).toBeUndefined();
  });
  it('every link is in a tooltip; node heights are proportional to max(in, out)', () => {
    const d = drawDiagram('sankey', spec, 'light');
    const tips = titles(d.svg);
    for (const l of spec.links) expect(tips).toContain(`${l.source} to ${l.target}: ${l.value}TWh`);
    expect(tips).toContain('Power plants: in 95TWh, out 95TWh');
    expect(tips).toContain('Gas: in 0TWh, out 40TWh');
    expect(d.drawn).toBe(spec.nodes.length + spec.links.length);
    const h = (tip: string): number => {
      const m = new RegExp(
        `<title>${tip}</title><rect x="[-\\d.]+" y="[-\\d.]+" width="[-\\d.]+" height="([\\d.]+)"`,
      ).exec(d.svg);
      expect(m, tip).toBeTruthy();
      return Number(m![1]);
    };
    expect(h('Power plants: in 95TWh, out 95TWh') / h('Coal: in 0TWh, out 40TWh')).toBeCloseTo(
      95 / 40,
      1,
    );
    expect(h('Gas: in 0TWh, out 40TWh') / h('Coal: in 0TWh, out 40TWh')).toBeCloseTo(1, 2);
  });
  it('validation: references, self links, duplicates, unused nodes, cycles, caps', () => {
    const s = () => clone(spec);
    let x = s();
    x.links[0]!.source = 'Nowhere';
    expect(issue('sankey', x)?.path).toBe('links[0].source');
    x = s();
    x.links[0]!.target = x.links[0]!.source;
    expect(issue('sankey', x)?.path).toBe('links[0].target');
    x = s();
    x.links.push({ ...x.links[0]! });
    expect(issue('sankey', x)?.path).toBe(`links[${x.links.length - 1}]`);
    x = s();
    x.nodes.push('Lonely');
    expect(issue('sankey', x)?.path).toBe(`nodes[${x.nodes.length - 1}]`);
    x = s();
    x.links.push({ source: 'Losses', target: 'Coal', value: 1 });
    expect(issue('sankey', x)?.path).toBe('links');
    x = s();
    x.nodes[1] = 'Coal';
    expect(issue('sankey', x)?.path).toBe('nodes[1]');
    x = s();
    x.links[0]!.value = 0;
    expect(valid('sankey', x)).toBe(false);
    const many = Array.from({ length: 41 }, (_, i) => `n${i}`);
    expect(
      valid('sankey', {
        nodes: many,
        links: many.slice(1).map((t, i) => ({ source: many[i], target: t, value: 1 })),
      }),
    ).toBe(false);
    const nodes = Array.from({ length: 40 }, (_, i) => `n${i}`);
    const links = Array.from({ length: 121 }, (_, i) => ({
      source: nodes[i % 20],
      target: nodes[20 + (i % 20)],
      value: 1,
      i,
    }));
    expect(valid('sankey', { nodes, links })).toBe(false);
  });
  it('a 40-node chain and a dense 40-node 120-link graph render', async () => {
    const nodes = Array.from({ length: 40 }, (_, i) => `Stage ${i}`);
    await run('sankey', {
      nodes,
      links: nodes.slice(1).map((t, i) => ({ source: nodes[i], target: t, value: 10 + (i % 3) })),
    });
    const links: { source: string; target: string; value: number }[] = [];
    const seen = new Set<string>();
    for (let i = 0; links.length < 120 && i < 5000; i++) {
      const a = (i * 7) % 39;
      const b = a + 1 + ((i * 13) % (39 - a));
      if (b > 39 || seen.has(`${a}>${b}`)) continue;
      seen.add(`${a}>${b}`);
      links.push({ source: nodes[a]!, target: nodes[b]!, value: 1 + (i % 9) });
    }
    const used = new Set(links.flatMap((l) => [l.source, l.target]));
    await run('sankey', { nodes: nodes.filter((n) => used.has(n)), links });
  });
  it('very uneven values keep a visible minimum node height', async () => {
    await run('sankey', {
      nodes: ['a', 'b', 'c'],
      links: [
        { source: 'a', target: 'b', value: 1e12 },
        { source: 'a', target: 'c', value: 1e-3 },
      ],
    });
  });
});

describe('chord', () => {
  const spec = SPECS.chord as { entities: string[]; matrix: number[][] };

  it('every flow is a ribbon with its value; groups carry out and in totals', () => {
    const d = drawDiagram('chord', spec, 'light');
    const tips = titles(d.svg);
    let ribbons = 0;
    spec.matrix.forEach((row, i) =>
      row.forEach((v, j) => {
        if (v > 0) {
          ribbons++;
          expect(tips).toContain(`${spec.entities[i]} to ${spec.entities[j]}: ${v}bn`);
        }
      }),
    );
    expect(tips).toContain('Europe: out 58bn, in 50bn');
    expect(tips).toContain('Africa: out 22bn, in 24bn');
    expect(d.drawn).toBe(ribbons + spec.entities.length);
    const texts = d.texts.map((t) => t.text);
    for (const e of spec.entities) expect(texts).toContain(e);
  });
  it('validation: shape, names, negatives, all zero, caps', () => {
    const s = () => clone(spec);
    let x = s();
    x.matrix[1]!.pop();
    expect(issue('chord', x)?.path).toBe('matrix[1]');
    x = s();
    x.matrix.pop();
    expect(issue('chord', x)?.path).toBe('matrix');
    x = s();
    x.entities[1] = 'Europe';
    expect(issue('chord', x)?.path).toBe('entities[1]');
    x = s();
    x.matrix[0]![1] = -1;
    expect(valid('chord', x)).toBe(false);
    expect(
      issue('chord', {
        entities: ['a', 'b'],
        matrix: [
          [0, 0],
          [0, 0],
        ],
      })?.path,
    ).toBe('matrix');
    const names = Array.from({ length: 17 }, (_, i) => `e${i}`);
    expect(valid('chord', { entities: names, matrix: names.map(() => names.map(() => 1)) })).toBe(
      false,
    );
  });
  it('16 entities with a full matrix, a self-flow only and a lopsided matrix render', async () => {
    const entities = Array.from({ length: 16 }, (_, i) => `Entity number ${i}`);
    await run('chord', {
      entities,
      matrix: entities.map((_, i) => entities.map((_, j) => ((i * 5 + j * 3) % 7) + 1)),
    });
    await run('chord', {
      entities: ['a', 'b'],
      matrix: [
        [4, 0],
        [0, 0],
      ],
    });
    await run('chord', {
      entities: ['big', 'x', 'y', 'z'],
      matrix: [
        [0, 1e9, 0, 0],
        [1, 0, 0, 0],
        [0, 0, 0, 1],
        [0, 0, 1, 0],
      ],
    });
  });
});

describe('hostile labels', () => {
  const lab = '<b onclick="x">&</b> \'q\'';
  it('are escaped and render', async () => {
    await run('chart-treemap', {
      title: lab,
      nodes: [
        { id: lab, value: 1 },
        { id: 'b', value: 2 },
      ],
    });
    await run('chart-sunburst', {
      title: lab,
      nodes: [
        { id: lab, value: 1 },
        { id: 'b', value: 2 },
      ],
    });
    await run('sankey', {
      title: lab,
      nodes: [lab, 'b'],
      links: [{ source: lab, target: 'b', value: 1 }],
    });
    await run('chord', {
      title: lab,
      entities: [lab, 'b'],
      matrix: [
        [0, 1],
        [1, 0],
      ],
    });
    expect(
      drawDiagram(
        'chord',
        {
          entities: [lab, 'b'],
          matrix: [
            [0, 1],
            [1, 0],
          ],
        },
        'light',
      ).svg,
    ).not.toContain('<b ');
  });
  it('control and zero-width characters are rejected', () => {
    const bad = `a${String.fromCodePoint(0x202e)}b`;
    expect(valid('chart-treemap', { nodes: [{ id: bad, value: 1 }] })).toBe(false);
    expect(
      valid('sankey', { nodes: [bad, 'b'], links: [{ source: bad, target: 'b', value: 1 }] }),
    ).toBe(false);
    expect(
      valid('chord', {
        entities: [bad, 'b'],
        matrix: [
          [0, 1],
          [1, 0],
        ],
      }),
    ).toBe(false);
  });
});
