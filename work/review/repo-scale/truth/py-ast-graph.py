"""Import graph at depth-1 parts for a Python package, from the stdlib ast (cross-check for grimp).
Each import is classed: runtime (module level), typecheck (inside `if TYPE_CHECKING`), lazy (inside a function/method).
Usage: py -I py-ast-graph.py <src_root> <package> <out.json>"""
import ast, sys, os, json
root, pkg, out = sys.argv[1:4]
base = os.path.join(root, pkg)
mods = {}
for d, ds, fs in os.walk(base):
    ds[:] = sorted(x for x in ds if not x.startswith('.') and x != '__pycache__')
    for f in sorted(fs):
        if f.endswith('.py'):
            rel = os.path.relpath(os.path.join(d, f), root)[:-3].split(os.sep)
            if rel[-1] == '__init__': rel = rel[:-1]
            mods['.'.join(rel)] = (os.path.join(d, f), f == '__init__.py')
def part(m):
    ps = m.split('.'); return ps[1] if len(ps) > 1 else '__init__'
def resolve(name):
    # longest existing internal module prefix
    ps = name.split('.')
    while ps:
        c = '.'.join(ps)
        if c in mods: return c
        ps.pop()
    return None
edges = {}
def add(a, b, cat, src):
    if a == b or b == '__init__': return
    e = edges.setdefault(f'{a}->{b}', {'runtime': 0, 'typecheck': 0, 'lazy': 0, 'importers': set()})
    e[cat] += 1; e['importers'].add(src)
for m, (path, isinit) in sorted(mods.items()):
    tree = ast.parse(open(path, encoding='utf8').read())
    def visit(node, cat):
        for ch in ast.iter_child_nodes(node):
            c = cat
            if isinstance(ch, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)): c = 'lazy'
            if isinstance(ch, ast.If):
                t = ch.test
                if (isinstance(t, ast.Name) and t.id == 'TYPE_CHECKING') or (isinstance(t, ast.Attribute) and t.attr == 'TYPE_CHECKING'):
                    for s in ch.body: visit_stmt(s, 'typecheck' if cat == 'runtime' else cat)
                    for s in ch.orelse: visit_stmt(s, cat)
                    continue
            visit_stmt(ch, c)
    def visit_stmt(s, cat):
        if isinstance(s, ast.Import):
            for n in s.names:
                t = resolve(n.name)
                if t and t.split('.')[0] == pkg: add(part(m), part(t), cat, m)
        elif isinstance(s, ast.ImportFrom):
            if s.level:
                pk = m.split('.') if isinit else m.split('.')[:-1]
                pk = pk[:len(pk) - (s.level - 1)]
                basemod = '.'.join(pk + ([s.module] if s.module else []))
            else:
                basemod = s.module or ''
            if basemod.split('.')[0] != pkg: return
            for n in s.names:
                t = resolve(basemod + '.' + n.name) if basemod + '.' + n.name in mods else resolve(basemod)
                if t: add(part(m), part(t), cat, m)
        else:
            visit(s, cat)
    visit(tree, 'runtime')
def scc(adj, names):
    idx = [0]; st = []; on = set(); I = {}; L = {}; cyc = []
    def f(v):
        I[v] = L[v] = idx[0]; idx[0] += 1; st.append(v); on.add(v)
        for w in adj.get(v, []):
            if w not in I: f(w); L[v] = min(L[v], L[w])
            elif w in on: L[v] = min(L[v], I[w])
        if L[v] == I[v]:
            c = []
            while True:
                w = st.pop(); on.discard(w); c.append(w)
                if w == v: break
            if len(c) > 1: cyc.append(sorted(c))
    for v in sorted(names):
        if v not in I: f(v)
    return sorted(cyc)
names = sorted({part(m) for m in mods} - {'__init__'})
def adj_for(cats):
    a = {}
    for k, v in edges.items():
        if any(v[c] for c in cats):
            x, y = k.split('->'); a.setdefault(x, []).append(y)
    return a
def indeg(cats):
    d = {}
    for k, v in edges.items():
        if any(v[c] for c in cats): d[k.split('->')[1]] = d.get(k.split('->')[1], 0) + 1
    return dict(sorted(d.items()))
res = {'package': pkg, 'parts': {p: sorted(m for m in mods if part(m) == p) for p in names},
       'edges': {k: {c: v[c] for c in ('runtime', 'typecheck', 'lazy')} | {'importer_modules': len(v['importers'])} for k, v in sorted(edges.items())},
       'cycles_runtime_only': scc(adj_for(['runtime']), names),
       'cycles_runtime_plus_lazy': scc(adj_for(['runtime', 'lazy']), names),
       'cycles_all': scc(adj_for(['runtime', 'lazy', 'typecheck']), names),
       'distinct_importers_runtime': indeg(['runtime']), 'distinct_importers_all': indeg(['runtime', 'lazy', 'typecheck'])}
json.dump(res, open(out, 'w'), indent=1)
print(json.dumps({k: res[k] for k in ('cycles_runtime_only', 'cycles_runtime_plus_lazy', 'cycles_all', 'distinct_importers_runtime')}))
