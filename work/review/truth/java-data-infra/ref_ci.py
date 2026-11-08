import yaml,glob,sys,json,os
root=sys.argv[1];jobs={};needs=set()
for p in sorted(glob.glob(root+'/.github/workflows/*.y*ml')):
    d=yaml.safe_load(open(p));wf=os.path.basename(p)
    for j,b in (d.get('jobs') or {}).items():
        jobs[(wf,j)]=b.get('name',j)
        n=b.get('needs') or []
        n=[n] if isinstance(n,str) else n
        for x in n:needs.add((wf,j,x))
print(len(jobs),'jobs',len(needs),'needs');print(sorted(jobs)[:3])
json.dump(dict(jobs=[list(k)+[v] for k,v in jobs.items()],needs=sorted(needs)),open(sys.argv[2],'w'))
