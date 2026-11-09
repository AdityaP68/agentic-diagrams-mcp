"""Module-level import cycles (grimp, includes TYPE_CHECKING and lazy imports) and shortest cycles of the package-level graph.
Usage: py -I py-module-cycles.py <src_root> <package>"""
import sys, grimp
root, pkg = sys.argv[1:3]; sys.path.insert(0, root)
g = grimp.build_graph(pkg)
mods = sorted(g.modules)
adj = {m: sorted(g.find_modules_directly_imported_by(m) & set(mods)) for m in mods}
idx=[0]; st=[]; on=set(); I={}; L={}; out=[]
sys.setrecursionlimit(10000)
def f(v):
    I[v]=L[v]=idx[0]; idx[0]+=1; st.append(v); on.add(v)
    for w in adj[v]:
        if w not in I: f(w); L[v]=min(L[v],L[w])
        elif w in on: L[v]=min(L[v],I[w])
    if L[v]==I[v]:
        c=[]
        while True:
            w=st.pop(); on.discard(w); c.append(w)
            if w==v: break
        if len(c)>1: out.append(sorted(c))
for v in mods:
    if v not in I: f(v)
for c in out: print(len(c), c)
# mutual pairs
pairs=[(a,b) for a in mods for b in adj[a] if a<b and a in adj[b]]
print('mutual module pairs:', pairs)
