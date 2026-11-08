import json,sys,glob,re
irp,refp,mod=sys.argv[1],sys.argv[2],sys.argv[3]
g=json.load(open(glob.glob(irp)[0]));r=json.load(open(refp))
pre=f'tf:{mod}:'
def nm(i):
    if not i.startswith(pre):return None
    x=i[len(pre):]
    return x.replace('output.','output.') 
N={nm(n['id']):n for n in g['nodes'] if nm(n['id'])}
E={(nm(e['source']),nm(e['target'])) for e in g['edges'] if nm(e['source']) and nm(e['target'])}
RN=set(r['nodes']);RE={tuple(e) for e in r['edges']}
print('nodes ours',len(N),'ref',len(RN),'both',len(set(N)&RN));print(' ours-only',sorted(set(N)-RN)[:12]);print(' ref-only',sorted(RN-set(N))[:12])
# restrict edges to shared nodes
sh=set(N)&RN
E2={e for e in E if e[0] in sh and e[1] in sh};
print('edges ours',len(E2),'ref',len(RE),'both',len(E2&RE));print(' ours-only',sorted(E2-RE)[:15]);print(' ref-only',sorted(RE-E2)[:15])
