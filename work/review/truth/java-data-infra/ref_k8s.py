import yaml,glob,sys,json,collections,os
root=sys.argv[1]
docs=[]
for p in sorted(glob.glob(root+'/**/*.y*ml',recursive=True)):
    for d in yaml.safe_load_all(open(p)):
        if isinstance(d,dict):docs.append((os.path.relpath(p,root),d))
c=collections.Counter(d.get('kind') for _,d in docs);print(dict(c))
svc=[(f,d) for f,d in docs if d.get('kind')=='Service']
wl=[(f,d) for f,d in docs if d.get('kind') in('Deployment','StatefulSet','DaemonSet')]
sel_edges=[]
for f,s in svc:
    sel=s['spec'].get('selector') or {}
    for f2,w in wl:
        lab=w['spec']['template']['metadata'].get('labels',{})
        if sel and all(lab.get(k)==v for k,v in sel.items()):sel_edges.append((s['metadata']['name'],w['metadata']['name']))
print('service->workload',len(sel_edges))
# env address references: values like host:port matching a service name
names={s['metadata']['name'] for _,s in svc}
env=[]
for f,w in wl:
    for ct in w['spec']['template']['spec'].get('containers',[]):
        for e in ct.get('env',[]) or []:
            v=str(e.get('value',''))
            h=v.split(':')[0]
            if h in names and h!=w['metadata']['name']:env.append((w['metadata']['name'],e['name'],h))
print('workload->service via env address',len(env))
print(env[:5])
json.dump(dict(sel=sel_edges,env=env,kinds=dict(c)),open(sys.argv[2],'w'))
