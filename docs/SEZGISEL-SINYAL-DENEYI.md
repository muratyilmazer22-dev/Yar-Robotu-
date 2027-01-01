# Genel kör test ve sezgisel sinyaller — deney kaydı, 2027-01-01

Bu belge bir deneyin kaydıdır; uygulama okumaz, canlı sürüm v368.0 değişmedi. Kazanan, kupon kurulana kadar gizlidir; model üç ayda bir yalnız geçmişle yeniden eğitilir.

## 1. v368.0 bütün arşivde (kazanan gizli)
| | koşu | ilk-1 | ilk-3 | AGF ilk-1 · ilk-3 | kapanış ganyanı ilk-1 · ilk-3 |
|---|---|---|---|---|---|
| Yerli, 2022-01 – 2026-12 | 29.535 | %35,6 | %70,4 | 34,1 · 68,6 | 34,1 · 68,5 |
| Yabancı, 2023-01 – 2026-12 | 23.541 | %31,7 | %66,6 | 31,8 · 66,4 | 31,2 · 65,6 |

Kazananın modeldeki yeri, yerli: 1. %35,6 · 2. %20,6 · 3. %14,2 · 4. %9,6 · 5. %6,7 · 6 ve sonrası %13,2. Modelin kendi beklentisi ilk-1 %36,2, ilk-3 %70,4: kaçırmaların çoğu modelin zaten söylediği belirsizliktir.
Yabancı kupon (4.674 altılı) 6/6 · 5/6+: 100 TL 205 · 1.013, 150 TL 265 · 1.204, 200 TL 310 · 1.328, 300 TL 369 · 1.539, 600 TL 561 · 1.955, 1200 TL 798 · 2.423.

## 2. Denenen sinyaller (yerli; v368 olasılığının üstüne tek sütun)
Seçim 2022-07 – 2024-06, doğrulama 2024-07 – 2026-12. Geçme: seçim |z| ≥ 3 ve doğrulama z ≥ 2.

| Sinyal | Seçim z | Doğrulama z | Karar |
|---|---|---|---|
| Kulvar farkı: bugünkü kulvarın yanlılığı − geçen koşudakinin yanlılığı | 9,5 | 2,1 | geçti |
| Zincir zirve: düzeltilmiş son 10 koşu rakamının en iyisi | 7,9 | 2,0 | geçti |
| Anahtar koşu: son iki koşusundaki rakiplerin sonradan yaptığı | 5,4 | 3,2 | geçti |
| Mazeret: ara, kilo, kulvar, mesafe değişimi vb. koşulların dereceye etkisi | 5,4 | 2,7 | geçti, pakete ek katkısı yok |
| Taze kulvar (30 gün · 7 gün) | 8,5 · 7,8 | 1,0 · 1,0 | tek başına kaldı |
| Zincir güç | 8,9 | 0,3 | tek başına kaldı |
| Farka eğitilen ağaç (PT), son rakam, bu pistte zirve | 3,5 · 4,8 · 5,6 | −1,0 · −1,1 · 0,6 | kaldı |
| Piyasa zinciri, bitiş zinciri | ≤ 3,1 | — | zayıf, elendi |
| Kazanana uzaklığı etiket yapmak | −5,7 | ölçülmedi | elendi |

Yabancı: bitiş zinciri gücü iki eşiği geçti (3,3 / 2,0) ama ilk-1 %31,84 → 31,64, ilk-3 %67,40 → 67,38, kupon aynı; alınmaz. Yabancı arşivde derece ve start kulvarı yoktur.

## 3. Aday paket f1 (yalnız yerli)
v368 sütunları + zincir (14) + kulvar (4) + kulvar geçmişi (3) + anahtar koşu (2); 400 ağaç turu, ridge 250. 17 tarif yalnız seçim döneminde kıyaslandı.

