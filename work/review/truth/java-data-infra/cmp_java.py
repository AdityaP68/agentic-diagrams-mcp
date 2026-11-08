import json,re,sys,os
def strip(s):
    s=re.sub(r'/\*.*?\*/',' ',s,flags=re.S);s=re.sub(r'//[^\n]*',' ',s);s=re.sub(r'"(?:\\.|[^"\\])*"','""',s)
    return s
def fallback(root,rel):
    s=strip(open(os.path.join(root,rel),encoding='utf8',errors='replace').read())
    s=re.sub(r'@\w+(\.\w+)*(\([^()]*(\([^()]*\)[^()]*)*\))?',' ',s)
    out=[]
    for m in re.finditer(r'\b(class|interface|record|enum)\s+(\w+)(\s*<[^{(]*?>)?\s*(\([^)]*\))?\s*((?:extends|implements)[^{]*)?\{',s):
        kind,name=m.group(1),m.group(2);tail=m.group(5) or ''
        ext=[];imp=[]
        mm=re.search(r'extends\s+([^{]*?)(?=implements|$)',tail,re.S)
        if mm:ext=[re.sub(r'<.*','',x.strip()).split('.')[-1] for x in re.split(r',(?![^<]*>)',mm.group(1)) if x.strip()]
        mm=re.search(r'implements\s+(.*)',tail,re.S)
        if mm:imp=[re.sub(r'<.*','',x.strip()).split('.')[-1] for x in re.split(r',(?![^<]*>)',mm.group(1)) if x.strip()]
        out.append(dict(file=rel,name=name,kind=kind,ext=ext,imp=imp,fields=[],outer=None,fb=True))
    return out
def run(root,refp,irp,tag):
    ref=json.load(open(refp));ir=json.load(open(irp))
    T=ref['types']
    for f in ref['parse_fail']:T+=fallback(root,f)
    rt={(t['file'],t['name']):t for t in T}
    ot={}
    for n in ir['nodes']:
        if n['id'].startswith('type:'):
            p,nm=n['id'][5:].split('#',1);ot[(p,nm)]=n
    both=set(rt)&set(ot)
    print(tag,'ref types',len(rt),'ours',len(ot),'both',len(both))
    print(' ours-only',sorted(set(ot)-set(rt))[:20]);print(' ref-only',sorted(set(rt)-set(ot))[:20])
    print(' kind mismatches',[(k,rt[k]['kind'],ot[k].get('kind')) for k in both if rt[k]['kind']!=ot[k].get('kind')][:10])
    # name index for resolution
    byname={}
    for (p,nm) in rt:byname.setdefault(nm,[]).append((p,nm))
    ref_inh=set()
    for k,t in rt.items():
        for kind,lst in (('extends',t['ext']),('implements',t['imp'])):
            for x in lst:ref_inh.add((k[0]+'#'+k[1],kind,x))
    our_inh=set()
    for e in ir['edges']:
        if e['kind'] in('extends','implements'):
            s=e['source'][5:] if e['source'].startswith('type:') else e['source']
            t=e['target'];tn=t.split('#')[-1]
            our_inh.add((s,e['kind'],tn))
    print(' inh ref',len(ref_inh),'ours',len(our_inh),'both',len(ref_inh&our_inh))
    print(' ours-only',sorted(our_inh-ref_inh)[:15]);print(' ref-only',sorted(ref_inh-our_inh)[:15])
    # associations
    kinds={}
    for e in ir['edges']:kinds[e['kind']]=kinds.get(e['kind'],0)+1
    print(' edge kinds',kinds)
    assoc=[e for e in ir['edges'] if e['kind']=='association']
    ra=set()
    for k,t in rt.items():
        for ft in t['fields']:
            for x in ft:
                if x in byname and x!=k[1]: ra.add((k[0]+'#'+k[1],x))
    oa=set((e['source'][5:],e['target'].split('#')[-1]) for e in assoc)
    print(' assoc ours',len(oa),'ref(field types, javalang only)',len(ra),'both',len(oa&ra))
    print(' ours-only',sorted(oa-ra)[:12]);print(' ref-only',sorted(ra-oa)[:12])
    print(' sample assoc edge',json.dumps(assoc[0]) if assoc else None)
run(sys.argv[1],sys.argv[2],sys.argv[3],sys.argv[4])
