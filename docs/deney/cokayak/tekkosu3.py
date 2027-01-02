"""Kurallar: olasılık ≥ pm, olasılık ≥ T × halk. l2=.8, l3=.7. Birim 1 TL varsayımı ayrıca sınanır (ödeme×halk olasılığı)."""
import sys; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); import tekkosu2 as t2; from tekkosu2 import *
TT=(0,1.,1.1,1.25); PM={'GANYAN':(.08,.15,.3),'PLASE':(.2,.35,.5),'İKİLİ':(.04,.08,.15),'SIRALI İKİLİ':(.02,.05,.1),'PLASE İKİLİ':(.08,.15,.25),'ÜÇLÜ BAHİS':(.005,.015,.04)}
def one(ks):
    out=[]
    for k in ks:
        g=K[k]; n=len(g[0]); P=H(g[1]/g[1].sum(),.8,.7); Q=H(np.maximum(g[2],1e-5)/g[2].sum(),.8,.7); iu=np.triu_indices(n,1)
        def olas(X,p): 
            two,t3=X; s=two+two.T; pair3=(t3.sum(2)+t3.sum(1)+t3.sum(0)); pair3=pair3+pair3.T
            return {'GANYAN':p/p.sum(),'PLASE':two.sum(1)+two.sum(0),'İKİLİ':np.triu(s,1),'SIRALI İKİLİ':two,'PLASE İKİLİ':np.triu(pair3,1),'ÜÇLÜ BAHİS':t3}
        a,b=olas(P,g[1]),olas(Q,g[2])
        for t in TUR:
            r=A[k].get(t)
            if not r: continue
            wins=[]; bad=False
            for x,pay in r:
                w=kazanan(x,g[0])
                if None in w or len(set(w))<len(w): bad=True; break
                if t in('İKİLİ','PLASE İKİLİ'): w=sorted(w)
                wins.append((tuple(w),pay))
            if bad: continue
            rec=[k[:10],t,[]]; 
            for T in TT:
                for pm in PM[t]:
                    m=(a[t]>=pm)&(a[t]>=T*b[t]); rec[2].append((int(m.sum()),sum(pay for w,pay in wins if m[w]),sum(bool(m[w]) for w,pay in wins)))
            rec.append([pay*b[t][w] for w,pay in wins]); out.append(rec)
    return out
if __name__=='__main__':
    with Pool(4) as p: R=[x for o in p.imap(one,[keys[i::48] for i in range(48)]) for x in o]
    pickle.dump(R,open(S+'tekkosu3.pkl','wb')); rng=np.random.default_rng(1)
    for t in TUR:
        r=[x for x in R if x[1]==t]; D=np.array([x[0] for x in r]); Z=np.array([x[2] for x in r],float); ps=collections.defaultdict(list); [ps[x[0][:4]].extend(x[3]) for x in r]
        print('==',t,len(r),'ödeme×halk ortanca',{y:round(float(np.median(v)),2) for y,v in sorted(ps.items())})
        j=0
        for T in TT:
            for pm in PM[t]:
                q=[]
                for m in (D<'2024-07',D>='2024-07'):
                    n,y,h=Z[m,j,0],Z[m,j,1],Z[m,j,2]; _,g=np.unique(D[m],return_inverse=True); a,b=np.bincount(g,y),np.bincount(g,n); rr=[a[i].sum()/max(b[i].sum(),1) for i in rng.integers(0,len(a),(200,len(a)))]; q.append(f'bahis {int(n.sum())} tuttu %{100*h.sum()/max(1,n.sum()):.1f} dönüş {y.sum()/max(1,n.sum()):.2f} [{np.percentile(rr,2.5):.2f}-{np.percentile(rr,97.5):.2f}]')
                print(f' kat≥{T} p≥{pm}: {q[0]} | {q[1]}'); j+=1
