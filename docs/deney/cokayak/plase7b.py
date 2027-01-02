"""7'li plase, kapanışta bilinen AGF ile (iki altılıya giren koşuda ilk altılının AGF'si). Yan yana: yalnız AGF, aynı günün son altılısı (Σ log kapsam kutusu). Çıktı plase7b.pkl"""
import sys; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from hv import *; from tekkosu2 import H
from multiprocessing import Pool
LIMS=(24,48,96,144,240,480)
def kur():
    M=json.load(open(S+'work/meta.json')); st=np.r_[0,np.cumsum(M['sizes'])]; ix={k:i for i,k in enumerate(M['races'])}; no=json.load(open(S+'numaralar.json')); K=yukle(); P,Q=np.fromfile(S+'p_erken.f64'),np.fromfile(S+'agf_erken.f64')
    def g(k):
        i=ix[k]; n=no[str(i)]; p=dict(zip(n,P[st[i]:st[i+1]])); q=dict(zip(n,Q[st[i]:st[i+1]])); u=K[k][0]; return u,np.array([sum(p[x] for x in a) for a in u]),np.array([sum(q[x] for x in a) for a in u])
    R=json.load(open(S+'havuzlar.json')); alt={(d,c,l):(legs,p) for d,c,t,l,legs,p in R if t=="6'LI GANYAN"}; out=[]
    for d,c,t,last,legs,pay in R:
        if t!="7'Lİ PLASE" or d<'2022-07': continue
        ks=[f'{d}|{c}|{last-6+j}' for j in range(7)]
        if any(k not in ix or k not in K or len(K[k][0])<3 for k in ks): continue
        G=[g(k) for k in ks]; w=[np.array([bool(set(u)&set(l)) for u in a[0]]) for a,l in zip(G,legs)]
        if not all(x.any() for x in w): continue
        a6=alt.get((d,c,last)); w6=None
        if a6: w6=[np.array([bool(set(u)&set(l)) for u in a[0]]) for a,l in zip(G[1:],a6[0])]; w6=(w6,a6[1]) if all(x.any() for x in w6) else None
        out.append((d,c,[(a[1],a[2]) for a in G],w,pay,w6))
    return out
def kap(p):
    two=H(np.maximum(p,1e-5)/p.sum(),.8,.7)[0]; t=two+two.T; od=np.argsort(-t.sum(1)); t=t[np.ix_(od,od)]; tot=np.triu(t,1).sum(); n=len(od); return od,np.array([(tot-np.triu(t[k:,k:],1).sum())/tot for k in range(1,n+1)])
def kutu(cv,lims):
    best={1:(0.,())}; mx=max(lims)
    for c in cv:
        lc=np.log(c); nb={}
        for n,(v,t) in best.items():
            for k in range(1,len(c)+1):
                m=n*k
                if m>mx: break
                q=v+lc[k-1]
                if m not in nb or nb[m][0]<q: nb[m]=(q,t+(k,))
        best=nb
    return [max(((n,v,t) for n,(v,t) in best.items() if n<=l),key=lambda x:x[1]) for l in lims]
def is_(x):
    d,c,G,w,pay,w6=x; r={'d':d,'c':c,'pay':pay,'pay6':w6[1] if w6 else None}
    for ad,j in (('biz',0),('halk',1)):
        q=[kap(a[j]) for a in G]; r[ad]=[(n,int(np.prod([z[o[:k]].sum() for z,(o,_),k in zip(w,q,t)])),float(np.exp(v)),t) for n,v,t in kutu([b for a,b in q],LIMS)]
    if w6:
        q=[(np.argsort(-a[0]),) for a in G[1:]]; q=[(o,np.cumsum(a[0][o])/a[0].sum()) for (o,),a in zip(q,G[1:])]; r['alti']=[(n,int(np.prod([z[o[:k]].sum() for z,(o,_),k in zip(w6[0],q,t)])),float(np.exp(v)),t) for n,v,t in kutu([b for a,b in q],LIMS)]
    return r
if __name__=='__main__':
    X=kur()
    with Pool(4) as p: R=p.map(is_,X,16)
    pickle.dump(R,open(S+'plase7b.pkl','wb')); print(len(R))
