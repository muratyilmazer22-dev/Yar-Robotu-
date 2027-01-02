"""v377 gidişat ağı, altı ayda bir; sonraki altı ayın puanı. python wf_net.py <work> <çıktı.npy> [ek.npy]  (train_net.fit'in aynısı + tahmin)"""
import sys,os,re,numpy as np,time
from multiprocessing import get_context
W,OUT=sys.argv[1:3]; EXTRA=sys.argv[3] if len(sys.argv)>3 else None
src=open('/home/user/Yar-Robotu-/scripts/long-history/train_net.py').read()
# eğitimden sonra: kesimden sonraki 6 ayın puanı da hesaplanır
a=src.index('    tail = np.arange(len(races) - CHECKED'); b=src.index('def pack(layer)')
src=src[:a]+'''    fut=np.flatnonzero((data["day"]>=date.fromisoformat(cut).toordinal())&(data["day"]<UPTO[cut])); res=[]
    full=np.clip((data["rows"]-center.astype("f4"))/spread.astype("f4"),-5,5); cf=np.minimum(FIELD,data["size"][fut]); mf=np.arange(FIELD)[None]<cf[:,None]; ix=np.where(mf,data["start"][fut][:,None]+slots,0); pj=jax.jit(lambda t,s,n,r:net(weights,t,s,n,r,key,False))
    for i in range(0,len(fut),256):
        j=ix[i:i+256]; res.append(np.asarray(pj(full[j],past[j],known[j],mf[i:i+256].astype("f4"))))
    o=np.concatenate(res); return ix[mf],o[mf]

'''+src[b:]
src=src.replace('if __name__ == "__main__":\n    main()','')
from datetime import date
CUTS=['2022-07-01','2023-01-01','2023-07-01','2024-01-01']
UPTO={c:date.fromisoformat(n).toordinal() for c,n in zip(CUTS,CUTS[1:]+['2024-07-01'])}
exec(src)
_load=load
def load(folder):
    import json
    meta=json.load(open(folder+'/meta.json')); rated=[meta['columns'].index(f'rating:{n}') for n in meta['ratings']]+[meta['columns'].index('rating:total')]
    f=folder+'/ratings.f64'
    if not os.path.exists(f): np.load(folder+'/ratings.npy').astype(float).tofile(f)
    d=_load(folder)
    if EXTRA: d['rows']=np.hstack([d['rows'],np.load(EXTRA).astype('f4')])
    return d
if __name__=='__main__':
    t=time.time(); S=int(os.environ.get('SEEDS','6'))
    if not os.path.exists(W+'/ratings.f64'): np.load(W+'/ratings.npy').astype(float).tofile(W+'/ratings.f64')
    n=os.path.getsize(W+'/ratings.f64')//8//np.load(W+'/ratings.npy').shape[1]; out=np.zeros(n)
    with get_context('spawn').Pool(4,initializer=setup,initargs=(W,)) as p:
        for i,(ix,v) in enumerate(p.imap_unordered(fit,[(c,s) for c in CUTS[::-1] for s in range(1,S+1)],chunksize=1)):
            out[ix]+=v/S
            if i%8==0: print(i,round(time.time()-t),'sn',flush=True)
    np.save(OUT,out); print('bitti',round(time.time()-t),'sn')
