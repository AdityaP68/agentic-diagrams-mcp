// A tour through every tool with minimal valid input, used by the empirical network capture and by tests. It builds
// a tiny workspace (code in three languages, SQL, compose, OpenAPI, BPMN and a two-commit git repository) under
// `work` and returns one entry per call: { tool, ok, error? }.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function buildWorkspace(work) {
  const w = (rel, text) => {
    const p = join(work, rel);
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, text);
  };
  w('src/a.ts', "import { b } from './b';\nexport class A { m() { return b(); } }\n");
  w('src/b.ts', 'export function b() { return 1; }\n');
  w('src/p.py', 'class P:\n    def f(self):\n        return 1\n');
  w('src/J.java', 'class J { void f() { g(); } void g() {} }\n');
  w(
    'db/schema.sql',
    'CREATE TABLE u (id INT PRIMARY KEY);\nCREATE TABLE p (id INT, u INT REFERENCES u(id));\n',
  );
  w(
    'infra/docker-compose.yml',
    'services:\n  web:\n    image: nginx\n    depends_on: [db]\n  db:\n    image: postgres\n',
  );
  w(
    'api/openapi.yaml',
    "openapi: 3.0.0\ninfo: { title: T, version: '1' }\npaths:\n  /users:\n    get:\n      responses:\n        '200': { description: ok }\n",
  );
  w(
    'flow/p.bpmn',
    '<?xml version="1.0"?><definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"><process id="P" name="P"><startEvent id="s"/><endEvent id="e"/><sequenceFlow id="f" sourceRef="s" targetRef="e"/></process></definitions>',
  );
  const repo = join(work, 'repo');
  mkdirSync(repo, { recursive: true });
  const git = (...a) =>
    execFileSync(
      'git',
      [
        '-C',
        repo,
        '-c',
        'user.name=t',
        '-c',
        'user.email=t@example.invalid',
        '-c',
        'commit.gpgsign=false',
        ...a,
      ],
      { stdio: 'ignore' },
    );
  git('init', '-q');
  writeFileSync(join(repo, 'a.txt'), '1\n');
  git('add', '.');
  git('commit', '-q', '-m', 'one');
  writeFileSync(join(repo, 'a.txt'), '2\n');
  git('commit', '-q', '-am', 'two');
}

const graph = {
  version: 1,
  nodes: [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ],
  edges: [{ source: 'a', target: 'b' }],
};

export async function runTour(client, work) {
  const results = [];
  const call = async (tool, args) => {
    try {
      const r = await client.callTool({ name: tool, arguments: args }, undefined, {
        timeout: 120_000,
      });
      results.push({
        tool,
        ok: !r.isError,
        ...(r.isError ? { error: r.structuredContent?.error?.code } : {}),
        sc: r.structuredContent,
      });
      return r;
    } catch (e) {
      results.push({ tool, ok: false, error: `protocol: ${e.message}` });
    }
  };
  await call('diagram_catalog', {});
  await call('diagram_catalog', { type: 'swot' });
  await call('validate_diagram', { kind: 'graph', source: graph });
  await call('render_graph', { graph });
  await call('render_graph', { items: [{ graph }, { graph, engine: 'elk' }] });
  await call('analyze_filesystem', { path: join(work, 'src'), render: 'treemap' });
  await call('render_data_structure', { kind: 'bst', params: { keys: [5, 3, 8] } });
  await call('render_algorithm_trace', {
    kind: 'sorting-frames',
    params: { algorithm: 'bubble', values: [3, 1, 2] },
  });
  await call('render_diagram', {
    kind: 'swot',
    spec: { title: 't', strengths: ['a'], weaknesses: [], opportunities: [], threats: [] },
  });
  await call('export_mermaid', { type: 'flowchart', spec: graph });
  const imports = await call('analyze_imports', { path: join(work, 'src'), render: true });
  const file = imports?.structuredContent?.graphFile?.name;
  if (!file)
    results.push({
      tool: 'query_graph',
      ok: false,
      error: 'tour: analyze_imports saved no graph file',
    });
  if (file) {
    await call('query_graph', { graphFile: file, query: { type: 'cycles' } });
    await call('transform_graph', { graphFile: file, operations: [{ op: 'reduce' }] });
  }
  await call('analyze_calls', { path: join(work, 'src'), render: true });
  await call('analyze_types', { path: join(work, 'src'), mermaid: true });
  await call('analyze_schema', { path: join(work, 'db') });
  await call('analyze_infra', { path: join(work, 'infra') });
  await call('analyze_openapi', { path: join(work, 'api') });
  await call('analyze_bpmn', { path: join(work, 'flow') });
  await call('analyze_git', { path: join(work, 'repo') });
  return results;
}