| Yerli | log kaybı | ilk-1 | ilk-2 | ilk-3 |
|---|---|---|---|---|
| Seçim, 11.649 koşu | 1,7629 → 1,7485 (z 10,2) | 35,49 → 35,88 | 55,95 → 56,70 | 70,32 → 71,08 |
| Doğrulama, 15.182 koşu | 1,7592 → 1,7470 (z 10,0) | 35,59 → 35,83 (z 1,1) | 56,27 → 57,03 (z 3,8) | 70,34 → 70,74 (z 2,2) |
| Son 3 ay, 1.511 koşu | 1,8424 → 1,8331 (z 2,3) | 32,89 → 33,42 | 53,34 → 53,74 | 66,84 → 66,91 |

Log kaybı doğrulamanın dört parçasında da iyileşti (z 4,2 · 7,0 · 5,3 · 3,7).

Kupon, 6/6 · 5/6+ (v368 → f1):

| Bütçe | Bütün arşiv, 6.096 altılı | Doğrulama, 3.231 altılı | Son 3 ay, 334 altılı |
|---|---|---|---|
| 100 TL | 277→314 · 1420→1487 | 144→161 · 769→773 | 13→11 · 66→65 |
| 150 TL | 386→407 · 1720→1773 | 205→216 · 919→925 | 18→14 · 84→87 |
| 200 TL | 439→475 · 1887→1935 | 230→245 · 1017→1020 | 23→16 · 87→96 |
| 300 TL | 520→567 · 2111→2166 | 284→305 · 1128→1144 | 30→27 · 97→106 |
| 600 TL | 786→806 · 2685→2748 | 425→438 · 1424→1461 | 41→38 · 126→130 |
| 1200 TL | 1088→1094 · 3297→3345 | 590→590 · 1750→1772 | 54→55 · 157→165 |

Geri dönüş bütün arşivde 150 TL %32→46, 300 TL %30→45, 600 TL %33→41; en büyük 20 ikramiye çıkarılınca %24→32, %22→31, %26→30. Hâlâ kârlı değildir.

Yalnız tek başına geçen üç sinyalle eğitilen küçük paket (g1): doğrulama log kaybı 1,7503, ilk-1 35,90, ilk-3 70,75; seçimde ilk-1 35,34'e düşer. Sinyaller doğrulama görülerek seçildiği için karara girmez.

## 4. Uyarılar
- Doğrulama dönemi önceki deneylerde de kullanıldı; zincirin ilk ayarsız biçimi de orada bir kez denenmişti. Bu paket doğrulamayı iki kez gördü: ilk koşumda zincir, genel hız ortalamasını bütün arşivden (gelecekten de) alıyordu. Sabit 2021-10-15 öncesine bağlanıp aynı tarif yeniden eğitildi; sonuç değişmedi (log 1,7470, ilk-3 70,75 → 70,74).
- Anahtar koşu sütunu ilk halinde aynı günün önceki yarışlarını okuyordu; doğrulamadan önce düzeltildi.
- Karıştırma testi: 2024-01-12 ve sonrasının sonuçları bozulunca o güne kadarki değerler, pakete giren bütün yeni sütunlarda aynı kaldı (fark 0). Mazeret modeli bu testten geçirilmedi, pakette de yoktur.
- Ölçüm yeniden eğitilen modelledir; gerçek canlı motorla resmî kör kapı (`npm run blind:gate`) yapılmadı. Son üç ayda 6/6 beş bütçede düştüğü için kapı kuralının takılması beklenir.

## 4b. Uygulama biçimi (v369.0, yayında)
Paket `lib/chain-rating.js` olarak yazıldı, model yeniden eğitildi ve gerçek v368.0'a karşı resmî kör kapıda ölçüldü. Sonuçlar `docs/SURUM-GECMISI.md` içinde v369.0 başlığındadır. Aşağıdaki Python kodu deneyin kaydıdır; canlı kod ve eğitim artık JS modülünü kullanır.

