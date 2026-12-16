/* eslint-disable @typescript-eslint/no-explicit-any */
// The draw block across the tool surface: the exported JSON Schema, the render_graph definition, export_mermaid
// (output unchanged plus one warning), query_graph and validate_diagram (accept and ignore), and render_graph
// reporting cut draw text. The tool-definition token budget has its own test (test/harness).
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXTURES } from '../helpers/m8-fixtures.ts';
import {
  PNG_SIG,
  callTool,
  edge,
  errorOf,
  ir,
  node,
  repo,
  small,
  startServer,
  type Server,
} from '../helpers/draw.ts';

let s: Server;
beforeAll(async () => {
  s = await startServer();
}, 60_000);
afterAll(async () => {
  await s?.close();
});

describe('JSON Schema export', () => {
  const schema = JSON.parse(readFileSync(join(repo, 'schema/graph-ir.schema.json'), 'utf8'));

  it('has strict optional draw objects on the graph, nodes and edges', () => {
    const graphDraw = schema.properties.draw;
    expect(graphDraw, 'graph draw').toBeTruthy();
    expect(graphDraw.type).toBe('object');
    expect(graphDraw.additionalProperties).toBe(false);
    expect(Object.keys(graphDraw.properties).sort()).toEqual([
      'dress', // schema-to-dressed-er spec D3
      'legend',
      'legendLabels', // authored-kind-fixes spec L5
      'notes',
      'panels', // panels-for-lifecycle-and-graph spec G1
      'takeaway',
      'title',
    ]);
    expect(schema.required ?? []).not.toContain('draw');
    const nodeDraw = schema.properties.nodes.items.properties.draw;
    expect(nodeDraw.additionalProperties).toBe(false);
    expect(Object.keys(nodeDraw.properties).sort()).toEqual([
      'badge',
      'compartments',
      'description',
      'emphasis',
      'role',
      'shape',
      'subtitle',
      'tone',
    ]);
    const edgeDraw = schema.properties.edges.items.properties.draw;
    expect(edgeDraw.additionalProperties).toBe(false);
    expect(Object.keys(edgeDraw.properties).sort()).toEqual([
      'emphasis',
      'endLabels',
      'head',
      'spine',
      'step',
      'style',
      'tail',
      'tone',
    ]);
    expect(schema.properties.groups.items.properties.draw).toBeUndefined();
  });

  it('carries the text and number bounds', () => {
    const g = schema.properties.draw.properties;
    expect(g.title.maxLength).toBe(120);
    expect(g.takeaway.maxLength).toBe(200);
    expect(g.notes.maxItems).toBe(30);
    expect(g.notes.items.properties.text.maxLength).toBe(200);
    expect(g.notes.items.additionalProperties).toBe(false);
    const n = schema.properties.nodes.items.properties.draw.properties;
    expect([n.subtitle.maxLength, n.description.maxLength, n.badge.maxLength]).toEqual([
      80, 160, 8,
    ]);
    const e = schema.properties.edges.items.properties.draw.properties;
    expect(e.step.minimum).toBe(1);
    expect(e.step.maximum).toBe(99);
  });

  it('schema:check passes (the exported file is current)', () => {
    const r = spawnSync('npm', ['run', '-s', 'schema:check'], {
      cwd: repo,
      encoding: 'utf8',
      timeout: 90_000,
    });
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
  }, 120_000);
});

describe('render_graph', () => {
  it('describes the draw block in its graph argument', async () => {
    const tools = (await s.client.listTools()).tools;
    const t = tools.find((x) => x.name === 'render_graph')!;
    const graphArg = JSON.stringify((t.inputSchema as any).properties.graph);
    expect(graphArg.toLowerCase()).toContain('draw');
    expect(`${t.description}${graphArg}`).toContain('graph-ir');
  });

  it('renders a draw-mode graph with auto engine: ELK, a PNG preview, and the cut count in stats', async () => {
    const g = small({ draw: { title: 'T', takeaway: 'WWWWWWWWW '.repeat(20).trim() } });
    const r = await callTool(s, 'render_graph', { graph: g, engine: 'auto' });
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    expect(r.structuredContent.engine).toBe('elk');
    expect(r.structuredContent.stats.truncatedLabels).toBeGreaterThanOrEqual(1);
    const img = r.content.find((x: any) => x.type === 'image');
    expect(Buffer.from(img.data, 'base64').subarray(0, 8).toString('hex')).toBe(PNG_SIG);
    expect(JSON.stringify(r)).not.toContain('<svg');
  }, 120_000);
});

