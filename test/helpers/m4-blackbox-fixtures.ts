/* eslint-disable @typescript-eslint/no-explicit-any */
// Programmatic fixtures for the M4 black-box suite (analyze_imports, query_graph, transform_graph).
// Every expectation here is hand-derived from docs/knowledge/spec/{analyze_imports,query_graph,
// transform_graph}.md and docs/knowledge/ir-schema.md, never from the tool or its source.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect } from 'vitest';

const expect_any_string = (): unknown => expect.any(String);

export type Pair = [string, string];
export type Json = Record<string, any>;

export const SOURCE_RE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs|py|java)$/;
/** Edges to unresolved sinks are compared against this placeholder (the sink key is not specified). */
export const UNRES = 'unresolved:*';

/** LOC per spec: count of "\n" plus one when the file is non-empty and lacks a trailing newline. */
export function computeLoc(data: string | Buffer): number {
  const b = Buffer.isBuffer(data) ? data : Buffer.from(data);
  if (b.length === 0) return 0;
  let n = 0;
  for (const x of b) if (x === 0x0a) n++;
  return b[b.length - 1] === 0x0a ? n : n + 1;
}

export function put(root: string, rel: string, data: string | Buffer): void {
  const abs = join(root, ...rel.split('/'));
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, data);
}

export interface Repo {
  /** realpath'd temp base; contains repo/, outside/ and (not created) out-N/. */
  base: string;
  /** The analyzed repo root. */
  root: string;
  /** A directory outside any read root; holds leak.ts importing './hidden'. */
  outside: string;
  newOutDir(): string;
  cleanup(): void;
}

export function mkRepo(prefix: string, files: Record<string, string | Buffer> = {}): Repo {
  const base = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  const root = join(base, 'repo');
  const outside = join(base, 'outside');
  mkdirSync(root);
  mkdirSync(outside);
  writeFileSync(
    join(outside, 'leak.ts'),
    "import './hidden';\nexport const OUTSIDE_LEAK_MARKER = 1;\n",
  );
  for (const [rel, data] of Object.entries(files)) put(root, rel, data);
  let n = 0;
  return {
    base,
    root,
    outside,
    newOutDir: () => join(base, `out-${n++}`),
    cleanup: () => rmSync(base, { recursive: true, force: true }),
  };
}

// ---- language fixtures ----------------------------------------------------------------------------

export interface LangFixture extends Repo {
  /** Every file written (relative path -> content). */
  files: Record<string, string>;
  /** Expected file-node ids (every source file), sorted. */
  sources: string[];
  /** Expected (source,target) pairs; unresolved targets are UNRES. */
  edges: Pair[];
  /** Expected attrs of chosen edges, keyed `source>target`; all other edges must carry no flags. */
  attrs: Record<string, Json>;
  /** Expected `ext:` package ids, sorted. */
  externals: string[];
  /** Expected asset node ids. */
  assets: string[];
  /** Sources that have exactly one unresolved edge. */
  unresolvedSources: string[];
  /** Expected cyclic SCCs over all edges (members sorted). */
  cycles: string[][];
  /** Cyclic SCCs when type-only edges are ignored. */
  cyclesIgnoringTypeOnly: string[][];
}

const E = (s: string, ...t: string[]): Pair[] => t.map((x) => [s, x] as Pair);

function lang(
  prefix: string,
  files: Record<string, string>,
  spec: {
    edges: Pair[];
    attrs?: Record<string, Json>;
    assets?: string[];
    cycles: string[][];
    cyclesIgnoringTypeOnly: string[][];
  },
): LangFixture {
  const repo = mkRepo(prefix, files);
  const edges = spec.edges;
  return {
    ...repo,
    files,
    sources: Object.keys(files)
      .filter((f) => SOURCE_RE.test(f))
      .sort(),
    edges,
    attrs: spec.attrs ?? {},
    externals: [...new Set(edges.map((e) => e[1]).filter((t) => t.startsWith('ext:')))].sort(),
    assets: spec.assets ?? [],
    unresolvedSources: [...new Set(edges.filter((e) => e[1] === UNRES).map((e) => e[0]))].sort(),
    cycles: spec.cycles,
    cyclesIgnoringTypeOnly: spec.cyclesIgnoringTypeOnly,
  };
}

