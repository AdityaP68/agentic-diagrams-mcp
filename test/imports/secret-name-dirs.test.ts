// A directory named `env` (axios: lib/env/data.js) must not make its importers unresolved,
// while real secret files in the same repository stay out of the graph.
import { afterAll, describe, expect, it } from 'vitest';
import { makeRepo, type Fixture } from '../helpers/m4-fixtures.ts';
import { analyze } from '../helpers/m4-run.ts';

const fixtures: Fixture[] = [];
afterAll(() => fixtures.forEach((f) => f.cleanup()));

describe('analyze_imports with a directory named env', () => {
  it('resolves require and import specifiers into lib/env and never graphs a .env file', async () => {
    const fx = makeRepo({
      'lib/a.js': "const d = require('./env/data');\nmodule.exports = d;\n",
      'lib/b.js': "import './env/data.js';\nexport const b = 1;\n",
      'lib/env/data.js': 'module.exports = { version: 1 };\n',
      'lib/env/.env': 'TOKEN=abc123\n',
      'lib/env/key.pem': 'PEM-SECRET\n',
      '.env': 'TOKEN=abc123\n',
    });
    fixtures.push(fx);
    const { graph } = await analyze(fx);
    const ids = graph.nodes.map((n) => n.id);
    expect(ids).toContain('lib/env/data.js');
    const edges = graph.edges.map((e) => `${e.source}>${e.target}`);
    expect(edges).toContain('lib/a.js>lib/env/data.js');
    expect(edges).toContain('lib/b.js>lib/env/data.js');
    expect(graph.edges.filter((e) => e.unresolved)).toEqual([]);
    expect(graph.nodes.filter((n) => n.unresolved === true)).toEqual([]);
    for (const id of ids) {
      expect(id).not.toMatch(/(^|\/)\.env$/);
      expect(id).not.toMatch(/\.pem$/);
    }
    const json = JSON.stringify(graph);
    expect(json).not.toContain('abc123');
    expect(json).not.toContain('PEM-SECRET');
  });
});
