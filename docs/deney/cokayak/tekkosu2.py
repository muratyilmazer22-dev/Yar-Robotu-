"""Plase (ilk 2), ikili, sıralı ikili, plase ikili (ilk 3'te ikisi), üçlü: Harville, ikinci ve üçüncü için üs l2,l3 (seçim döneminde bulunur). Kural: olasılık ≥ pm ve olasılık ≥ T × halkın olasılığı."""
import sys; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from hv import *
from multiprocessing import Pool
K=yukle(); A=json.load(open(S+'tekkosu.json')); TUR=('GANYAN','PLASE','İKİLİ','SIRALI İKİLİ','PLASE İKİLİ','ÜÇLÜ BAHİS')
keys=[k for k in A if k[:10]>='2022-07-01' and k in K and len(K[k][0])>=3]
def kazanan(x,nums): # '4/1,9' -> birim sıraları
    return [next((i for i,u in enumerate(nums) if set(u)&set(map(int,filter(None,g.split(','))))),None) for g in x.split('/')]
def H(p,l2,l3):
    n=len(p); a=p**l2; b=p**l3; two=p[:,None]*a[None,:]/(a.sum()-a)[:,None]; np.fill_diagonal(two,0)
    t3=two[:,:,None]*b[None,None,:]/np.maximum(b.sum()-b[:,None]-b[None,:],1e-9)[:,:,None]; i=np.arange(n); t3[:,i,i]=0; t3[i,:,i]=0; return two,t3
def ll(a):
    l2,l3,which,ks=a; s2=s3=0; n2=n3=0
    for k in ks:
        g=K[k]; p=g[1] if which=='p' else g[2]; two,t3=H(np.maximum(p,1e-5)/p.sum(),l2,l3); r=A[k].get('ÜÇLÜ BAHİS') or []; q=A[k].get('SIRALI İKİLİ') or []
        if len(q)==1:
            w=kazanan(q[0][0],g[0])
            if None not in w and w[0]!=w[1]: s2-=np.log(two[w[0],w[1]]+1e-12); n2+=1
        if len(r)==1:
            w=kazanan(r[0][0],g[0])
            if None not in w and len(set(w))==3: s3-=np.log(t3[w[0],w[1],w[2]]/max(two[w[0],w[1]],1e-12)+1e-12); n3+=1
    return which,l2,l3,s2/n2,s3/n3
if __name__=='__main__':
    sel=[k for k in keys if k<'2024-07']; rng=np.random.default_rng(0); sub=[sel[i] for i in rng.permutation(len(sel))[:5000]]
    with Pool(4) as p: R=p.map(ll,[(a,b,w,sub) for w in 'ps' for a,b in ((1.,1.),(.95,.9),(.9,.8),(.85,.7),(.8,.6),(.75,.5),(.7,.4))])
    for r in R: print(r[0],r[1],r[2],round(r[3],4),round(r[4],4))