/** TypeScript/JavaScript monorepo-ish fixture (see the per-file comments in the table below). */
export function buildTs(): LangFixture {
  const files: Record<string, string> = {
    'pnpm-workspace.yaml': "packages:\n  - 'packages/*'\n",
    // JSONC with comments; baseUrl comes from the extended file, paths from the child.
    'tsconfig.base.json':
      '{\n  // shared base\n  "compilerOptions": {\n    "baseUrl": "src", /* relative to this file */\n    "strict": true\n  }\n}\n',
    'tsconfig.json':
      '{\n  // JSONC: comments are allowed\n  "extends": "./tsconfig.base.json",\n  /* block comment */\n  "compilerOptions": {\n    "paths": {\n      "@app/*": ["app/*"],\n      "@app/special/*": ["special/*"],\n      "@lib": ["lib/index.ts"]\n    }\n  }\n}\n',
    'src/main.ts': [
      "import { feature } from './app/feature.js';", // 1 -> src/app/feature.ts
      "import { thing } from './app';", // 2 -> src/app/index.ts
      "import lib from '@lib';", // 3 -> src/lib/index.ts (exact paths alias)
      "import f2 from '@app/feature';", // 4 -> src/app/feature.ts (paths wildcard, merges with line 1)
      "import sp from '@app/special/x';", // 5 -> src/special/x.ts (longest prefix wins)
      "import help from 'shared/helper';", // 6 -> src/shared/helper.ts (baseUrl lookup)
      "import _ from 'lodash';", // 7
      "import fp from 'lodash/fp';", // 8 -> ext:lodash too
      "import { Foo } from '@scope/pkg/deep/thing';", // 9
      "import fs from 'node:fs';", // 10
      "import path from 'path';", // 11 -> ext:node:path
      "import { core } from '@acme/core';", // 12 local package, main dist/index.js -> src/index.ts
      "import { Btn } from '@acme/ui/button';", // 13 exports subpath
      "import { ui } from '@acme/ui';", // 14 exports "."
      "import data from './data.json';", // 15 asset
      '',
    ].join('\n'),
    'src/data.json': '{"k": 1}\n',
    'src/app/feature.ts': "import { fmt } from '../util/fmt';\nexport const feature = fmt;\n",
    'src/app/index.ts': "export * from './feature';\nexport { helper } from '../shared/helper';\n",
    'src/lib/index.ts': 'export const lib = 1;\n',
    'src/shared/helper.ts': 'export const helper = 1;\n',
    'src/special/x.ts': 'export const x = 1;\n',
    'src/util/fmt.ts': 'export const fmt = 1;\n',
    'src/types.ts': [
      "import type { Foo } from './app/feature';",
      "import type Bar from './shared/helper';",
      "import { type A, type B } from './util/fmt';",
      "export type { T } from './lib';",
      "export type Sp = typeof import('./special/x');",
      '',
    ].join('\n'),
    'src/mixed.ts': "import type { A } from './lib';\nimport { b } from './lib/index';\n",
    'src/lazy.ts':
      "export const load = () => import('./util/fmt');\nexport const a = () => import('./special/x');\nexport const b = () => import('./special/x');\n",
    'src/lazy2.ts':
      "import './shared/helper';\nexport const h = () => import('./shared/helper');\n",
    'src/tpl.ts': 'export const t = () => import(`./util/fmt`);\n',
    'src/legacy.js': 'const y = require(\'./y\');\nconst f = require("./app/feature");\n',
    'src/y.js': 'module.exports = {};\n',
    'src/eq.ts': "import h = require('./shared/helper');\nimport './pkgdir';\n",
    'src/pkgdir/package.json': '{"main": "entry.ts"}\n',
    'src/pkgdir/entry.ts': 'export const entry = 1;\n',
    // a 3-file cycle and a type-only cycle
    'src/cyc/a.ts': "import { b } from './b';\nexport const a = 1;\n",
    'src/cyc/b.ts': "import { c } from './c';\nexport const b = 1;\n",
    'src/cyc/c.ts': "import { a } from './a';\nexport const c = 1;\n",
    'src/tcyc/x.ts': "import type { Y } from './y';\nexport type X = 1;\n",
    'src/tcyc/y.ts': "import type { X } from './x';\nexport type Y = 1;\n",
    // layers ui > service > data; data -> ui is the known upward violation, ui -> data skips a layer
    'src/ui/page.ts':
      "import { svc } from '../service/svc';\nimport { repo } from '../data/repo';\nimport { theme } from './theme';\n",
    'src/ui/theme.ts': 'export const theme = 1;\n',
    'src/service/svc.ts': "import { repo } from '../data/repo';\nexport const svc = 1;\n",
    'src/data/repo.ts': "import { theme } from '../ui/theme';\nexport const repo = 1;\n",
    // unresolved: one statement per file
    'src/dyn.ts': "const name = 'x';\nexport const m = () => import(name);\n",
    'src/dyn2.js': "const other = 'y';\nmodule.exports = require(other);\n",
    'src/broken.ts': "import './nope';\n",
    'src/alias-missing.ts': "import '@app/missing';\n",
    'src/url.ts': "import 'https://example.com/x.js';\n",
    'src/outside.ts': "import '../../elsewhere/x';\n",
    'src/tpl2.ts': "const n = 'a';\nexport const t = () => import(`./util/${n}`);\n",
    // workspace packages (pnpm-style layout)
    'packages/core/package.json':
      '{"name": "@acme/core", "version": "1.0.0", "main": "dist/index.js"}\n',
    'packages/core/src/index.ts': "export { util } from './util';\n",
    'packages/core/src/util.ts': 'export const util = 1;\n',
    'packages/ui/package.json':
      '{"name": "@acme/ui", "exports": {".": {"import": "./src/index.ts"}, "./button": "./src/button.ts"}}\n',
    'packages/ui/src/index.ts': "export * from './button';\n",
    'packages/ui/src/button.ts': 'export const Btn = 1;\n',
  };
  const edges: Pair[] = [
    ...E(
      'src/main.ts',
      'src/app/feature.ts',
      'src/app/index.ts',
      'src/lib/index.ts',
      'src/special/x.ts',
      'src/shared/helper.ts',
      'ext:lodash',
      'ext:@scope/pkg',
      'ext:node:fs',
      'ext:node:path',
      'packages/core/src/index.ts',
      'packages/ui/src/button.ts',
      'packages/ui/src/index.ts',
      'src/data.json',
    ),
    ...E('src/app/feature.ts', 'src/util/fmt.ts'),
    ...E('src/app/index.ts', 'src/app/feature.ts', 'src/shared/helper.ts'),
    ...E(
      'src/types.ts',
      'src/app/feature.ts',
      'src/shared/helper.ts',
      'src/util/fmt.ts',
      'src/lib/index.ts',
      'src/special/x.ts',
    ),
    ...E('src/mixed.ts', 'src/lib/index.ts'),
    ...E('src/lazy.ts', 'src/util/fmt.ts', 'src/special/x.ts'),
    ...E('src/lazy2.ts', 'src/shared/helper.ts'),
    ...E('src/tpl.ts', 'src/util/fmt.ts'),
    ...E('src/legacy.js', 'src/y.js', 'src/app/feature.ts'),
    ...E('src/eq.ts', 'src/shared/helper.ts', 'src/pkgdir/entry.ts'),
    ...E('src/cyc/a.ts', 'src/cyc/b.ts'),
    ...E('src/cyc/b.ts', 'src/cyc/c.ts'),
    ...E('src/cyc/c.ts', 'src/cyc/a.ts'),
    ...E('src/tcyc/x.ts', 'src/tcyc/y.ts'),
    ...E('src/tcyc/y.ts', 'src/tcyc/x.ts'),
    ...E('src/ui/page.ts', 'src/service/svc.ts', 'src/data/repo.ts', 'src/ui/theme.ts'),
    ...E('src/service/svc.ts', 'src/data/repo.ts'),
    ...E('src/data/repo.ts', 'src/ui/theme.ts'),
    ...E('src/dyn.ts', UNRES),
    ...E('src/dyn2.js', UNRES),
    ...E('src/broken.ts', UNRES),
    ...E('src/alias-missing.ts', UNRES),
    ...E('src/url.ts', UNRES),
    ...E('src/outside.ts', UNRES),
    ...E('src/tpl2.ts', UNRES),
    ...E('packages/core/src/index.ts', 'packages/core/src/util.ts'),
    ...E('packages/ui/src/index.ts', 'packages/ui/src/button.ts'),
  ];
  const attrs: Record<string, Json> = {
    'src/main.ts>src/app/feature.ts': { count: 2, line: 1 },
    'src/main.ts>ext:lodash': { count: 2, line: 7 },
    'src/main.ts>src/data.json': { count: 1, line: 15 },
    'src/app/index.ts>src/app/feature.ts': { reexport: true, count: 1, line: 1 },
    'src/app/index.ts>src/shared/helper.ts': { reexport: true, line: 2 },
    'src/types.ts>src/app/feature.ts': { typeOnly: true, line: 1 },
    'src/types.ts>src/shared/helper.ts': { typeOnly: true, line: 2 },
    'src/types.ts>src/util/fmt.ts': { typeOnly: true, line: 3 },
    'src/types.ts>src/lib/index.ts': { typeOnly: true, reexport: true, line: 4 },
    'src/types.ts>src/special/x.ts': { skipFlags: true, line: 5 }, // typeof import(): own test
    'src/mixed.ts>src/lib/index.ts': { count: 2, line: 1 }, // one type-only statement, one not
    'src/lazy.ts>src/util/fmt.ts': { dynamic: true, count: 1, line: 1 },
    'src/lazy.ts>src/special/x.ts': { dynamic: true, count: 2, line: 2 },
    'src/lazy2.ts>src/shared/helper.ts': { count: 2, line: 1 }, // static + dynamic: not dynamic
    'src/tpl.ts>src/util/fmt.ts': { dynamic: true },
    'src/legacy.js>src/y.js': { line: 1 },
    'src/legacy.js>src/app/feature.ts': { line: 2 },
    'src/eq.ts>src/shared/helper.ts': { line: 1 },
    'src/eq.ts>src/pkgdir/entry.ts': { line: 2 },
    'src/tcyc/x.ts>src/tcyc/y.ts': { typeOnly: true },
    'src/tcyc/y.ts>src/tcyc/x.ts': { typeOnly: true },
    'packages/core/src/index.ts>packages/core/src/util.ts': { reexport: true },
    'packages/ui/src/index.ts>packages/ui/src/button.ts': { reexport: true },
  };
  return lang('m4ts-', files, {
    edges,
    attrs,
    assets: ['src/data.json'],
    cycles: [
      ['src/cyc/a.ts', 'src/cyc/b.ts', 'src/cyc/c.ts'],
      ['src/tcyc/x.ts', 'src/tcyc/y.ts'],
    ],
    cyclesIgnoringTypeOnly: [['src/cyc/a.ts', 'src/cyc/b.ts', 'src/cyc/c.ts']],
  });
}

