# Kendi handikap puanımız (KHP) — deney kaydı, 2027-01-01

**Uygulama biçimi:** `lib/own-handicap.js` (v368.0 adayı; resmî kör kapı sonucu `docs/SURUM-GECMISI.md`). Bu belge deneyin kaydıdır, uygulama okumaz. Ölçüm v367.0'ın yerli olasılığına karşı yapıldı.

## Fikir
Her at için, geçmiş bütün derecelerinden güç puanı tutan bir Kalman süzgeci (aşağıdaki kod; iki ayar takımı iki puan üretir).
- Aynı koşudaki atlar birbirine göre, koşular da günün pist hızına ve hipodrom + pist + mesafe + ırk standardına göre kıyaslanır.
- Puan: genel güç + pist sapması + mesafe sapması + jokey gücü − kilo etkisi. İkinci puan baba gücünü de ekler.
- **Kötü koşuya düşük güven** (`asy`, `lam`): beklenenin çok altında kalan derece puanı az düşürür. Kazancın büyük kısmı buradan gelir.
- Kapalı devre: puan yalnız önceki günlerin sonucuyla hesaplanır. Sızıntı denetimi koşunun kendi sonucunu silip puanın değişmediğini denetler (53 koşu, fark 0).

## Ölçüm (ayar ve seçim 2022-07 – 2024-06; doğrulama 2024-07 – 2026-12, tek sefer)
Aday `UPD2`: v366 tarifi + iki KHP puanı + start kulvarı yanlılığı, üç ayda bir yeniden eğitim.

| Yerli | log kaybı | ilk-1 | ilk-3 |
|---|---|---|---|
| Seçim, 11.649 koşu | 1,7848 → 1,7632 (z 14,3) | %34,46 → 35,37 | %69,25 → 70,19 |
| Doğrulama, 15.182 koşu | 1,7818 → 1,7592 (z 15,1) | %34,67 → 35,42 (z 3,4) | %69,35 → 70,32 (z 4,9) |
| Doğrulamanın son 3 ayı, 1.511 koşu | 1,8618 → 1,8416 (z 4,2) | %32,03 → 32,83 | %66,05 → 66,64 |

Kupon (v367 dağıtımı, 6/6 · 5/6+):

| Bütçe | 2024-07 – 2026-09, 2.897 altılı | 2026-10 – 12, 334 altılı |
|---|---|---|
| 100 TL | 134→139 · 668→708 | 12→15 · 67→65 |
| 150 TL | 180→188 · 779→830 | 15→17 · 80→81 |
| 200 TL | 217→209 · 884→921 | 20→22 · 82→84 |
| 300 TL | 249→256 · 983→1031 | 28→30 · 98→96 |
| 600 TL | 341→379 · 1256→1301 | 41→38 · 118→124 |
| 1200 TL | 497→536 · 1512→1593 | 55→53 · 153→155 |

Ayarlar ve aday yalnız seçim döneminde belirlendi; ancak puanın ilk basit hali doğrulama döneminde tek sütun olarak bir kez denenmişti (z 2,2-2,6).
Son üç ay aynı tarifin yeniden eğitimidir; gerçek canlı motorla ölçüm `docs/SURUM-GECMISI.md` v368.0 bölümündedir.

**Yabancı elendi.** Arşivde yabancı derece yok; bitiş sırasından kurulan puan 15.912 koşuda z 1,5 kazandırdı, eşik 2 idi.

