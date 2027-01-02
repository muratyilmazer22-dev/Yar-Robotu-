"""İlk ikiye girme modeli: hedef = ilk iki; başlangıç puanı = v380 + ikincilik hesabı (m2). LightGBM yalnız farkı öğrenir; üç ayda bir, yalnız geçmişle. Ayar tek ve baştan sabit."""
import os,sys; os.environ['MOD']='2'; os.environ['DOGRULA']='1'; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from ortak import *; from plase7c import ikin
import lightgbm as lgb
from multiprocessing import Pool
S='/tmp/claude-0/s/113190290051/scratchpad/'; d=D(S+'work',np.load(S+'v380.npy')); n=len(d.L); P=np.fromfile(S+'p_erken.f64'); Q=np.fromfile(S+'agf_erken.f64')
def iki(P): 
    o=np.zeros(n)
    for a,b in zip(d.st[:-1],d.st[1:]):
        if b-a<3: o[a:b]=.5; continue
        t=ikin(P[a:b],2); o[a:b]=t.sum(0)+t.sum(1)
    return np.clip(o,1e-5,1-1e-5)
f=S+'iki_taban.npz'
if not os.path.exists(f): np.savez(f,p=iki(P),q=iki(np.maximum(Q,1e-5)))
z=np.load(f); p2,q2=z['p'],z['q']; fin=np.array(d.fin,float); y=(fin<=2)&(fin>0); lg=lambda x:np.log(x/(1-x)); nn=d.sz[d.rid]
X=np.memmap(S+'work/rows.f64',mode='r').view('f8').reshape(n,-1); days=d.day[d.rid]; use=(days>=od('2022-07-01'))&(nn>=4)
# koşu içi sapma eklemek yerine: ham sütunlar + taban ve halk puanı
def egit(a):
    lo,hi,seed,cols=a; tr=use&(days<lo); te=(days>=lo)&(days<hi)
    F=lambda m:np.column_stack([X[m],lg(p2[m]),lg(q2[m]),lg(p2[m])-lg(q2[m]),P[m],nn[m]])
    ds=lgb.Dataset(F(tr),y[tr],init_score=lg(p2[tr]),params={'max_bin':63}); m=lgb.train(dict(objective='binary',learning_rate=.03,num_leaves=12,min_data_in_leaf=600,feature_fraction=.4,bagging_fraction=.7,bagging_freq=1,lambda_l2=50,num_threads=2,verbose=-1,seed=seed,max_bin=63),ds,160)
    return te,m.predict(F(te),raw_score=True)
if __name__=='__main__':
    C=[od(f'{y_}-{m:02d}-01') for y_ in range(2023,2028) for m in (1,4,7,10)][:17]; J=[(C[i],C[i+1],s,None) for i in range(16) for s in (1,)]; r=np.zeros(n)
    with Pool(2) as p:
        for te,v in p.imap(egit,J): r[te]=v
    L2=lg(p2)+r
    for it in range(30): # toplam 2'ye getir
        q=1/(1+np.exp(-L2)); g=np.bincount(d.rid,q,d.N); h=np.bincount(d.rid,q*(1-q),d.N); L2+=((2-g)/np.maximum(h,1e-3)).clip(-.5,.5)[d.rid]
    np.save(S+'iki_model.npy',1/(1+np.exp(-L2))); q=1/(1+np.exp(-L2))
    for ad,m in (('2023-01..2024-06',(days>=C[0])&(days<od('2024-07-01'))),('doğr',(days>=od('2024-07-01'))&(days<od('2027-01-01')))):
        m=m&(nn>=4); ll=lambda q:-np.bincount(d.rid[m],(y*np.log(q)+(1-y)*np.log(1-q))[m],d.N); a,b=ll(p2),ll(np.clip(q,1e-6,1-1e-6)); k=np.bincount(d.rid[m],minlength=d.N)>0; e=(a-b)[k]; rA,rB=d.rank(lg(p2)),d.rank(L2); h=lambda r,t:100*(np.bincount(d.rid,y*(r<t),d.N)[k]>0).mean(); print(ad,k.sum(),f'log {a[k].mean():.4f}→{b[k].mean():.4f} z {e.mean()/(e.std()/np.sqrt(len(e))):+.1f}',' '.join(f'{t} at ilk ikide: {h(rA,t):.2f}→{h(rB,t):.2f}' for t in (1,2,3,4)),flush=True)
