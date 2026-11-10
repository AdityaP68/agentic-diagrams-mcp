// analyze_calls at a Python package folder: `json.dumps` in flask/json is the stdlib call, never a self-edge.
import { afterAll, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { FLASK_FILES } from '../helpers/python-package-fixtures.ts';
import { edgeKeys, makeRepo, runCalls, short, type Fixture } from '../helpers/m7b.ts';

const fixtures: Fixture[] = [];
afterAll(() => fixtures.forEach((f) => f.cleanup()));
const repo = (files: Record<string, string>) => {
  const f = makeRepo(files, 'pyroot-calls-');
  fixtures.push(f);
  return f;
};

describe('analyze_calls with a package folder as the path', () => {
  it('json.dumps inside flask/json is not a dumps -> dumps self-edge at src/flask', async () => {
    const fx = repo(FLASK_FILES);
    const { graph } = await runCalls(fx, { path: join(fx.root, 'src', 'flask') });
    const keys = short(edgeKeys(graph));
    expect(
      keys.filter((k) => {
        const [a, b] = k.split('>');
        return a === b;
      }),
    ).toEqual([]);
    expect(keys).not.toContain('json/__init__.py#dumps>json/__init__.py#dumps');
    // the stdlib call is an external sink, as at the parent folder
    expect(keys).toContain('json/__init__.py#dumps>ext:json');
  });

  it('gives the same edges at src/flask as at src (ids normalised by the flask/ prefix)', async () => {
    const fx = repo(FLASK_FILES);
    const inPkg = await runCalls(fx, { path: join(fx.root, 'src', 'flask') });
    const atSrc = await runCalls(fx, { path: join(fx.root, 'src') });
    const norm = (keys: string[], prefix: string) =>
      keys
        .map((k) =>
          k
            .split('>')
            .map((id) => (id.startsWith('ext:') ? id : `${prefix}${id}`))
            .join('>'),
        )
        .sort();
    const a = norm(short(edgeKeys(inPkg.graph)), 'flask/');
    const b = norm(short(edgeKeys(atSrc.graph)), '');
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(0);
  });

  it('a call through a relative module import still resolves inside the package', async () => {
    const fx = repo({
      ...FLASK_FILES,
      'src/flask/helpers.py':
        'from . import json as fj\nfrom flask.json import dumps as d2\ndef go(o):\n    fj.dumps(o)\n    return d2(o)\n',
    });
    const { graph } = await runCalls(fx, { path: join(fx.root, 'src', 'flask') });
    const keys = short(edgeKeys(graph));
    expect(keys).toContain('helpers.py#go>json/__init__.py#dumps');
  });
});
