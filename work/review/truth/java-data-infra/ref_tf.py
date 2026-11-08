import hcl2,glob,sys,json,re,os
root=sys.argv[1];out=sys.argv[2]
files=sorted(glob.glob(root+'/*.tf'))   # one module dir
blocks={};
def S(o):return json.dumps(o,default=str)
for p in files:
    try:d=hcl2.load(open(p))
    except Exception as e:print('ERR',p,str(e)[:100]);continue
    for typ,items in d.items():
        for it in items:
            if typ in('resource','data'):
                for t,nm in it.items():
                    for n,body in nm.items():
                        blocks[(typ=='data' and 'data.' or '')+f'{t}.{n}'.replace('"','')]=(typ,body,os.path.basename(p))
            elif typ in('variable','module','output','provider'):
                for n,body in it.items():
                    key={'variable':'var.','module':'module.','output':'output.','provider':'provider.'}[typ]+n
                    blocks[key]=(typ,body,os.path.basename(p))
            elif typ=='locals':
                for k,v in it.items():blocks['local.'+k]=('local',v,os.path.basename(p))
blocks={k.replace('"',''):v for k,v in blocks.items() if '__is_block__' not in k}
names=set(blocks)
rtypes={n.split('.')[0] for n in names if not n.startswith(('var.','local.','module.','output.','provider.','data.'))}
edges=set()
for k,(typ,body,f) in blocks.items():
    s=S(body).replace('\\"','').replace('"','')
    # drop self-edge
    cand=set(re.findall(r'\b(var\.\w+|local\.\w+|module\.[\w-]+|data\.\w+\.[\w-]+|[a-z0-9_]+\.[\w-]+)',s))
    for c in cand:
        c2=c
        if c2.startswith('data.'):pass
        elif c2.split('.')[0] in rtypes:c2='.'.join(c2.split('.')[:2])
        if c2 in names and c2!=k:edges.add((k,c2))
    if typ=='provider' : pass
json.dump(dict(nodes=sorted(names),edges=sorted(edges)),open(out,'w'))
print(root,len(names),'blocks',len(edges),'edges')
