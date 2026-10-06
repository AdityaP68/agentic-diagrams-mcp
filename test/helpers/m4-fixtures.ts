// Programmatic fixture repos for the M4 import analyzer. Every expected edge below was derived by hand from the
// files written here (never from the analyzer output); see the comments next to each file.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export interface Fixture {
  base: string;
  root: string;
  outDir: string;
  cleanup(): void;
}

export function makeRepo(files: Record<string, string | Buffer>, prefix = 'm4fx-'): Fixture {
  const base = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  const root = join(base, 'repo');
  mkdirSync(root);
  for (const [rel, data] of Object.entries(files)) {
    const p = join(root, ...rel.split('/'));
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, data);
  }
  return {
    base,
    root,
    outDir: join(base, 'out'),
    cleanup: () => rmSync(base, { recursive: true, force: true }),
  };
}

export interface GroundTruth {
  files: Record<string, string>;
  /** "source>target" for every edge between nodes, resolved or not (targets of sinks are "unresolved:<key>"). */
  edges: string[];
  /** Subset of edges that must be flagged unresolved. */
  unresolved: string[];
  /** Edge flags that must be present (attr -> edges). */
  flags?: Record<string, string[]>;
}

export function precisionRecall(
  actual: string[],
  expected: string[],
): { precision: number; recall: number } {
  const a = new Set(actual);
  const e = new Set(expected);
  const tp = [...a].filter((x) => e.has(x)).length;
  return { precision: a.size === 0 ? 1 : tp / a.size, recall: e.size === 0 ? 1 : tp / e.size };
}

// ---- TypeScript monorepo with known cycles and a layer violation ---------------------------------
export const TS_REPO: GroundTruth = {
  files: {
    'tsconfig.base.json': `{
  // JSONC: comments and trailing commas are allowed
  "compilerOptions": { "baseUrl": ".", "paths": { "@lib/*": ["packages/lib/src/*"], }, },
}`,
    'tsconfig.json': '{ "extends": "./tsconfig.base", "compilerOptions": { "strict": true } }',
    'packages/lib/package.json':
      '{ "name": "@acme/lib", "main": "dist/index.js", "types": "dist/index.d.ts" }',
    'packages/lib/src/index.ts': "export * from './core';\nexport type { T } from './types';\n",
    'packages/lib/src/core.ts':
      "import { h } from './util.js';\nimport type { T } from './types';\nexport const c = 1;\n",
    'packages/lib/src/util.ts':
      "import { c } from './core';\nimport '../../app/src/lazy';\nexport const h = c;\n",
    'packages/lib/src/types.ts': 'export type T = 1;\n',
    'packages/app/package.json': '{ "name": "@acme/app" }',
    'packages/app/src/main.ts': [
      "import { x } from '@acme/lib';",
      "import { y } from '@lib/util';",
      "import _ from 'lodash/fp';",
      "import fs from 'fs';",
      "import './style.css';",
      "const m = await import('./lazy');",
      "const j = require('./legacy.cjs');",
      "import('./' + name);",
      "import './ui/button';",
      "import './missing';",
      '',
    ].join('\n'),
    'packages/app/src/style.css': 'body {}\n',
    'packages/app/src/lazy.ts': "import { c } from '@acme/lib/core';\n",
    'packages/app/src/legacy.cjs': "module.exports = require('./lazy');\n",
    'packages/app/src/ui/button.tsx':
      "import { m } from '../main';\nexport const B = () => <b />;\n",
  },
  edges: [
    'packages/lib/src/index.ts>packages/lib/src/core.ts',
    'packages/lib/src/index.ts>packages/lib/src/types.ts',
    'packages/lib/src/core.ts>packages/lib/src/util.ts',
    'packages/lib/src/core.ts>packages/lib/src/types.ts',
    'packages/lib/src/util.ts>packages/lib/src/core.ts',
    'packages/lib/src/util.ts>packages/app/src/lazy.ts',
    'packages/app/src/main.ts>packages/lib/src/index.ts',
    'packages/app/src/main.ts>packages/lib/src/util.ts',
    'packages/app/src/main.ts>ext:lodash',
    'packages/app/src/main.ts>ext:node:fs',
    'packages/app/src/main.ts>packages/app/src/style.css',
    'packages/app/src/main.ts>packages/app/src/lazy.ts',
    'packages/app/src/main.ts>packages/app/src/legacy.cjs',
    'packages/app/src/main.ts>unresolved:non-literal-dynamic-import',
    'packages/app/src/main.ts>packages/app/src/ui/button.tsx',
    'packages/app/src/main.ts>unresolved:packages/app/src/missing',
    'packages/app/src/lazy.ts>packages/lib/src/core.ts',
    'packages/app/src/legacy.cjs>packages/app/src/lazy.ts',
    'packages/app/src/ui/button.tsx>packages/app/src/main.ts',
  ],
  unresolved: [
    'packages/app/src/main.ts>unresolved:non-literal-dynamic-import',
    'packages/app/src/main.ts>unresolved:packages/app/src/missing',
  ],
  flags: {
    typeOnly: [
      'packages/lib/src/index.ts>packages/lib/src/types.ts',
      'packages/lib/src/core.ts>packages/lib/src/types.ts',
    ],
    reexport: [
      'packages/lib/src/index.ts>packages/lib/src/core.ts',
      'packages/lib/src/index.ts>packages/lib/src/types.ts',
    ],
    dynamic: ['packages/app/src/main.ts>packages/app/src/lazy.ts'],
  },
};
/** Cyclic components of TS_REPO: {core, util, lazy} and {main, button}. */
export const TS_CYCLES = [
  ['packages/app/src/lazy.ts', 'packages/lib/src/core.ts', 'packages/lib/src/util.ts'],
  ['packages/app/src/main.ts', 'packages/app/src/ui/button.tsx'],
];