## 5. Yeniden kurmak
Girdi `docs/KENDI-HANDIKAP-PUANI-DENEYI.md` ile aynıdır (`khp-in.jsonl`). `meta.json` koşu sırası, kazanan, AGF ve bitişi, `rows.f64` model sütunlarını, `zc/J.npy` v368'in 14 sütununu, `zc/MG.npy` kazanana yüzde uzaklığı (−100·ln(derece/en iyi derece)) tutar. `zt.py` tek sütun sınamasıdır (v368 logiti + b·x).
Kulvar biçimleri (yarı ömür:genişlik:küçültme:mesafe:kaynak): `30:.25:10:400:g`, `7:.18:15:0:b`, `365:.18:15:300:g`, `14:.18:15:0:k`; kulvar geçmişi ve zincir düzeltmesi (`ADJ`) `30:.18:10:400:g`.
Zincir: `time clip=10 kilo=.1 noise=.5 asym=2 frm=2021-10-15`.

### Zincir puanı
```python
"""ZİNCİR PUANI: bütün koşular aynı anda çözülür (haftalık, yalnız önceki günler). python zincir.py tr|f <y> <çıktı> [param=val ...]
y: time (derece), rank (bitiş sırası), odds (kapanış), agf. Model: y = at + at×pist + at×mesafe + jokey − kilo*b + koşu + (par) + (gün) + gürültü.
Kötü sürprize düşük güven: IRLS. Çıktı: her koşu için satır başına beklenen güç, belirsizlik vekili ve düzeltilmiş geçmiş rakamlardan zirve sütunları."""
import json,os,sys,time,numpy as np,scipy.sparse as sp
from datetime import date
S='./'
T,Y,OUT=sys.argv[1:4]; P=dict(noise=.7,drift=.001,horse=8,surf=1,length=.1,jockey=.1,level=.1,par=25,dayv=6,kilo=.22,tol=1,clip=4,span=1100,step=7,frm='2022-01-01',to='2027-01-01',irls=3,asym=1)
for a in sys.argv[4:]:
    k,v=a.split('='); P[k]=v if isinstance(P[k],str) else int(v) if k in ('step','irls','span') else float(v)
W=S+('work-tr' if T=='tr' else 'work-f'); M=json.load(open(W+'/meta.json')); MI={k:i for i,k in enumerate(M['races'])}; MS=np.r_[0,np.cumsum(M['sizes'])]; od=np.array(M['odds'],float); ag=np.array(M['agf'],float)
dn=lambda s:date.fromisoformat(s).toordinal()
H={};JK={};RC=[];rows=[]
lb=lambda d:0 if d<1400 else 1 if d<1700 else 2 if d<2000 else 3
SF={'Kum':0,'Çim':1,'Sentetik':2}; sfx=lambda s:SF.get(s.split()[0] if s else '',0 if s.lower().startswith(('k','d')) else 1 if s.lower().startswith(('ç','t')) else 2)
PAR={};DAY={}; ADJ=np.load(os.environ['ADJ']) if os.environ.get('ADJ') else None; AC=float(os.environ.get('AC','1')); TODAY=[]
for l in open(W+'/khp-in.jsonl'):
    key,d,dist,surf,typ,hs=json.loads(l); day=dn(d); v=key.split('|')[1]; s=sfx(surf); L=lb(dist); r=len(RC); br='A' if 'rap' in typ else 'I'; m=MI.get(key); n=len(hs)
    o=None
    if m is not None and M['sizes'][m]==n: o=(od[MS[m]:MS[m+1]],ag[MS[m]:MS[m+1]])
    sec=np.array([h[3] or np.nan for h in hs],float); fin=np.array([h[4] or np.nan for h in hs],float)
    if Y=='time':
        ok=sec>20
        if ok.sum()<3 or not dist: y=np.full(n,np.nan)
        else: f=np.nanmin(sec[ok]); y=100*np.log(dist/f)+np.maximum(-P['clip'],-100*np.log(np.where(ok,sec,np.nan)/f))
    elif Y=='rank':
        k=np.isfinite(fin).sum(); y=-P['clip']*np.log(fin)/np.log(max(k,4))*np.log(max(k,4))/2 if k>=3 else np.full(n,np.nan)
    else:
        q=o[0 if Y=='odds' else 1] if o is not None else None; y=np.log(np.maximum(q,.003)) if q is not None and np.isfinite(q).all() else np.full(n,np.nan)
    p=PAR.setdefault((v,s,dist,br),len(PAR)) if Y=='time' else 0; dd=DAY.setdefault((v,s,day),len(DAY)) if Y=='time' else 0
    adj=AC*ADJ[MS[m]:MS[m+1]] if ADJ is not None and o is not None else np.zeros(n); y=y-adj; TODAY.append(adj)
    RC.append((key,day,n,s,L)); 
    for j,h in enumerate(hs): rows.append((H.setdefault(h[1] or f'?{r}-{j}',len(H)),JK.setdefault(h[5],len(JK)),r,day,s,L,p,dd,h[2]-57,y[j]))
A=np.array(rows,float); h,jk,r,day,s,L,p,dd=A[:,:8].astype(int).T; kg=A[:,8]; y=A[:,9]; n=len(A); rs=np.r_[0,np.cumsum([x[2] for x in RC])]; rday=np.array([x[1] for x in RC]); TODAY=np.concatenate(TODAY)
nh,nj,nr=len(H),len(JK),len(RC); q=dict(h=nh,hs=nh*3,hl=nh*4,j=nj,r=nr,p=len(PAR) or 1,d=len(DAY) or 1); off=dict(zip(q,np.cumsum([0,*q.values()])[:-1])); N=sum(q.values())
prec=np.concatenate([np.full(q['h'],1/P['horse']),np.full(q['hs'],1/P['surf']),np.full(q['hl'],1/P['length']),np.full(q['j'],1/P['jockey']),np.full(q['r'],1/(P['level'] if Y=='time' else 25)),np.full(q['p'],1/P['par']),np.full(q['d'],1/P['dayv'])])
cols=[off['h']+h,off['hs']+h*3+s,off['hl']+h*4+L,off['j']+jk,off['r']+r]+([off['p']+p,off['d']+dd] if Y=='time' else []); nc=len(cols)
CI=np.column_stack(cols); mu0=np.nanmean(y[day<dn("2021-10-15")]); yy=y+P['kilo']*kg-mu0; good=np.isfinite(y)
def solve(idx,w,x):
    X=sp.csr_matrix((np.ones(len(idx)*nc),CI[idx].ravel(),np.arange(0,len(idx)*nc+1,nc)),shape=(len(idx),N)); sw=np.sqrt(w); Xw=X.multiply(sw[:,None]).tocsr(); b=Xw.T@(sw*yy[idx]); diag=prec+np.asarray(Xw.multiply(Xw).sum(0)).ravel(); act=diag>prec*1.0000001
    f=lambda v:Xw.T@(Xw@v)+prec*v; x=np.where(act,x,0); res=b-f(x); zz=res/diag; pv=zz.copy(); rz=res@zz; b0=np.linalg.norm(b)
    for it in range(150):
        Ap=f(pv); a=rz/(pv@Ap); x=x+a*pv; res=res-a*Ap
        if np.linalg.norm(res)<2e-4*b0: break
        zz=res/diag; rn=res@zz; pv=zz+rn/rz*pv; rz=rn
    return x,diag,it
NC=['guc','gucZ','gucFark','gucBelirsiz','zirve','zirve2','zirve3','sonRakam','ort3','oynak','zirveGun','zirvePist','zirveMesafe','egim']
F=np.full((n,len(NC)),np.nan); order=np.argsort(day,kind='stable'); assert (order==np.arange(n)).all()
D0,D1=dn(P['frm']),dn(P['to']); x=np.zeros(N); t0=time.time(); its=0
import os; part,parts=[int(v) for v in os.environ.get('PART','0/1').split('/')]; weeks=list(range(D0,D1,P['step'])); weeks=weeks[len(weeks)*part//parts:len(weeks)*(part+1)//parts]
rob=np.zeros(n)
for D in weeks:
    lo,hi=np.searchsorted(day,[D-P['span'],D]); idx=np.arange(lo,hi)[good[lo:hi]]; base=P['noise']+P['drift']*(D-day[idx])
    for k in range(P['irls'] if D==weeks[0] else 2):
        x,diag,it=solve(idx,1/(base+rob[idx]),x); its+=it; e=yy[idx]-x[CI[idx]].sum(1); rob[idx]=np.where(e<-P['tol'],(e+P['tol'])**2,0)*P['asym']
    a,b=np.searchsorted(day,[D,D+P['step']])
    if a==b: continue
    i=np.arange(a,b); m=x[CI[i,0]]+x[CI[i,1]]+x[CI[i,2]]+x[CI[i,3]]-P['kilo']*kg[i]+TODAY[i]; un=1/diag[CI[i,0]]+1/diag[CI[i,1]]+1/diag[CI[i,2]]
    F[i,0]=m; F[i,3]=np.sqrt(un)
    fig=e+x[CI[idx,0]]+x[CI[idx,1]]+x[CI[idx,2]]  # düzeltilmiş koşu rakamı
    o=np.argsort(h[idx],kind='stable'); hh=h[idx][o]; 
    for ii in i:
        u,v=np.searchsorted(hh,[h[ii],h[ii]+1])
        if u==v: continue
        t=o[u:v]; g=fig[t]; k=idx[t]; l=g[-10:]; c=np.sort(l)[::-1]; F[ii,4]=c[0]; F[ii,5]=c[1] if len(c)>1 else c[0]-1; F[ii,6]=c[:3].mean(); F[ii,7]=g[-1]; F[ii,8]=g[-3:].mean(); F[ii,9]=l.std() if len(l)>2 else np.nan; F[ii,10]=np.log1p(D-day[k[-10:]][l.argmax()])
        z=g[s[k]==s[ii]]; F[ii,11]=z[-10:].max() if len(z) else np.nan; z=g[L[k]==L[ii]]; F[ii,12]=z[-10:].max() if len(z) else np.nan; F[ii,13]=g[-3:].mean()-g[-10:].mean()
print(T,Y,'hafta',len(weeks),'süre',round(time.time()-t0),'sn','ort. adım',its/len(weeks)/2,flush=True)
sg=P['noise']
for i in range(nr):
    a,b=rs[i],rs[i+1]
    if np.isnan(F[a,0]): continue
    f=F[a:b]; m=f[:,0]; c=m.mean(); f[:,1]=(m-c)/np.sqrt(f[:,3]**2+sg); ss=np.sort(m)[::-1]; f[:,2]=m-np.where(m==ss[0],ss[1] if b-a>1 else ss[0],ss[0]); f[:,0]=m-c
    for k in (4,5,6,7,8,11,12):
        w=f[:,k]+x[off['j']+jk[a:b]]*0-P['kilo']*kg[a:b]; f[:,k]=np.nan_to_num(w-np.nanmean(w)) if np.isfinite(w).any() else 0
    for k in (9,10,13): f[:,k]=np.nan_to_num(f[:,k]-np.nanmean(f[:,k])) if np.isfinite(f[:,k]).any() else 0
pr=int(os.environ.get('PART','0/1').split('/')[0]); np.savez_compressed(f'{OUT}.{pr}.npz',F=F.astype('f4')); json.dump([x[0] for x in RC],open(OUT+'-races.json','w'))
```