export const TS_LAYERS = [
  { name: 'ui', patterns: ['src/ui/**'] },
  { name: 'service', patterns: ['src/service/**'] },
  { name: 'data', patterns: ['src/data/**'] },
];

/** Python fixture: packages, relative imports, namespace package, TYPE_CHECKING, importlib. */
export function buildPy(): LangFixture {
  const files: Record<string, string> = {
    'app/__init__.py': 'VERSION = "1"\n',
    'app/main.py': [
      'import os', // 1
      'import sys', // 2
      'import requests', // 3
      'import numpy.linalg', // 4
      'from . import helpers', // 5 -> app/helpers.py (submodule)
      'from .core import models', // 6 -> app/core/models.py (submodule)
      'from .core.utils import slug', // 7 -> app/core/utils.py (no submodule `slug`)
      'import app.core.models as M', // 8 -> app/core/models.py (merged with 6)
      'import app.sub.deep.mod', // 9
      'import app.ns.thing', // 10 (namespace package app/ns, module file thing.py)
      '',
    ].join('\n'),
    'app/helpers.py': 'from . import VERSION\nfrom .core.utils import slug\n',
    'app/core/__init__.py': '',
    'app/core/models.py': [
      'from typing import TYPE_CHECKING',
      'from .utils import slug',
      'if TYPE_CHECKING:',
      '    from app.sub.deep import mod',
      '',
    ].join('\n'),
    'app/core/utils.py': 'import re\nimport yaml\nslug = 1\n',
    'app/sub/__init__.py': '',
    'app/sub/y.py': 'X = 1\n',
    'app/sub/deep/__init__.py': '',
    'app/sub/deep/mod.py': [
      'from .. import y', // app.sub + y -> app/sub/y.py
      'from ...core import models', // app + .core -> app/core/models.py
      'from ..... import z', // beyond the analyzed root -> unresolved
      'import app.core.utils',
      '',
    ].join('\n'),
    'app/ns/thing.py': 'X = 1\n', // app/ns has no __init__.py
    'app/ns_user.py': 'import app.ns\n', // namespace package: resolves, no file, no edge
    'app/plugins.py':
      'import importlib\nm = importlib.import_module("app.core.models")\nn = __import__("app.sub.y")\n',
    'app/plugins2.py':
      'import importlib\nname = "app.core.models"\nm = importlib.import_module(name)\n',
    'app/missing_mod.py': 'import app.nonexistent\n',
    'app/pkgimport.py': 'import app.sub.deep\n',
    'app/cyc_a.py': 'import app.cyc_b\n',
    'app/cyc_b.py': 'import app.cyc_a\n',
    'scripts/run.py': 'import app.main\nimport helper_local\n',
    'scripts/helper_local.py': 'x = 1\n',
  };
  const edges: Pair[] = [
    ...E(
      'app/main.py',
      'ext:os',
      'ext:sys',
      'ext:requests',
      'ext:numpy',
      'app/helpers.py',
      'app/core/models.py',
      'app/core/utils.py',
      'app/sub/deep/mod.py',
      'app/ns/thing.py',
    ),
    ...E('app/helpers.py', 'app/__init__.py', 'app/core/utils.py'),
    ...E('app/core/models.py', 'ext:typing', 'app/core/utils.py', 'app/sub/deep/mod.py'),
    ...E('app/core/utils.py', 'ext:re', 'ext:yaml'),
    ...E('app/sub/deep/mod.py', 'app/sub/y.py', 'app/core/models.py', UNRES, 'app/core/utils.py'),
    ...E('app/plugins.py', 'ext:importlib', 'app/core/models.py', 'app/sub/y.py'),
    ...E('app/plugins2.py', 'ext:importlib', UNRES),
    ...E('app/missing_mod.py', UNRES),
    ...E('app/pkgimport.py', 'app/sub/deep/__init__.py'),
    ...E('app/cyc_a.py', 'app/cyc_b.py'),
    ...E('app/cyc_b.py', 'app/cyc_a.py'),
    ...E('scripts/run.py', 'app/main.py', 'scripts/helper_local.py'),
  ];
  return lang('m4py-', files, {
    edges,
    attrs: {
      'app/main.py>app/core/models.py': { count: 2, line: 6 },
      'app/core/models.py>app/sub/deep/mod.py': { typeOnly: true, line: 4 },
      'app/plugins.py>app/core/models.py': { dynamic: true, line: 2 },
      'app/plugins.py>app/sub/y.py': { dynamic: true, line: 3 },
    },
    cycles: [
      ['app/core/models.py', 'app/sub/deep/mod.py'],
      ['app/cyc_a.py', 'app/cyc_b.py'],
    ],
    cyclesIgnoringTypeOnly: [['app/cyc_a.py', 'app/cyc_b.py']],
  });
}

