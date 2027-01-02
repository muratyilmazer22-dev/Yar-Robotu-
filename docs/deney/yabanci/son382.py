"""v382 kesin ölçüm: 6 tohumlu ağ, yayınlanacak biçim. Ağırlık yalnız seçim döneminde (2023-01..2024-06) bulunur; yayınlanan pay sabittir."""
import sys,os; os.environ['DOGRULA']='1'; os.environ['PRE']='x'; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from yabolc import *
d=Y(S+'w382b'); g=lambda f:np.load(S+f); w=d.won>0; T,N=g('tB.npy'),g(sys.argv[1])
K=d.stack([d.LM,g('kB.npy')],names=['agf','v364']); eK=d.e; z=lambda x:x.mean()/x.std()*len(x)**.5
fit=d.stack([d.LM,T,N],names=['agf','ağaç','ağ']); eF=d.e
yay=d.cen(d.LM)+.35*d.cen(T)+.6*d.cen(N)
lk,rk=d.ll(K),d.rank(K)
for ad,L in (('v364',K),('uyan paylar',fit),('yayınlanan 1/0,35/0,6',yay)):
    l,r=d.ll(L),d.rank(L); o=[]
    for m in (d.sel,d.val):
        h=m[d.rid]&w; q=lk[m]-l[m]; f=lambda k:(100*(r[h]<k).mean(),z((r[h]<k).astype(float)-(rk[h]<k)) if ad!='v364' else 0)
        o.append(f'{m.sum()} koşu log {l[m].mean():.4f} z {z(q) if ad!="v364" else 0:.1f} '+' '.join(f'ilk{k} {f(k)[0]:.2f} (z {f(k)[1]:+.1f})' for k in (1,2,3)))
    print(f'{ad:22}',' | '.join(o))
D2=np.log(np.fromfile(S+'w382k/agf2.f64'))-d.LM
for ad,L,e in (('kisa',K,eK),('hepsi',yay,1.)):
    d.p(L).tofile(f'{S}w382k/{ad}.1.f64'); d.p(L+e*D2).tofile(f'{S}w382k/{ad}.2.f64')
