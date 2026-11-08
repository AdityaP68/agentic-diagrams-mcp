import json,glob,re,os,collections
ROOT=os.path.expanduser('~/trial-repos/flask/src/')
def ours(pat):
    d=json.load(open(glob.glob(pat)[0]))
    nm={}
    for n in d['nodes']:
        i=n['id']
        if i.startswith('fn:') or i.startswith('ctor:'):
            f,q=i.split(':',1)[1].split('#',1)
            nm[i]=(f,'' if q=='(module)' else q)
    E=set();cnt=0
    for e in d['edges']:
        if e['source'] in nm and e['target'] in nm:E.add((nm[e['source']],nm[e['target']]))
    return E,set(nm.values())
def pyan():
    t=open('pyan_flask.dot').read()
    nodes={}
    for m in re.finditer(r'^\s+"(\w+)" \[label="[^"]*".*?tooltip="([^"]*)"',t,re.M):
        nid,tip=m.groups();l=tip.split('\\n')
        full=l[0];path=l[1].split(':')[0] if len(l)>1 else ''
        kind=(l[2] if len(l)>2 else 'module').split(' in ')[0]
        f=os.path.relpath(path,ROOT+'flask')
        modname=full
        if kind=='module':q=''
        else:
            # qualified within file: strip module prefix
            mod=l[2].split(' in ')[1] if len(l)>2 else ''
            if kind=='method':mod=mod.rsplit('.',1)[0]  # method in flask.app.Flask -> module
            q=full[len(mod)+1:]
        nodes[nid]=((f,q),kind)
    E=set()
    for m in re.finditer(r'"(\w+)" -> "(\w+)"',t):
        a,b=m.groups()
        if a in nodes and b in nodes:E.add((a,b))
    return nodes,E
def norm_pyan():
    nodes,E=pyan()
    keys={v[0] for v in nodes.values()}
    out=set()
    for a,b in E:
        (fa,qa),ka=nodes[a];(fb,qb),kb=nodes[b]
        if kb=='class' and (fb,qb+'.__init__') in keys:qb=qb+'.__init__'
        out.add(((fa,qa),(fb,qb)))
    return out,keys,nodes
def c2f():
    d=json.load(open('c2f_flask.json'))['graph']
    nm={}
    for k,n in d['nodes'].items():
        s,q=n['name'].split('::');nm[k]=(s,'' if q=='(global)' else q)
    return {(nm[e['source']],nm[e['target']]) for e in d['edges']},set(nm.values())
def stem(k):
    f,q=k;return (os.path.basename(f)[:-3] if f.endswith('.py') else f,q)
def jac(a,b):
    return dict(both=len(a&b),a_only=len(a-b),b_only=len(b-a),jac=round(len(a&b)/max(1,len(a|b)),3))
if __name__=='__main__':
    O,On=ours('out/call-flask-calls-*.json')
    P,Pn,pnodes=norm_pyan()
    C,Cn=c2f()
    print('ours edges (resolved-internal)',len(O),'nodes',len(On),'pyan edges',len(P),'nodes',len(Pn),'c2f',len(C),len(Cn))
    # restrict to function-level for pyan: source/target in function kinds or module
    fk={v[0] for v in pnodes.values() if v[1] in('function','method','module')}
    Pf={e for e in P if e[0] in fk and e[1] in fk}
    # restrict ours/pyan to common node universe for fairness
    U=On&Pn
    print('node universe overlap',len(U),'ours-only nodes',len(On-Pn),'pyan-only',len(Pn-On))
    Ou={e for e in O if e[0] in U and e[1] in U};Pu={e for e in Pf if e[0] in U and e[1] in U}
    print('OURS vs PYAN (common nodes)',jac(Ou,Pu))
    json.dump({'both':sorted(map(list,Ou&Pu)),'ours_only':sorted(map(list,Ou-Pu)),'pyan_only':sorted(map(list,Pu-Ou))},open('calls_pyan_diff.json','w'))
    # c2f in stem space
    Os={(stem(a),stem(b)) for a,b in O};Ons={stem(x) for x in On}
    Us=Ons&Cn
    Ocs={e for e in Os if e[0] in Us and e[1] in Us};Cc={e for e in C if e[0] in Us and e[1] in Us}
    print('node overlap c2f',len(Us),'ours nodes',len(Ons),'c2f nodes',len(Cn))
    print('OURS vs CODE2FLOW (common nodes, stem space)',jac(Ocs,Cc))
    # c2f vs pyan too
    Ps={(stem(a),stem(b)) for a,b in Pf}
    print('PYAN vs C2F (common)',jac({e for e in Ps if e[0] in Us and e[1] in Us},Cc))
    json.dump({'both':sorted(map(list,Ocs&Cc)),'ours_only':sorted(map(list,Ocs-Cc)),'c2f_only':sorted(map(list,Cc-Ocs))},open('calls_c2f_diff.json','w'))
