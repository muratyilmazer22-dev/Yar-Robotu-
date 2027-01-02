"""Uygulamanın tek kuponu (Σ log kapsam en yüksek kutu) ve eğimli hâli: 6'lı, tutma oranı ve birim fiyatı düzeltilmiş geri dönüş."""
import sys; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from hv import *
from multiprocessing import Pool
L=pickle.load(open(S+'havuzl.pkl','rb'))["6'LI GANYAN"]; md=collections.defaultdict(list)
for d,rr,ww,pay,s in L: md[d[:7]].append(pay*s)
md={k:np.median(v) for k,v in md.items()}
def kutu(rr,lim,lam):
    # at sırası p*(p/s)^lam; kapsam ölçüsü aynı eğimli pay
    sc=[r[1]*(r[1]/np.maximum(r[2],.003))**lam for r in rr]; od=[np.argsort(-x) for x in sc]; cv=[np.log(np.cumsum(x[o])/x.sum()) for x,o in zip(sc,od)]
    best={1:(0.,())}
    for c in cv:
        nb={}
        for n,(v,t) in best.items():
            for k in range(1,len(c)+1):
                m=n*k
                if m>lim: break
                q=v+c[k-1]
                if m not in nb or nb[m][0]<q: nb[m]=(q,t+(k,))
        best=nb
    n,(v,t)=max(best.items(),key=lambda x:x[1][0]); return n,[o[:k] for o,k in zip(od,t)]
def is_(a):
    B,lam=a; out=[]
    for d,rr,ww,pay,s in L:
        n,sel=kutu(rr,int(B/1.25),lam); h=sum(w[x].any() for w,x in zip(ww,sel)); out.append((d,n,h,pay*.66/md[d[:7]] if h==6 else 0.,pay if h==6 else 0.))
    return a,out
if __name__=='__main__':
    J=[(B,l) for B in (100,180,300) for l in (0,.25,.5,1.)]; rng=np.random.default_rng(4)
    with Pool(4) as p:
        for (B,l),o in p.imap(is_,J):
            t=[]
            for ad,f in (('seçim',lambda d:d<'2024-07'),('doğr',lambda d:d>='2024-07')):
                x=[a for a in o if f(a[0])]; c=np.array([a[1]*1.25 for a in x]); y=np.array([a[3] for a in x]); h=np.array([a[2] for a in x]); raw=sum(a[4] for a in x)/c.sum(); b=[y[i].sum()/c[i].sum() for i in rng.integers(0,len(x),(300,len(x)))]; t.append(f'{ad} 6/6 {(h==6).sum()} (%{100*(h==6).mean():.1f}) 5+ {(h>=5).sum()} dönüş {y.sum()/c.sum():.2f} [{np.percentile(b,2.5):.2f}-{np.percentile(b,97.5):.2f}] ilk5 hariç {(y.sum()-np.sort(y)[::-1][:5].sum())/c.sum():.2f} | ham {raw:.2f}')
            print(f'{B} TL eğim {l}:',' || '.join(t),flush=True)
