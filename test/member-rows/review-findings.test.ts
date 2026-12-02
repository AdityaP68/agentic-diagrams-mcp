/* eslint-disable @typescript-eslint/no-explicit-any */
// Regression tests for the member rows contract (docs/knowledge/spec/member-rows.md): draw caps over the node
// threshold, a compose service without ports, a port item holding a comma, a corner-numbers note that does not fit,
// and method overloads whose member keys collide after the key cut.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dressMembers } from '../../src/graph/dress-members.ts';
import { checkDraw } from '../../src/ir/draw.ts';
import { GraphSchema } from '../../src/ir/schema.ts';
import { edge, ir, node } from '../helpers/draw.ts';
import { makeRepo, runTypes, type Fixture } from '../helpers/m7b.ts';
import { composePorts, infraOf, nodeById } from '../helpers/member-rows.ts';
import { openWorkspace, pictureOf, type Workspace } from '../helpers/readable-fixtures.ts';

const OPTS = { threshold: 40, rowsPerNode: 40 } as const;
const dress = (raw: unknown, analyzer: 'types' | 'schema' | 'infra') =>
  dressMembers(GraphSchema.parse(raw), analyzer, OPTS) as { graph: any; rows: any };
const drawCapIssues = (g: any): string[] => {
  const issues: string[] = [];
  checkDraw(g, new Set<string>(g.nodes.map((n: any) => n.id)), (path, message) =>
    issues.push(`${path.join('.')}: ${message}`),
  );
  return issues;
};

describe('over 40 nodes the draw caps still hold', () => {
  it('more dressed fk edges than the draw item cap: reason draw-cap and the returned graph passes the cap check', () => {
    const tables = Array.from({ length: 50 }, (_, i) =>
      node(`t${i}`, { kind: 'table', attrs: { 'col.a': 'int' } }),
    );
    const edges = Array.from({ length: 20_500 }, (_, i) =>
      edge(`t${i % 50}`, `t${(i + 1) % 50}`, {
        kind: 'fk',
        attrs: { sourceCard: '0..*', targetCard: '1' },
      }),
    );
    const { graph, rows } = dress(ir(tables, edges), 'schema');
    expect({ shown: rows.shown, reason: rows.reason }).toEqual({
      shown: false,
      reason: 'draw-cap',
    });
    expect(drawCapIssues(graph)).toEqual([]);
  }, 60_000);
});

describe('a compose service without ports is not dressed', () => {
  let ws: Workspace;
  beforeAll(async () => {
    ws = await openWorkspace();
  }, 60_000);
  afterAll(async () => ws?.close());

  it('the node comes back unchanged, without a draw key, and the graph is not in draw mode', () => {
    const raw = ir([node('compose:a', { kind: 'service', attrs: {} })]);
    const input = GraphSchema.parse(raw);
    const { graph } = dress(raw, 'infra');
    expect(Object.hasOwn(graph.nodes[0], 'draw'), 'draw key on the service').toBe(false);
    expect(graph.nodes[0]).toEqual(input.nodes[0]);
    // draw mode (spec draw.md): a draw key on the graph, on any node or on any edge
    expect(
      [graph, ...graph.nodes, ...graph.edges].filter((x: any) => Object.hasOwn(x, 'draw')),
    ).toEqual([]);
  });

  /** The analyze_infra picture and the render_graph picture (never dressed) of the IR that analyze_infra saved. */
  const bothPictures = async (name: string, files: Record<string, string>) => {
    const analyzed = pictureOf(
      await ws.run('analyze_infra', { path: ws.tree(name, files), render: 'svg', preview: false }),
    );
    const plainResult = await ws.run('render_graph', {
      graph: analyzed.ir,
      format: 'svg',
      preview: false,
    });
    // render_graph reports `files` at the top of its result (analyzer tools nest them under `render`)
    const svgFile = (plainResult.structuredContent?.files ?? []).find((f: any) => f.kind === 'svg');
    const plain = svgFile ? readFileSync(svgFile.path, 'utf8') : '';
    expect(analyzed.svg.length, `${name}: analyze_infra svg`).toBeGreaterThan(0);
    expect(plain.length, `${name}: render_graph svg`).toBeGreaterThan(0);
    return { analyzed: analyzed.svg, plain };
  };

  it('an analyze_infra picture of a compose file without ports has the same bytes as an undressed render', async () => {
    // control: without any compose service nothing is dressed, so the two ways of rendering agree
    const control = await bothPictures('no-compose', {
      'app.yaml': [
        'apiVersion: apps/v1',
        'kind: Deployment',
        'metadata:',
        '  name: web',
        'spec:',
        '  replicas: 1',
        '',
      ].join('\n'),
    });
    expect(control.analyzed, 'control: the comparison itself is valid').toBe(control.plain);

    const compose = await bothPictures('no-ports', {
      'docker-compose.yml': [
        'services:',
        '  web:',
        '    image: nginx',
        '    depends_on:',
        '      - db',
        '  db:',
        '    image: postgres',
        '',
      ].join('\n'),
    });
    expect(compose.analyzed === compose.plain, 'same picture bytes as without dressing').toBe(true);
  }, 240_000);
});

