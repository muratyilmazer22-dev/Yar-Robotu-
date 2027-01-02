"""6'lının birim fiyatı hangi gün değişti: ödeme×halk payının haftalık ortancası ve kesinlik: 1,25 TL (2026) ile aynı dağılan pay (~%53) varsayılınca eski birimler."""
import sys; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from hv import *
L=pickle.load(open(S+'havuzl.pkl','rb')); 
for t in ("6'LI GANYAN","5'Lİ GANYAN"):
    w=collections.defaultdict(list)
    for d,rr,ww,pay,s in L[t]: w[d[:7]].append(pay*s)
    print(t,'dağılan pay %53 ise birim:',' '.join(f'{k[2:]}:{np.median(v)/.53:.2f}' for k,v in sorted(w.items())))
x=[(pay,d) for d,rr,ww,pay,s in L["6'LI GANYAN"]]
for y in ('2022','2023','2024','2025','2026'): v=np.array([a for a,d in x if d[:4]==y]); print(y,'en küçük ödemeler',np.sort(v)[:8],'ortanca',np.median(v).round(0),'67.000 TL üstü',(v>67000).sum(),'/',len(v))