describe('export_mermaid ignores draw with a warning', () => {
  const WARNING =
    'draw block ignored (export_mermaid does not draw titles, legends or line styles)';
  const flow = () => JSON.parse(JSON.stringify(FIXTURES.flowchart.spec));
  const mermaid = (spec: unknown) =>
    callTool(s, 'export_mermaid', { type: 'flowchart', spec, direction: 'LR' });

  it('output is unchanged and warnings include the notice; without draw there is no notice', async () => {
    const plain = await mermaid(flow());
    expect(plain.isError, JSON.stringify(errorOf(plain))).toBeFalsy();
    expect(plain.structuredContent.warnings).not.toContain(WARNING);

    const drawn = flow();
    drawn.draw = { title: 'T', takeaway: 'K', notes: [{ text: 'n', on: drawn.nodes[0].id }] };
    drawn.nodes[0].draw = { subtitle: 'sub', badge: 'B', emphasis: 'highlight' };
    drawn.edges[0].draw = { style: 'dashed', step: 1 };
    const r = await mermaid(drawn);
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    expect(r.structuredContent.warnings).toContain(WARNING);
    expect(readFileSync(r.structuredContent.path, 'utf8')).toBe(
      readFileSync(plain.structuredContent.path, 'utf8'),
    );
  }, 60_000);

  it('an empty draw object is draw mode too', async () => {
    const g = flow();
    g.draw = {};
    const r = await mermaid(g);
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    expect(r.structuredContent.warnings).toContain(WARNING);
  }, 60_000);
});

describe('query_graph and validate_diagram accept and ignore draw', () => {
  const g = () =>
    ir(
      [node('a', { draw: { subtitle: 's', emphasis: 'muted' } }), node('b'), node('c')],
      [
        edge('a', 'b', { id: 'e1', draw: { style: 'dashed', step: 1 } }),
        edge('b', 'c'),
        edge('c', 'a'),
      ],
      { draw: { title: 'T', notes: [{ text: 'n', edge: 'e1' }] } },
    );

  it('query_graph gives the same answer with and without draw', async () => {
    const withDraw = await callTool(s, 'query_graph', { graph: g(), query: { type: 'cycles' } });
    expect(withDraw.isError, JSON.stringify(errorOf(withDraw))).toBeFalsy();
    const bare = g();
    delete bare.draw;
    for (const n of bare.nodes) delete n.draw;
    for (const e of bare.edges) delete e.draw;
    const without = await callTool(s, 'query_graph', { graph: bare, query: { type: 'cycles' } });
    expect(withDraw.structuredContent.cycleCount).toBe(without.structuredContent.cycleCount);
    expect(withDraw.structuredContent.cycleCount).toBe(1);
  }, 60_000);

  it('validate_diagram: a valid draw block is valid; an unknown draw key is reported at its path', async () => {
    const ok = await callTool(s, 'validate_diagram', { kind: 'graph', source: g() });
    expect(ok.isError, JSON.stringify(errorOf(ok))).toBeFalsy();
    expect(ok.structuredContent.valid).toBe(true);
    const bad = g();
    bad.nodes[0].draw.colour = 'red';
    const r = await callTool(s, 'validate_diagram', { kind: 'graph', source: bad });
    const issues = JSON.stringify(r.structuredContent);
    expect(r.isError === true || r.structuredContent.valid === false).toBe(true);
    expect(issues).toContain('nodes[0].draw');
  }, 60_000);
});
