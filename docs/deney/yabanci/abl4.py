"""Uygulama satırları (w382): v364 tarifine karşı. DOGRULA bölümü: 2024-07.."""
import sys,os; os.environ['DOGRULA']='1'; os.environ['PRE']='x'; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from yabolc import *
d=Y(S+'w382'); g=lambda f:np.load(S+f); w=d.won>0; K=d.stack([d.LM,g('js2_kisa.npy')],show=False); lk=d.ll(K); rk=d.rank(K); z=lambda x:x.mean()/x.std()*len(x)**.5
def sat(ad,cols,show=False):
    L=d.stack([d.LM]+cols,show=show); l=d.ll(L); r=d.rank(L); o=[]
    for m in (d.sel,d.val):
        h=m[d.rid]&w; t=lambda x,k:100*(x[h]<k).mean(); q=lk[m]-l[m]; a=(r[h]<1).astype(float)-(rk[h]<1); b=(r[h]<3).astype(float)-(rk[h]<3)
        o.append(f'z {z(q):5.1f} ilk1 {t(r,1):.2f} ({z(a):+.1f}) ilk3 {t(r,3):.2f} ({z(b):+.1f})')
    print(f'{ad:26}',' | '.join(o),flush=True); return L
if __name__=='__main__':
    for m in (d.sel,d.val): h=m[d.rid]&w; print('v364',m.sum(),round(100*(rk[h]<1).mean(),2),round(100*(rk[h]<3).mean(),2))
    T=g('tJ.npy'); sat('ağaç',[T]); R=g('lJ.npy') if os.path.exists(S+'lJ.npy') else None
    if R is not None: sat('ağaç+doğrusal',[T,R],True)
    for f in ('nJ.npy','nJ6.npy'):
        if os.path.exists(S+f): N=g(f); sat(f+' ağ',[N]); sat(f+' ağaç+ağ',[T,N],True); sat(f+' hepsi',[T,R,N],True)
