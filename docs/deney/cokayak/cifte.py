import sys; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from hv import *
K=yukle(); R=json.load(open(S+'havuzlar.json')); rng=np.random.default_rng(1); C=[]
for d,c,t,last,legs,pay in R:
    if t!='ÇİFTE' or d<'2022-07-01': continue
    a,b=K.get(f'{d}|{c}|{last-1}'),K.get(f'{d}|{c}|{last}')
    if not a or not b: continue
    wa=[bool(set(x)&set(legs[0])) for x in a[0]]; wb=[bool(set(x)&set(legs[1])) for x in b[0]]
    P=np.outer(a[1],b[1]).ravel(); Q=np.outer(a[2],b[2]).ravel(); W=np.outer(wa,wb).ravel(); G=(np.outer(1/np.maximum(a[3],1.01),1/np.maximum(b[3],1.01))).ravel()
    C.append((d,P,Q,W,pay,G))
print('çifte',len(C)); D=np.concatenate([np.full(len(x[1]),x[0]) for x in C]); N=np.concatenate([np.full(len(x[1]),i) for i,x in enumerate(C)]); P,Q,W=[np.concatenate([x[k] for x in C]) for k in (1,2,3)]; Y=W*np.concatenate([np.full(len(x[1]),x[4]) for x in C])
sel=D<'2024-07-01'; val=~sel; days=np.array([x[0] for x in C])
def ozet(m,ad):
    if m.sum()<50: return f'{ad}: az'
    y=Y[m]; g=np.bincount(N[m],y-1,len(C)); n=np.bincount(N[m],minlength=len(C)); gd=collections.defaultdict(lambda:[0,0]); 
    for i in np.nonzero(n)[0]: gd[days[i]][0]+=g[i]+n[i]; gd[days[i]][1]+=n[i]
    v=np.array(list(gd.values())); b=[(lambda r:r[:,0].sum()/r[:,1].sum())(v[rng.integers(0,len(v),len(v))]) for _ in range(300)]; top=np.sort(y)[::-1]
    return f'{ad}: bahis {m.sum():6d} tuttu %{100*(y>0).mean():4.1f} dönüş {y.mean():.3f} [{np.percentile(b,2.5):.2f}-{np.percentile(b,97.5):.2f}] en büyük 5 hariç {(y.sum()-top[:5].sum())/len(y):.3f}'
print('hepsi',ozet(sel,'seçim'),'|',ozet(val,'doğr'))
for pm in (.01,.02,.04,.08):
    for T in (1.,1.25,1.5,1.75,2.,2.5,3.):
        m=(P>=pm)&(P>=T*Q); print(f'p≥{pm} kat≥{T}',ozet(m&sel,'seçim'),'|',ozet(m&val,'doğr'),flush=True)
