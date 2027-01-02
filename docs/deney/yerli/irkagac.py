"""Ağaçların çeşitlenmesi: aynı satırlar, farklı kalıplar (derin/sığ, rastgele orman usulü, yalnız son 2 yıl, yalnız aynı ırk, kazanan-ikinci ağırlığı). Yalnız seçim çeyrekleri (2022-07..2024-06).
python irkagac.py <ad>"""
import sys,os,numpy as np,json; S='/tmp/claude-0/s/113190290051/scratchpad/'; W=S+'work380'; AD=sys.argv[1]; TUM=os.environ.get('TUM')
OUTF=f'{S}ic_{AD}{"_tum" if TUM else ""}.npy'
sys.argv=['wf_trees.py',W,OUTF]; sys.path.insert(0,S+'code'); import importlib.util
sp=importlib.util.spec_from_file_location('wf',S+'code/wf_trees.py'); M=importlib.util.module_from_spec(sp); sys.modules['wf']=M; sp.loader.exec_module(M); T=M.T; X=M.X; DR=M.DR; C=T.COLUMN
A=dict(taban={},derin=dict(num_leaves=63,min_data_in_leaf=1500,feature_fraction=.25),sig=dict(num_leaves=4,min_data_in_leaf=400,_r=900),ekstra=dict(extra_trees=True,num_leaves=31,_r=500),dart=dict(boosting='dart',drop_rate=.05,_r=300),yavas=dict(learning_rate=.02,_r=750,feature_fraction=.15,bagging_fraction=.5),
 yeni=dict(_half=540),irk=dict(_breed=3.0),kazanan=dict(_places=()),hepsi5=dict(_places=((2,.5),(3,.25),(4,.12))),agfsiz=dict(_nomarket=True))[AD]
A=dict(A); R=A.pop('_r',300); HALF=A.pop('_half',0); BR=A.pop('_breed',0); PL=A.pop('_places',T.PLACES); NM=A.pop('_nomarket',False)
K=[k for k,c in enumerate(M.CUT) if TUM or c<'2024-07-01']
names=list(C); ar=next((C[n] for n in names if 'arab' in n.lower() or 'breed' in n.lower()),None)
def tree(job):
    k,seed=job; a,b=M.span(k); tr=DR<a; te=(DR>=a)&(DR<b); g=T.RACE[tr]; n=int(g[-1])+1; off=T.MARKET[tr]; y=T.Y[tr]; fin=T.FINISH[tr]; w0=np.ones(tr.sum())
    if HALF: w0=.5**((a-DR[tr])/HALF); w0/=w0.mean()
    pl=[]
    for place,share in PL:
        left=np.where(fin>=place)[0]; hit=(fin[left]==place).astype(float); tot,size=np.bincount(g[left],hit,n)[g[left]],np.bincount(g[left],minlength=n)[g[left]]; keep=(tot>0)&(size>2); pl.append((left[keep],(hit/np.maximum(tot,1))[keep],share))
    def fit(w):
        def obj(pred,_):
            s=pred+off; p=T.softmax(s,g,n); gr,h=p-y,p*(1-p)
            for l,t,sh in pl: p=T.softmax(s[l],g[l],n); gr[l]+=sh*(p-t); h[l]+=sh*p*(1-p)
            return gr*w,np.maximum(h*w,1e-6)
        return __import__('lightgbm').train(dict(T.TREES,**dict(A,seed=seed,objective=obj)),__import__('lightgbm').Dataset(X[tr][:,M.TC],label=y),num_boost_round=R)
    if BR:
        v=np.zeros(te.sum()); z=X[:,ar]
        for val in np.unique(z): 
            m=fit(np.where(z[tr]==val,BR,1.)); i=z[te]==val; v[i]=m.predict(X[te][i][:,M.TC],num_threads=1)
        return k,np.where(te)[0],v
    return k,np.where(te)[0],fit(w0).predict(X[te][:,M.TC],num_threads=1)
if __name__=='__main__':
    from multiprocessing import Pool; import time; t=time.time(); out=np.zeros(len(X)); SD=int(os.environ.get('SEEDS','2'))
    if BR: print('ırk sütunu',ar and names[ar],np.unique(X[:,ar])[:5])
    with Pool(int(os.environ.get('P','3'))) as p:
        for k,r,v in p.imap_unordered(tree,[(k,s) for k in K[::-1] for s in range(SD)],chunksize=1): out[r]+=v/SD
    np.save(OUTF,out); print(AD,'bitti',round(time.time()-t),'sn',flush=True)
