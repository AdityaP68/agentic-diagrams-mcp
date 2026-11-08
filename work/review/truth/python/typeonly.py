import ast,json,glob,os,sys
root=os.path.expanduser('~/trial-repos/flask/src')
tc=set()
for f in glob.glob(root+'/flask/**/*.py',recursive=True):
    rel=os.path.relpath(f,root);tree=ast.parse(open(f).read())
    for n in ast.walk(tree):
        if isinstance(n,ast.If) and 'TYPE_CHECKING' in ast.unparse(n.test):
            for m in ast.walk(n):
                if isinstance(m,(ast.Import,ast.ImportFrom)):tc.add((rel,m.lineno))
d=json.load(open(glob.glob('out/imp-flask-src-imports-*.json')[0]))
o={(e['source'],e['attrs']['line']) for e in d['edges'] if e['attrs'].get('typeOnly')}
allo={(e['source'],e['attrs']['line']) for e in d['edges']}
print('ast tc import stmts',len(tc),'ours typeOnly (src,line)',len(o),'both',len(tc&o),'ours-only',sorted(o-tc)[:5],'ast-only (not typeOnly in ours)',sorted(tc-o)[:12], 'ast-only absent entirely',len([x for x in tc-o if x not in allo]))
import grimp
sys.path.insert(0,os.path.abspath('scratch'))
g=grimp.build_graph('flask')
exp=set();anyexp=set()
for m in g.modules:
    for t in g.find_modules_directly_imported_by(m):
        if not t.startswith('flask'):continue
        f=m.replace('.','/');
        src='flask/'+('/'.join(m.split('.')[1:]) or '__init__')
        cand=[src+'.py',src+'/__init__.py']
        ls=[x['line_number'] for x in g.get_import_details(importer=m,imported=t)]
        for c in cand:
            if os.path.exists(root+'/'+c):
                allt=all((c,l) in tc for l in ls)
                if allt:exp.add((c,t))
oe={}
for e in d['edges']:
    if e['target'].endswith('.py'):
        t=e['target'][:-3].replace('/','.').removesuffix('.__init__')
        if e['attrs'].get('typeOnly'):oe[(e['source'],t)]=1
print('edge-level expected typeOnly',len(exp),'ours',len(oe),'both',len(set(exp)&set(oe)),'ours-only',sorted(set(oe)-set(exp))[:5],'exp-only',sorted(set(exp)-set(oe))[:5])