### Kulvar yanlılığı
```python
"""Kulvar ayarı (yalnız seçim). python kk.py liste → her biçim için z/kazanç. biçim: yarıömür:genişlik:küçültme:mesafeBölme"""
import sys,json,numpy as np,collections; from multiprocessing import Pool
import zt; zt.SEC=True; d=zt.D('tr'); M=d.M; X=np.fromfile(d.W+'/rows.f64').reshape(-1,len(M['columns'])); COL={c:i for i,c in enumerate(M['columns'])}; RACE=d.rid; START=d.st; SIZE=d.sz; N=len(SIZE); od=lambda s:__import__('datetime').date.fromisoformat(s).toordinal(); DAY=np.array([od(x) for x in M['dates']])
AG=np.array(M['agf']); FIN=np.array(M['finish'],float); Y=d.won; st=X[:,COL['stall']]; o=np.lexsort((st,RACE)); pct=np.empty(len(X)); pct[o]=(np.arange(len(X))-START[RACE[o]])/np.maximum(1,SIZE[RACE[o]]-1); o=np.lexsort((-AG,RACE)); rk=np.empty(len(X)); rk[o]=np.arange(len(X))-START[RACE[o]]; sz=np.maximum(1,SIZE[RACE]-1); fin=np.where(FIN<90,1-(FIN-1)/sz-(.5+.55*(.5-rk/sz)),0.); wn=Y-AG
sf=X[:,COL['surface']]; DI=X[:,COL['distance']]; cen=lambda v:v-(np.bincount(RACE,v,N)/SIZE)[RACE]
MG=np.load('zc/MG.npy'); J=np.load('zc/J.npy'); mg=np.maximum(MG,-6); has=np.isfinite(mg); ex=J[:,0]; rs=np.where(has,mg,0)-ex; m_=np.bincount(RACE,np.where(has,rs,0),N)/np.maximum(1,np.bincount(RACE,has,N)); per=np.where(has,rs-m_[RACE],0.)  # güce göre beklenenden iyi koşma
GR=collections.defaultdict(list)
for i in range(N): GR[(M['races'][i].split('|')[1],round(sf[START[i]],2))].append(i)
def kk(form):
    hl,wd,sh,split,src=form.split(':'); hl,wd,sh,split=float(hl),float(wd),float(sh),float(split); E={'b':fin,'k':wn,'g':per}[src]; out=np.zeros(len(X))
    for L in GR.values():
        L=np.array(L); rr=np.concatenate([np.arange(START[i],START[i+1]) for i in L]); dy=DAY[RACE[rr]]
        for D in np.unique(dy):
            lo,hi=np.searchsorted(dy,[D-hl*5,D]); 
            if lo==hi: continue
            a=rr[lo:hi]; t=rr[dy==D]; w=.5**((D-dy[lo:hi])/hl); k=np.exp(-((pct[a]-pct[t][:,None])/wd)**2)*w
            if split: k=k*np.exp(-((DI[a]-DI[t][:,None])/split)**2)
            out[t]=(k@E[a])/(k.sum(1)+sh)
    return form,cen(out)
if __name__=='__main__':
    with Pool(4) as p:
        for f,v in p.imap(kk,sys.argv[1:],chunksize=1): d.test(v,f); np.save('zc/kk-'+f.replace(':','_')+'.npy',v.astype('f4'))
```

