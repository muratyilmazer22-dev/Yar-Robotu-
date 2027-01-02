import json,numpy as np,collections
S='/tmp/claude-0/s/113190290051/scratchpad/'; pay={(d,c,l):p for d,c,t,l,g,p in json.load(open(S+'havuzlar.json')) if t=="6'LI GANYAN"}; import pickle
L=pickle.load(open(S+'havuzl.pkl','rb'))["6'LI GANYAN"]; md=collections.defaultdict(list); [md[d[:7]].append(p*s) for d,rr,ww,p,s in L]; md={k:np.median(v) for k,v in md.items()}
O=json.load(open(S+'altili_gercek.json')); rng=np.random.default_rng(5); print('altılı',len(O),'ödemesi olan',sum((d,c,s+5) in pay for d,c,s,i,h in O))
O=[x for x in O if (x[0],x[1],x[2]+5) in pay]; P=np.array([pay[d,c,s+5] for d,c,s,i,h in O]); U=np.array([.66/md[d[:7]] for d,*_ in O]); H=np.array([x[4] for x in O],float); D=np.array([x[0] for x in O])
_,g=np.unique(D,return_inverse=True)
def sat(m,j,norm):
    c=H[m,j+1]; y=np.where(H[m,j]==6,P[m]*(U[m] if norm else 1),0.); gg=g[m]; n=gg.max()+1; a,b=np.bincount(gg,y,n),np.bincount(gg,c,n); k=b>0; a,b=a[k],b[k]; r=[a[i].sum()/b[i].sum() for i in rng.integers(0,len(a),(400,len(a)))]; t=np.sort(y)[::-1]
    return f'{y.sum()/c.sum():.2f} [{np.percentile(r,2.5):.2f}-{np.percentile(r,97.5):.2f}] ilk5 hariç {(y.sum()-t[:5].sum())/c.sum():.2f}'
for j,ad in ((0,'100 tek'),(2,'100 iki'),(4,'180 tek'),(6,'180 iki'),(8,'300 tek'),(10,'300 iki'),(12,'600 tek'),(14,'600 iki')):
    print('==',ad)
    for n,m in (('2022-07..2024-06',D<'2024-07'),('2024 2.yarı',(D>='2024-07')&(D<'2025')),('2025',(D>='2025')&(D<'2026')),('2026 (birim 1,25, düzeltmesiz)',D>='2026')):
        print(f'  {n}: altılı {m.sum()} 6/6 {(H[m,j]==6).sum()} (%{100*(H[m,j]==6).mean():.1f}) harcama {H[m,j+1].mean():.0f} dönüş',sat(m,j,n[:4]!='2026'))
m=D>='2026'; y=np.where(H[m,4]==6,P[m],0); print('2026 180 TL tek: tutan ikramiyeler',np.sort(y[y>0])[::-1][:12].round(0),'ortanca',np.median(y[y>0]))
mo=collections.defaultdict(lambda:[0,0.,0]); [ (mo[d[:7]].__setitem__(0,mo[d[:7]][0]+h[5]),mo[d[:7]].__setitem__(1,mo[d[:7]][1]+(p if h[4]==6 else 0)),mo[d[:7]].__setitem__(2,mo[d[:7]][2]+(h[4]==6))) for d,h,p in zip(D,H,P) if d>='2026']
print('aylar 180 TL tek:',' '.join(f'{k[5:]}:{v[1]/v[0]:.2f}({v[2]})' for k,v in sorted(mo.items())))
