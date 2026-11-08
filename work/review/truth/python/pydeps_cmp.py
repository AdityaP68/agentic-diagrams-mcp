import json,glob,collections
def pyd(files,pkgs):
    E=set()
    for f in files:
        d=json.load(open(f))
        for m,v in d.items():
            for t in v.get('imports',[]):
                E.add((m,t))
    return E
def inpk(m,pk):return any(m==p or m.startswith(p+'.') for p in pk)
def go(name,files,pk):
    P=pyd(files,pk)
    P={(s,t) for s,t in P if inpk(s,pk) and inpk(t,pk)}
    G=json.load(open(f'imports_{name}_internal.json'))
    ours={tuple(x) for x in G['both']+G['ours_only'] if not x[1].startswith('UNRES')}
    gr={tuple(x) for x in G['both']+G['ref_only']}
    # restrict ours to modules known to pydeps (nodes)
    mods={m for e in P for m in e}
    ours_r={e for e in ours if e[0] in mods and e[1] in mods}
    out=dict(pydeps=len(P),ours=len(ours_r),both=len(P&ours_r),ours_only=len(ours_r-P),pyd_only=len(P-ours_r),jac=round(len(P&ours_r)/len(P|ours_r),3),
             pyd_vs_grimp=dict(both=len(P&gr),pyd_only=len(P-gr),grimp_only=len(gr-P)))
    print(name,out)
    json.dump({'ours_only':sorted(map(list,ours_r-P)),'pyd_only':sorted(map(list,P-ours_r)),'pyd_not_grimp':sorted(map(list,P-gr)),'grimp_not_pyd':sorted(map(list,gr-P))},open(f'pydeps_{name}_diff.json','w'))
go('flask_src',['pydeps_flask.json'],['flask'])
go('fastapi_root',['pydeps_fastapi.json'],['fastapi'])
pk=['accounts','aggregator','blog','checklists','contact','dashboard','djangoproject','docs','foundation','fundraising','legacy','members','releases','svntogit','tracdb','_sphinx_13448_workaround']
go('django',glob.glob('pydeps_dj_*.json'),pk)
