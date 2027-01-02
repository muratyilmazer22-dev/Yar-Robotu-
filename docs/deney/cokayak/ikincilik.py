"""İkinci gelme: birinci çıktıktan sonra kalanlar arasında güç = a·ln p + b·ln s + c·(eküri/…yok). Hangi bilgi ikinciliği ayrıca açıklar? Seçimde oturt, doğrulamada log kaybı ve ilk 2 kapsamı."""
import sys,os; os.environ['DOGRULA']='1'; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from hv import *; from tekkosu2 import kazanan
from scipy.optimize import minimize
M=json.load(open(S+'work/meta.json')); sz=np.array(M['sizes']); st=np.r_[0,np.cumsum(sz)]; ix={k:i for i,k in enumerate(M['races'])}; no=json.load(open(S+'numaralar.json')); A=json.load(open(S+'tekkosu.json')); K=yukle()
def topla(f):
    X=[];g=[];y=[];n=0
    for k,v in A.items():
        if not f(k) or k not in K or 'SIRALI İKİLİ' not in v or len(v['SIRALI İKİLİ'])!=1: continue
        u=K[k]; w=kazanan(v['SIRALI İKİLİ'][0][0],u[0])
        if None in w or w[0]==w[1] or len(u[0])<3: continue
        p=np.maximum(u[1],1e-5); s=np.maximum(u[2],1e-5); m=np.arange(len(p))!=w[0]; lp,ls=np.log(p),np.log(s); F=np.column_stack([lp,ls,lp*np.log(len(p)/10),lp*(p[w[0]]-.3),np.maximum(lp+3.5,0)]); X.append(F[m]); g+= [n]*m.sum(); y.append(np.flatnonzero(np.arange(len(p))[m]==w[1])[0]+sum(len(x) for x in X[:-1]) if False else None); 
        yy=np.zeros(m.sum()); yy[np.flatnonzero(np.arange(len(p))[m]==w[1])[0]]=1; y[-1]=yy; n+=1
    return np.vstack(X),np.array(g),np.concatenate(y)>0,n
a=topla(lambda k:'2022-07'<=k<'2024-07'); b=topla(lambda k:k>='2024-07'); print(a[3],b[3])
def nll(w,D,c,gr=False):
    X,g,y,n=D; e=X[:,c]@w; mx=np.maximum.reduceat(e,np.flatnonzero(np.r_[1,np.diff(g)])); q=np.exp(e-mx[g]); q/=np.bincount(g,q)[g]; l=-np.log(q[y]).mean(); return (l,-(X[:,c][y].sum(0)-(q[:,None]*X[:,c]).sum(0))/n)
for ad,c in (('p',[0]),('p+s',[0,1]),('p+alan',[0,2]),('p+birincinin gücü',[0,3]),('p+kırık',[0,4]),('hepsi',[0,1,2,3,4])):
    r=minimize(lambda w:nll(w,a,c),np.r_[.8,np.zeros(len(c)-1)],jac=True,method='BFGS'); print(ad,r.x.round(3),'seçim',round(r.fun,5),'doğr',round(nll(r.x,b,c)[0],5))
