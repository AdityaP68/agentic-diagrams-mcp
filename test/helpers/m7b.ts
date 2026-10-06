// In-process runners and hand-derived ground-truth fixtures for analyze_calls and analyze_types (M7b).
// Every expected edge in the GROUND objects was derived by hand from the files written here, never from the tool.
import { readFileSync } from 'node:fs';
import { analyzeCalls, type CallsInput, type CallsResult } from '../../src/calls/analyze.ts';
import { loadConfig } from '../../src/config.ts';
import { GraphSchema, type Graph } from '../../src/ir/schema.ts';
import { Sandbox } from '../../src/sandbox.ts';
import { analyzeTypes, type TypesInput, type TypesResult } from '../../src/types/analyze.ts';
import { makeRepo, type Fixture } from './m4-fixtures.ts';

export { makeRepo };
export type { Fixture };

export function setup(fx: Fixture, env: Record<string, string> = {}) {
  const config = loadConfig({
    cwd: fx.root,
    env: { DIAGRAM_MCP_OUT_DIR: fx.outDir, DIAGRAM_MCP_READ_ROOTS: fx.base, ...env },
  });
  const sandbox = new Sandbox({ ...config, maxFileBytes: config.limits.maxFileBytes });
  return { config, sandbox };
}

export async function runCalls(
  fx: Fixture,
  over: Partial<CallsInput> = {},
  env: Record<string, string> = {},
): Promise<{ result: CallsResult; graph: Graph }> {
  const ctx = setup(fx, env);
  const result = await analyzeCalls(
    {
      path: fx.root,
      maxDepth: 32,
      respectGitignore: true,
      mode: 'all',
      depth: 3,
      externals: true,
      unresolved: true,
      maxNodes: 5000,
      inline: false,
      ...over,
    },
    ctx.sandbox,
    ctx.config,
  );
  const graph = GraphSchema.parse(JSON.parse(readFileSync(result.graphFile.path, 'utf8')));
  return { result, graph };
}

export async function runTypes(
  fx: Fixture,
  over: Partial<TypesInput> = {},
  env: Record<string, string> = {},
): Promise<{ result: TypesResult; graph: Graph }> {
  const ctx = setup(fx, env);
  const result = await analyzeTypes(
    {
      path: fx.root,
      maxDepth: 32,
      respectGitignore: true,
      memberLimit: 40,
      includeSignatureTypes: false,
      externals: true,
      unresolved: true,
      maxNodes: 5000,
      mermaid: false,
      inline: false,
      ...over,
    },
    ctx.sandbox,
    ctx.config,
  );
  const graph = GraphSchema.parse(JSON.parse(readFileSync(result.graphFile.path, 'utf8')));
  return { result, graph };
}

/** `source>target` for every edge, sorted. */
export const edgeKeys = (g: Graph): string[] =>
  g.edges.map((e) => `${e.source}>${e.target}`).sort();

/** Edge keys with the `fn:` / `type:` prefix stripped: shorter expectations. */
export const short = (keys: string[]): string[] =>
  keys.map((k) => k.replaceAll('fn:', '').replaceAll('ctor:', '').replaceAll('type:', '')).sort();

export interface CallGround {
  files: Record<string, string>;
  /** Every edge `source>target` (prefix `fn:` omitted), resolved or not. */
  edges: string[];
  /** Subset of edges that must be flagged unresolved. */
  unresolved: string[];
  /** Edge `count` attrs that are more than 1. */
  counts?: Record<string, number>;
  /** Call sites that are counted but not drawn. */
  skipped: { builtin: number; nested: number; selfCtor: number };
  /** Total call sites. */
  total: number;
}

