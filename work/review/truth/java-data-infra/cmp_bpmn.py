import xml.etree.ElementTree as ET,json,glob,sys,collections,re
f,irp=sys.argv[1],sys.argv[2]
t=ET.parse(f).getroot();g=json.load(open(glob.glob(irp)[0]))
def ln(x):return x.tag.split('}')[-1]
FLOW={'startEvent','endEvent','intermediateCatchEvent','intermediateThrowEvent','boundaryEvent','task','userTask','serviceTask','sendTask','receiveTask','manualTask','scriptTask','businessRuleTask','callActivity','subProcess','exclusiveGateway','parallelGateway','inclusiveGateway','eventBasedGateway','complexGateway'}
nodes={};seq=set();msg=set();lanes=[];parts=[]
for x in t.iter():
    n=ln(x)
    if n in FLOW:nodes[x.get('id')]=(n,x.get('name'))
    elif n=='sequenceFlow':seq.add((x.get('sourceRef'),x.get('targetRef'),x.get('name')))
    elif n=='messageFlow':msg.add((x.get('sourceRef'),x.get('targetRef')))
    elif n=='lane':lanes.append(x.get('id'))
    elif n=='participant':parts.append(x.get('id'))
print('ref: flow nodes',len(nodes),'seq',len(seq),'msg',len(msg),'lanes',len(lanes),'participants',len(parts),dict(collections.Counter(v[0] for v in nodes.values())))
print('ours kinds',dict(collections.Counter(n['kind'] for n in g['nodes'])),dict(collections.Counter(e['kind'] for e in g['edges'])))
def key(i):return i.split(':')[-1]
on={key(n['id']):n for n in g['nodes'] if n['kind'] not in('lane','participant','process','pool')}
print('flow node ids both',len(set(on)&set(nodes)),'ours-only',sorted(set(on)-set(nodes)),'ref-only',sorted(set(nodes)-set(on)))
oe={(key(e['source']),key(e['target']),e['kind']) for e in g['edges']}
re_={(a,b,'sequence') for a,b,_ in seq}|{(a,b,'message') for a,b in msg}
print('edges ours',len(oe),'ref',len(re_))
ke=collections.Counter(e['kind'] for e in g['edges'])
oes={(a,b) for a,b,k in oe};res={(a,b) for a,b,k in re_}
print(' endpoints both',len(oes&res),'ours-only',sorted(oes-res)[:6],'ref-only',sorted(res-oes)[:6])
# names
nm=[(k,nodes[k][1],on[k]['label']) for k in set(on)&set(nodes) if (nodes[k][1] or '')!=on[k]['label']]
print(' label diffs',len(nm),nm[:5])
print(' groups',[ (x['id'],x['label']) for x in g['groups']])
