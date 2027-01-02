"""Bütün çok ayaklı ganyan havuzlarının resmî ödemeleri: tür, son koşu, ayak kazananları (eküri dahil), ödeme -> havuzlar.json"""
import re,os,json,glob
from multiprocessing import Pool
S='/tmp/claude-0/s/113190290051/scratchpad/'
pat=re.compile(r"(?:(\d+)\. )?(ÇİFTE|3'LÜ GANYAN|4'LÜ GANYAN|5'Lİ GANYAN|6'LI GANYAN|7'Lİ GANYAN|7'Lİ PLASE)\(([\d,/]+)\) ?: ?([\d.,]+) TL")
num=lambda s:float(s.replace('.','').replace(',','.'))
def one(f):
    b=os.path.basename(f)[:-6]; d,c=b.split('_',1); no=None; out=[]
    for l in open(f,encoding='utf8',errors='ignore'):
        m=re.match(r'^(\d+)\. Kos',l)
        if m: no=int(m[1])
        if no and ('GANYAN' in l or 'ÇİFTE' in l):
            for a,t,w,p in pat.findall(l):
                legs=[list(map(int,filter(None,x.split(',')))) for x in w.split('/')]; n={'ÇİFTE':2}.get(t) or int(t[0])
                if len(legs)==n and all(legs): out.append([d,c,t,no,legs,num(p)])
    return out
if __name__=='__main__':
    F=sorted(glob.glob(S+'raw/*_R.csv'))
    with Pool(4) as p: R=[x for o in p.map(one,F,64) for x in o]
    json.dump(R,open(S+'havuzlar.json','w'),ensure_ascii=False)
    import collections; print(len(R)); C=collections.Counter((x[2],x[0][:4]) for x in R); [print(t,{y:C[t,y] for y in ('2021','2022','2023','2024','2025','2026','2027')}) for t in ("ÇİFTE","3'LÜ GANYAN","4'LÜ GANYAN","5'Lİ GANYAN","6'LI GANYAN","7'Lİ GANYAN","7'Lİ PLASE")]
