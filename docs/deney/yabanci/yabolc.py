"""Yabancı ölçüm: seçim 2023-01..2024-06, doğrulama 2024-07.. Katman ağırlıkları yalnız seçimde bulunur."""
import sys,os,json,pickle,numpy as np
sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from ortak import D,od
S='/tmp/claude-0/s/113190290051/scratchpad/'; W=os.environ.get('W',S+'work_y'); PRE=os.environ.get('PRE','y')
class Y(D):
    def __init__(s,W=W,a='2023-01-01',b='2024-07-01',c='2027-06-01'):
        super().__init__(W); s.sel=(s.day>=od(a))&(s.day<od(b)); s.val=(s.day>=od(b))&(s.day<od(c)); s.LM=np.log(s.agf)
    def stack(s,cols,mask=None,show=True,names=None):
        V=np.column_stack([s.cen(c) for c in cols]); b,se=s.fit(V,s.sel if mask is None else mask,L=np.zeros(len(s.LM)),lam=1e-6)
        if show: print('  ağırlık',' '.join(f'{n}={x:.3f}±{e:.3f}' for n,x,e in zip(names or range(len(b)),b,se)))
        s.e=float(b[0]); return V@b
if __name__=='__main__':
    os.environ['DOGRULA']='1'; A_=os.environ.get('DONEM','2023-01-01 2024-07-01 2027-06-01').split(); d=Y(W,*A_); print(d.N,'koşu, seçim',d.sel.sum(),'doğrulama',d.val.sum())
    g=lambda f:np.load(S+PRE+f[1:]) if os.path.exists(S+PRE+f[1:]) else None
    A=d.stack([d.LM],names=['agf']); K=g('y_kisa.npy'); T=g('y_agac.npy'); N=g('y_ag.npy'); R=g('y_dogru.npy'); P={'agf':A}; E={'agf':d.e}
    d.cmp(d.LM,A,'AGF → üslü AGF')
    base=A
    if K is not None: base=P['kisa']=d.stack([d.LM,K],names=['agf','kisa']); E['kisa']=d.e; d.cmp(A,base,'üslü AGF → v364 tarifi')
    if R is not None: P['dogru']=d.stack([d.LM,R],names=['agf','doğrusal']); E['dogru']=d.e; d.cmp(base,P['dogru'],'v364 tarifi → doğrusal')
    if T is not None: P['agac']=d.stack([d.LM,T],names=['agf','ağaç']); E['agac']=d.e; d.cmp(base,P['agac'],'v364 tarifi → uzun ağaç')
    if N is not None: P['ag']=d.stack([d.LM,N],names=['agf','ağ']); E['ag']=d.e; d.cmp(base,P['ag'],'v364 tarifi → ağ')
    if N is not None and T is not None: P['hepsi']=d.stack([d.LM,T,N]+([R] if R is not None else []),names=['agf','ağaç','ağ','doğrusal']); E['hepsi']=d.e; d.cmp(base,P['hepsi'],'v364 tarifi → hepsi')
    np.savez(S+PRE+'_p.npz',**P); json.dump(E,open(S+PRE+'_e.json','w'))
