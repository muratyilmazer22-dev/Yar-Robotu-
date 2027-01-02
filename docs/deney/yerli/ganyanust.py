exec(open('/tmp/claude-0/s/113190290051/scratchpad/olc.py').read())
o=np.array([x if x else np.nan for x in d.M['odds']],float); ok=np.isfinite(o)&(o>=1); full=np.bincount(d.rid,ok,d.N)==d.sz; print('oranı tam koşu',full.mean().round(3))
g=np.where(ok,-np.log(np.maximum(o,1.01)),0); m=full[d.rid]; v=d.cen(g)-d.cen(np.log(d.agf)); v=np.where(m,v,0)
x,zs,zv=d.test(v,'ganyan − AGF farkı'); d.cmp(d.L,d.L+x,'v380 → v380 + kapanış ganyanı')
b,_=d.fit(np.column_stack([v]),d.sel); print('pay',b)
# gürültülü (erken) oran: farkın bir bölümü görünüyorsa
for r in (.25,.5,.75):
    rng=np.random.default_rng(1); n=v*r+rng.normal(0,1,len(v))*v[m].std()*np.sqrt(r*(1-r)); x,_,_=d.test(n,f'erken oran ({r:.2f})')