const J = 'src/main/java/com/acme/';
const JT = 'src/test/java/com/acme/';

/** Java fixture: plain / wildcard / static / nested imports, externals, a missing project class. */
export function buildJava(): LangFixture {
  const files: Record<string, string> = {
    [`${J}app/App.java`]: [
      'package com.acme.app;', // 1
      '', // 2
      'import com.acme.model.User;', // 3
      'import com.acme.model.User.Role;', // 4 nested -> User.java (merged)
      'import com.acme.shapes.*;', // 5 -> Circle.java, Square.java (names used below), not Triangle
      'import com.acme.empty.*;', // 6 unused wildcard
      'import static com.acme.util.Strings.trim;', // 7
      'import static com.acme.util.Helpers.*;', // 8
      'import java.util.List;', // 9
      'import java.util.*;', // 10
      'import org.springframework.boot.Application;', // 11
      'import com.google.common.collect.ImmutableList;', // 12
      '',
      'public class App {',
      '  Circle c = new Circle();',
      '  Square s = new Square();',
      '}',
      '',
    ].join('\n'),
    [`${J}app/Broken.java`]:
      'package com.acme.app;\n\nimport com.acme.model.Ghost;\n\npublic class Broken {}\n',
    [`${J}model/User.java`]:
      'package com.acme.model;\n\npublic class User {\n  public enum Role { ADMIN }\n}\n\nclass UserHelper {}\n',
    [`${J}model/Order.java`]:
      'package com.acme.model;\n\nimport com.acme.util.Strings;\n\npublic class Order {}\n',
    [`${J}util/Strings.java`]:
      'package com.acme.util;\n\nimport com.acme.model.UserHelper;\nimport com.acme.util.Helpers;\n\npublic class Strings {}\n',
    [`${J}util/Helpers.java`]:
      'package com.acme.util;\n\nimport com.acme.util.Strings;\n\npublic class Helpers {}\n',
    [`${J}shapes/Circle.java`]: 'package com.acme.shapes;\n\npublic class Circle {}\n',
    [`${J}shapes/Square.java`]: 'package com.acme.shapes;\n\npublic class Square {}\n',
    [`${J}shapes/Triangle.java`]: 'package com.acme.shapes;\n\npublic class Triangle {}\n',
    [`${J}empty/Unused.java`]: 'package com.acme.empty;\n\npublic class Unused {}\n',
    [`${JT}app/AppTest.java`]:
      'package com.acme.app;\n\nimport com.acme.model.User;\nimport org.junit.jupiter.api.Test;\nimport static org.junit.jupiter.api.Assertions.*;\n\nclass AppTest {}\n',
  };
  const edges: Pair[] = [
    ...E(
      `${J}app/App.java`,
      `${J}model/User.java`,
      `${J}util/Strings.java`,
      `${J}util/Helpers.java`,
      `${J}shapes/Circle.java`,
      `${J}shapes/Square.java`,
      'ext:java.util',
      'ext:org.springframework.boot',
      'ext:com.google.common',
    ),
    ...E(`${J}app/Broken.java`, UNRES),
    ...E(`${J}model/Order.java`, `${J}util/Strings.java`),
    ...E(`${J}util/Strings.java`, `${J}model/User.java`, `${J}util/Helpers.java`),
    ...E(`${J}util/Helpers.java`, `${J}util/Strings.java`),
    ...E(`${JT}app/AppTest.java`, `${J}model/User.java`, 'ext:org.junit.jupiter'),
  ];
  return lang('m4java-', files, {
    edges,
    attrs: {
      [`${J}app/App.java>${J}model/User.java`]: { count: 2, line: 3 },
      [`${J}app/App.java>${J}util/Strings.java`]: { static: true, line: 7 },
      [`${J}app/App.java>${J}util/Helpers.java`]: { static: true, wildcard: true, line: 8 },
      [`${J}app/App.java>${J}shapes/Circle.java`]: { wildcard: true, line: 5 },
      [`${J}app/App.java>${J}shapes/Square.java`]: { wildcard: true, line: 5 },
      [`${J}app/App.java>ext:java.util`]: { count: 2, line: 9 },
      [`${JT}app/AppTest.java>ext:org.junit.jupiter`]: { count: 2, line: 4 },
    },
    cycles: [[`${J}util/Helpers.java`, `${J}util/Strings.java`]],
    cyclesIgnoringTypeOnly: [[`${J}util/Helpers.java`, `${J}util/Strings.java`]],
  });
}
export const JAVA_ROOT = J;

