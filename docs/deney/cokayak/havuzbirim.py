"""Ödeme × Π halk payı ≈ (1-kesinti) × birim: havuz türü ve yıla göre. Halk payı: AGF ve kapanış ganyanı (1/oran, toplamı 1)."""
import json,numpy as np,collections
S='/tmp/claude-0/s/113190290051/scratchpad/'; M=json.load(open(S+'work/meta.json')); sz=np.array(M['sizes']); st=np.r_[0,np.cumsum(sz)]; ix={k:i for i,k in enumerate(M['races'])}; agf=np.load(S+'work/agf.npy'); od=np.array(M['odds'],float)
no={}
for l in open(S+'work/entries.jsonl'):
    e=json.loads(l); i=ix.get(e['key'])
    if i is not None: no[i]=[h['number'] for h in e['horses']]; assert len(no[i])==sz[i]
json.dump({str(k):v for k,v in no.items()},open(S+'numaralar.json','w'))
R=json.load(open(S+'havuzlar.json')); A=collections.defaultdict(list)
for d,c,t,last,legs,p in R:
    k=len(legs); idx=[ix.get(f'{d}|{c}|{last-k+1+j}') for j in range(k)]
    if None in idx or t=="7'Lİ PLASE": continue
    a=o=1.
    for i,w in zip(idx,legs):
        s=slice(st[i],st[i+1]); n=np.array(no[i]); q=agf[s]/agf[s].sum(); m=np.isin(n,w); a*=q[m].sum()
        x=od[s]; r=np.where(x>0,1/np.maximum(x,1e-9),0); # eküri aynı orana sahiptir: bir kez say
        o*=(r[m].max()/max(1e-9,r.sum())) if m.any() else 0
    A[t,d[:4]].append((p*a,p*o)); A[t,'hepsi'].append((p*a,p*o))
for t in ("ÇİFTE","3'LÜ GANYAN","4'LÜ GANYAN","5'Lİ GANYAN","6'LI GANYAN","7'Lİ GANYAN"):
    print(t,{y:(len(v),*np.round(np.median(np.array(v),0),3),*np.round(np.mean(np.minimum(np.array(v),9),0),3)) for (tt,y),v in A.items() if tt==t and y in('2022','2023','2024','2025','2026')})
g=[]; 
for i in range(len(sz)):
    x=od[st[i]:st[i+1]]; 
    if (x>0).all() and M['dates'][i]>='2022': g.append((M['dates'][i][:4],1/np.sum(1/x)))
for y in '2022 2023 2024 2025 2026'.split(): print('ganyan dönen pay',y,np.median([v for a,v in g if a==y]).round(3))
