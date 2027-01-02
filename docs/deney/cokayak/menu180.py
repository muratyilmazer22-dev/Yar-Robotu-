"""Aynı para (90 ve 180 TL), her oyunda Σ log kapsam kutusu (v380): tutma oranı, 1 TL'ye dönen (ayın ortancasıyla bugünkü birime çevrilmiş), en büyük beş çıkınca."""
import sys; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from hv import *; from plase7b import kutu
from multiprocessing import Pool
U={"ÇİFTE":1,"3'LÜ GANYAN":2,"4'LÜ GANYAN":1.75,"5'Lİ GANYAN":1.5,"6'LI GANYAN":1.25}
def one(a):
    t,rows=a; md=collections.defaultdict(list); [md[d[:7]].append(p*s) for d,rr,ww,p,s in rows]; md={k:np.median(v) for k,v in md.items()}; ref=1. if t=="ÇİFTE" else np.median([v for k,v in md.items() if k[:4]=='2026']); o=[]
    for d,rr,ww,pay,s in rows:
        if d<'2024-07': continue
        q=[(x:=np.argsort(-r[1]),np.cumsum(r[1][x])/r[1].sum()) for r in rr]; b=kutu([c for _,c in q],[int(B/U[t]) for B in (90,180)])
        for B,(n,v,k) in zip((90,180),b): h=all(w[o_[:j]].any() for w,(o_,_),j in zip(ww,q,k)); o.append((B,d,n*U[t],h,(pay*(1 if t=="ÇİFTE" else ref/md[d[:7]])) if h else 0.,np.exp(v)))
    return t,o
if __name__=='__main__':
    L=pickle.load(open(S+'havuzl.pkl','rb')); J=[(t,L[t]) for t in U if t!="ÇİFTE"]+[("ÇİFTE",L["ÇİFTE"][::4])]
    with Pool(4) as p:
        for t,o in p.imap(one,J):
            for B in (90,180):
                x=[a for a in o if a[0]==B]; c=sum(a[2] for a in x); y=np.array([a[4] for a in x]); n=len(x); print(f'{t} {B} TL: {n} oyun, harcanan {c/n:.0f}, tuttu %{100*np.mean([a[3] for a in x]):.1f} (dediği {100*np.mean([a[5] for a in x]):.1f}), 1 TL → {y.sum()/c:.2f}, ilk5 hariç {(y.sum()-np.sort(y)[::-1][:5].sum())/c:.2f}, tutunca ortanca {np.median(y[y>0]):.0f} TL',flush=True)
