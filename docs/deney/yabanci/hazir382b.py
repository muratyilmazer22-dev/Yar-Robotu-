"""w382b (kazananı okunmayan koşular çıkarılmış) satırlarını w382 satırlarına koşu + at numarasıyla bağlar; AGF1/AGF2 ve v364 tabanını taşır."""
import numpy as np,json
S='/tmp/claude-0/s/113190290051/scratchpad/'
a,b=(json.load(open(S+w+'/meta.json')) for w in ('w382','w382b'))
at=lambda m:np.r_[0,np.cumsum(m['sizes'])]
import collections
grp=collections.defaultdict(list)
for k in a['races']: d,v,n=k.split('|'); grp[d,n].append((v,k))
N=lambda t: ''.join(c for c in t.lower() if c.isalnum())
def full(key):
    d,v,n=key.split('|'); c=[k for w,k in grp[d,n] if N(w).startswith(N(v))]
    return c[0] if len(c)==1 else key
b['races']=[full(k) for k in b['races']]
A,B=at(a),at(b); where={}
for r,key in enumerate(a['races']):
    for i in range(A[r],A[r+1]): where[key,a['no'][i]]=i
ix=np.array([where.get((key,b['no'][i]),-1) for r,key in enumerate(b['races']) for i in range(B[r],B[r+1])])
print('bağlanmayan at',(ix<0).sum(),'koşu',len(set(b['races'])-set(a['races'])),'çıkan koşu',len(set(a['races'])-set(b['races'])))
g=np.abs(np.load(S+'w382/agf.npy')[ix]-np.load(S+'w382b/agf.npy')); rid=np.repeat(np.arange(len(b['sizes'])),b['sizes']); bad=np.unique(rid[g>1e-6]); print('AGF farklı at',(g>1e-6).sum(),'koşu',len(bad),'en çok',g.max(),[b['races'][i] for i in bad[:5]],[b['races'][i] for i in bad[-3:]])
r=bad[len(bad)//2] if len(bad) else 0; i=np.arange(B[r],B[r+1]); print(np.c_[np.array(b['no'])[i],np.load(S+'w382/agf.npy')[ix[i]].round(4),np.load(S+'w382b/agf.npy')[i].round(4)][:8])
np.save(S+'kB.npy',np.load(S+'js2_kisa.npy')[ix])
for f in ('agf1.f64','agf2.f64'): np.fromfile(S+'work_js/'+f)[ix].tofile(S+'w382b/'+f)
st=json.load(open(S+'work_js/starts.json')); print(type(st),len(st),(list(st.items()) if isinstance(st,dict) else st)[:3])
import os,shutil
os.makedirs(S+'w382k',exist_ok=True); json.dump({**b,'columns':[]},open(S+'w382k/meta.json','w'))
for f in ('agf1.f64','agf2.f64'): shutil.move(S+'w382b/'+f,S+'w382k/'+f)
shutil.copy(S+'work_js/starts.json',S+'w382k/starts.json')
