"""Son biçim: ikincilik hesabı m2, tek kutu ve iki kutu (yalnız ilk 1-2 at ↔ sonraki 1-4 at). argv: gürültü sd (ln olasılık), iki kutu 0/1, çıktı"""
import os,sys; os.environ['MOD']='2'; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from plase7c import *
SD=float(sys.argv[1]); IKI=int(sys.argv[2]); OUT=sys.argv[3]; LI=(96,144,240)
def is3(a):
    i,x=a; d,c,G,w,pay,w6=x; rng=np.random.default_rng(i); Q=[]; w=list(w)
    for g in G:
        p=g[0]*np.exp(SD*rng.standard_normal(len(g[0]))); two=ikin(p/p.sum(),2); t=two+two.T; od=np.argsort(-t.sum(1)); t=t[np.ix_(od,od)]; tot=np.triu(t,1).sum(); Q.append((od,np.array([(tot-np.triu(t[k:,k:],1).sum())/tot for k in range(1,len(od)+1)])))
    full=[q[1] for q in Q]; hw=[z[o] for z,(o,_) in zip(w,Q)]; cnt=lambda H_,sel:int(np.prod([z[:k].sum() for z,k in zip(H_,sel)])); one=kutu(full,LI); r=[]
    for li,(n,v,t) in zip(LI,one): r.append([n,cnt(hw,t),np.exp(v),n,cnt(hw,t),np.exp(v)])
    if IKI:
        B=[x[2] for x in r]
        for j in range(7):
            f=full[j]; rest=full[:j]+full[j+1:]; rh=hw[:j]+hw[j+1:]; lims=set(); plan=[]
            for h in (1,2):
                for h2 in (1,2,3,4):
                    if h+h2>len(f): continue
                    for q,li in enumerate(LI):
                        for fr in (.5,.65,.8):
                            a_,b_=int(li*fr/h),int(li*(1-fr)/h2)
                            if a_ and b_: plan.append((q,h,h2,a_,b_)); lims|={a_,b_}
            lims=sorted(lims); K_=dict(zip(lims,kutu(rest,lims)))
            for q,h,h2,a_,b_ in plan:
                (na,va,ta),(nb,vb,tb)=K_[a_],K_[b_]; val=f[h-1]*np.exp(va)+(f[h+h2-1]-f[h-1])*np.exp(vb)
                if val>B[q]: B[q]=val; r[q][3:]=[na*h+nb*h2,int(hw[j][:h].sum())*cnt(rh,ta)+int(hw[j][h:h+h2].sum())*cnt(rh,tb),val]
    return d,c,pay,r
if __name__=='__main__':
    X=kur()
    with Pool(2) as p: R=p.map(is3,list(enumerate(X)),8)
    pickle.dump(R,open(S+OUT,'wb')); D=np.array([r[0] for r in R]); P=np.array([r[2] for r in R]); Z=np.array([r[3] for r in R],float)
    for q,l in enumerate(LI):
        o=[]
        for m in (D<'2024-07',D>='2024-07',D>='2026'):
            for a in ((0,3) if IKI else (0,)): z=Z[m,q]; o.append(f'{int((z[:,a+1]>0).sum())}/{m.sum()} %{100*(z[:,a+1]>0).mean():.1f} (dediği {100*z[:,a+2].mean():.1f}) öd {(P[m]*z[:,a+1]).sum()/z[:,a].sum():.2f}')
        print(f'sd {SD} iki {IKI} {l}:',' | '.join(o),flush=True)
