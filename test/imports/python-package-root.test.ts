// Python import root: found by walking up from the analyzed path while __init__.py exists (inside the read roots,
// capped at 16 levels, no pyproject.toml). Expected edges below were derived by hand from the fixture files.
import { mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { Graph } from '../../src/ir/schema.ts';
import { makeRepo, type Fixture } from '../helpers/m4-fixtures.ts';
import { analyze, edgeKeys } from '../helpers/m4-run.ts';
import { FLASK_FILES } from '../helpers/python-package-fixtures.ts';

const fixtures: Fixture[] = [];
afterAll(() => fixtures.forEach((f) => f.cleanup()));
const repo = (files: Record<string, string>) => {
  const f = makeRepo(files, 'pyroot-');
  fixtures.push(f);
  return f;
};
const cp = (...c: number[]) => String.fromCodePoint(...c);

const FASTAPI_FILES: Record<string, string> = {
  'fastapi/__init__.py': 'from fastapi.routing import APIRouter\nfrom fastapi import params\n',
  'fastapi/applications.py': 'from fastapi.routing import APIRouter\nimport starlette\n',
  'fastapi/routing.py': 'class APIRouter:\n    pass\n',
  'fastapi/params.py': 'x = 1\n',
};

/** Edge keys with every non-external id prefixed by the folder the run was relative to. */
function normalised(g: Graph, prefix: string): string[] {
  const fix = (id: string) =>
    id.startsWith('ext:') || id.startsWith('unresolved:') || prefix === '' ? id : `${prefix}/${id}`;
  return g.edges.map((e) => `${fix(e.source)}>${fix(e.target)}`).sort();
}

function jaccard(a: string[], b: string[]): number {
  const sa = new Set(a);
  const sb = new Set(b);
  const inter = [...sa].filter((x) => sb.has(x)).length;
  const union = new Set([...sa, ...sb]).size;
  return union === 0 ? 1 : inter / union;
}

describe('flask-shaped package given as the path', () => {
  it('gives the same edges at src/flask as at src (ids normalised by the flask/ prefix)', async () => {
    const fx = repo(FLASK_FILES);
    const inPkg = await analyze(fx, { path: join(fx.root, 'src', 'flask') });
    const atSrc = await analyze(fx, { path: join(fx.root, 'src') });
    const a = normalised(inPkg.graph, 'flask');
    const b = normalised(atSrc.graph, '');
    expect(a.length).toBeGreaterThan(0);
    expect(jaccard(a, b)).toBeGreaterThanOrEqual(0.95);
    expect(a).toEqual(b);
  });

  it('resolves from flask.json import provider to the provider module, not ext:flask', async () => {
    const fx = repo(FLASK_FILES);
    const { graph } = await analyze(fx, { path: join(fx.root, 'src', 'flask') });
    const keys = edgeKeys(graph);
    expect(keys).toContain('app.py>json/provider.py');
    expect(keys).toContain('app.py>json/__init__.py'); // from . import json / from .json import dumps
    expect(keys).toContain('json/tag.py>json/provider.py');
    expect(keys).toContain('helpers.py>sansio/__init__.py');
    expect(keys).toContain('__init__.py>app.py');
    expect(graph.nodes.some((n) => n.id === 'ext:flask')).toBe(false);
  });

  it('keeps stdlib import json external: no edge from app.py or json/__init__.py to the sibling json package', async () => {
    const fx = repo(FLASK_FILES);
    const { graph } = await analyze(fx, { path: join(fx.root, 'src', 'flask') });
    const keys = edgeKeys(graph);
    expect(keys).toContain('app.py>ext:json');
    expect(keys).toContain('json/__init__.py>ext:json');
    expect(keys).not.toContain('json/__init__.py>json/__init__.py');
    const ext = graph.nodes.find((n) => n.id === 'ext:json');
    expect(ext?.kind).toBe('package');
    expect(ext?.attrs?.stdlib).toBe(true);
    // exactly one edge from app.py reaches json/__init__.py (the relative imports), merged
    const toJson = graph.edges.filter(
      (e) => e.source === 'app.py' && e.target === 'json/__init__.py',
    );
    expect(toJson).toHaveLength(1);
    expect(toJson[0]?.attrs?.count).toBe(2);
    expect(keys).toContain('app.py>ext:os');
    expect(graph.edges.filter((e) => e.unresolved)).toEqual([]);
  });

  it('keeps node ids and groups relative to the analyzed path', async () => {
    const fx = repo(FLASK_FILES);
    const { graph } = await analyze(fx, { path: join(fx.root, 'src', 'flask') });
    const ids = graph.nodes.filter((n) => n.kind === 'file').map((n) => n.id);
    expect(ids.sort()).toEqual(
      [
        '__init__.py',
        'app.py',
        'helpers.py',
        'json/__init__.py',
        'json/provider.py',
        'json/tag.py',
        'sansio/__init__.py',
      ].sort(),
    );
  });
});

describe('fastapi-shaped package given as the path', () => {
  it('resolves from fastapi.routing import APIRouter inside the package', async () => {
    const fx = repo(FASTAPI_FILES);
    const { graph } = await analyze(fx, { path: join(fx.root, 'fastapi') });
    const keys = edgeKeys(graph);
    expect(keys).toContain('__init__.py>routing.py');
    expect(keys).toContain('applications.py>routing.py');
    expect(keys).toContain('__init__.py>params.py');
    expect(keys).not.toContain('__init__.py>ext:fastapi');
    expect(graph.nodes.some((n) => n.id === 'ext:fastapi')).toBe(false);
    expect(keys).toContain('applications.py>ext:starlette');
  });

  it('matches the run at the repository root after prefixing', async () => {
    const fx = repo(FASTAPI_FILES);
    const inPkg = await analyze(fx, { path: join(fx.root, 'fastapi') });
    const atRoot = await analyze(fx);
    expect(normalised(inPkg.graph, 'fastapi')).toEqual(normalised(atRoot.graph, ''));
  });
});

describe('folder named like a package that is not on an import root (T11)', () => {
  const files = {
    'docs_src/opentelemetry/main.py': 'from opentelemetry import trace\nprint(trace)\n',
    'app/main.py': [
      'import opentelemetry.sdk',
      'from opentelemetry import trace',
      'import mypkg.util',
      '',
    ].join('\n'),
    'docs_src/tuto.py': 'import opentelemetry.sdk\n',
    'tests/t.py': 'import opentelemetry.sdk\nfrom opentelemetry import trace\n',
    'mypkg/__init__.py': '',
    'mypkg/util.py': 'x = 1\n',
  };

  it('turns real opentelemetry imports into the external package, never module-not-found', async () => {
    const fx = repo(files);
    const { graph } = await analyze(fx);
    const keys = edgeKeys(graph);
    expect(keys).toContain('app/main.py>ext:opentelemetry');
    expect(keys).toContain('docs_src/opentelemetry/main.py>ext:opentelemetry');
    expect(keys).toContain('docs_src/tuto.py>ext:opentelemetry');
    expect(keys).toContain('tests/t.py>ext:opentelemetry');
    const reasons = graph.edges
      .map((e) => e.reason ?? '')
      .concat(graph.nodes.map((n) => n.reason ?? ''));
    for (const r of reasons) expect(r).not.toMatch(/not found/i);
    expect(graph.nodes.some((n) => n.id.startsWith('unresolved:'))).toBe(false);
    const ext = graph.nodes.find((n) => n.id === 'ext:opentelemetry');
    expect(ext?.kind).toBe('package');
  });

  it('still resolves a real top-level package at the root', async () => {
    const fx = repo(files);
    const { graph } = await analyze(fx);
    expect(edgeKeys(graph)).toContain('app/main.py>mypkg/util.py');
  });
});

describe('unchanged behaviour', () => {
  const files = {
    'mypkg/__init__.py': 'from .util import helper\n',
    'mypkg/util.py': 'def helper():\n    pass\n',
    'scripts/logging.py': 'x = 1\n',
    'main.py': 'import logging\nimport mypkg.util\nfrom mypkg import util\nimport requests\n',
    'tools/helper.py': 'x = 1\n',
    'tools/run.py': 'import helper\nimport json\n',
  };

  it('analyzing the repository root resolves packages and keeps stdlib external', async () => {
    const fx = repo(files);
    const { graph } = await analyze(fx);
    const keys = edgeKeys(graph);
    expect(keys).toContain('mypkg/__init__.py>mypkg/util.py');
    expect(keys).toContain('main.py>mypkg/util.py');
    expect(keys).toContain('main.py>ext:logging');
    expect(keys).toContain('main.py>ext:requests');
    expect(keys).not.toContain('main.py>scripts/logging.py');
  });

  it('a path that is not inside any package is its own root', async () => {
    const fx = repo(files);
    const { graph } = await analyze(fx, { path: join(fx.root, 'tools') });
    const keys = edgeKeys(graph);
    expect(keys).toContain('run.py>helper.py');
    expect(keys).toContain('run.py>ext:json');
  });

  it('a package folder at the root of a src layout still resolves its own absolute imports at src', async () => {
    const fx = repo({
      'src/mypkg/__init__.py': '',
      'src/mypkg/a.py': 'import mypkg.b\n',
      'src/mypkg/b.py': 'x = 1\n',
    });
    const { graph } = await analyze(fx);
    expect(edgeKeys(graph)).toContain('src/mypkg/a.py>src/mypkg/b.py');
  });
});

const outerFilesWithImports = {
  'PARENT_SENTINEL_x9/__init__.py': '',
  'PARENT_SENTINEL_x9/pkg/__init__.py': '',
  'PARENT_SENTINEL_x9/pkg/a.py': 'import pkg.b\n',
  'PARENT_SENTINEL_x9/pkg/b.py': 'x = 1\n',
};

describe('the upward walk stays inside the read root', () => {
  const outerFiles = {
    'PARENT_SENTINEL_x9/__init__.py': '',
    'PARENT_SENTINEL_x9/pkg/__init__.py': 'from . import b\n',
    'PARENT_SENTINEL_x9/pkg/a.py': 'import os\nimport pkg.b\n',
    'PARENT_SENTINEL_x9/pkg/b.py': 'x = 1\n',
  };

  it('does not read, deny or mention the parent when the path is itself the read root', async () => {
    const fx = repo(outerFiles);
    const pkg = join(fx.root, 'PARENT_SENTINEL_x9', 'pkg');
    const { graph, result } = await analyze(fx, { path: pkg }, { DIAGRAM_MCP_READ_ROOTS: pkg });
    expect(
      graph.nodes
        .filter((n) => n.kind === 'file')
        .map((n) => n.id)
        .sort(),
    ).toEqual(['__init__.py', 'a.py', 'b.py']);
    expect(edgeKeys(graph)).toContain('__init__.py>b.py');
    expect(edgeKeys(graph)).toContain('a.py>ext:os');
    expect(JSON.stringify(graph)).not.toContain('PARENT_SENTINEL_x9');
    expect(JSON.stringify(result)).not.toContain('PARENT_SENTINEL_x9/__init__');
    expect(JSON.stringify(result)).not.toMatch(/PATH_DENIED/);
  });

  it('walks up to the read root but no further: a read root at src resolves flask like the full run', async () => {
    const fx = repo(FLASK_FILES);
    const src = join(fx.root, 'src');
    const flask = join(src, 'flask');
    const limited = await analyze(fx, { path: flask }, { DIAGRAM_MCP_READ_ROOTS: src });
    const wide = await analyze(fx, { path: flask });
    expect(edgeKeys(limited.graph)).toEqual(edgeKeys(wide.graph));
    expect(edgeKeys(limited.graph)).toContain('app.py>json/provider.py');
  });

  it('does not follow a symlinked __init__.py out of the read root, and leaks nothing from it', async () => {
    const fx = repo({
      'repo2/pkg/__init__.py': '',
      'repo2/pkg/a.py': 'import json\n',
    });
    const outside = realpathSync(mkdtempSync(join(tmpdir(), 'pyroot-out-')));
    try {
      writeFileSync(join(outside, 'init.py'), 'CANARY_OUTSIDE_SECRET = 1\n');
      symlinkSync(join(outside, 'init.py'), join(fx.root, 'repo2', '__init__.py'));
      const repo2 = join(fx.root, 'repo2');
      const pkg = join(repo2, 'pkg');
      const { graph, result } = await analyze(fx, { path: pkg }, { DIAGRAM_MCP_READ_ROOTS: repo2 });
      const text = JSON.stringify(graph) + JSON.stringify(result);
      expect(text).not.toContain('CANARY_OUTSIDE_SECRET');
      expect(text).not.toContain(outside);
      expect(
        graph.nodes
          .filter((n) => n.kind === 'file')
          .map((n) => n.id)
          .sort(),
      ).toEqual(['__init__.py', 'a.py']);
      expect(edgeKeys(graph)).toContain('a.py>ext:json');
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('refuses a path that climbs out of the read root with dot-dot segments', async () => {
    const fx = repo(FLASK_FILES);
    const src = join(fx.root, 'src');
    await expect(
      analyze(fx, { path: join(src, 'flask', '..', '..', '..') }, { DIAGRAM_MCP_READ_ROOTS: src }),
    ).rejects.toMatchObject({ code: 'PATH_DENIED' });
  });

  it('a dot-dot segment inside the root gives the same graph as the plain path', async () => {
    const fx = repo(FLASK_FILES);
    const plain = await analyze(fx, { path: join(fx.root, 'src', 'flask') });
    const dotted = await analyze(fx, { path: join(fx.root, 'src', 'flask', '..', 'flask') });
    expect(edgeKeys(dotted.graph)).toEqual(edgeKeys(plain.graph));
  });
});

describe('hostile package chains', () => {
  const deepFiles = (): Record<string, string> => {
    const files: Record<string, string> = {};
    let dir = 'd0';
    files[`${dir}/__init__.py`] = '';
    for (let i = 1; i < 40; i++) {
      dir += `/d${i}`;
      files[`${dir}/__init__.py`] = '';
    }
    files[`${dir}/a.py`] = 'import d39.b\nimport json\nfrom . import b\n';
    files[`${dir}/b.py`] = 'x = 1\n';
    return files;
  };
  const deepest = Array.from({ length: 40 }, (_, i) => `d${i}`).join('/');

  it('terminates with 40 nested packages and is deterministic', async () => {
    const fx = repo(deepFiles());
    const p = join(fx.root, ...deepest.split('/'));
    const one = await analyze(fx, { path: p });
    const two = await analyze(fx, { path: p });
    expect(JSON.stringify(one.graph)).toBe(JSON.stringify(two.graph));
    const keys = edgeKeys(one.graph);
    expect(keys).toContain('a.py>b.py');
    expect(keys).toContain('a.py>ext:json');
    expect(one.graph.nodes.filter((n) => n.kind === 'file')).toHaveLength(3);
  });

  it('terminates on the deep chain when analyzing the repository root', async () => {
    const fx = repo(deepFiles());
    const one = await analyze(fx, { maxDepth: 64 });
    const two = await analyze(fx, { maxDepth: 64 });
    expect(JSON.stringify(one.graph)).toBe(JSON.stringify(two.graph));
    expect(edgeKeys(one.graph)).toContain(`${deepest}/a.py>${deepest}/b.py`);
  });

  it('refuses a package path with control characters and keeps hostile sub-package names out of ids', async () => {
    const evil = `ev${cp(7)}il${cp(0x202e)}pkg`;
    const fx = repo({
      'okpkg/__init__.py': '',
      'okpkg/a.py': 'import json\nfrom . import b\n',
      'okpkg/b.py': 'x = 1\n',
      [`okpkg/${evil}/__init__.py`]: 'import os\n',
      '.../__init__.py': '',
      '.../c.py': 'import os\n',
    });
    await expect(analyze(fx, { path: join(fx.root, 'okpkg', evil) })).rejects.toMatchObject({
      code: 'PATH_DENIED',
    });
    for (const path of [join(fx.root, 'okpkg'), join(fx.root, '...')]) {
      const { graph } = await analyze(fx, { path });
      for (const n of graph.nodes) {
        for (const ch of [n.id, n.label ?? '', n.group ?? '', n.reason ?? ''].join('')) {
          const c = ch.codePointAt(0)!;
          expect(c < 0x20 || (c >= 0x7f && c <= 0x9f) || c === 0x202e).toBe(false);
        }
      }
      expect(JSON.stringify(graph)).not.toContain(fx.base);
    }
    const { graph } = await analyze(fx, { path: join(fx.root, 'okpkg') });
    expect(edgeKeys(graph)).toContain('a.py>b.py');
    expect(edgeKeys(graph)).toContain('a.py>ext:json');
    const dots = await analyze(fx, { path: join(fx.root, '...') });
    expect(edgeKeys(dots.graph)).toContain('c.py>ext:os');
  });
});

describe('review regressions', () => {
  it('more than 16 package levels: the prefix is dropped, never wrong, and the cut is reported', async () => {
    const files: Record<string, string> = {};
    let dir = 'd0';
    files['d0/__init__.py'] = '';
    for (let i = 1; i < 20; i++) {
      dir += `/d${i}`;
      files[`${dir}/__init__.py`] = '';
    }
    const dotted = Array.from({ length: 20 }, (_, i) => `d${i}`).join('.');
    files[`${dir}/a.py`] = `import ${dotted}.b\nimport ${dotted}.missing\n`;
    files[`${dir}/b.py`] = 'x = 1\n';
    const fx = repo(files);
    const { graph, result } = await analyze(fx, { path: join(fx.root, ...dir.split('/')) });
    expect(JSON.stringify(result)).toContain('pythonPackageDepth');
    expect(edgeKeys(graph)).not.toContain('a.py>ext:d0.d1');
  });

  it('exactly 16 package levels keep the prefix and report no cut', async () => {
    const files: Record<string, string> = {};
    let dir = 'd0';
    files['d0/__init__.py'] = '';
    for (let i = 1; i < 16; i++) {
      dir += `/d${i}`;
      files[`${dir}/__init__.py`] = '';
    }
    const dotted = Array.from({ length: 16 }, (_, i) => `d${i}`).join('.');
    files[`${dir}/a.py`] = `import ${dotted}.b\n`;
    files[`${dir}/b.py`] = 'x = 1\n';
    const fx = repo(files);
    const { graph, result } = await analyze(fx, { path: join(fx.root, ...dir.split('/')) });
    expect(JSON.stringify(result)).not.toContain('pythonPackageDepth');
    expect(edgeKeys(graph)).toContain('a.py>b.py');
  });

  it('a script next to a folder without __init__.py still imports a module inside it', async () => {
    const fx = repo({
      'tools/run.py': 'from sub import mod\nimport sub.mod\n',
      'tools/sub/mod.py': 'x = 1\n',
    });
    const { graph } = await analyze(fx);
    expect(edgeKeys(graph)).toContain('tools/run.py>tools/sub/mod.py');
  });

  it('a namespace folder never makes a missing submodule "not found": analyzing the folder with it', async () => {
    const fx = repo({
      'opentelemetry/main.py': 'x = 1\n',
      'tuto.py': 'import opentelemetry.sdk\n',
    });
    const { graph } = await analyze(fx);
    expect(edgeKeys(graph)).toContain('tuto.py>ext:opentelemetry');
    expect(graph.nodes.some((n) => n.id.startsWith('unresolved:'))).toBe(false);
  });

  it('from flask import json inside src/flask/json is the analyzed package, not ext:flask', async () => {
    const fx = repo({
      ...FLASK_FILES,
      'src/flask/json/tag.py': 'from flask import json\nfrom .provider import Provider\n',
    });
    const { graph } = await analyze(fx, { path: join(fx.root, 'src', 'flask', 'json') });
    const keys = edgeKeys(graph);
    expect(keys).toContain('tag.py>__init__.py');
    expect(keys).not.toContain('tag.py>ext:flask');
  });

  it('a package with a non-ASCII name resolves its own absolute imports', async () => {
    const name = `caf${cp(0xe9)}`;
    const fx = repo({
      [`${name}/__init__.py`]: '',
      [`${name}/a.py`]: `import ${name}.b\n`,
      [`${name}/b.py`]: 'x = 1\n',
    });
    const { graph } = await analyze(fx, { path: join(fx.root, name) });
    expect(edgeKeys(graph)).toContain('a.py>b.py');
  });

  it('the read root bounds the walk: results depend on the prefix, so a bypass would show', async () => {
    const fx = repo(outerFilesWithImports);
    const pkg = join(fx.root, 'PARENT_SENTINEL_x9', 'pkg');
    const { graph } = await analyze(fx, { path: pkg }, { DIAGRAM_MCP_READ_ROOTS: pkg });
    expect(edgeKeys(graph)).toContain('a.py>b.py'); // import pkg.b: root is the read root's folder
    expect(edgeKeys(graph)).not.toContain('a.py>ext:pkg');
  });

  it('a symlinked __init__.py leaving the read root does not make its folder a package', async () => {
    const fx = repo({
      'repo3/pkg/__init__.py': '',
      'repo3/pkg/a.py': 'import pkg.b\nimport repo3.pkg.b\n',
      'repo3/pkg/b.py': 'x = 1\n',
    });
    const outside = realpathSync(mkdtempSync(join(tmpdir(), 'pyroot-out-')));
    try {
      writeFileSync(join(outside, 'init.py'), 'x = 1\n');
      symlinkSync(join(outside, 'init.py'), join(fx.root, 'repo3', '__init__.py'));
      const repo3 = join(fx.root, 'repo3');
      const { graph } = await analyze(
        fx,
        { path: join(repo3, 'pkg') },
        { DIAGRAM_MCP_READ_ROOTS: repo3 },
      );
      const keys = edgeKeys(graph);
      expect(keys).toContain('a.py>b.py'); // import pkg.b (the walk stopped at pkg)
      expect(keys).toContain('a.py>ext:repo3'); // repo3 is not an own package
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});
