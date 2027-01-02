"""Farklı ağaç kalıplarının ortalaması: canlı ağacın yerine / yanına, yalnız seçim."""
import sys,os,json; import numpy as np; S='/tmp/claude-0/s/113190290051/scratchpad/'; sys.path.insert(0,S+'code'); from ortak import *
B=json.load(open(S+'work380/meta.json')); A=json.load(open(S+'work/meta.json')); sb=np.r_[0,np.cumsum(B['sizes'])]; ix={k:i for i,k in enumerate(B['races'])}; tk=np.concatenate([np.arange(sb[ix[k]],sb[ix[k]+1]) for k in A['races']])
d=D(S+'work',np.load(S+'v380.npy')); z0=d.cen(np.load(S+'t380.npz')['trees'][tk]); base=d.L-.5*z0; Z={a:d.cen(np.load(S+f'ic_{a}.npy')[tk]) for a in ('sig','yavas','ekstra','yeni','hepsi5','derin') if os.path.exists(S+f'ic_{a}.npy')}; print(list(Z))
m=np.mean(list(Z.values()),0); print('ilinti',np.corrcoef(m[d.sel[d.rid]],z0[d.sel[d.rid]])[0,1].round(3))
d.cmp(np.log(d.agf)+z0,np.log(d.agf)+m,'yalnız ağaç: canlı → altı kalıbın ortalaması'); d.cmp(d.L,base+.5*m,'v380: ağacın yerine ortalama'); d.cmp(d.L,base+.25*z0+.25*m,'yarı yarıya'); d.test(m-z0,'fark'); d.test(np.std([z/ z[d.sel[d.rid]].std() for z in Z.values()],0),'kalıplar arası anlaşmazlık'); d.test(m,'fazladan ağaç payı')
