"""Rakip ağı: gidişat ağının aynısı, ama alan ortalaması yerine at rakiplerine tek tek bakar (2 başlı dikkat). python ag_rakip.py <tür> <çıktı> ; yalnız seçim dönemi kesimleri."""
import sys,os; OUT=sys.argv[-1]; W='/tmp/claude-0/s/113190290051/scratchpad/work380'
K='/tmp/claude-0/s/113190290051/scratchpad/code/wf_net.py'; s=open(K).read(); sys.argv=['x',W,OUT]
OLD_F="        top = drop(e, act(line(p[\"h2\"], jnp.concatenate([horse, jnp.broadcast_to(field, horse.shape)], -1))), DROP, on)\n"
NEW_F='''        Q=line(p["aq"],horse).reshape(*horse.shape[:-1],2,12); KK=line(p["ak"],horse).reshape(*horse.shape[:-1],2,12); VV=line(p["av"],horse).reshape(*horse.shape[:-1],2,16)
        g=jnp.einsum('...ihd,...jhd->...hij',Q,KK)/12**.5; rv=runs[...,0][...,None,None,:]; oz=jnp.eye(runs.shape[-2]) if KENDISIZ else 0.
        w=jax.nn.softmax(jnp.where((rv>0)&(oz<1),g,-1e9),-1); at=jnp.einsum('...hij,...jhd->...ihd',w,VV).reshape(*horse.shape[:-1],32)
        horse2=horse+line(p["ao"],drop(jax.random.fold_in(e,1),at,DROP,on))
        top = drop(e, act(line(p["h2"], jnp.concatenate([horse2, jnp.broadcast_to(field, horse.shape)], -1))), DROP, on)
'''
s=s.replace("exec(src)","src=src.replace(OLD_F,NEW_F).replace('ax=layer(keys[7], START_WIDTH, 2))','ax=layer(keys[7], START_WIDTH, 2), aq=layer(keys[8],HORSE,24), ak=layer(keys[9],HORSE,24), av=layer(keys[10],HORSE,32), ao=empty(32,HORSE))'); assert 'aq=layer' in src and 'KENDISIZ' in src\nexec(src)",1)
s=s.replace("CUTS=[f'{y}-{m}-01' for y in range(2022,2027) for m in('01','07')][1:]","CUTS=['2022-07-01','2023-01-01','2023-07-01','2024-01-01']").replace("CUTS[1:]+['2027-06-01']","CUTS[1:]+['2024-07-01']")
KENDISIZ=os.environ['TUR']=='kendisiz'
print('tür kendisiz' if KENDISIZ else 'tür rakip',flush=True)
exec(compile(s,'ag_rakip','exec'))
