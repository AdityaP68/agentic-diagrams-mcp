import json,glob,ast,os,sys
def run(pat,base,tag,n=50):
    d=json.load(open(glob.glob(pat)[0]))
    es=sorted(d['edges'],key=lambda e:(e['source'],e['target'],e['kind']))
    k=max(1,len(es)//n);s=es[k//2::k][:n]
    ok=0;bad=[]
    for e in s:
        f,c=e['source'][5:].split('#',1)
        tree=ast.parse(open(os.path.join(base,f)).read())
        cls=[x for x in ast.walk(tree) if isinstance(x,ast.ClassDef) and x.name==c.split('.')[-1]]
        tn=e['target'].split('#')[-1].split('.')[-1]
        hit=False
        for cl in cls:
            if e['kind']=='extends':
                hit|=any(tn in ast.unparse(b) for b in cl.bases)
            else:
                hit|=tn in ast.unparse(cl) # weak: class body mentions target
        ok+=hit
        if not hit:bad.append((e['source'],e['target'],e['kind']))
    print(tag,'sampled',len(s),'verified',ok,'unverified',bad)
    json.dump(s,open(f'sample_{tag}.json','w'))
run('out/typ-flask-src-types-*.json',os.path.expanduser('~/trial-repos/flask/src'),'typ-flask')
run('out/typ-django-types-*.json',os.path.expanduser('~/trial-repos/review/djangoproject.com'),'typ-django')
