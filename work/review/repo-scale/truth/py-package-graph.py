"""Package-level import graph for a Python package using grimp (reference tool).
Usage: py -I py-package-graph.py <repo_src_root> <package> <out.json>
Depth-1 parts: top-level modules and sub-packages of <package>. Imports inside TYPE_CHECKING blocks are counted (grimp default)."""
import sys, json, itertools
root, pkg, out = sys.argv[1:4]
sys.path.insert(0, root)
import grimp
g = grimp.build_graph(pkg, include_external_packages=True)
mods = sorted(m for m in g.modules if m.startswith(pkg + '.') or m == pkg)
def part(m):
    ps = m.split('.')
    return ps[1] if len(ps) > 1 else '__root__'
parts = {}
for m in mods:
    parts.setdefault(part(m), []).append(m)
edges = {}; ext = {}
for m in mods:
    a = part(m)
    for imp in sorted(g.find_modules_directly_imported_by(m)):
        if imp.startswith(pkg + '.') or imp == pkg:
            b = part(imp)
            if a != b and b != '__root__':
                e = edges.setdefault(f'{a}->{b}', {'imports': 0, 'importer_modules': set()})
                e['imports'] += len(g.get_import_details(importer=m, imported=imp)) or 1
                e['importer_modules'].add(m)
        else:
            top = imp.split('.')[0]
            ext[top] = ext.get(top, 0) + 1
edges = {k: {'imports': v['imports'], 'importer_modules': len(v['importer_modules'])} for k, v in sorted(edges.items())}
adj = {}
for k in edges:
    a, b = k.split('->'); adj.setdefault(a, []).append(b)
# SCC (Tarjan)
names = sorted(parts); idx = [0]; st = []; on = set(); I = {}; L = {}; cyc = []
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
for v in names:
    if v not in I: f(v)
indeg = {}
for k in edges:
    b = k.split('->')[1]; indeg[b] = indeg.get(b, 0) + 1
res = {'package': pkg, 'parts': {p: {'modules': len(ms), 'module_names': ms} for p, ms in sorted(parts.items())},
       'edges': edges, 'cycles': sorted(cyc), 'distinct_importers': dict(sorted(indeg.items())),
       'external_imports_by_top_package': dict(sorted(ext.items()))}
json.dump(res, open(out, 'w'), indent=1)
print(json.dumps({'parts': {p: v['modules'] for p, v in res['parts'].items()}, 'cycles': res['cycles'], 'indeg': res['distinct_importers']}))
