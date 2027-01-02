"""Yabancı model, yalnız geçmişle. python yabegit.py agac|dogru|kisa|ag <çıktı.npy>  (work_y)
agac: LightGBM (softmax + 2./3. sıra), her çeyrek · dogru: cezalı doğrusal · kisa: v364 tarifi (son 4 ay, 40 ağaç) · ag: gidişat ağı"""
import sys,os,json,time,numpy as np
from datetime import date
from multiprocessing import get_context
S='/tmp/claude-0/s/113190290051/scratchpad/'; W=os.environ.get('W',S+'work_y')+'/'
M=json.load(open(W+'meta.json')); C=M['columns']; X=np.fromfile(W+'rows.f64').reshape(-1,len(C)); sz=np.array(M['sizes']); st=np.r_[0,np.cumsum(sz)]; RID=np.repeat(np.arange(len(sz)),sz); od=lambda s:date.fromisoformat(s).toordinal(); DAY=np.array([od(x) for x in M['dates']]); DR=DAY[RID]; Y=np.array(M['won'],float); FIN=np.array(M['finish']); LM=X[:,0]
Q=[f'{y}-{m}-01' for y in range(2022,2027) for m in('01','04','07','10')][2:]+['2027-01-01']; HY=[f'{y}-{m}-01' for y in range(2022,2027) for m in('01','07')][1:]
XT=np.fromfile(os.environ['XT']+'/rows.f64').reshape(X.shape) if os.environ.get('XT') else X
def sm(s,g,n): t=np.full(n,-1e9); np.maximum.at(t,g,s); e=np.exp(s-t[g]); return e/np.bincount(g,e,n)[g]
def us(tr,g,n):
    a=1.
    for _ in range(20):
        p=sm(a*LM[tr],g,n); m=np.bincount(g,p*LM[tr],n)[g]; a+=((Y[tr]-p)*LM[tr]).sum()/(p*(LM[tr]-m)**2).sum()
    return a
NC=[i for i,c in enumerate(C)]
KISA=[C.index(c) for c in ('l3','l1','lbest','lcount','lwins','H','Hz','kg','kgd','kgs','age','stallIn','stall','jr','tr','or','jn','logMarket','n','dist','surf','maiden','handicap') if c in C]
def sp(cuts,k): return od(cuts[k]),(od(cuts[k+1]) if k+1<len(cuts) else 10**9)
def tree(job):
    import lightgbm as lgb
    k,seed,kind=job; a,b=sp(Q,k); tr=DR<a; te=(DR>=a)&(DR<b)
    if kind=='kisa': tr&=DR>=a-120
    if te.sum()==0 or tr.sum()<3000: return np.zeros(0,int),np.zeros(0)
    u,g=np.unique(RID[tr],return_inverse=True); n=len(u); e=us(tr,g,n); off=e*LM[tr]; y=Y[tr]; fin=FIN[tr]; pl=[]
    if kind!='kisa':
        for place,share in ((2,.3),(3,.09)):
            left=np.where(fin>=place)[0]; hit=(fin[left]==place).astype(float); t=np.bincount(g[left],hit,n)[g[left]]; s=np.bincount(g[left],minlength=n)[g[left]]; kp=(t>0)&(s>2); pl.append((left[kp],(hit/np.maximum(t,1))[kp],share))
    def obj(p_,_):
        s=p_+off; p=sm(s,g,n); G,H=p-y,p*(1-p)
        for l,w,sh in pl: p=sm(s[l],g[l],n); G[l]+=sh*(p-w); H[l]+=sh*p*(1-p)
        return G,np.maximum(H,1e-6)
    F=KISA if kind=='kisa' else NC
    P=dict(num_leaves=7,learning_rate=.05,min_data_in_leaf=60,lambda_l2=10,feature_fraction=.8,bagging_fraction=.8,bagging_freq=1,seed=seed,verbose=-1,num_threads=1,deterministic=True,objective=obj)
    if kind!='kisa': P.update(num_leaves=15,min_data_in_leaf=600,feature_fraction=.4)
    m=lgb.train(P,lgb.Dataset(X[tr][:,F],label=y),num_boost_round=40 if kind=='kisa' else 300)
    return np.where(te)[0],(e-1)*LM[te]+m.predict(XT[te][:,F],num_threads=1)
def line(job):
    from scipy.optimize import minimize
    k,_,_=job; a,b=sp(Q,k); tr=DR<a; te=(DR>=a)&(DR<b)
    if te.sum()==0 or tr.sum()<3000: return np.zeros(0,int),np.zeros(0)
    u,g=np.unique(RID[tr],return_inverse=True); n=len(u); F=[i for i,c in enumerate(C) if c not in('n','dist','surf','maiden','handicap','stakes','restricted','prize','hasH','month')]; A=X[tr][:,F]; sd=A.std(0)+1e-9; A=np.clip((A-A.mean(0))/sd,-5,5); B=np.clip((XT[te][:,F]-X[tr][:,F].mean(0))/sd,-5,5); y=Y[tr]; off=LM[tr]
    f=lambda w:(lambda p:(-(y*np.log(np.maximum(p,1e-12))).sum()+20*w@w,A.T@(p-y)+40*w))(sm(off+A@w,g,n))
    w=minimize(f,np.zeros(len(F)),jac=True,method='L-BFGS-B',options=dict(maxiter=200)).x; return np.where(te)[0],B@w
if __name__=='__main__':
    kind,out=sys.argv[1:3]; t=time.time(); V=np.zeros(len(X)); ns=int(os.environ.get('SEEDS','3')) if kind!='dogru' else 1; J=[(k,s,kind) for k in reversed(range(len(Q))) for s in range(ns)]
    with get_context('fork').Pool(int(os.environ.get('N','4'))) as p:
        for i,(ix,v) in enumerate(p.imap_unordered(line if kind=='dogru' else tree,J,chunksize=1)):
            V[ix]+=v/ns
            if i%12==0: print(i,len(J),round(time.time()-t),'sn',flush=True)
    np.save(out,V); print('bitti',round(time.time()-t),'sn')