describe('a compose port item holding a comma', () => {
  it('is rejected and counted, never drawn as two rows; IR port items equal drawn rows plus rejected ports', () => {
    const WEB = 'compose:docker-compose.yml:service:web';
    const items = ['80:80', '8080,9090', '443'];
    const analyzed = infraOf(composePorts(items));
    const irItems = String(nodeById(analyzed.graph, WEB).attrs.ports).split(',');
    const { graph, rows } = dress(analyzed.graph, 'infra');
    const compartment = nodeById(graph, WEB).draw.compartments[0];
    const drawn = compartment.rows.map((r: any) => r.name);
    expect(drawn).toEqual(['80:80', '443']);
    expect(rows.rejectedPorts).toBe(1);
    expect(compartment.more).toBe(1);
    expect(irItems).toHaveLength(drawn.length + rows.rejectedPorts);
    expect(irItems).toHaveLength(items.length);
  });
});

describe('the corner numbers note', () => {
  const NOTE = 'Corner numbers count members; rows are drawn up to 40 boxes.';
  const withNotes = (count: number) => ({
    ...ir(
      Array.from({ length: 41 }, (_, i) =>
        node(`C${i}`, { kind: 'class', attrs: { 'field:+a': 'int' } }),
      ),
    ),
    draw: { notes: Array.from({ length: count }, (_, i) => ({ text: `note ${i}` })) },
  });

  it('is reported as noteDropped when 30 notes leave no room, and noteDropped is absent when it is added', () => {
    const room = dress(withNotes(29), 'types');
    expect(room.graph.draw.notes.map((n: any) => n.text)).toContain(NOTE);
    expect(Object.hasOwn(room.rows, 'noteDropped'), 'absent when the note is added').toBe(false);

    const full = dress(withNotes(30), 'types');
    expect(full.graph.nodes[0].draw.badge, 'badges are used').toBe('1');
    expect(full.graph.draw.notes).toHaveLength(30);
    expect(full.graph.draw.notes.map((n: any) => n.text)).not.toContain(NOTE);
    expect(GraphSchema.safeParse(full.graph).success).toBe(true);
    expect(full.rows.noteDropped).toBe(true);
  });
});

describe('method overloads whose member keys are equal in their first 120 code points', () => {
  let fx: Fixture | undefined;
  afterAll(() => fx?.cleanup());

  it('keep one row and count the dropped overload in membersTruncated', async () => {
    const param = `p${'a'.repeat(130)}`;
    const type = `T${'b'.repeat(130)}`;
    fx = makeRepo(
      {
        'k.ts': [
          'export abstract class K {',
          `  abstract send(${param}: ${type}, first: string): void;`,
          `  abstract send(${param}: ${type}, second: number, third: number): void;`,
          '}',
          '',
        ].join('\n'),
      },
      'rows-overload-',
    );
    const { graph } = await runTypes(fx);
    const k: any = graph.nodes.find((n) => n.label === 'K');
    const methods = Object.keys(k.attrs).filter((key) => key.startsWith('method:'));
    expect(methods, 'one member attr for the two overloads').toHaveLength(1);
    const dressed = dress(graph, 'types');
    const compartments = nodeById(dressed.graph, k.id).draw.compartments;
    expect(compartments.flatMap((c: any) => c.rows)).toHaveLength(1);
    expect(k.attrs.membersTruncated, 'membersTruncated counts the dropped overload').toBe(1);
    expect(compartments.at(-1).more).toBe(1);
  }, 60_000);
});
