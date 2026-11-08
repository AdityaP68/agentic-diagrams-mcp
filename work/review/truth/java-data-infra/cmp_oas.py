import json,glob,sys,re
spec=json.load(open(sys.argv[1]));g=json.load(open(glob.glob(sys.argv[2])[0]))
M={'get','put','post','delete','patch','options','head','trace'}
ops={(m.upper(),p) for p,v in spec['paths'].items() for m in v if m in M}
sch=set(spec.get('components',{}).get('schemas',{}))
def refs(o,acc):
    if isinstance(o,dict):
        for k,v in o.items():
            if k=='$ref':acc.append(v)
            else:refs(v,acc)
    elif isinstance(o,list):
        for x in o:refs(x,acc)
    return acc
# schema->schema refs
se=set();oe=set();remote=0
for n,s in spec.get('components',{}).get('schemas',{}).items():
    for r in refs(s,[]):
        if r.startswith('#/components/schemas/'):se.add((n,r.split('/')[-1]))
        else:remote+=1
for p,v in spec['paths'].items():
    for m,o in v.items():
        if m not in M:continue
        for r in refs(o,[]):
            if r.startswith('#/components/schemas/'):oe.add((m.upper(),p,r.split('/')[-1]))
            else:remote+=1
O={}
for n in g['nodes']:
    if n['kind']=='operation':
        m=re.match(r'op:[^:]+:([A-Z]+):(.*)',n['id']);O[(m.group(1),m.group(2))]=n
S={n['id'].split(':')[-1] for n in g['nodes'] if n['kind']=='schema'}
print('ops ours',len(O),'ref',len(ops),'both',len(set(O)&ops),set(O)^ops)
print('schemas ours',len(S),'ref',len(sch),'both',len(S&sch),S^sch)
ose=set();ooe=set()
for e in g['edges']:
    if e['kind']=='ref':
        ose.add((e['source'].split(':')[-1],e['target'].split(':')[-1]))
    elif e['kind'] in('request','response'):
        m=re.match(r'op:[^:]+:([A-Z]+):(.*)',e['source'])
        if m and not e.get('unresolved'):ooe.add((m.group(1),m.group(2),e['target'].split(':')[-1]))
print('schema refs ours',len(ose),'ref',len(se),'both',len(ose&se),'ours-only',ose-se,'ref-only',se-ose)
print('op->schema ours',len(ooe),'ref(direct $ref only)',len(oe),'both',len(ooe&oe),'ours-only',sorted(ooe-oe)[:6],'ref-only',sorted(oe-ooe)[:6])
print('remote refs in spec',remote)
