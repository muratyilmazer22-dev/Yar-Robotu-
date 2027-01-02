import sys; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from ortak import *
S='/tmp/claude-0/s/113190290051/scratchpad/'; d=D(S+'work',np.load(S+'v380.npy')); z=np.load(S+'ikiagf_yerli.npz'); k=z['ok'][d.rid]; f=np.where(k,z['l1']-z['l2'],0.)
L1=d.L+.85*f; d.p(L1).tofile(S+'p_erken.f64'); a=np.where(k,np.exp(z['l1']),d.agf/np.bincount(d.rid,d.agf,d.N)[d.rid]); a.tofile(S+'agf_erken.f64'); d.p(d.L).tofile(S+'p_gec.f64'); (d.agf/np.bincount(d.rid,d.agf,d.N)[d.rid]).tofile(S+'agf_gec.f64'); print('iki AGF',z['ok'].mean(),'ort |fark|',np.abs(f[k]).mean())