// ---- Python ---------------------------------------------------------------------------------------
export const PY_REPO: GroundTruth = {
  files: {
    'pkg/__init__.py':
      'from . import core\nfrom .models import User\nimport os\nimport numpy as np\n',
    'pkg/core.py': 'from .models import User\nfrom . import utils\nfrom ... import far\n',
    'pkg/models.py':
      'from typing import TYPE_CHECKING\nif TYPE_CHECKING:\n    from .core import Core\nimport json\n',
    'pkg/utils.py':
      "import pkg.models\nimport importlib\nmod = importlib.import_module('pkg.core')\nimportlib.import_module(name)\nfrom . import missingmod\n",
    'ns/tool.py': 'from pkg import core as c, models\n',
    'ns/other.py': 'import ns.tool\nimport ns\n',
    'src/app/__init__.py': '',
    'src/app/main.py': 'from app import util\nimport requests\nfrom .util import f\n',
    'src/app/util.py': 'def f(): pass\n',
  },
  edges: [
    'pkg/__init__.py>pkg/core.py',
    'pkg/__init__.py>pkg/models.py',
    'pkg/__init__.py>ext:os',
    'pkg/__init__.py>ext:numpy',
    'pkg/core.py>pkg/models.py',
    'pkg/core.py>pkg/utils.py',
    'pkg/core.py>unresolved:...',
    'pkg/models.py>ext:typing',
    'pkg/models.py>pkg/core.py',
    'pkg/models.py>ext:json',
    'pkg/utils.py>pkg/models.py',
    'pkg/utils.py>ext:importlib',
    'pkg/utils.py>pkg/core.py',
    'pkg/utils.py>unresolved:non-literal-python-import',
    'pkg/utils.py>pkg/__init__.py',
    'ns/tool.py>pkg/core.py',
    'ns/tool.py>pkg/models.py',
    'ns/other.py>ns/tool.py',
    'src/app/main.py>src/app/util.py',
    'src/app/main.py>ext:requests',
  ],
  unresolved: ['pkg/core.py>unresolved:...', 'pkg/utils.py>unresolved:non-literal-python-import'],
  flags: {
    typeOnly: ['pkg/models.py>pkg/core.py'],
    dynamic: ['pkg/utils.py>pkg/core.py'],
  },
};

// ---- Java ------------------------------------------------------------------------------------------
export const JAVA_REPO: GroundTruth = {
  files: {
    'src/main/java/com/acme/app/Main.java': [
      'package com.acme.app;',
      'import com.acme.core.Service;',
      'import com.acme.core.model.*;',
      'import static com.acme.core.Service.create;',
      'import org.springframework.boot.SpringApplication;',
      'import java.util.List;',
      'import com.acme.core.Missing;',
      'class Main { Item i; }',
      '',
    ].join('\n'),
    'src/main/java/com/acme/core/Service.java':
      'package com.acme.core;\nimport com.acme.core.model.Item;\nimport com.acme.app.Main;\npublic class Service {}\n',
    'src/main/java/com/acme/core/model/Item.java':
      'package com.acme.core.model;\npublic class Item { public static class Inner {} }\n',
    'src/main/java/com/acme/core/model/Other.java':
      'package com.acme.core.model;\npublic class Other {}\n',
    'src/test/java/com/acme/core/ServiceTest.java':
      'package com.acme.core;\nimport com.acme.core.model.Item.Inner;\nimport org.junit.Test;\nclass ServiceTest {}\n',
  },
  edges: [
    'src/main/java/com/acme/app/Main.java>src/main/java/com/acme/core/Service.java',
    'src/main/java/com/acme/app/Main.java>src/main/java/com/acme/core/model/Item.java',
    'src/main/java/com/acme/app/Main.java>ext:org.springframework.boot',
    'src/main/java/com/acme/app/Main.java>ext:java.util',
    'src/main/java/com/acme/app/Main.java>unresolved:com.acme.core.Missing',
    'src/main/java/com/acme/core/Service.java>src/main/java/com/acme/core/model/Item.java',
    'src/main/java/com/acme/core/Service.java>src/main/java/com/acme/app/Main.java',
    'src/test/java/com/acme/core/ServiceTest.java>src/main/java/com/acme/core/model/Item.java',
    'src/test/java/com/acme/core/ServiceTest.java>ext:org.junit',
  ],
  unresolved: ['src/main/java/com/acme/app/Main.java>unresolved:com.acme.core.Missing'],
};
