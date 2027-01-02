"""Kolon fiyatı seçim döneminde (ortalama harcama = sabit bütçe) bulunur; doğrulamada ve kapıda aynen uygulanır. fiyat eki: harcama eşitlemek için çarpan."""
import json,sys,numpy as np,collections
S='/tmp/claude-0/s/113190290051/scratchpad/'; B=[100,150,180,300,600,1200]; SH=[.75,5/6,11/12,1,13/12,7/6,1.25]
def am(b):
    o=[]
    for s in SH:
        v=max(300 if b>=300 else 0,int(np.floor(b*s+.5)))
        if v not in o: o.append(v)
    return o
def yuk(ad):
    O=json.load(open(S+f'tutar383_{ad}.json')); return [x for x in O if all(all(a) for a in x[2])]
def sec(O,j,l): # seçilen satır
    A=np.array([[q[:5] for q in x[2][j]] for x in O],float); v=A[:,:,2]-l*A[:,:,1]; k=np.argmax(v-1e-12*np.arange(A.shape[1]),1); return A[np.arange(len(O)),k],A[:,am(B[j]).index(B[j])]
def fiyat(O,j,hedef=1.):
    lo,hi=0,.02
    for _ in range(50):
        m=(lo+hi)/2; a,b=sec(O,j,m)
        if a[:,1].mean()>hedef*b[:,1].mean(): lo=m
        else: hi=m
    return (lo+hi)/2
U=yuk('uzun'); s=[x for x in U if x[0]<'2024-07']; d=[x for x in U if x[0]>='2024-07']; L=[fiyat(s,j) for j in range(6)]; print('fiyat',[round(x,7) for x in L]); SP=sys.argv[1:] 
def rap(ad,O,unit,L=L):
    T=np.zeros(4); dz=collections.defaultdict(lambda:[0,0])
    for j,b in enumerate(B):
        a,f=sec(O,j,L[j]); q=[(f[:,0]==6).sum(),(a[:,0]==6).sum(),(f[:,0]>=5).sum(),(a[:,0]>=5).sum()]; T+=q
        for x,y,z in zip(O,f,a): dz[x[0]][0]+=int(z[0]==6)-int(y[0]==6); dz[x[0]][1]+=int(z[0]>=5)-int(y[0]>=5)
        w=((a[:,0]==6)&(f[:,0]<6)).sum(); l=((a[:,0]<6)&(f[:,0]==6)).sum(); print(f'  {ad} {b} TL: 6/6 {q[0]}→{q[1]} (+{w}/-{l}) 5/6+ {q[2]}→{q[3]} tek %{100*f[:,4].sum()/f[:,3].sum():.1f}→{100*a[:,4].sum()/a[:,3].sum():.1f} harcama {f[:,1].mean()*unit:.0f}→{a[:,1].mean()*unit:.0f} beklenen {f[:,2].sum():.1f}→{a[:,2].sum():.1f}')
    v=np.array(list(dz.values()),float); z=v.sum(0)/np.sqrt((v**2).sum(0)); print(f'{ad} TOPLAM {len(O)} altılı 6/6 {T[0]:.0f}→{T[1]:.0f} (z {z[0]:.1f}) 5/6+ {T[2]:.0f}→{T[3]:.0f} (z {z[1]:.1f})',flush=True)
if __name__=='__main__':
    rap('seçim',s,1.25); rap('doğr',d,1.25); import os
    for g,u in (('domestic',1.25),('foreign',1.)):
        if os.path.exists(S+f'tutar383_{g}.json'): rap('KAPI '+g,yuk(g),u)
