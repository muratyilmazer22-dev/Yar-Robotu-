"""Yabancı program + sonuç CSV'leri → yab.pkl (koşu listesi, tarih sırasıyla). Sıra = sonuç dosyasındaki sıra; kazanan GANYAN(n) ile denetlenir."""
import os,re,sys,pickle,collections
from multiprocessing import Pool
S='/tmp/claude-0/s/113190290051/scratchpad/'; O=S+'yab/'
TR=str.maketrans('çğıöşüÇĞİÖŞÜ','cgiosuCGIOSU')
def key(n): n=re.sub(r'\((?:[A-Z]{2,3}|Koşmaz)\)','',n); return re.sub(r'[^A-Z0-9]','',n.translate(TR).upper())
TACK={'DB','KG','SK','K','SKG','GKR','YP','BB','ÖG','OG','TK'}
def name(t):
    sc='Koşmaz' in t; t=t.replace('(Koşmaz)','').strip(); w=t.split(); tk=[]
    while len(w)>1 and w[-1] in TACK: tk.append(w.pop())
    return ' '.join(w),tk,sc
def num(t):
    m=re.search(r'\d+(?:[.,]\d+)?',t or ''); return float(m.group().replace(',','.')) if m else None
def agf(t): v=[float(x) for x in re.findall(r'%(\d+(?:\.\d+)?)',t)]; v=[x for x in v if x>0]; return (v[0],v[-1]) if v else (0.,0.)
def races(t):
    out=[]; cur=None; on=False
    for l in t.replace('\ufeff','').splitlines():
        m=re.match(r'\s*(\d{1,2})\.\s*Ko[sş]u\b\s*:?\s*([\d.:]*)',l)
        if m:
            c=[x.strip() for x in l.split(';')]; d=next((int(x[:-1]) for x in c if re.fullmatch(r'\d{3,4}m',x)),0); s=next((x for x in c if x in('Çim','Kum','Sentetik','TAPETA')),''); cl=(1 if 'OPS' in c[0] else 2)+(2 if 'MAIDEN' in c[0] else 0) if 'SATI' in c[0] else 0; cur=dict(claim=cl,no=int(m[1]),t=m[2],type=c[1] if len(c)>1 else '',age=c[2] if len(c)>2 else '',dist=d,surf=s,prize='',rows=[],win=[],six=None,starts=False); out.append(cur); on=False; continue
        if cur is None: continue
        if l.startswith('At No;'): on=True; continue
        if not on and l.startswith('1.)'): cur['prize']=l.split(';')[0][3:].strip()
        if on and re.match(r'\d{1,2};',l): cur['rows'].append(l.split(';'))
        for x in re.findall(r'(?:^|[,.\]]\s*)GANYAN\((\d{1,2})\)',l): cur['win'].append(int(x))
        if re.search(r"6'L[Iİ]\s+GANYAN\s+Bu",re.sub("[’`´]","'",l),re.I): cur['starts']=True
        m=re.search(r"6'LI GANYAN\([^)]*\)\s*:\s*(\d[\d.]*,\d{2})\s*TL",l)
        if m: cur['six']=float(m[1].replace('.','').replace(',','.'))
    return out
def one(f):
    d,v=f[:-6].split('_',1); P=races(open(O+f,encoding='utf8',errors='replace').read()); R={r['no']:r for r in races(open(O+f[:-5]+'R.csv',encoding='utf8',errors='replace').read())}; out=[]
    for p in P:
        r=R.get(p['no']); H=[]; no={}
        for c in p['rows']:
            c=c+['']*(14-len(c)); n,tk,sc=name(c[1]); a=c[2].split()
            h=dict(no=int(c[0]),name=key(n),tack=tk,sc=sc,age=num(a[0]) if a else None,sex=a[-1] if len(a)>1 else '',sire=key(c[3]),dam=key(c[4].split('(')[0]),kg=num(c[5]),j=key(c[6]),o=key(c[7]),tr=key(c[8]),st=num(c[9]),agf=agf(c[10])[0],agf2=agf(c[10])[1],H=num(c[11]),l6=c[12].strip(),kgs=num(c[13]),fin=None,odds=None,gap=''); H.append(h); no[h['name']]=h
        pos=0; miss=0
        for c in (r['rows'] if r else []):
            c=c+['']*(15-len(c)); n,tk,sc=name(c[1]); h=no.get(key(n))
            if sc or 'Koşmaz' in c[12]:
                if h: h['sc']=True
                continue
            pos+=1
            if h is None: miss+=1; continue
            h['fin']=pos; h['odds']=num(c[13]); h['gap']=c[14].strip()
        H=[h for h in H if not h['sc']]; win=sorted(set(r['win'])) if r else []
        out.append(dict(key=f"{d}|{v}|{p['no']}",d=d,v=v,**{k:p[k] for k in('claim','no','t','type','age','dist','surf','prize','starts')},six=r['six'] if r else None,win=win,miss=miss,H=H))
    return out
if __name__=='__main__':
    fs=sorted(f for f in os.listdir(O) if f.endswith('_P.csv') and os.path.exists(O+f[:-5]+'R.csv'))
    with Pool(3) as p: L=[r for x in p.imap(one,fs,chunksize=50) for r in x]
    L.sort(key=lambda r:(r['d'],r['v'],r['no'])); pickle.dump(L,open(S+'yab.pkl','wb')); print(len(fs),'kart',len(L),'koşu',L[0]['d'],L[-1]['d'])
    c=collections.Counter()
    for r in L:
        f=[h for h in r['H'] if h['fin']==1]; c['kazanan yok']+=not r['win']; c['sıra1=GANYAN']+=bool(r['win'] and f and f[0]['no'] in r['win']); c['uyuşmaz']+=bool(r['win'] and f and f[0]['no'] not in r['win']); c['berabere']+=len(r['win'])>1; c['AGF yok']+=sum(h['agf'] for h in r['H'])<50; c['H yok']+=not any(h['H'] for h in r['H']); c['eksik ad']+=r['miss']>0
    print(dict(c))
