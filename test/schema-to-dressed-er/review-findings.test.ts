/* eslint-disable @typescript-eslint/no-explicit-any */
// Regression tests for the review findings of the dressed ER feature (spec: docs/knowledge/spec/schema-to-dressed-er.md
// section 10, K10-K13): a dress-only draw is draw mode, author rows get no corner badge and no fact counts, the graph
// drawn as it came reports no domain counts, and the dress step spends the render's time budget.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DiagramError } from '../../src/errors.ts';
import { dressRequested } from '../../src/graph/dress-members.ts';
import { renderDressed } from '../../src/graph/render.ts';
import { inDrawMode } from '../../src/ir/draw-mode.ts';
import { GraphSchema } from '../../src/ir/schema.ts';
import type { Sandbox } from '../../src/sandbox.ts';
import {
  badgeCount,
  domainsGraph,
  dressed,
  graphOf,
  headerOf,
  openServer,
  renderVia,
  rowTexts,
  tableChain,
  withDraw,
  type Server,
} from '../helpers/schema-to-dressed-er.ts';

const NO_FACTS = { shown: false, nodes: 0, rows: 0, more: 0, reason: 'no-facts' };

describe('server renders', () => {
  let s: Server;
  beforeAll(async () => {
    s = await openServer();
  }, 60_000);
  afterAll(async () => s?.close());

  it('K10: a graph whose only draw is dress, with no facts, draws as with draw: {} (draw mode)', async () => {
    const g = graphOf(
      [
        { id: 'src/a.ts', label: 'a.ts', kind: 'file', attrs: {} },
        { id: 'src/b.ts', label: 'b.ts', kind: 'file', attrs: {} },
      ],
      [{ source: 'src/a.ts', target: 'src/b.ts', kind: 'import', attrs: {} }],
      [],
      'imports',
    );
    for (const engine of ['graphviz', 'elk']) {
      const onlyDress = await renderVia(s, withDraw(g, { dress: { numbers: true } }), { engine });
      const emptyDraw = await renderVia(s, withDraw(g, {}), { engine });
      expect(onlyDress.rows, engine).toEqual(NO_FACTS);
      expect(onlyDress.svg, engine).toBe(emptyDraw.svg);
    }
    expect(inDrawMode(withDraw(g, { dress: {} })), 'dress alone is draw mode').toBe(true);
  }, 180_000);

  it('K11: over 40 boxes, a node with its own compartments keeps its rows and gets no corner badge', async () => {
    const g = tableChain(41);
    const own = g.nodes.find((n: any) => n.id === 't05');
    own.draw = { compartments: [{ rows: [{ name: 'only_this', key: 'pk' }] }] };
    const r = await renderVia(s, dressed(g, {}));
    expect(r.rows).toMatchObject({ shown: false, nodes: 41, reason: 'over-40' });
    expect(badgeCount(r.svg)).toBe(40);
    expect(rowTexts(headerOf(r.svg, 't05'))).toEqual([['PK', 'only_this']]);
  }, 120_000);
});

describe('K11: author rows replace the facts', () => {
  it('no badge in the dressed IR, and the facts skipped by a types node with author rows are not counted', () => {
    const chain = tableChain(41);
    chain.nodes[5].draw = { compartments: [{ rows: [{ name: 'x' }] }] };
    const d = dressRequested(GraphSchema.parse(dressed(chain, {})));
    expect(d.graph.nodes[5]!.draw?.badge).toBeUndefined();
    expect(d.graph.nodes[4]!.draw?.badge).toBeDefined();

    const cls = (draw?: unknown) =>
      graphOf(
        [
          {
            id: 'c:A',
            label: 'A',
            kind: 'class',
            attrs: { 'field:?bad': 'int', 'field:+ok': 'int' },
            ...(draw === undefined ? {} : { draw }),
          },
        ],
        [],
        [],
        'types',
      );
    const facts = dressRequested(GraphSchema.parse(dressed(cls(), {})));
    expect(facts.rows?.skipped, 'control: the facts skip one key').toBe(1);
    const authored = dressRequested(
      GraphSchema.parse(dressed(cls({ compartments: [{ rows: [{ name: 'mine' }] }] }), {})),
    );
    expect(authored.rows?.skipped).toBeUndefined();
    expect(authored.rows).toMatchObject({ shown: true, nodes: 1, rows: 1 });
  });
});

describe('K12: the graph drawn as it came reports no domain counts', () => {
  /** Seven tables in seven groups, plus `edges` plain edges with an empty draw between the first two. */
  const near = (edges: number): any => {
    const g = domainsGraph(['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7']);
    g.edges = Array.from({ length: edges }, () => ({
      source: 'T1',
      target: 'T0',
      kind: 'ref',
      attrs: {},
      draw: {},
    }));
    return GraphSchema.parse(dressed(g, {}));
  };
  it('control: below the caps the seventh domain is counted', () => {
    expect(dressRequested(near(10)).rows).toMatchObject({ shown: true, domainsUnfilled: 1 });
  });
  it('at the draw item cap (1 graph draw + 19,999 edge draws) the graph comes back as it came', () => {
    const g = near(19_999);
    const d = dressRequested(g);
    expect(d.graph).toBe(g);
    expect(d.rows).toMatchObject({ shown: false, nodes: 7, reason: 'draw-cap' });
    expect(d.rows?.domainsUnfilled).toBeUndefined();
    expect(d.rows?.domainLabelsDropped).toBeUndefined();
    expect(d.labelsCut).toBe(0);
  }, 60_000);
});

describe('K13: the dress step spends the render budget', () => {
  it('a deadline already passed stops with TIMEOUT before any render or write', async () => {
    const g = GraphSchema.parse(dressed(tableChain(3), { numbers: true }));
    const req = {
      engine: 'elk',
      format: 'svg',
      theme: 'light',
      rankdir: 'TB',
      preview: false,
    } as const;
    const err = await renderDressed(g, req, Date.now() - 1, {} as Sandbox).catch((e) => e);
    expect(err).toBeInstanceOf(DiagramError);
    expect((err as DiagramError).code).toBe('TIMEOUT');
  });
});
