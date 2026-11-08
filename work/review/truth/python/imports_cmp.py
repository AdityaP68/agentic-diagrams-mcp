import json,sys,glob,os,grimp,collections
OUT='out/'
def load(prefix):
    return json.load(open(glob.glob(OUT+prefix+'-imports-*.json')[0]))
def mod(path,pkg):
    p=path[:-3] if path.endswith('.py') else path
    if p.endswith('/__init__'):p=p[:-9]
    return '.'.join(([pkg] if pkg else [])+[x for x in p.split('/') if x]) if p!='__init__' else pkg
def ours(d,pkg):
    nodes={n['id']:n for n in d['nodes']}
    E=collections.defaultdict(list)
    for e in d['edges']:
        s=e['source'];t=e['target']
        if not s.endswith('.py'):continue
        sm=mod(s,pkg)
        if t.startswith('ext:'):tm='ext:'+t[4:].split('.')[0]
        elif t in nodes and nodes[t]['kind']=='file' and t.endswith('.py'):tm=mod(t,pkg)
        else:tm='UNRES:'+t
        E[(sm,tm)].append(e['attrs'].get('line'))
    return E
def gr(pkgs,root):
    sys.path.insert(0,root)
    g=grimp.build_graph(*pkgs,include_external_packages=True)
    E={}
    for m in g.modules:
        for t in g.find_modules_directly_imported_by(m):
            det=g.get_import_details(importer=m,imported=t)
            E[(m,t)]=[x['line_number'] for x in det]
    return g,E
def cmp(name,O,G,internal_pkgs):
    inpkg=lambda m:any(m==p or m.startswith(p+'.') for p in internal_pkgs)
    # normalize grimp externals to top-level
    G2=collections.defaultdict(list)
    for (s,t),l in G.items():
        if not inpkg(t):t='ext:'+t.split('.')[0]
        G2[(s,t)]+=l
    # restrict ours to sources in universe
    O2={k:v for k,v in O.items() if inpkg(k[0])}
    # internal edges and external separately
    res={}
    for label,f in (('internal',lambda k:not k[1].startswith('ext:')),('external',lambda k:k[1].startswith('ext:'))):
        a={k for k in O2 if f(k)};b={k for k in G2 if f(k)}
        res[label]=(len(a&b),len(a-b),len(b-a),len(a&b)/max(1,len(a|b)))
        json.dump({'both':sorted(map(list,a&b)),'ours_only':sorted(map(list,a-b)),'ref_only':sorted(map(list,b-a))},open(f'imports_{name}_{label}.json','w'),indent=0)
    print(name,{k:dict(zip(('both','ours','ref','jac'),v)) for k,v in res.items()})
    return O2,G2
if __name__=='__main__':
    which=sys.argv[1]
    if which=='flask':
        d=load('imp-flask');O=ours(d,'flask')
        g,G=gr(['flask'],os.path.expanduser('~/trial-repos/flask/src'))
        cmp('flask',O,G,['flask'])
    if which=='fastapi':
        d=load('imp-fastapi');O=ours(d,'fastapi')
        g,G=gr(['fastapi'],os.path.expanduser('~/trial-repos/review/fastapi'))
        cmp('fastapi',O,G,['fastapi'])
    if which=='django':
        r=os.path.expanduser('~/trial-repos/review/djangoproject.com')
        pk=[x for x in sorted(os.listdir(r)) if os.path.isfile(f'{r}/{x}/__init__.py')]
        d=load('imp-django');O=ours(d,'')
        g,G=gr(pk,r)
        cmp('django',O,G,pk)

def run2(name,ourprefix,pkgs,root,onlypkg=None):
    d=load(ourprefix);O=ours(d,'')
    g,G=gr(pkgs,root)
    cmp(name,O,G,pkgs)
