import re,json,glob,sys,collections
def pyrev(path,strip):
    t=open(path).read()
    nodes=set(re.findall(r'^"([^"]+)" \[color',t,re.M))
    E=collections.defaultdict(set)
    for m in re.finditer(r'^"([^"]+)" -> "([^"]+)" \[(.*?)\];',t,re.M):
        a,b,at=m.groups()
        k='extends' if 'arrowhead="empty"' in at else 'assoc'
        lab=re.search(r'label="([^"]*)"',at)
        E[k].add((a,b,lab.group(1) if lab else ''))
    return nodes,E
def ours(pat,pkgprefix=''):
    d=json.load(open(glob.glob(pat)[0]))
    def q(i):
        if i.startswith('type:'):
            f,n=i[5:].split('#',1)
            m=f[:-3].replace('/','.')
            if m.endswith('.__init__'):m=m[:-9]
            return (pkgprefix+m+'.'+n)
        return i
    nodes={q(n['id']) for n in d['nodes'] if n['id'].startswith('type:')}
    E=collections.defaultdict(set)
    for e in d['edges']:
        if e['source'].startswith('type:'):
            E[e['kind']].add((q(e['source']),q(e['target']),e['attrs'].get('via',''),bool(e.get('unresolved'))))
    return nodes,E,d
def j(a,b):return dict(both=len(a&b),ours=len(a-b),ref=len(b-a),jac=round(len(a&b)/max(1,len(a|b)),3))
if __name__=='__main__':
    n=sys.argv[1]
    if n=='flask':
        rn,rE=pyrev('pyrev/classes_flask.dot','')
        on,oE,d=ours('out/typ-flask-src-types-*.json','')
    else:
        rn,rE=pyrev('pyrev/classes_dj.dot','')
        on,oE,d=ours('out/typ-django-types-*.json','')
    print(n,'nodes',j(on,rn))
    ox={(a,b) for a,b,v,u in oE['extends'] if not u};rx={(a,b) for a,b,l in rE['extends']}
    # restrict to internal targets for fairness
    print('extends (resolved internal ours)',j(ox,rx))
    oa={(a,b) for a,b,v,u in oE['association']};ra={(b,a) for a,b,l in rE['assoc']}
    print('assoc',j(oa,ra))
    json.dump({'nodes_ours_only':sorted(on-rn),'nodes_ref_only':sorted(rn-on),'ext_ours_only':sorted(ox-rx),'ext_ref_only':sorted(rx-ox),'assoc_ours_only':sorted(oa-ra),'assoc_ref_only':sorted(ra-oa)},open(f'types_{n}_diff.json','w'),indent=0)