/** Small mixed TS + Python repo with a fully hand-derived expected IR. */
export function buildMixed(): Repo & { expected: Json; edges: Pair[] } {
  const repo = mkRepo('m4mix-', {
    'a.ts': "import { b } from './lib/b';\nimport _ from 'lodash';\n",
    'lib/b.ts': 'export const b = 1;\n',
    'lib/deep/c.ts': "import { b } from '../b';\nexport const c = 2;\n",
    'tool.py': 'import os\n',
  });
  const expected: Json = {
    version: 1,
    directed: true,
    nodes: [
      {
        id: 'a.ts',
        label: 'a.ts',
        kind: 'file',
        attrs: { language: 'TypeScript', loc: 2 },
      },
      {
        id: 'ext:lodash',
        label: expect_any_string(),
        kind: 'package',
        attrs: { languages: 'TypeScript' },
      },
      {
        id: 'ext:os',
        label: expect_any_string(),
        kind: 'package',
        attrs: { languages: 'Python', stdlib: true },
      },
      {
        id: 'lib/b.ts',
        label: 'b.ts',
        kind: 'file',
        group: 'lib',
        attrs: { language: 'TypeScript', loc: 1 },
      },
      {
        id: 'lib/deep/c.ts',
        label: 'c.ts',
        kind: 'file',
        group: 'lib/deep',
        attrs: { language: 'TypeScript', loc: 2 },
      },
      { id: 'tool.py', label: 'tool.py', kind: 'file', attrs: { language: 'Python', loc: 1 } },
    ],
    edges: [
      { source: 'a.ts', target: 'ext:lodash', kind: 'import', attrs: { count: 1, line: 2 } },
      { source: 'a.ts', target: 'lib/b.ts', kind: 'import', attrs: { count: 1, line: 1 } },
      {
        source: 'lib/deep/c.ts',
        target: 'lib/b.ts',
        kind: 'import',
        attrs: { count: 1, line: 1 },
      },
      { source: 'tool.py', target: 'ext:os', kind: 'import', attrs: { count: 1, line: 1 } },
    ],
    groups: [
      { id: 'lib', label: 'lib' },
      { id: 'lib/deep', label: 'deep', parent: 'lib' },
    ],
    meta: {},
    provenance: { analyzer: 'imports', version: '0.1.0' },
  };
  return {
    ...repo,
    expected,
    edges: [
      ['a.ts', 'ext:lodash'],
      ['a.ts', 'lib/b.ts'],
      ['lib/deep/c.ts', 'lib/b.ts'],
      ['tool.py', 'ext:os'],
    ],
  };
}

