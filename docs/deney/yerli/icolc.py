"""Ağaç kalıpları: yalnız seçim; v380 içindeki ağacın yerine / yanına."""
import sys,os,json; import numpy as np; S='/tmp/claude-0/s/113190290051/scratchpad/'; sys.path.insert(0,S+'code'); from ortak import *
B=json.load(open(S+'work380/meta.json')); A=json.load(open(S+'work/meta.json')); sb=np.r_[0,np.cumsum(B['sizes'])]; ix={k:i for i,k in enumerate(B['races'])}; tk=np.concatenate([np.arange(sb[ix[k]],sb[ix[k]+1]) for k in A['races']])
d=D(S+'work',np.load(S+'v380.npy')); z0=d.cen(np.load(S+'t380.npz')['trees'][tk]); n0=d.cen(np.load(S+'n380.npy')[tk]); base=d.L-.5*z0
for a in sys.argv[1:]:
    f=S+f'ic_{a}.npy'
    if not os.path.exists(f): continue
    z=d.cen(np.load(f)[tk]); print('==',a,'ilinti',np.corrcoef(z[d.sel[d.rid]],z0[d.sel[d.rid]])[0,1].round(3)); d.cmp(np.log(d.agf)+z0,np.log(d.agf)+z,'yalnız ağaç (canlı → yeni)'); d.cmp(d.L,base+.5*z,'yerine'); d.cmp(d.L,base+.25*z0+.25*z,'yarı yarıya'); d.test(z-z0,'fark')
