import json,glob,sys
g=json.load(open(glob.glob(sys.argv[1])[0]))
lim=int(sys.argv[2]) if len(sys.argv)>2 else 60
for n in g['nodes'][:lim]:print('N',n['id'],'|',n['label'],'|',n['kind'],n.get('group'),n.get('unresolved') and n.get('reason'),{k:v for k,v in n['attrs'].items() if k in('file','line','image','kind','ref')})
for e in g['edges'][:lim]:print('E',e['source'],'->',e['target'],e['kind'],e.get('label'),e.get('unresolved') and e.get('reason'))
