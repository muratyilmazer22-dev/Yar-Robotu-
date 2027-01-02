"""Her ayakta 'değerli' atların kutusu: kat (bizim olasılık / halk payı) ≥ T ve olasılık ≥ pm. Ödeme, ayın ortanca birimiyle bugünkü birime çevrilir."""
import sys; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from hv import *
L=pickle.load(open(S+'havuzl.pkl','rb')); rng=np.random.default_rng(3); COEF={"ÇİFTE":None,"3'LÜ GANYAN":.57,"4'LÜ GANYAN":.57,"5'Lİ GANYAN":.56,"6'LI GANYAN":.53}; U={"ÇİFTE":1,"3'LÜ GANYAN":2,"4'LÜ GANYAN":1.75,"5'Lİ GANYAN":1.5,"6'LI GANYAN":1.25}
def boot(rows):
    g=collections.defaultdict(lambda:[0,0.]); 
    for d,n,y in rows: g[d][0]+=n; g[d][1]+=y
    v=np.array(list(g.values())); b=[v[i][:,1].sum()/v[i][:,0].sum() for i in rng.integers(0,len(v),(300,len(v)))]; return np.percentile(b,[2.5,97.5]).round(2)
for t,co in COEF.items():
    md=collections.defaultdict(list)
    for d,rr,ww,pay,s in L[t]: md[d[:7]].append(pay*s)
    md={k:np.median(v) for k,v in md.items()}; print('==',t,len(L[t]))
    for T,pm in ((0,.15),(1.,.10),(1.1,.08),(1.25,.08),(1.5,.08),(1.25,.15)):
        o={'s':[],'d':[]}; hit={'s':0,'d':0}
        for d,rr,ww,pay,s in L[t]:
            m=[(r[1]>=pm)&(r[1]>=T*r[2]) for r in rr]; n=int(np.prod([x.sum() for x in m]))
            if not n or n>2000: continue
            h=all((x&w).any() for x,w in zip(m,ww)); k='s' if d<'2024-07-01' else 'd'; y=(pay if co is None else pay*co/md[d[:7]]) if h else 0.; o[k].append((d,n,y)); hit[k]+=h
        q=[]
        for k in 'sd':
            x=o[k]
            if len(x)<30: q.append('az'); continue
            n=np.array([a[1] for a in x]); y=np.array([a[2] for a in x]); top=np.sort(y)[::-1][:5].sum(); lo,hi=boot(x); q.append(f'oynanan {len(x):5d} ort.tutar {n.mean()*U[t]:6.1f} TL tuttu %{100*hit[k]/len(x):4.1f} dönüş {y.sum()/n.sum():.2f} [{lo}-{hi}] ilk5 hariç {(y.sum()-top)/n.sum():.2f}')
        print(f'kat≥{T} p≥{pm}: seçim {q[0]} | doğr {q[1]}',flush=True)
