import json,sys,glob,re
def load(irp):
    g=json.load(open(glob.glob(irp)[0]))
    T={};pk={}
    for n in g['nodes']:
        nm=n['id'][6:].lower()
        if nm.startswith('public.'):nm=nm[7:]
        cols=[k[4:] for k in n['attrs'] if k.startswith('col.')]
        T[nm]=dict(cols=cols,file=n['attrs'].get('file'),pk=[c for c in cols if 'PK' in str(n['attrs'].get('flags.'+c,'')).split(',')],pkattr=n['attrs'].get('primaryKey'))
    F=set()
    for e in g['edges']:
        s=e['source'][6:].lower().replace('public.','');t=e['target'][6:].lower().replace('public.','')
        F.add((s,tuple(e['attrs']['columns'].split(',')) if isinstance(e['attrs']['columns'],str) else tuple(e['attrs']['columns']),t))
    return T,F,g
def ref(paths):
    T={};F=set()
    for p in paths:
        r=json.load(open(p))
        for k,v in r['tables'].items():
            k=k.replace('public.','')
            T.setdefault(k,v)
        for f in r['fks']:F.add((f[0].replace('public.',''),tuple(f[1]),f[2].replace('public.','')))
    return T,F
irp,refs,tag=sys.argv[1],sys.argv[2].split(','),sys.argv[3]
T,F,g=load(irp);RT,RF=ref(refs)
print(tag,'tables ours',len(T),'ref',len(RT),'both',len(set(T)&set(RT)))
print(' ours-only',sorted(set(T)-set(RT))[:25]);print(' ref-only',sorted(set(RT)-set(T)))
bc=[(k,sorted(set(T[k]['cols'])^set(RT[k]['cols']))) for k in set(T)&set(RT) if set(T[k]['cols'])!=set(RT[k]['cols'])]
print(' column-set mismatches',len(bc),bc[:6])
tc=sum(len(RT[k]['cols']) for k in set(T)&set(RT));print(' ref cols in shared tables',tc,'ours',sum(len(T[k]['cols']) for k in set(T)&set(RT)))
bp=[(k,T[k]['pk'],RT[k]['pk']) for k in set(T)&set(RT) if sorted(T[k]['pk'])!=sorted(set(RT[k]['pk']))]
print(' pk mismatches',len(bp),bp[:8])
print(' fk ours',len(F),'ref',len(RF),'both',len(F&RF));print(' ours-only',sorted(F-RF)[:10]);print(' ref-only',sorted(RF-F)[:10])