/** Hostile / secret / vendored / symlinked / ignored material. */
export interface SafetyFixture extends Repo {
  secretNames: string[];
  secretContent: string[];
  contentMarker: string;
  hostileCreated: number;
  longPathRel: string;
}

export function buildSafety(): SafetyFixture {
  const long = 'c'.repeat(900);
  const hostile = [
    "import 'evil\\u202epkg';".replace('\\u202e', String.fromCharCode(0x202e)),
    "import 'zero\\u200bwidth';".replace('\\u200b', String.fromCharCode(0x200b)),
    "import 'ctl\u0001char';",
    "import 'ansi\u001b[31mred';",
    `import '${long}';`,
    `import './${'a'.repeat(5000)}';`,
    `import '${'b'.repeat(5000)}';`,
    '',
  ].join('\n');
  const longDir = ['d1', 'd2', 'd3', 'd4'].map((p) => p + 'x'.repeat(118)).join('/');
  const longPathRel = `${longDir}/f.ts`;
  const files: Record<string, string> = {
    '.gitignore': 'gen/\n*.log\nignored-dir/\n',
    '.env': 'SECRET_TOKEN=abc123xyzSECRET\n',
    'server.pem': '-----BEGIN PRIVATE KEY-----\nSECRETPEMBODY\n',
    'keys/id_rsa': 'SECRETKEYBODY\n',
    'src/a.ts': "import './gen/out';\nimport './b';\nimport 'pkg';\n",
    'src/b.ts': "export const CONTENT_MARKER_XYZ = 'secret-looking-content';\n",
    'src/gen/out.ts': 'export {};\n',
    'build.log': 'ignored\n',
    'ignored-dir/hidden.ts': 'export {};\n',
    'node_modules/pkg/index.js': "require('./inner');\n",
    'node_modules/pkg/inner.js': 'module.exports = 1;\n',
    'node_modules/pkg/package.json': '{"name": "pkg", "main": "index.js"}\n',
    '.venv/lib/x.py': 'import os\n',
    '__pycache__/y.py': 'x = 1\n',
    'src/hostile.ts': hostile,
    'ext:evil.ts': 'export {};\n',
    'unresolved:dir/z.ts': 'export {};\n',
    [longPathRel]: 'export {};\n',
  };
  const repo = mkRepo('m4safe-', files);
  symlinkSync('.', join(repo.root, 'loop'));
  symlinkSync(repo.outside, join(repo.root, 'escape'));
  symlinkSync(join(repo.outside, 'leak.ts'), join(repo.root, 'src', 'leak-link.ts'));
  let hostileCreated = 0;
  for (const name of [
    'bad\nname.ts',
    `a${String.fromCharCode(0x202e)}b.ts`,
    `look${String.fromCharCode(0x2215)}alike.ts`,
  ]) {
    try {
      writeFileSync(join(repo.root, 'src', name), 'export {};\n');
      hostileCreated++;
    } catch {
      /* the filesystem refused this name */
    }
  }
  return {
    ...repo,
    secretNames: ['.env', 'server.pem', 'id_rsa'],
    secretContent: ['SECRET_TOKEN', 'abc123xyzSECRET', 'SECRETPEMBODY', 'SECRETKEYBODY'],
    contentMarker: 'CONTENT_MARKER_XYZ',
    hostileCreated,
    longPathRel,
  };
}

/** Parse-status fixture: syntax error, binary x.js, a file for the maxFileBytes test. */
export function buildErrors(): Repo {
  return mkRepo('m4err-', {
    'ok.ts': 'export const ok = 1;\n',
    'bad.ts': "import { ok } from './ok';\nfunction ((( {{ ;;\nconst = ;\n",
    'x.js': Buffer.concat([Buffer.from([0, 1, 2, 3]), Buffer.from("import './ok';\n")]),
    'big.ts': `import './ok';\n// ${'x'.repeat(3000)}\n`,
  });
}

/** A file 40 directories deep (group nesting is capped at 32 levels). */
export function buildDeep(): Repo & { dir40: string } {
  const segs = Array.from({ length: 40 }, (_, i) => `d${i + 1}`);
  const dir40 = segs.join('/');
  const repo = mkRepo('m4deep-', {
    [`${dir40}/f.ts`]: "import './g';\n",
    [`${dir40}/g.ts`]: 'export {};\n',
  });
  return { ...repo, dir40 };
}

// ---- hand-built graphs for query_graph / transform_graph ----------------------------------------

const nd = (id: string, extra: Json = {}): Json => ({
  id,
  label: id.split('/').pop() ?? id,
  kind: 'file',
  ...extra,
});
const ed = (source: string, target: string, extra: Json = {}): Json => ({
  source,
  target,
  kind: 'import',
  ...extra,
});
export const mkGraph = (nodes: Json[], edges: Json[], groups: Json[] = []): Json => ({
  version: 1,
  directed: true,
  nodes,
  edges,
  groups,
  meta: {},
  provenance: { analyzer: 'imports', version: '0.1.0' },
});
export { nd, ed };

/** Cycles a-b-c and d-e, self-loop h, DAG tail, orphans i and j. g and j are packages. */
export const G1 = mkGraph(
  [
    ...['a', 'b', 'c', 'd', 'e', 'f'].map((id) => nd(id)),
    nd('g', { kind: 'package' }),
    nd('h'),
    nd('i'),
    nd('j', { kind: 'package' }),
  ],
  [
    ed('a', 'b'),
    ed('b', 'c'),
    ed('c', 'a'),
    ed('c', 'd'),
    ed('d', 'e'),
    ed('e', 'd'),
    ed('e', 'f'),
    ed('f', 'g'),
    ed('a', 'g'),
    ed('h', 'h'),
  ],
);

