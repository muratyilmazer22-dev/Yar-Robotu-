"""PDF'te olup CSV'de olmayan '(Satılık)' işareti: hangi koşularda, kaç atta, kazanma farkı."""
import re,collections
exec(open('/tmp/claude-0/s/113190290051/scratchpad/olc.py').read())
T=S+'txt/'; F={}; n=0; ex=[]
for f in sorted(os.listdir(T)):
    t=open(T+f).read()
    if '(Satılık)' not in t: continue
    k=f[:-4].replace('_','|'); no=0
    L=t.split('\n')
    for i,l in enumerate(L):
        m=re.match(r'\s*(\d+)\. Koşu',l)
        if m: no=int(m[1])
        if '(Satılık)' in l:
            n+=1; ctx=' '.join(L[max(0,i-4):i+1]); F.setdefault(f'{k}|{no}',[]).append(ctx)
            if len(ex)<4: ex.append((k,no,ctx))
print(n,'işaret',len(F),'koşu',ex)
E={}
for l in open(S+'work/entries.jsonl'):
    e=json.loads(l)
    if e['key'] in F: E[e['key']]=e
ty=collections.Counter(re.sub(r'\d.*','',E[k]['race']['raceType'])[:20] for k in E); print('eşleşen koşu',len(E),ty.most_common(6))
v=np.zeros(len(d.agf)); pos={k:i for i,k in enumerate(d.M['races'])}; hit=0
E={k:e for k,e in E.items() if k in pos}
for k,e in E.items():
    for j,h in enumerate(e['horses']):
        if any(h['name'] in c for c in F[k]): v[d.st[pos[k]]+j]=1; hit+=1
p=d.p(d.L); q=v>0; print('at',hit,'beklenen kazanan',p[q].sum().round(1),'gerçek',d.won[q].sum(),'; aynı koşuların öteki atları',p[(~q)&np.isin(d.rid,[pos[k] for k in E])].sum().round(1),d.won[(~q)&np.isin(d.rid,[pos[k] for k in E])].sum()); d.test(v,'satılık')