// ---- TypeScript: fields, inheritance, namespaces imports, new, recursion, computed calls ---------------
export const TS_CALLS: CallGround = {
  files: {
    'src/repo.ts': `export class Repo {
  save(x: number) { return this.log(x); }
  private log(x: number) { return x; }
}
export function helper() { return 1; }
`,
    'src/service.ts': `import { Repo, helper } from './repo';
import * as r from './repo';
import { dep } from 'lodash';
export interface Store { put(a: number): void }
export class Base { init() { return 0; } }
export class Service extends Base implements Store {
  constructor(private repo: Repo) { super(); }
  put(a: number) { this.repo.save(a); this.init(); helper(); r.helper(); dep(1); }
  run() { const x = new Repo(); x.save(1); mystery.go(); this['k'](); JSON.stringify({}); }
}
`,
    'src/main.ts': `import { Service } from './service';
import { Repo } from './repo';
export function main() { const s = new Service(new Repo()); s.put(1); s.run(); main2(); }
function main2() { main(); }
`,
  },
  edges: [
    'src/main.ts#main>src/main.ts#main2',
    'src/main.ts#main>src/repo.ts#Repo',
    'src/main.ts#main>src/service.ts#Service.constructor',
    'src/main.ts#main>src/service.ts#Service.put',
    'src/main.ts#main>src/service.ts#Service.run',
    'src/main.ts#main2>src/main.ts#main',
    'src/repo.ts#Repo.save>src/repo.ts#Repo.log',
    'src/service.ts#Service.constructor>src/service.ts#Base',
    'src/service.ts#Service.put>ext:lodash',
    'src/service.ts#Service.put>src/repo.ts#Repo.save',
    'src/service.ts#Service.put>src/repo.ts#helper',
    'src/service.ts#Service.put>src/service.ts#Base.init',
    'src/service.ts#Service.run>src/repo.ts#Repo',
    'src/service.ts#Service.run>src/repo.ts#Repo.save',
    'src/service.ts#Service.run>unresolved:computed-callee:',
    'src/service.ts#Service.run>unresolved:dynamic-receiver:go',
  ].sort(),
  unresolved: [
    'src/service.ts#Service.put>ext:lodash',
    'src/service.ts#Service.run>unresolved:computed-callee:',
    'src/service.ts#Service.run>unresolved:dynamic-receiver:go',
  ],
  counts: { 'src/service.ts#Service.put>src/repo.ts#helper': 2 },
  skipped: { builtin: 1, nested: 0, selfCtor: 0 },
  // main: new Service, new Repo, s.put, s.run, main2 (5); main2: main (1); save: log (1); Service ctor: super (1);
  // put: save, init, helper, r.helper, dep (5); run: new Repo, x.save, mystery.go, this['k'], JSON.stringify (5)
  total: 18,
};

// ---- Python: relative imports, inheritance through self, typed locals, builtins, stdlib ------------------
export const PY_CALLS: CallGround = {
  files: {
    'app/__init__.py': '',
    'app/models.py': `class Base:
    def hello(self):
        return 1

class User(Base):
    def __init__(self, name: str):
        self.name = name

    def greet(self):
        return self.hello()
`,
    'app/util.py': `from .models import User

def make() -> User:
    return User("x")

def helper():
    pass
`,
    'app/main.py': `import os
from .models import User
from .util import make, helper
from . import util

def main():
    u = make()
    u.greet()
    v: User = make()
    v.greet()
    helper()
    util.helper()
    os.getcwd()
    print(1)
`,
  },
  edges: [
    'app/main.py#main>app/models.py#User.greet',
    'app/main.py#main>app/util.py#helper',
    'app/main.py#main>app/util.py#make',
    'app/main.py#main>ext:os',
    'app/main.py#main>unresolved:dynamic-receiver:greet',
    'app/models.py#User.greet>app/models.py#Base.hello',
    'app/util.py#make>app/models.py#User.__init__',
  ].sort(),
  unresolved: ['app/main.py#main>ext:os', 'app/main.py#main>unresolved:dynamic-receiver:greet'],
  counts: { 'app/main.py#main>app/util.py#helper': 2, 'app/main.py#main>app/util.py#make': 2 },
  skipped: { builtin: 1, nested: 0, selfCtor: 0 },
  // main: make, u.greet, make, v.greet, helper, util.helper, os.getcwd, print (8); greet: hello (1); make: User (1)
  total: 10,
};

// ---- Java: fields, static imports, same package, constructors, builtins -----------------------------
export const JAVA_CALLS: CallGround = {
  files: {
    'j/p/Main.java': `package p;
import p.q.Util;
import static p.q.Util.sh;
public class Main {
  private final Util u;
  Main(Util u) { this.u = u; }
  void go() { u.help(); Util.sh(); sh(); helper(); String.valueOf(1); new Util().help(); }
  void helper() { }
}
`,
    'j/p/q/Util.java': `package p.q;
public class Util {
  public void help() { }
  public static void sh() { }
}
`,
  },
  edges: [
    'j/p/Main.java#Main.go>j/p/Main.java#Main.helper',
    'j/p/Main.java#Main.go>j/p/q/Util.java#Util',
    'j/p/Main.java#Main.go>j/p/q/Util.java#Util.help',
    'j/p/Main.java#Main.go>j/p/q/Util.java#Util.sh',
  ].sort(),
  unresolved: [],
  counts: {
    'j/p/Main.java#Main.go>j/p/q/Util.java#Util.help': 2,
    'j/p/Main.java#Main.go>j/p/q/Util.java#Util.sh': 2,
  },
  skipped: { builtin: 1, nested: 0, selfCtor: 0 },
  // go: u.help, Util.sh, sh, helper, String.valueOf, new Util, .help (7)
  total: 7,
};
