"""Tek koşuluk havuzlar: GANYAN, PLASE, İKİLİ, SIRALI İKİLİ, PLASE İKİLİ, ÜÇLÜ BAHİS resmî ödemeleri -> tekkosu.json {key:{tür:[[kombinasyon,ödeme]]}}"""
import re,os,json,glob,collections
from multiprocessing import Pool
S='/tmp/claude-0/s/113190290051/scratchpad/'
pat=re.compile(r"(?<![A-ZÇĞİÖŞÜ] )\b(SIRALI İKİLİ|PLASE İKİLİ|ÜÇLÜ BAHİS|İKİLİ|PLASE|GANYAN)\(([\d,/]+)\) ?: ?([\d.,]+) TL"); num=lambda s:float(s.replace('.','').replace(',','.'))
def one(f):
    d,c=os.path.basename(f)[:-6].split('_',1); no=None; out={}
    for l in open(f,encoding='utf8',errors='ignore'):
        m=re.match(r'^(\d+)\. Kos',l)
        if m: no=int(m[1])
        if no and 'GANYAN(' in l:
            r=out.setdefault(f'{d}|{c}|{no}',{})
            for m in pat.finditer(l):
                pre=l[max(0,m.start()-7):m.start()]
                if m[1]=='GANYAN' and re.search(r"L[ÜIİ] $",pre): continue
                if m[1]=='PLASE' and re.search(r"L[İI] $",pre): continue
                r.setdefault(m[1],[]).append([m[2],num(m[3])])
    return out
if __name__=='__main__':
    with Pool(4) as p: R=[o for o in p.map(one,sorted(glob.glob(S+'raw/*_R.csv')),64)]
    A={k:v for o in R for k,v in o.items()}; json.dump(A,open(S+'tekkosu.json','w'),ensure_ascii=False); C=collections.Counter((t,k[:4]) for k,v in A.items() for t in v); [print(t,{y:C[t,y] for y in map(str,range(2021,2028))}) for t in ('GANYAN','PLASE','İKİLİ','SIRALI İKİLİ','PLASE İKİLİ','ÜÇLÜ BAHİS')]; ks=sorted(A); [print(k,A[k]) for k in (ks[3000],ks[20000],ks[-5])]; print('plase sayısı',collections.Counter(len(v.get('PLASE',[])) for v in A.values()),'plase ikili',collections.Counter(len(v.get('PLASE İKİLİ',[])) for v in A.values()))
