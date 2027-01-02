"""Çifte kutusu: her iki koşuda olasılığı ≥ pm ve halk payının ≥ T katı olan atlar. Erken AGF, zorluk, gün sonuçları, havuz etkisi."""
import sys; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from hv import *
M=json.load(open(S+'work/meta.json')); sz=np.array(M['sizes']); st=np.r_[0,np.cumsum(sz)]; ix={k:i for i,k in enumerate(M['races'])}; no=json.load(open(S+'numaralar.json')); own=[None]*len(sz)
K=yukle(); ok=np.load(S+'ikiagf_yerli.npz')['ok']; rng=np.random.default_rng(6)
F={a:(np.fromfile(S+f'p_{a}.f64'),np.fromfile(S+f'agf_{a}.f64')) for a in('gec','erken')}
def birim(key,a):
    i=ix[key]; n=no[str(i)]; p,q=F[a]; p=dict(zip(n,p[st[i]:st[i+1]])); q=dict(zip(n,q[st[i]:st[i+1]])); g=K[key][0]; return g,np.array([sum(p[x] for x in u) for u in g]),np.array([sum(q[x] for x in u) for u in g])
R=[r for r in json.load(open(S+'havuzlar.json')) if r[2]=='ÇİFTE' and r[0]>='2022-07-01' and f'{r[0]}|{r[1]}|{r[3]-1}' in ix and f'{r[0]}|{r[1]}|{r[3]}' in ix]
B={a:[(birim(f'{d}|{c}|{l-1}',a),birim(f'{d}|{c}|{l}',a)) for d,c,t,l,w,p in R] for a in('gec','erken')}
W=[[np.array([bool(set(x)&set(wl)) for x in b[0]]) for b,wl in zip(B['gec'][k],r[4])] for k,r in enumerate(R)]; D=np.array([r[0] for r in R]); P=np.array([r[5] for r in R])
iki=np.array([ok[ix[f'{d}|{c}|{l-1}']] and ok[ix[f'{d}|{c}|{l}']] for d,c,t,l,w,p in R])
def oyna(a,T,pm,havuz=0,bahis=1):
    n=np.zeros(len(R)); y=np.zeros(len(R))
    for k,(b,w) in enumerate(zip(B[a],W)):
        m=[(x[1]>=pm)&(x[1]>=T*x[2]) for x in b]; n[k]=m[0].sum()*m[1].sum()
        if n[k] and (m[0]&w[0]).any() and (m[1]&w[1]).any():
            y[k]=P[k]
            if havuz: s=.75/P[k]; y[k]=.75*(havuz+bahis*n[k])/(havuz*s+bahis)
    return n,y
def ozet(n,y,m,ad):
    m=m&(n>0); _,g=np.unique(D[m],return_inverse=True); a,b=np.bincount(g,y[m]),np.bincount(g,n[m]); r=[a[i].sum()/b[i].sum() for i in rng.integers(0,len(a),(400,len(a)))]; print(f'{ad}: çifte {m.sum()} kombinasyon {n[m].mean():.1f} tuttu %{100*(y[m]>0).mean():.1f} dönüş {y[m].sum()/n[m].sum():.2f} [{np.percentile(r,2.5):.2f}-{np.percentile(r,97.5):.2f}]',flush=True)
v=D>='2024-07'
for T,pm in ((1.,.10),(1.,.08),(1.1,.08)):
    print(f'### kat≥{T} p≥{pm}'); n,y=oyna('gec',T,pm); ozet(n,y,~v,'seçim'); ozet(n,y,v,'doğrulama'); ozet(n,y,v&iki,'doğr., iki AGF olan koşular, son AGF'); n1,y1=oyna('erken',T,pm); ozet(n1,y1,v&iki,'doğr., aynı koşular, ~107 dk ERKEN AGF')
    fav=np.array([max(b[0][1])*max(b[1][1]) for b in B['gec']]); q=np.quantile(fav[v],[1/3,2/3]); [ozet(n,y,v&x,z) for z,x in (('zor çifte',fav<q[0]),('orta',(fav>=q[0])&(fav<q[1])),('kolay',fav>=q[1]))]
n,y=oyna('gec',1.,.10); print('yarı yıllar',{h:round(y[m].sum()/n[m].sum(),2) for h in sorted({d[:4]+('a' if d[5:7]<'07' else 'b') for d in D}) for m in [np.array([d[:4]+('a' if d[5:7]<'07' else 'b')==h for d in D])]})
days=sorted(set(D[v])); gi={d:i for i,d in enumerate(days)}; g=np.array([gi[d] for d in D[v]]); net=np.bincount(g,(y-n)[v]); cost=np.bincount(g,n[v]); hit=np.bincount(g,(y>0)[v]); cum=np.cumsum(net); print('gün',len(days),'günlük tutar ort',cost.mean().round(1),'artıda biten gün %',(100*(net>0).mean()).round(0),'hiç tutmayan gün %',(100*(hit==0).mean()).round(0),'günde tutan çifte',hit.mean().round(2),'en kötü gün',net.min().round(0),'en büyük düşüş',(np.maximum.accumulate(cum)-cum).max().round(0),'toplam',cum[-1].round(0))
mo=collections.defaultdict(lambda:[0,0]); [ (mo[d[:7]].__setitem__(0,mo[d[:7]][0]+a),mo[d[:7]].__setitem__(1,mo[d[:7]][1]+b)) for d,a,b in zip(D[v],y[v],n[v])]; r=[a/b for a,b in mo.values() if b>50]; print('ay',len(r),'artıda',sum(x>1 for x in r),'en kötü',round(min(r),2)); z=(y>0)[v&(n>0)]; L=0;M_=0
for x in z: L=0 if x else L+1; M_=max(M_,L)
print('en uzun boş çifte dizisi',M_)
for hz in (5000,10000,30000):
    for bh in (1,5,10,25): n2,y2=oyna('gec',1.,.10,hz,bh); m=v&(n2>0); print(f'havuz {hz} TL, kombinasyon başına {bh} TL: dönüş {y2[m].sum()/n2[m].sum():.2f}',end=' · ')
    print()
