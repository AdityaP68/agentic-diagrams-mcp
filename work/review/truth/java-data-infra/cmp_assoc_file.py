# file-level association check: for each Java file, type names (analyzed simple names) appearing in field declarations / record components
import json,re,sys,os
root,irp=sys.argv[1],sys.argv[2]
ir=json.load(open(irp))
names={}
for n in ir['nodes']:
    if n['id'].startswith('type:'):
        names.setdefault(n['label'].split('.')[-1],set()).add(n['id'].split('#')[0][5:])
def strip(s):
    s=re.sub(r'/\*.*?\*/',' ',s,flags=re.S);s=re.sub(r'//[^\n]*',' ',s);s=re.sub(r'"(?:\\.|[^"\\])*"','""',s)
    return re.sub(r'@\w+(\.\w+)*(\([^()]*(\([^()]*\)[^()]*)*\))?',' ',s)
ref=set()
files=set(p for v in names.values() for p in v)
for f in files:
    if not f.endswith('.java'):continue
    s=strip(open(os.path.join(root,f),encoding='utf8',errors='replace').read())
    cands=[]
    # record components
    for m in re.finditer(r'\brecord\s+\w+\s*(?:<[^>]*>)?\s*\(([^)]*)\)',s):cands.append(m.group(1))
    # field declarations: lines at class body: modifiers Type name ;|=
    for m in re.finditer(r'(?m)^\s*(?:(?:private|protected|public|static|final|volatile|transient)\s+)+([\w.<>,?\[\] ]+?)\s+\w+\s*(?:=[^;]*)?;',s):cands.append(m.group(1))
    for m in re.finditer(r'(?m)^\s*([A-Z][\w.]*(?:<[\w.<>,? \[\]]*>)?(?:\[\])?)\s+\w+\s*;',s):cands.append(m.group(1))
    for c in cands:
        for tok in re.findall(r'[A-Z]\w*',c):
            if tok in names:
                for p in names[tok]:
                    ref.add((f,p,tok))
ours=set()
idn={n['id']:n for n in ir['nodes']}
for e in ir['edges']:
    if e['kind']=='association':
        sf=e['source'][5:].split('#')[0];tf,tn=e['target'][5:].split('#')
        ours.add((sf,tf,tn.split('.')[-1]))
# ref self (same file type) excluded
ref={r for r in ref}
print('ours',len(ours),'ref',len(ref),'both',len(ours&ref))
print('ours-only',sorted(ours-ref)[:20]);print('ref-only',sorted(ref-ours)[:25])
