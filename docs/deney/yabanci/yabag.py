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
CUTS=[f'{y}-{m}-01' for y in range(2022,2027) for m in('01','07')][2:]
UPTO={c:date.fromisoformat(n).toordinal() for c,n in zip(CUTS,CUTS[1:]+['2027-06-01'])}
exec(src)
def load(folder):
    import json
    meta=json.load(open(folder+'/meta.json')); size=np.array(meta['sizes']); start=np.r_[0,np.cumsum(size)]; rows=np.fromfile(folder+'/rows.f64').reshape(-1,len(meta['columns'])).astype('f4'); past=np.fromfile(folder+'/sequences.f32',dtype='f4').reshape(len(rows),8,-1); fin=np.array(meta['finish'])
    h=np.zeros((len(rows),2),'f4')
    for a,b in zip(start[:-1],start[1:]):
        o=np.where(fin[a:b]<90,1-(fin[a:b]-1)/max(1,b-a-1),0.); h[a:b]=((o-o.mean())*2)[:,None]
    if EXTRA: rows=np.hstack([rows,np.load(EXTRA).astype('f4')])
    return dict(meta=meta,size=size,start=start,race=np.repeat(np.arange(len(size)),size),rows=rows,past=np.nan_to_num(past[:,:,1:]),known=past[:,:,0],day=np.array([date.fromisoformat(x).toordinal() for x in meta['dates']]),finish=fin,market=rows[:,0],helper=h)
if __name__=='__main__':
    t=time.time(); S=int(os.environ.get('SEEDS','6'))
    n=len(np.load(W+'/agf.npy')); out=np.zeros(n)
    with get_context('spawn').Pool(4,initializer=setup,initargs=(W,)) as p:
        for i,(ix,v) in enumerate(p.imap_unordered(fit,[(c,s) for c in CUTS[::-1] for s in range(1,S+1)],chunksize=1)):
            out[ix]+=v/S
            if i%8==0: print(i,round(time.time()-t),'sn',flush=True)
    np.save(OUT,out); print('bitti',round(time.time()-t),'sn')
