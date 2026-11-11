/* eslint-disable @typescript-eslint/no-explicit-any */
// Renders through the tools the readable code graphs feature must not change (render_graph, transform_graph with
// render, analyze_schema with render) and summarizes each result as file names plus the SHA-256 of the SVG. The
// expected values live in test/readable/other-tools-unchanged.test.ts; they were captured before the feature existed.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { linkedTree, pictureOf, type Workspace } from './readable-fixtures.ts';

export interface Summary {
  names: string[];
  svgSha256: string;
  keys: string[];
  collapsedToDepth: number | undefined;
  hasReadable: boolean;
}

const summarize = (r: any): Summary => {
  if (r.isError) throw new Error(JSON.stringify(r).slice(0, 600));
  const render = r.structuredContent.render ?? r.structuredContent;
  const files: any[] = render.files ?? [];
  const svgFile = files.find((f) => f.kind === 'svg');
  const svg = svgFile ? readFileSync(svgFile.path, 'utf8') : '';
  return {
    names: files.map((f) => String(f.path).split('/').pop()!).sort(),
    svgSha256: createHash('sha256').update(svg).digest('hex'),
    keys: Object.keys(render).sort(),
    collapsedToDepth: render.collapsedToDepth,
    hasReadable: render.readable !== undefined,
  };
};

const SCHEMA_SQL = `CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE posts (id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), title TEXT);
CREATE TABLE comments (id INTEGER PRIMARY KEY, post_id INTEGER REFERENCES posts(id), user_id INTEGER REFERENCES users(id));
`;

const IR_SMALL = {
  version: 1,
  directed: true,
  nodes: [
    { id: 'a', label: 'Alpha', kind: 'file' },
    { id: 'b', label: 'Beta', kind: 'file' },
    { id: 'c', label: 'Gamma', kind: 'file' },
  ],
  edges: [
    { source: 'a', target: 'b' },
    { source: 'b', target: 'c' },
    { source: 'c', target: 'a' },
  ],
  groups: [],
  meta: {},
};

export async function captureOtherTools(ws: Workspace): Promise<Record<string, Summary>> {
  const out: Record<string, Summary> = {};
  out['render_graph'] = summarize(
    await ws.run('render_graph', {
      graph: IR_SMALL,
      engine: 'graphviz',
      format: 'svg',
      preview: false,
    }),
  );
  // a graph over 60 nodes through render_graph: no collapse, no frame
  const big = pictureOf(
    await ws.run('analyze_imports', { path: ws.tree('baseline-big', linkedTree([['src', 70]])) }),
  );
  out['render_graph.big'] = summarize(
    await ws.run('render_graph', {
      graph: big.ir,
      engine: 'graphviz',
      format: 'svg',
      preview: false,
    }),
  );
  // transform_graph with render, on the saved IR of the 70 file tree and on a small one
  out['transform_graph.big'] = summarize(
    await ws.run('transform_graph', {
      graphFile: big.sc.graphFile.name,
      operations: [{ op: 'filter', hideExternals: true }],
      render: true,
      engine: 'graphviz',
      format: 'svg',
      preview: false,
    }),
  );
  out['transform_graph.collapse'] = summarize(
    await ws.run('transform_graph', {
      graph: IR_SMALL,
      operations: [{ op: 'collapse', by: 'path', depth: 1 }],
      render: true,
      engine: 'graphviz',
      format: 'svg',
      preview: false,
    }),
  );
  const sqlRoot = ws.tree('baseline-sql', { 'schema.sql': SCHEMA_SQL });
  out['analyze_schema'] = summarize(
    await ws.run('analyze_schema', { path: sqlRoot, render: 'svg', preview: false }),
  );
  return out;
}
