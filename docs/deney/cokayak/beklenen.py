"""6'lı geri dönüşünün az oynak tahmini: uygulamanın kutusundaki kombinasyonlarda ortalama (bizim olasılık / halk payı) × .53; gerçekleşen tutma ve ödeme ile yan yana."""
import sys; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from hv import *
exec(open(S+'code/altili_donus.py').read().split("def is_(a)")[0].split("from multiprocessing import Pool")[1])
for B in (100,180,300):
    for ad,f in (('seçim',lambda d:d<'2024-07'),('2024b-25',lambda d:'2024-07'<=d<'2026'),('2026',lambda d:d>='2026')):
        pm=sm=0; e=[]; h=0; n_=0; go=[]; oran=[]
        for d,rr,ww,pay,s in L:
            if not f(d): continue
            n,sel=kutu(rr,int(B/1.25),0); pp=np.prod([r[1][x].sum() for r,x in zip(rr,sel)]); ss=np.prod([r[2][x].sum() for r,x in zip(rr,sel)]); k=np.prod([(r[1][x]/np.maximum(r[2][x],1e-3)).mean() for r,x in zip(rr,sel)]); win=all(w[x].any() for w,x in zip(ww,sel))
            pm+=pp; sm+=ss; e.append(.53*k); h+=win; n_+=1
            if win: go.append(pay*.66/md[d[:7]]/1.25/n); oran.append(pay*s/md[d[:7]])
        print(f'{B} TL {ad}: altılı {n_} bizim dediğimiz %{100*pm/n_:.1f} gerçekleşen %{100*h/n_:.1f} halkın dediği %{100*sm/n_:.1f} | beklenen dönüş ort {np.mean(e):.2f} ortanca {np.median(e):.2f} | gerçekleşen {sum(go)/n_:.2f} | tutanlarda ödeme/adil ortanca {np.median(oran):.2f} ort {np.mean(oran):.2f}',flush=True)