## Ara bütçeler
v367 kuponu 300 TL üstünde ara bütçeyi tam harcamaz (400 TL'de ortalama 328 TL). `ekle`: v367 kuponu aynen kalır, artan parayla at eklenir.
400 TL, 6/6 · 5/6+: yerli 256→274 · 1018→1065, yabancı 233→256 · 970→1031. 50 TL'lik bütçe adımlarının yaklaşık %30'unda bir at düşer (KURAL A).

## Yeniden kurmak
Girdi, `scripts/long-history/data.js` `loadEntries` ile aynı koşulardır; satır başına bir JSON:
`[anahtar, gün, mesafe, pist, "koşu türü|yaş grubu", [[no, at, kilo+fazla kilo, derece sn, bitiş, jokey, baba, antrenör, yaş], …]]`.
Modele giren sütunlar (her iki ayar için ayrı): `khp, khpZ, khpGap, khpBelirsizlik, khpSon, jokeyGucu`. Eğitim tarifi `scripts/long-history/train.py` ile aynıdır.

Ayar 1: `{"s2": 0.6, "q": 0.0005, "ps": 1.0, "pd": 0.05, "pj": 0.1, "qj": 0.0001, "wc": 0.2, "clip": 4.0, "P0": 8.0, "sr": 0.1, "sd": 6.0, "kc": 1.1, "asy": 1.0, "qy": 0.0, "sdk": 0.99, "lam": 1.0, "deb": 0, "si": 0, "pt": 0, "wd": 0}`

Ayar 2: `{"s2": 0.8, "q": 0.0015, "ps": 1.0, "pd": 0.15, "pj": 0.1, "qj": 0.0001, "wc": 0.25, "clip": 3.0, "P0": 8.0, "sr": 0.1, "sd": 6.0, "kc": 1.1, "asy": 1.0, "qy": 0.0, "sdk": 0.99, "lam": 0.5, "deb": 0, "si": 0.4, "pt": 0.0, "wd": -1.0}`

```python
import json,sys,math,os
os.environ["OPENBLAS_NUM_THREADS"]="1"
from datetime import date
od=lambda d:date.fromisoformat(d).toordinal()
BY={}
for l in open('work-tr/khp-in.jsonl'):
    r=json.loads(l); city=r[0].split('|')[1]; br='A' if 'Arap' in r[4] else 'I'; d=od(r[1]); BY.setdefault(d,{}).setdefault((city,r[3]),[]).append((r[0],r[2],r[3],r[4],r[5],city,br))
E0,E1=od('2022-07-01'),od('2024-06-30'); lg=math.log; sq=math.sqrt
def run(p,emit=False,last=None):
    s2,q,ps,pd,pj,qj,wc,clip,P0,sr,sd,kc=(p[k] for k in('s2','q','ps','pd','pj','qj','wc','clip','P0','sr','sd','kc')); asy,qy,sdk,lam=p['asy'],p['qy'],p['sdk'],p['lam']; deb,si,pt,wd=p['deb'],p['si'],p['pt'],p['wd']; SI={}; TS={}; DB={}; H={};JS={};C={};ST={};out=[];num=den=0.
    for day in sorted(BY):
        if last and day>last: break
        upd=[]; snew=[]
        for (city,surf),races in BY[day].items():
            RR=[]
            for key,dist,sf,cls,hs,_,br in races:
                band='d%d'%(0 if dist<1400 else 1 if dist<1700 else 2 if dist<2000 else 3); cm=C.get(cls); base=cm[0]/cm[1] if cm and cm[1]>.5 else 0.; dm=DB.get(cls); dbase=dm[0]/dm[1] if deb and dm and dm[1]>3 else base; wk=wc*(dist/1500.)**wd if dist else wc; A=[];V=[];parts=[]
                for h in hs:
                    s=H.get(h[1]); dv=(0.,ps) if not s else s[3].get(surf,(0.,ps)); bv=(0.,pd) if not s else s[3].get(band,(0.,pd)); j=JS.get(h[5]); jj=(0.,pj) if not j else (j[0],min(pj,j[1]+qj*(day-j[2])))
                    sm_=SI.get(h[6]) if si and h[6] else None; g=(dbase+(sm_[0] if sm_ else 0.),P0) if not s else (s[0],s[1]+q*min(day-s[2],400)+qy/(1+s[4])); A.append(g[0]+dv[0]+bv[0]+jj[0]-wk*(h[2]-57)+(tt[0] if (tt:=TS.get(h[7])) and pt else 0.)); V.append(g[1]+dv[1]+bv[1]+jj[1]); parts.append((g,dv,bv,jj,s,h[6],h[7]))
                n=len(hs); ctr=sum(A)/n
                if emit:
                    srt=sorted(A,reverse=True); rw=[]
                    for i,h in enumerate(hs):
                        s=parts[i][4]; gap=A[i]-(srt[1] if A[i]==srt[0] and n>1 else srt[0]); rw.append([round(v,4) for v in (A[i]-ctr,(A[i]-ctr)/sq(V[i]+s2),gap,sq(V[i]),parts[i][3][0],float(s[5]) if s else 0.,min(s[4],10) if s else 0)])
                    out.append([key,[h[0] for h in hs],rw])
                T=[h[3] for h in hs]; I=[i for i,t in enumerate(T) if t and t>20]
                if len(I)<3 or not dist: continue
                tm=min(T[i] for i in I); sk=(city,surf,dist,br); sv=ST.get(sk); rel={i:max(-clip,-100*lg(T[i]/tm)) for i in I}
                # y: standarda göre hız; kazananın farkı clip ile sınırlı
                w={i:1/(V[i]+s2) for i in I}; W=sum(w.values()); e=sum((rel[i]-A[i])*w[i] for i in I)/W; absr=(-100*lg(tm/dist)+e) if 1 else 0.   # koşunun düzeyi (mutlak)
                lvl=None if not sv or sv[1]<2 else absr-sv[0]/sv[1]
                RR.append((I,A,V,parts,rel,w,W,e,lvl,absr,sk,hs,band,base,cls))
                if E0<=day<=E1:
                    ma=sum(A[i] for i in I)/len(I); my=sum(rel.values())/len(I); num+=sum((rel[i]-my-A[i]+ma)**2 for i in I); den+=sum((rel[i]-my)**2 for i in I)
            # günün pist hızı: koşu düzeylerinin büzülmüş ortalaması
            L=[(r[8],1/(sr+1/r[6])) for r in RR if r[8] is not None]; dw=sum(w for _,w in L)+1/sd; de=sum(l*w for l,w in L)/dw
            for I,A,V,parts,rel,w,W,e,lvl,absr,sk,hs,band,base,cls in RR:
                shift=0.
                if lvl is not None: shift=kc*(lvl-de)*(1/W)/(1/W+sr)   # koşu etkisi önsele çekilir: farkın bir kısmı atların gücüdür
                for i in I:
                    if hs[i][1]: upd.append((hs[i][1],hs[i][5],surf,band,parts[i],rel[i]-A[i]-e+shift,V[i]+s2,base,cls))
                snew.append((sk,absr))
        for h,jn,surf,band,(g,dv,bv,jj,s,sr_,tn),e,S,base,cls in upd:
            first=s is None; e0=max(e,-4.)
            if si and sr_ and (first or s[4]<3):
                a=SI.get(sr_) or [0.,si]; kk=a[1]/(a[1]+S); SI[sr_]=[a[0]+kk*e0,a[1]*(1-kk)]
            if pt and tn: a=TS.get(tn) or [0.,pt]; v_=min(pt,a[1]+.0003); kk=v_/(v_+S); TS[tn]=[a[0]+kk*e0,v_*(1-kk)]
            if first: s=[g[0],P0,day,{},0,0.]; H[h]=s
            if e<-lam: S=S+asy*(e+lam)*(e+lam)
            s[0]=g[0]+g[1]/S*e; s[1]=g[1]*(1-g[1]/S); s[2]=day; s[3][surf]=(dv[0]+dv[1]/S*e,dv[1]*(1-dv[1]/S)); s[3][band]=(bv[0]+bv[1]/S*e,bv[1]*(1-bv[1]/S)); s[5]=e; s[4]+=1; c=C.setdefault(cls,[0.,0.]); dd=DB.setdefault(cls,[0.,0.]) if first else [0.,0.]; dd[0]=dd[0]*.99+s[0]; dd[1]=dd[1]*.99+1; c[0]=c[0]*.995+s[0]; c[1]=c[1]*.995+1
            if jn: j=JS.get(jn) or [0.,pj,day]; v=min(pj,j[1]+qj*(day-j[2])); JS[jn]=[j[0]+v/S*e,v*(1-v/S),day]
        for sk,a in snew: s=ST.setdefault(sk,[0.,0.]); s[0]=s[0]*sdk+a; s[1]=s[1]*sdk+1
    return 1-num/den,out
B0=dict(s2=1.,q=.002,ps=.3,pd=.01,pj=.05,qj=.0001,wc=.05,clip=5.,P0=1.2,sr=1.,sd=1.,kc=1.)
```
