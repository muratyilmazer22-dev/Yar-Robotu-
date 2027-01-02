"""Çürütme denemeleri: çifte ödemesi ↔ iki ganyanın çarpımı, havuz büyüklüğü (tek biletlik üst sınır), yıllar, yalnız halk, karıştırılmış model."""
import sys; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from hv import *
K=yukle(); R=json.load(open(S+'havuzlar.json')); rng=np.random.default_rng(2); C=[]; oran=[]; ust=collections.defaultdict(list); var=collections.Counter(); tum=collections.Counter()
for d,c,t,last,legs,pay in R:
    if t!='ÇİFTE' or d<'2022-07-01': continue
    a,b=K.get(f'{d}|{c}|{last-1}'),K.get(f'{d}|{c}|{last}')
    if not a or not b: continue
    wa=np.array([bool(set(x)&set(legs[0])) for x in a[0]]); wb=np.array([bool(set(x)&set(legs[1])) for x in b[0]])
    if wa.sum()!=1 or wb.sum()!=1: continue
    oa,ob=a[3][wa][0],b[3][wb][0]; s=a[2][wa][0]*b[2][wb][0]
    if oa and ob: oran.append((d[:4],pay/(oa*ob),pay*s,s))
    ust[d[:4]].append((s,pay)); C.append((d,c,a,b,wa,wb,pay))
o=np.array([x[1:] for x in oran]); y=np.array([x[0] for x in oran])
print('çifte ödemesi / (ganyan×ganyan): ortanca',np.median(o[:,0]).round(2),{k:np.median(o[y==k,0]).round(2) for k in sorted(set(y))})
print('ödeme×halk payı, payın büyüklüğüne göre (küçük havuzda sürprizde düşer):')
for lo,hi in ((.1,1),(.03,.1),(.01,.03),(.003,.01),(.001,.003),(.0003,.001),(0,.0003)):
    print(f'  pay {lo}-{hi}',{k:(int(((y==k)&(o[:,2]>=lo)&(o[:,2]<hi)).sum()),np.median(o[(y==k)&(o[:,2]>=lo)&(o[:,2]<hi),1]).round(2)) for k in('2022','2023','2024','2025','2026')})
for k,v in ust.items(): v=np.array(v); print(k,'en büyük ödemeler',np.sort(v[:,1])[::-1][:8].round(0))
def sonuc(f,ad,T=1.25,pm=.02):
    r=collections.defaultdict(lambda:[0,0.,0])
    for d,c,a,b,wa,wb,pay in C:
        pa,pb=f(a),f(b); P=np.outer(pa,pb); Q=np.outer(a[2],b[2]); m=(P>=pm)&(P>=T*Q); n=m.sum(); h=m[wa][:,wb].any(); k=d[:4]+('a' if d[5:]<'07' else 'b'); 
        for z in (k,'hepsi'): r[z][0]+=n; r[z][1]+=pay*h; r[z][2]+=h
    print(ad,{k:(v[0],round(v[1]/max(1,v[0]),2)) for k,v in sorted(r.items())})
sonuc(lambda x:x[1],'model kat≥1,25 p≥,02')
def karis(x):  # aynı oran dağılımı, atlar karışık: modelin bilgisi silinir
    r=x[1]/x[2]; q=x[2]*rng.permutation(r); return q/q.sum()
sonuc(karis,'KARIŞIK model (sahte)')
for T in (0.,): 
    for pm in (.02,.05,.1,.15): sonuc(lambda x:x[2],f'yalnız halk, pay≥{pm}',0,pm)
