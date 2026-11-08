import json,glob,sys,os
def sample(prefix,base,n=50):
    d=json.load(open(glob.glob(f'out/{prefix}-*-*.json')[0]))
    es=sorted(d['edges'],key=lambda e:(e['source'],e['target'],e['attrs'].get('line') or 0))
    k=max(1,len(es)//n); s=es[k//2::k][:n]
    json.dump(s,open(f'sample_{prefix}.json','w'),indent=0)
    for i,e in enumerate(s):
        ln=e['attrs'].get('line')
        try:
            t=open(os.path.join(base,e['source'])).read().split('\n')[ln-1].strip()[:90]
        except Exception as x:t='?'
        print(i,e['source'],ln,'->',e['target'],'|',t)
sample(sys.argv[1],sys.argv[2])