/** A 6-ring and a dense 3-SCC (k1,k2,k3), plus link and tail. */
export const G2 = mkGraph(
  [...['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'k1', 'k2', 'k3', 't'].map((id) => nd(id))],
  [
    ed('r1', 'r2'),
    ed('r2', 'r3'),
    ed('r3', 'r4'),
    ed('r4', 'r5'),
    ed('r5', 'r6'),
    ed('r6', 'r1'),
    ed('k1', 'k2'),
    ed('k1', 'k3'),
    ed('k2', 'k3'),
    ed('k3', 'k1'),
    ed('k2', 'k1'),
    ed('r1', 'k1'),
    ed('k3', 't'),
  ],
);

/** Three shortest s->t paths via m, x, y; u is unreachable. */
export const G3 = mkGraph(
  ['s', 'm', 'x', 'y', 't', 'u'].map((id) => nd(id)),
  [ed('s', 'x'), ed('s', 'y'), ed('s', 'm'), ed('x', 't'), ed('y', 't'), ed('m', 't')],
);

/** Layered graph (ui > service > data). */
export const G4 = mkGraph(
  ['ui/page.ts', 'ui/theme.ts', 'service/svc.ts', 'data/repo.ts', 'misc/other.ts'].map((id) =>
    nd(id),
  ),
  [
    ed('ui/page.ts', 'service/svc.ts'),
    ed('ui/page.ts', 'data/repo.ts'),
    ed('ui/page.ts', 'ui/theme.ts'),
    ed('service/svc.ts', 'data/repo.ts'),
    ed('data/repo.ts', 'ui/theme.ts'),
    ed('misc/other.ts', 'ui/page.ts'),
    ed('service/svc.ts', 'misc/other.ts'),
  ],
);

/** Glob matrix: no edges. */
export const G4B = mkGraph(
  [
    'src/a1.ts',
    'src/b/c.ts',
    'src/b/d/e.ts',
    'lib/x.ts',
    'docs/readme.md',
    'top.ts',
    'vendor/z/y.js',
  ].map((id) => nd(id)),
  [],
);

/** Edge kinds, type-only and unresolved edges. */
export const G5 = mkGraph(
  [
    nd('x'),
    nd('y'),
    nd('z'),
    nd('unresolved:u', { kind: 'unresolved', unresolved: true, reason: 'r' }),
  ],
  [
    ed('x', 'y', { attrs: { typeOnly: true } }),
    ed('y', 'x'),
    ed('y', 'z', { kind: 'call' }),
    ed('y', 'unresolved:u', { unresolved: true, reason: 'r' }),
  ],
);

/** Parallel edges of two kinds between p and q. */
export const G5B = mkGraph([nd('p'), nd('q')], [ed('p', 'q'), ed('p', 'q', { kind: 'call' })]);

/** Hub with 12 leaves, plus 12 orphans. */
const pad = (n: number) => String(n).padStart(2, '0');
export const G6 = mkGraph(
  [
    nd('hub'),
    ...Array.from({ length: 12 }, (_, i) => nd(`leaf${pad(i + 1)}`)),
    ...Array.from({ length: 12 }, (_, i) => nd(`o${pad(i + 1)}`)),
  ],
  Array.from({ length: 12 }, (_, i) => ed('hub', `leaf${pad(i + 1)}`)),
);

/** Folder-structured graph for collapse / filter. 8 nodes, 16 edges, 5 groups. */
export const G7 = mkGraph(
  [
    nd('src/app/a.ts', { group: 'src/app', attrs: { loc: 10 } }),
    nd('src/app/b.ts', { group: 'src/app', attrs: { loc: 20 } }),
    nd('src/lib/c.ts', { group: 'src/lib', attrs: { loc: 5 } }),
    nd('src/lib/util/d.ts', { group: 'src/lib/util', attrs: { loc: 7 } }),
    nd('pkg/e.ts', { group: 'pkg', attrs: { loc: 4 } }),
    nd('top.ts', { attrs: { loc: 3 } }),
    nd('ext:lodash', { kind: 'package' }),
    nd('unresolved:zzz', { kind: 'unresolved', unresolved: true, reason: 'node reason' }),
  ],
  [
    ed('src/app/a.ts', 'src/app/b.ts'), // e1
    ed('src/app/a.ts', 'src/lib/c.ts'), // e2
    ed('src/app/b.ts', 'src/lib/c.ts', { attrs: { typeOnly: true } }), // e3
    ed('src/app/b.ts', 'src/lib/util/d.ts'), // e4
    ed('src/lib/c.ts', 'src/lib/util/d.ts', { attrs: { dynamic: true } }), // e5
    ed('top.ts', 'src/app/a.ts'), // e6
    ed('src/app/a.ts', 'ext:lodash'), // e7
    ed('src/lib/c.ts', 'unresolved:zzz', { unresolved: true, reason: 'r1' }), // e8
    ed('src/lib/util/d.ts', 'unresolved:zzz', { unresolved: true, reason: 'r2' }), // e9
    ed('src/app/a.ts', 'pkg/e.ts', { attrs: { count: 2, typeOnly: true } }), // e10
    ed('src/app/b.ts', 'pkg/e.ts', { attrs: { count: 4, typeOnly: true } }), // e11
    ed('src/lib/c.ts', 'pkg/e.ts', { attrs: { reexport: true } }), // e12
    ed('src/lib/c.ts', 'pkg/e.ts', { kind: 'call' }), // e13
    ed('top.ts', 'pkg/e.ts', { attrs: { count: 2, dynamic: true } }), // e14
    ed('top.ts', 'src/lib/c.ts', { attrs: { dynamic: true } }), // e15
    ed('src/app/b.ts', 'ext:lodash', { unresolved: true, reason: 'rx' }), // e17
  ],
  [
    { id: 'src', label: 'src' },
    { id: 'src/app', label: 'app', parent: 'src' },
    { id: 'src/lib', label: 'lib', parent: 'src' },
    { id: 'src/lib/util', label: 'util', parent: 'src/lib' },
    { id: 'pkg', label: 'pkg' },
  ],
);

/** Group-based collapse: node ids carry no path information. */
export const G9 = mkGraph(
  [
    nd('n1', { group: 'T1', attrs: { loc: 1 } }),
    nd('n2', { group: 'T1', attrs: { loc: 2 } }),
    nd('n3', { group: 'T', attrs: { loc: 4 } }),
    nd('n4', { group: 'U', attrs: { loc: 8 } }),
    nd('n5', { attrs: { loc: 16 } }),
  ],
  [ed('n1', 'n2'), ed('n1', 'n4'), ed('n3', 'n5'), ed('n4', 'n1')],
  [
    { id: 'T', label: 'Team' },
    { id: 'T1', label: 'Frontend', parent: 'T' },
    { id: 'U', label: 'Other' },
  ],
);

/** A preserved package node already owns the id 'lib', so the folder becomes 'lib/'. */
export const G8 = mkGraph(
  [nd('lib', { kind: 'package' }), nd('lib/x.ts'), nd('lib/y.ts')],
  [ed('lib/x.ts', 'lib'), ed('lib/x.ts', 'lib/y.ts')],
);

/** DAG with redundant edges (and an unresolved shortcut that must be kept). */
export const G11 = mkGraph(
  ['n1', 'n2', 'n3', 'n4', 'n5'].map((id) => nd(id)),
  [
    ed('n1', 'n2'),
    ed('n2', 'n3'),
    ed('n3', 'n4'),
    ed('n1', 'n3'),
    ed('n1', 'n4'),
    ed('n2', 'n4'),
    ed('n3', 'n5'),
    ed('n1', 'n5', { unresolved: true, reason: 'shortcut' }),
  ],
);

/** Cycle c1,c2,c3 (with chord c1->c3), x -> cycle, cycle -> y, redundant x -> y. */
export const G12 = mkGraph(
  ['c1', 'c2', 'c3', 'x', 'y'].map((id) => nd(id)),
  [
    ed('c1', 'c2'),
    ed('c2', 'c3'),
    ed('c3', 'c1'),
    ed('c1', 'c3'),
    ed('x', 'c1'),
    ed('x', 'c2'),
    ed('c3', 'y'),
    ed('c1', 'y'),
    ed('x', 'y'),
  ],
);

/** Reduce with edge kinds: only `import` edges are reduced. */
export const G13 = mkGraph(
  ['n1', 'n2', 'n3'].map((id) => nd(id)),
  [ed('n1', 'n2'), ed('n2', 'n3'), ed('n1', 'n3', { kind: 'call' }), ed('n1', 'n3')],
);

/** Render: cycle r1,r2,r3 (3 nodes, 3 edges), tail r4, r5 and an external. */
export const G14 = mkGraph(
  [...['r1', 'r2', 'r3', 'r4', 'r5'].map((id) => nd(id)), nd('ext:lodash', { kind: 'package' })],
  [
    ed('r1', 'r2'),
    ed('r2', 'r3'),
    ed('r3', 'r1'),
    ed('r3', 'r4'),
    ed('r4', 'r5'),
    ed('r5', 'ext:lodash'),
  ],
);

/** A DAG (no cycles to highlight). */
export const G14_DAG = mkGraph(
  ['u1', 'u2', 'u3'].map((id) => nd(id)),
  [ed('u1', 'u2'), ed('u2', 'u3')],
);

/** 200 nodes + 199 edges: over the 300 inline threshold. */
export const G15 = mkGraph(
  Array.from({ length: 200 }, (_, i) => nd(`n${String(i).padStart(3, '0')}`)),
  Array.from({ length: 199 }, (_, i) =>
    ed(`n${String(i).padStart(3, '0')}`, `n${String(i + 1).padStart(3, '0')}`),
  ),
);

/** Pairs/precision/recall for console reporting. */
export function precisionRecall(actual: Pair[], expected: Pair[]) {
  const key = (p: Pair) => `${p[0]}\t${p[1].startsWith('unresolved:') ? UNRES : p[1]}`;
  const a = new Set(actual.map(key));
  const e = new Set(expected.map(key));
  const tp = [...a].filter((x) => e.has(x)).length;
  return {
    precision: a.size === 0 ? 1 : tp / a.size,
    recall: e.size === 0 ? 1 : tp / e.size,
    extra: [...a].filter((x) => !e.has(x)).map((x) => x.replace('\t', ' -> ')),
    missing: [...e].filter((x) => !a.has(x)).map((x) => x.replace('\t', ' -> ')),
    actual: a.size,
    expected: e.size,
  };
}
