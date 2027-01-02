import json,os,numpy as np
from datetime import date
od=lambda s:date.fromisoformat(s).toordinal()
class D:
    """Ölçüm düzeneği: temel puan + aday sütun. Seçim 2022-07..2024-06, doğrulama 2024-07.."""
    def __init__(s,W,base=None,to='2099-01-01'):
        s.W=W; s.M=M=json.load(open(W+'/meta.json')); s.sz=np.array(M['sizes']); s.st=np.r_[0,np.cumsum(s.sz)]; s.N=len(s.sz); s.rid=np.repeat(np.arange(s.N),s.sz); s.day=np.array([od(x) for x in M['dates']]); w=np.array(M['won'],float); s.won=w/np.maximum(1,np.bincount(s.rid,w,s.N))[s.rid]
        s.agf=np.load(W+'/agf.npy'); s.fin=np.array(M['finish']); s.L=np.log(s.agf) if base is None else base
        a,b,c,d=od('2022-07-01'),od('2024-07-01'),od(to),None; s.sel=(s.day>=a)&(s.day<b); s.val=(s.day>=b)&(s.day<c)
    def col(s,n):
        X=np.memmap(s.W+'/rows.f64',mode='r').view('f8').reshape(-1,len(s.M['columns'])); return np.array(X[:,s.M['columns'].index(n)])
    def cen(s,v):
        v=np.array(v,float); ok=np.isfinite(v); c=np.bincount(s.rid[ok],v[ok],s.N)/np.maximum(1,np.bincount(s.rid[ok],minlength=s.N)); return np.where(ok,v-c[s.rid],0.)
    def p(s,L):
        m=np.maximum.reduceat(L,s.st[:-1]); e=np.exp(L-m[s.rid]); return e/np.add.reduceat(e,s.st[:-1])[s.rid]
    def ll(s,L): return -np.bincount(s.rid,s.won*np.log(np.maximum(s.p(L),1e-12)),s.N)
    def fit(s,V,mask,L=None,lam=1e-6):
        L=s.L if L is None else L; r=mask[s.rid]; V=V[r]; L=L[r]; rid=s.rid[r]; u,g=np.unique(rid,return_inverse=True); n=len(u); y=s.won[r]; b=np.zeros(V.shape[1])
        for _ in range(12):
            q=L+V@b; m=np.full(n,-1e9); np.maximum.at(m,g,q); e=np.exp(q-m[g]); p=e/np.bincount(g,e,n)[g]; G=V.T@(y-p)-lam*b; mu=np.column_stack([np.bincount(g,p*V[:,k],n) for k in range(V.shape[1])]); H=(V*p[:,None]).T@V-mu.T@mu+lam*np.eye(V.shape[1]); db=np.linalg.solve(H,G); b+=db
            if np.abs(db).max()<1e-7: break
        return b,np.sqrt(np.diag(np.linalg.inv(H)))
    def test(s,V,name,quiet=False,ac=bool(os.environ.get('DOGRULA'))):
        V=np.asarray(V,float); V=V[:,None] if V.ndim==1 else V; V=np.column_stack([s.cen(V[:,k]) for k in range(V.shape[1])]); sd=V[s.sel[s.rid]].std(0)+1e-12; V=np.clip(V/sd,-6,6); b,se=s.fit(V,s.sel); g=(s.ll(s.L)-s.ll(s.L+V@b)); gs,gv=g[s.sel],g[s.val]; zs=b/se; zv=gv.mean()/(gv.std()/np.sqrt(len(gv))+1e-12); bv,sv=s.fit(V,s.val)
        h=s.day[s.sel]<od('2023-07-01'); za,zb=[x.mean()/(x.std()/np.sqrt(len(x))+1e-12) for x in (gs[h],gs[~h])]
        if not quiet and not ac: print(f'{name:26s} seçim z {" ".join(f"{z:+.1f}" for z in zs[:6]):8s} kazanç {1e4*gs.mean():6.1f}  iki yarı {za:+.1f} {zb:+.1f}',flush=True)
        elif not quiet: print(f'{name:26s} seçim z {" ".join(f"{z:+.1f}" for z in zs[:6]):8s} kazanç {1e4*gs.mean():6.1f} | doğrulama kazanç {1e4*gv.mean():6.1f} z {zv:+.1f}  (doğr. kendi z {" ".join(f"{z:+.1f}" for z in (bv/sv)[:6])})',flush=True)
        return V@b,zs,zv
    def rank(s,L):
        o=np.lexsort((-L,s.rid)); rk=np.empty(len(L),int); rk[o]=np.arange(len(L))-s.st[s.rid[o]]; return rk
    def cmp(s,A,B,name=''):
        out=[]
        for nm,m in (('seçim',s.sel),)+((('doğrulama',s.val),) if os.environ.get('DOGRULA') else ()):
            a,b=s.ll(A)[m],s.ll(B)[m]; d=a-b; t=f'{nm} n={m.sum()} log {a.mean():.4f}→{b.mean():.4f} z {d.mean()/(d.std()/np.sqrt(len(d))+1e-12):+.1f}'
            ra,rb=s.rank(A),s.rank(B)
            for k in (1,2,3):
                ha=np.bincount(s.rid,(s.won>0)*(ra<k),s.N)[m]>0; hb=np.bincount(s.rid,(s.won>0)*(rb<k),s.N)[m]>0; x,y=(hb&~ha).sum(),(ha&~hb).sum(); t+=f' | ilk-{k} {100*ha.mean():.2f}→{100*hb.mean():.2f} (z {(x-y)/np.sqrt(max(1,x+y)):+.1f})'
            out.append(t)
        print(name+'\n  '+'\n  '.join(out),flush=True)
