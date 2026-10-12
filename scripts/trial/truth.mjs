// Ground truth for the trial tasks, computed from the pinned repositories by code that shares nothing with
// diagram-mcp (plain regular expressions, Python's ast, the yaml parser, git itself). Every function returns the
// set of answer items for one task; the tasks file says which function and which arguments a task uses.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, posix, relative, sep } from 'node:path';

const require = createRequire(import.meta.url);
const yaml = require('yaml');

const rel = (root, p) => relative(root, p).split(sep).join('/');
const lines = (s) => s.split('\n');

/** All regular files below dir (skipping vendored and build directories), as paths relative to root. */
export function walk(root, dir = root, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (
      [
        'node_modules',
        '.git',
        'dist',
        'build',
        'diagram-out',
        'trial-output',
        '__pycache__',
      ].includes(e.name)
    )
      continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(root, p, out);
    else if (e.isFile()) out.push(rel(root, p));
  }
  return out.sort();
}

// ---- JavaScript and TypeScript import graph --------------------------------------------------------------------

const IMPORT_RE =
  /(?:import|export)\s+(?:[^'"`;]*?\s+from\s+)?['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)|import\(\s*['"]([^'"]+)['"]\s*\)/g;

function resolveJs(files, from, spec) {
  if (!spec.startsWith('.')) return undefined;
  const base = posix.normalize(posix.join(posix.dirname(from), spec));
  const cands = [
    base,
    `${base}.js`,
    `${base}.ts`,
    `${base}/index.js`,
    `${base}/index.ts`,
    base.replace(/\.js$/, '.ts'),
  ];
  return cands.find((c) => files.has(c));
}

/** Map file -> Set of files it imports (relative specifiers only), for files under `dir` with an extension in `exts`. */
export function jsGraph(repo, dir, exts = ['.js', '.ts', '.mjs']) {
  const all = walk(repo).filter((f) => f.startsWith(`${dir}/`) && exts.some((x) => f.endsWith(x)));
  const set = new Set(all);
  const g = new Map(all.map((f) => [f, new Set()]));
  for (const f of all) {
    const text = readFileSync(join(repo, f), 'utf8');
    for (const m of text.matchAll(IMPORT_RE)) {
      const to = resolveJs(set, f, m[1] ?? m[2] ?? m[3]);
      if (to && to !== f) g.get(f).add(to);
    }
  }
  return g;
}

const reverse = (g) => {
  const r = new Map([...g.keys()].map((k) => [k, new Set()]));
  for (const [a, tos] of g) for (const b of tos) r.get(b).add(a);
  return r;
};
const closure = (g, start) => {
  const seen = new Set();
  const stack = [start];
  while (stack.length)
    for (const n of g.get(stack.pop()) ?? []) {
      if (seen.has(n)) continue;
      seen.add(n);
      stack.push(n);
    }
  seen.delete(start);
  return seen;
};

function sccs(g) {
  let idx = 0;
  const index = new Map();
  const low = new Map();
  const on = new Set();
  const stack = [];
  const out = [];
  const visit = (v) => {
    index.set(v, idx);
    low.set(v, idx++);
    stack.push(v);
    on.add(v);
    for (const w of g.get(v) ?? []) {
      if (!index.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (on.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
    }
    if (low.get(v) === index.get(v)) {
      const comp = [];
      let w;
      do {
        w = stack.pop();
        on.delete(w);
        comp.push(w);
      } while (w !== v);
      if (comp.length > 1) out.push(comp.sort());
    }
  };
  for (const v of g.keys()) if (!index.has(v)) visit(v);
  return out;
}

// ---- Python (ast) ---------------------------------------------------------------------------------------------

const PY = `
import ast, json, os, sys
root, pkg = sys.argv[1], sys.argv[2]
base = os.path.join(root, pkg)
mods = {}
for d, _, fs in os.walk(base):
    for f in fs:
        if f.endswith('.py'):
            p = os.path.join(d, f)
            rel = os.path.relpath(p, root)[:-3].replace(os.sep, '.')
            if rel.endswith('.__init__'): rel = rel[:-9]
            mods[rel] = p
out = {'imports': {}, 'classes': {}, 'edges': []}
def resolve(cur, node):
    res = []
    parts = cur.split('.')
    is_pkg = mods.get(cur, '').endswith('__init__.py')
    if isinstance(node, ast.ImportFrom):
        if node.level:
            up = parts if is_pkg else parts[:-1]
            up = up[:len(up) - (node.level - 1)] if node.level > 1 else up
            basepkg = '.'.join(up)
        else:
            basepkg = ''
        target = '.'.join(x for x in [basepkg, node.module or ''] if x) if node.level else (node.module or '')
        if target in mods: res.append(target)
        for a in node.names:
            sub = target + '.' + a.name if target else a.name
            if sub in mods: res.append(sub)
    else:
        for a in node.names:
            if a.name in mods: res.append(a.name)
    return res
alias = {}
for m, p in mods.items():
    tree = ast.parse(open(p, encoding='utf8').read())
    deps = set()
    amap = {}
    for node in ast.walk(tree):
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            for t in resolve(m, node):
                if t != m: deps.add(t)
            if isinstance(node, ast.ImportFrom):
                for a in node.names:
                    amap[a.asname or a.name] = (node, a.name)
    out['imports'][m] = sorted(deps)
    cl = [n for n in tree.body if isinstance(n, ast.ClassDef)]
    out['classes'][m] = [c.name for c in cl]
    alias[m] = (cl, amap)
defined = {}
for m, (cl, _) in alias.items():
    for c in cl: defined.setdefault(c.name, []).append(m)
for m, (cl, amap) in alias.items():
    for c in cl:
        for b in c.bases:
            name = b.id if isinstance(b, ast.Name) else (b.attr if isinstance(b, ast.Attribute) else None)
            if not name: continue
            src = None
            if name in amap:
                node, orig = amap[name]
                tg = resolve(m, node)
                for t in tg:
                    if orig in out['classes'].get(t, []): src = (t, orig)
                if not src:
                    base = '.'.join(x for x in [('.'.join((m.split('.') if mods[m].endswith('__init__.py') else m.split('.')[:-1])[:max(0, len((m.split('.') if mods[m].endswith('__init__.py') else m.split('.')[:-1])) - (node.level - 1))])) if node.level else '', node.module or ''] if x)
                    if orig in out['classes'].get(base, []): src = (base, orig)
            elif name in out['classes'].get(m, []):
                src = (m, name)
            if src: out['edges'].append([m + ':' + c.name, src[0] + ':' + src[1]])
print(json.dumps(out))
`;

export function pyInfo(repo, pkgDir) {
  const out = execFileSync(
    'python3',
    ['-c', PY, join(repo, dirname(pkgDir)), posix.basename(pkgDir)],
    { encoding: 'utf8' },
  );
  return JSON.parse(out);
}

// ---- Java -----------------------------------------------------------------------------------------------------

function javaFiles(repo, dir) {
  return walk(repo).filter(
    (f) => f.startsWith(`${dir}/`) && f.endsWith('.java') && !f.endsWith('package-info.java'),
  );
}

// ---- the truths ----------------------------------------------------------------------------------------------

export const TRUTH = {
  /** Known by construction: the content of a fixture file is part of the task. */
  literal({ items }) {
    return [...items].sort();
  },
  /** Files in `dir` that directly import `file`. */
  dependents({ repo, dir, file }) {
    return [...reverse(jsGraph(repo, dir)).get(file)].sort();
  },
  /** Files in `dir` that import `file` directly or through other files. */
  transitiveDependents({ repo, dir, file }) {
    return [...closure(reverse(jsGraph(repo, dir)), file)].sort();
  },
  /** Every import edge between files of `dir` (relative specifiers only), as "importer->imported" with repository-relative paths. */
  importEdges({ repo, dir, exts }) {
    const g = jsGraph(repo, dir, exts);
    return [...g.entries()].flatMap(([from, tos]) => [...tos].map((to) => `${from}->${to}`)).sort();
  },
  /** Every folder under `dir` joined to its subfolders, as "parent->child" with repository-relative paths. */
  folderEdges({ repo, dir }) {
    const dirs = new Set([dir]);
    for (const f of walk(repo))
      if (f.startsWith(`${dir}/`)) {
        const parts = f.split('/').slice(0, -1);
        for (let i = dir.split('/').length; i <= parts.length; i++)
          dirs.add(parts.slice(0, i).join('/'));
      }
    return [...dirs]
      .filter((d) => d !== dir)
      .map((d) => `${d.slice(0, d.lastIndexOf('/'))}->${d}`)
      .sort();
  },
  /** The parent to child edges of the binary search tree built by inserting `keys` in order. */
  bstEdges({ keys }) {
    const node = (k) => ({ k, l: undefined, r: undefined });
    const edges = [];
    let root;
    for (const k of keys) {
      if (!root) {
        root = node(k);
        continue;
      }
      let cur = root;
      for (;;) {
        const side = k < cur.k ? 'l' : 'r';
        if (!cur[side]) {
          cur[side] = node(k);
          edges.push(`${cur.k}->${k}`);
          break;
        }
        cur = cur[side];
      }
    }
    return edges.sort();
  },
  /** Import cycles (strongly connected components of two or more files), each as "a|b|c". */
  cycles({ repo, dir }) {
    return sccs(jsGraph(repo, dir))
      .map((c) => c.join('|'))
      .sort();
  },
  /** Modules of a Python package that import module `mod` (dotted, e.g. flask.globals), as dotted module names. */
  pyDependents({ repo, pkgDir, mod }) {
    const info = pyInfo(repo, pkgDir);
    return Object.entries(info.imports)
      .filter(([, d]) => d.includes(mod))
      .map(([m]) => m)
      .sort();
  },
  /** Inheritance edges between classes defined in a Python package: "module:Child->module:Base". */
  pyInheritance({ repo, pkgDir }) {
    // a class that extends a base of the same name from another package (flask.testing.EnvironBuilder extends
    // werkzeug's EnvironBuilder) is not an edge inside this package: it would read as a class extending itself
    return pyInfo(repo, pkgDir)
      .edges.filter(([a, b]) => a !== b)
      .map(([a, b]) => `${a}->${b}`)
      .sort();
  },
  /** extends edges between classes of a Java source directory: "Child->Parent" (simple names, parent defined in dir). */
  javaExtends({ repo, dir }) {
    const files = javaFiles(repo, dir);
    const defined = new Set(files.map((f) => posix.basename(f, '.java')));
    const out = [];
    for (const f of files) {
      const t = readFileSync(join(repo, f), 'utf8');
      const m = /\bclass\s+(\w+)(?:<[^>{]*>)?\s+extends\s+(\w+)/.exec(t);
      if (m && defined.has(m[2])) out.push(`${m[1]}->${m[2]}`);
    }
    return out.sort();
  },
  /** JPA relationships between entities: "Owner-OneToMany->Pet". */
  jpaRelations({ repo, dir }) {
    const out = [];
    for (const f of javaFiles(repo, dir)) {
      const t = readFileSync(join(repo, f), 'utf8');
      const cls = /\bclass\s+(\w+)/.exec(t)?.[1];
      if (!cls) continue;
      const re =
        /@(OneToMany|ManyToOne|ManyToMany|OneToOne)\b[^;]*?private\s+(?:final\s+)?(?:(?:List|Set|Collection)<(\w+)>|(\w+))\s+\w+/gs;
      for (const m of t.matchAll(re)) out.push(`${cls}-${m[1]}->${m[2] ?? m[3]}`);
    }
    return out.sort();
  },
  /** Tables and foreign keys of an SQL schema file: "table:owners", "fk:pets.owner_id->owners". */
  sqlSchema({ repo, file }) {
    const sql = readFileSync(join(repo, file), 'utf8')
      .replace(/--[^\n]*/g, '')
      .toLowerCase();
    const out = [];
    for (const m of sql.matchAll(
      /create\s+table\s+(?:if\s+not\s+exists\s+)?([a-z_]+)\s*\(([\s\S]*?)\)\s*(?:engine[^;]*)?;/g,
    )) {
      out.push(`table:${m[1]}`);
      for (const fk of m[2].matchAll(
        /foreign\s+key\s*\(\s*([a-z_]+)\s*\)\s*references\s+([a-z_]+)/g,
      ))
        out.push(`fk:${m[1]}.${fk[1]}->${fk[2]}`);
    }
    for (const m of sql.matchAll(
      /alter\s+table\s+([a-z_]+)\s+add\s+(?:constraint\s+\w+\s+)?foreign\s+key\s*\(\s*([a-z_]+)\s*\)\s*references\s+([a-z_]+)/g,
    ))
      out.push(`fk:${m[1]}.${m[2]}->${m[3]}`);
    return [...new Set(out)].sort();
  },
  /** Jobs of GitHub Actions workflows: "maven-build.yml:build". */
  workflowJobs({ repo, dir }) {
    const out = [];
    for (const f of readdirSync(join(repo, dir)).filter((x) => /\.ya?ml$/.test(x)))
      for (const j of Object.keys(yaml.parse(readFileSync(join(repo, dir, f), 'utf8')).jobs ?? {}))
        out.push(`${f}:${j}`);
    return out.sort();
  },
  /** Deployments in a directory of Kubernetes manifests, by name. */
  deployments({ repo, dir }) {
    return [...k8sCalls(repo, dir).deployments].sort();
  },
  /** Services a deployment calls directly, from `host:port` values of its container environment variables. */
  directCalls({ repo, dir, service }) {
    return [...(k8sCalls(repo, dir).calls.get(service) ?? [])].sort();
  },
  /** Services reachable from `service` through those calls. */
  reachable({ repo, dir, service }) {
    return [...closure(k8sCalls(repo, dir).calls, service)].sort();
  },
  /** The `n` largest files (by lines) below `dir`, ties would make the answer ambiguous and are rejected. */
  largestFiles({ repo, dir, n, exts }) {
    const sized = walk(repo)
      .filter((f) => f.startsWith(`${dir}/`) && exts.some((x) => f.endsWith(x)))
      .map((f) => [f, lines(readFileSync(join(repo, f), 'utf8')).length])
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    if (sized[n - 1][1] === sized[n][1]) throw new Error(`tie at rank ${n}: choose another n`);
    return sized
      .slice(0, n)
      .map(([f]) => f)
      .sort();
  },
  /** The `n` files below `dir` that appear in most commits. */
  mostChanged({ repo, dir, n }) {
    const log = execFileSync(
      'git',
      ['-C', repo, 'log', '--name-only', '--pretty=format:', '--', dir],
      {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      },
    );
    const count = new Map();
    for (const l of lines(log))
      if (l && existsSync(join(repo, l))) count.set(l, (count.get(l) ?? 0) + 1);
    const ranked = [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    if (ranked[n - 1][1] === ranked[n][1]) throw new Error(`tie at rank ${n}: choose another n`);
    return ranked
      .slice(0, n)
      .map(([f]) => f)
      .sort();
  },
};

function k8sCalls(repo, dir) {
  const deployments = new Set();
  const envs = new Map();
  for (const f of readdirSync(join(repo, dir)).filter((x) => /\.ya?ml$/.test(x))) {
    for (const doc of yaml.parseAllDocuments(readFileSync(join(repo, dir, f), 'utf8'))) {
      const o = doc.toJS();
      if (o?.kind !== 'Deployment') continue;
      const name = o.metadata.name;
      deployments.add(name);
      const hosts = new Set();
      for (const c of o.spec?.template?.spec?.containers ?? [])
        for (const e of c.env ?? []) {
          const m = /^([a-z][a-z0-9-]*):\d+$/.exec(String(e.value ?? ''));
          if (m) hosts.add(m[1]);
        }
      envs.set(name, hosts);
    }
  }
  // only hosts that are deployments of the same manifests count as services
  const calls = new Map();
  for (const [n, hs] of envs)
    calls.set(n, new Set([...hs].filter((h) => deployments.has(h) || h === 'redis-cart')));
  return { deployments, calls };
}

/** Truth for one task: items plus the entity names a diagram of it must show (for artifact coverage). */
export function computeTruth(task, reposDir) {
  const repo = join(reposDir, task.repo);
  if (!statSync(repo).isDirectory()) throw new Error(`missing repository ${repo}`);
  const items = TRUTH[task.truth.fn]({ repo, ...task.truth.args });
  return items;
}
