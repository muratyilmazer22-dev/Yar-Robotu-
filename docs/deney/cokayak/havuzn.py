"""1) Çifte havuzu en az ne kadar: çok küçük paylı sonuçta bile bilen çıkıyor mu. 2) 3'lü-7'li ganyan: birim fiyatın aylık izi. 3) Değerli kombinasyonların dönüşü (tüm kombinasyon sayımı yerine ayak başı at listesi)."""
import sys; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from hv import *; import itertools
K=yukle(); R=json.load(open(S+'havuzlar.json')); M=json.load(open(S+'work/meta.json')); won={}
var={(d,c,last) for d,c,t,last,l,p in R if t=='ÇİFTE'}; st=np.r_[0,np.cumsum(M['sizes'])]; w=np.array(M['won']); no=json.load(open(S+'numaralar.json')); gun=collections.defaultdict(dict)
for i,k in enumerate(M['races']): d,c,n=k.split('|'); gun[d,c][int(n)]=i
T=collections.Counter(); V=collections.Counter()
for (d,c),g in gun.items():
    if d<'2024-01-01' or not any((d,c,n) in var for n in g): continue
    for n,i in g.items():
        if n-1 not in g: continue
        s=1
        for j in (g[n-1],i):
            W={no[str(j)][x-st[j]] for x in range(st[j],st[j+1]) if w[x]}; a=K[M['races'][j]]; s*=sum(q for u,q in zip(a[0],a[2]) if set(u)&W)
        b=next(b for b in (3e-5,1e-4,3e-4,1e-3,1e-2,1) if s<=b); T[b]+=1; V[b]+=(d,c,n) in var
print('çifte sonucu yayınlanan / toplam, kazanan çiftin halk payına göre (2024+):',{b:(V[b],T[b]) for b in sorted(T)})
mon=collections.defaultdict(list); L=collections.defaultdict(list)
for d,c,t,last,legs,pay in R:
    k=len(legs); 
    if t=="7'Lİ PLASE" or d<'2022-07-01': continue
    rr=[K.get(f'{d}|{c}|{last-k+1+j}') for j in range(k)]
    if None in rr: continue
    ww=[np.array([bool(set(x)&set(l)) for x in r[0]]) for r,l in zip(rr,legs)]
    s=np.prod([r[2][w].sum() for r,w in zip(rr,ww)]); mon[t,d[:7]].append((pay*s,s)); L[t].append((d,rr,ww,pay,s))
pickle.dump(dict(L),open(S+'havuzl.pkl','wb'))
for t in ("ÇİFTE","3'LÜ GANYAN","4'LÜ GANYAN","5'Lİ GANYAN","6'LI GANYAN","7'Lİ GANYAN"):
    print(t,' '.join(f'{m[2:]}:{np.median([a for a,b in v]):.2f}' for (tt,m),v in sorted(mon.items()) if tt==t))
