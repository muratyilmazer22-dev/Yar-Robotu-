"""Ortak: koşu başına bahis birimleri (eküri tek birim) — p (v380, yalnız geçmişle), s (AGF payı), numaralar."""
import json,os,numpy as np,collections,pickle
S='/tmp/claude-0/s/113190290051/scratchpad/'
def yukle():
    f=S+'hv.pkl'
    if os.path.exists(f): return pickle.load(open(f,'rb'))
    M=json.load(open(S+'work/meta.json')); sz=np.array(M['sizes']); st=np.r_[0,np.cumsum(sz)]; agf=np.load(S+'work/agf.npy'); p=np.fromfile(S+'p_380.f64'); ix={k:i for i,k in enumerate(M['races'])}; K={}
    # p_380.f64 uzunluğu entries ile aynı olmalı
    L=np.load(S+'v380.npy'); m=np.maximum.reduceat(L,st[:-1]); rid=np.repeat(np.arange(len(sz)),sz); e=np.exp(L-m[rid]); p=e/np.add.reduceat(e,st[:-1])[rid]
    for l in open(S+'work/entries.jsonl'):
        e=json.loads(l); i=ix.get(e['key'])
        if i is None: continue
        hs=e['horses']; g={}; q=agf[st[i]:st[i+1]]; q=q/q.sum(); pp=p[st[i]:st[i+1]]
        for j,h in enumerate(hs):
            k=(h.get('owner'),h.get('odds')) if h.get('odds') else ('#',j)
            g.setdefault(k,[[],0.,0.,h.get('odds') or 0]); g[k][0].append(h['number']); g[k][1]+=pp[j]; g[k][2]+=q[j]
        u=sorted(g.values(),key=lambda x:-x[1]); K[e['key']]=([x[0] for x in u],np.array([x[1] for x in u]),np.array([x[2] for x in u]),np.array([x[3] for x in u],float))
    pickle.dump(K,open(f,'wb')); return K