### Kulvar geçmişi
```python
"""Geçen koşudaki kulvar şanssızlığı: LK son koşu, LK3 son üç koşu ortalaması, fark bugünkü - son"""
import json,numpy as np,zt; zt.SEC=True; d=zt.D('tr'); K=np.load('zc/kk-30_.18_10_400_g.npy').astype(float); last={}; V=np.zeros((len(K),3))
for l in open(d.W+'/khp-in.jsonl'):
    r=json.loads(l); i=d.ix.get(r[0]); h=[x[1] for x in r[5]]
    if i is None or len(h)!=d.sz[i]: continue
    a=d.st[i]
    for j,n in enumerate(h):
        L=last.get(n) if n else None
        if L: V[a+j]=L[-1],np.mean(L[-3:]),K[a+j]-L[-1]
        if n: last.setdefault(n,[]).append(K[a+j])
m=(np.add.reduceat(V,d.st[:-1])/d.sz[:,None])[d.rid]; V-=m; np.save('zc/LK.npy',V)
for k,c in enumerate(['sonKulvar','son3Kulvar','kulvarFark']): d.test(V[:,k],c)
```

### Anahtar koşu
```python
"""AK anahtar koşu + KK kısa dönem kulvar. çıktı zc/akkk-<T>.npy (meta satırı sırasıyla)"""
import json,sys,numpy as np,collections
import zt; T=sys.argv[1]; d=zt.D(T); dn=lambda s:__import__('datetime').date.fromisoformat(s).toordinal(); M=d.M; ag=np.array(M['agf'],float)
last=collections.defaultdict(list); N=d.st[-1]; V=np.zeros((N,7)); H={}; res={}  # at -> [(gün, kazanma-AGF, bitiş sapması)]
stall=collections.defaultdict(list); J=[]
for l in open(d.W+'/khp-in.jsonl'): J.append(json.loads(l))
NC=d.M['columns']; 
import glob
colstall=NC.index('stall')
X=None
for key,da,dist,surf,typ,hs in J:
    day=dn(da); n=len(hs); i=d.ix.get(key); i=i if i is not None and d.sz[i]==n else None; v=key.split('|')[1]; names=[h[1] for h in hs]
    if i is not None:
        a=d.st[i]
        for j,h in enumerate(names):
            L=[x for x in last[h][-2:] if day-x[0]<=240] if h else []; s=w=c=q=0
            for dd,riv,pos in L:
                for g,pp in riv:
                    if g==h: continue
                    for (rd,e,f) in res.get(g,())[::-1]:
                        if rd>=day: continue
                        if rd<=dd: break
                        k=1 if pos is None or pp is None or pp>=pos else 1.5; s+=e*k; q+=f*k; w+=k; c+=1
            V[a+j,0]=s/(w+6); V[a+j,1]=q/(w+6); V[a+j,2]=c
        # kulvar
        for win_,col in ((21,3),(60,5)):
            R=[x for x in stall[(v,surf[:3])] if day-win_<=x[0]<day]
            if len(R)>=3:
                P=np.concatenate([x[1] for x in R]); E=np.concatenate([x[2] for x in R]); W=np.concatenate([x[3] for x in R]); me=(hs_p:=np.argsort(np.argsort([h[9] if len(h)>9 else 0 for h in hs]))/max(1,n-1)) if len(hs[0])>9 else None
                if me is not None:
                    for j in range(n):
                        k=np.exp(-((P-me[j])/.18)**2); V[a+j,col]=(k*E).sum()/(k.sum()+15); V[a+j,col+1]=(k*W).sum()/(k.sum()+15)
    fin=[h[4] for h in hs]
    if i is not None:
        a=d.st[i]; q=ag[a:a+n]; o=np.argsort(np.argsort(-q)); won=d.won[a:a+n]
        ex=[(won[j]-q[j],(1-(fin[j]-1)/max(1,n-1)-(.5+.55*(.5-o[j]/max(1,n-1)))) if fin[j] else 0) for j in range(n)]
        for j,h in enumerate(names):
            if h: res.setdefault(h,[]).append((day,*ex[j]))
        if len(hs[0])>9: stall[(v,surf[:3])].append((day,np.argsort(np.argsort([h[9] for h in hs]))/max(1,n-1),np.array([x[1] for x in ex]),np.array([x[0] for x in ex])))
    riv=[(h,fin[j]) for j,h in enumerate(names) if h]
    for j,h in enumerate(names):
        if h: last[h].append((day,riv,fin[j]))
np.save(f'zc/akkk2-{T}.npy',V);
```
