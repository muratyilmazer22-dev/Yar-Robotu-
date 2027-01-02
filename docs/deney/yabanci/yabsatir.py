"""Yabancı koşular → model satırları (yalnız önceki günler). work_y/: meta.json, rows.f64, agf.npy, sequences.f32 (8 koşu × kanal). python yabsatir.py"""
import pickle,json,os,math,re,sys,collections
import numpy as np
from datetime import date
S='/tmp/claude-0/s/113190290051/scratchpad/'; W=os.environ.get('CIK',S+'work_y')+'/'; os.makedirs(W,exist_ok=True)
L=pickle.load(open(S+'yab.pkl','rb'))
CUR=[('HK$',.128),('A$',.66),('AU$',.66),('C$',.73),('CAD',.73),('£',1.28),('€',1.1),('AED',.272),('$',1.),('R$',.19),('ZAR',.055),('R',.055)]
def usd(p):
    m=re.search(r'[\d.]+(?:,\d+)?',p or '')
    if not m: return None
    v=float(m.group().replace('.','').replace(',','.') or 0); r=next((k for c,k in CUR if c in p),None)
    return math.log(v*r) if r and v>0 else (math.log(v) if v>0 else None)
TYPES=['Maiden','Şartlı','Handikap','Stakes','Listed','Açık']
SURF={'Kum':0,'Sentetik':1,'TAPETA':1,'Çim':2}
def last6(t):
    """en sağdaki son yarış; '-' ve '/' sezon arası. 0 = 10+"""
    d=[c for c in t if c.isdigit()]; return [10 if c=='0' else int(c) for c in reversed(d)]
from statistics import NormalDist
ND=NormalDist(); NS={}
def nscore(n):
    if n not in NS: NS[n]=np.array([ND.inv_cdf((n-i-.375+1)/(n+.25)) for i in range(1,n+1)])
    return NS[n]
class Rate:
    """AGF üstü kazanma: (kazanan − beklenen) / sqrt(beklenen+k)"""
    def __init__(s): s.w=collections.defaultdict(float); s.e=collections.defaultdict(float); s.n=collections.defaultdict(int); s.f=collections.defaultdict(float)
    def get(s,k): return (s.w[k]-s.e[k])/(s.e[k]+8) if k in s.n else 0.
    def fin(s,k): return s.f[k]/(s.n[k]+15) if k in s.n else 0.
    def add(s,k,won,p,fr): s.w[k]+=won; s.e[k]+=p; s.n[k]+=1; s.f[k]+=fr
COLS=['logMarket','n','dist','surf','maiden','handicap','stakes','restricted','prize','hasH','month',
 'H','Hz','Hrank','Hmiss','Hprev','Hmax','Hraise','HlastField','age','male','filly','gelding','kg','kgd','stall','stallIn','stallOut','kgs','kgsm','l1','l3','lbest','lcount','lwins','brk','blink','tackNew','tackOff',
 'jr','tr','or','sr','dr','jtr','jvr','tvr','srs','jfin','tfin','jn','stallBias','stallBias2',
 'hn','hw','hres','hresL3','hfin1','hfin3','hbest','hfinS','hnS','hfinD','hnV','hshare1','hodds1','hlate1','hdays','prizeUp','distUp','kgUp','sameJ','jUp','sameT','surfCh','elo','eloz','eloRank','mkt','mktz','mvsToday','beat1','beat3','winBig','favLost','second1','claim','ulke','zorluk','zorlukAgf','ilkPist','ilkPistN','tLay','tSurf','jLast30','tLast30','claimUp','l2nd','Htop3','agfUlke','anahtar','anahtarN','sonKulvar','kulvarFark','trUp','azTanin','lmN','lmMai','lmClaim','lmCim','lmPrize','lmBK','lmFR','lmHK','lmGA','gucTop','gucFark','Hgidis','sonSaha','ganDiff']
STEP=['days','share','won','fin','beat','H','Hmiss','surf','venue','distd','jock','fs','prize','kgd','late','stall','ord']
UL=['ABD','Kanada','BirleşikKrallık','İrlanda','Fransa','Avustralya','GüneyAfrika','HongKong','Dubai','Malezya','Arjantin','Şili','Brezilya']
def ulke(v): return next((i for i,u in enumerate(UL) if v.endswith(u)),13)
def zor():
    G={}
    for r in L: G.setdefault((r['d'],r['v']),{})[r['no']]=r
    Z={}
    for k,c in G.items():
        e={}
        for no,r in c.items():
            a=np.array([h['agf'] for h in r['H'] if h['agf']>0]);
            if len(a)>1: a=a/a.sum(); e[no]=-(a*np.log(a)).sum()
        for s in [no for no,r in c.items() if r['starts']]:
            g=[no for no in range(s,s+6) if no in e]
            if len(g)==6:
                for no in g: Z.setdefault((k,no),np.mean([e[q] for q in g if q!=no]))
    return Z
def main():
    Z=zor(); print('zorluk ort',np.mean(list(Z.values())),len(Z)); rec={k:collections.defaultdict(collections.deque) for k in 'jt'}
    def son(k,n,D):
        q=rec[k][n]
        while q and q[0][0]<D-30: q.popleft()
        return sum(x[1] for x in q)/(sum(x[2] for x in q)+4)

    R=collections.defaultdict(Rate); hist=collections.defaultdict(list); elo={}; mk={}; rows=[]; seq=[]; meta=dict(races=[],dates=[],sizes=[],won=[],finish=[],columns=COLS,starts=STEP,agf=[],no=[],venue=[],odds=[],slot2=[])
    runs={}; bek=[]; DONUK=os.environ.get('DONUK'); per=lambda x:(x[:4],(int(x[5:7])-1)//int(DONUK or 1))
    def ek(a,h,hh,g,o,r,D,surf,db,third,lc,n,pz,ev,er,hv,hm,known):
        v=[]
        if o:
            for nm in runs.get(g['rid'],()):
                if nm!=h['name']: v+=[x['beat'] for x in hist[nm] if x['D']>g['D']][:3]
        sb=R['st'].fin((r['v'],surf,db,third)); lb=R['st'].fin(g['stk']) if o else 0; u=ulke(r['v']); hq=[x['H'] for x in hh[-4:] if x['H']]; sv=np.sort(ev)[::-1]
        return [sum(v)/(len(v)+3),math.log1p(len(v)),lb,sb-lb,(R['t'].get(h['tr'])-R['t'].get(g['tr'])) if o else 0,1/(1+len(hh)+.5*len(h['l6'].replace('-',''))),lc*(n-8)/4,lc*('Maiden' in r['type']),lc*(r['claim']>0),lc*(surf==2),lc*((pz or 10)-10),lc*(u in(2,3)),lc*(u==4),lc*(u==7),lc*(u in(10,11,12)),er[a]==0,(ev[a]-sv[1]) if er[a]==0 else 0,(np.polyfit(range(len(hq)),hq,1)[0]/5 if len(hq)>2 else 0),(g['sh'] if o else 0),(g['lo']-g['lm']) if o else 0]
    i=0
    while i<len(L):
        d=L[i]['d']; j=i
        while j<len(L) and L[j]['d']==d: j+=1
        D=date.fromisoformat(d).toordinal(); upd=[]
        for r in L[i:j]:
            H=[h for h in r['H']]; mass=sum(h['agf'] for h in H); ok=len(H)>=2 and mass>50
            n=len(H); surf=SURF.get(r['surf'],-1); pz=usd(r['prize'])
            if n<2: continue
            ag=np.array([max(h['agf'],.05) for h in H]) if mass>0 else np.ones(n); ag=ag/ag.sum(); lm=np.log(ag)
            hs=np.array([h['H'] or np.nan for h in H],float); known=np.isfinite(hs); hm=np.nanmean(hs) if known.any() else 0.; hsd=(np.nanstd(hs) if known.sum()>1 else 1.) or 1.
            hv=np.where(known,hs,hm-.5*hsd); kg=np.array([h['kg'] or np.nan for h in H]); kg=np.where(np.isfinite(kg),kg,np.nanmean(kg) if np.isfinite(kg).any() else 55.)
            st=np.array([h['st'] or 0 for h in H]); order=np.argsort(np.argsort(st)); db=min(3,max(0,(r['dist']-900)//400)) if r['dist'] else 0
            E=[elo.get(h['name'],(0.,1.,D)) for h in H]; ev=np.array([e[0] for e in E]); M=np.array([mk.get(h['name'],np.nan) for h in H]); mm=np.nanmean(M) if np.isfinite(M).any() else 0.; mv=np.where(np.isfinite(M),M,mm)
            zz=Z.get(((r['d'],r['v']),r['no']),1.75)-1.75; jall=[R['j'].get(h['j']) for h in H]
            rk=lambda v:np.argsort(np.argsort(-v,kind='stable'),kind='stable')
            hr,er=rk(hv),rk(ev)
            Xr=[];Sr=[]
            for a,h in enumerate(H):
                hh=hist[h['name']]; l=last6(h['l6']); g=hh[-1] if hh else None; third=int(3*order[a]/n)
                sh=[x for x in hh if x['surf']==surf]; dh=[x for x in hh if abs(x['dist']-r['dist'])<=200]
                f=lambda q,k=99:(sum(x['fr'] for x in q[-k:])/(len(q[-k:])+1)) if q else 0.
                o=g is not None; lay=min(3,(h['kgs'] or 999)//30) if h['kgs'] else 4
                Xr.append([lm[a],n,r['dist'],surf,'Maiden' in r['type'],'Handikap' in r['type'],any(t in r['type'] for t in('Stakes','Listed','Açık')),'SATIŞ' in r['type'],pz or 0,known.mean(),int(d[5:7]),
                 hv[a]-hm,(hv[a]-hm)/hsd,hr[a],not known[a],(hv[a]-g['H']) if o and g['H'] and known[a] else 0,(hv[a]-max([x['H'] for x in hh[-5:] if x['H']] or [hv[a]])),(g['H']-max([x['H'] for x in hh[-6:-1] if x['H']] or [g['H']])) if o and g['H'] else 0,(g['hm']-hm) if o and g['hm'] and hm else 0,
                 h['age'] or 4,h['sex']=='e',h['sex'] in('d','k'),h['sex']=='g',kg[a],kg[a]-kg.mean(),order[a]/max(1,n-1),order[a]==0,order[a]==n-1,math.log1p(h['kgs']) if h['kgs'] else 0,not h['kgs'],
                 l[0] if l else 5.5,np.mean(l[:3]) if l else 5.5,min(l) if l else 6,len(l),sum(x==1 for x in l),('-' in h['l6'][-2:]) if h['l6'] else 0,bool(set(h['tack'])&{'DB','KG','GKR','K','KP'}),o and len(set(h['tack'])-set(g['tack']))>0,o and len(set(g['tack'])-set(h['tack']))>0,
                 jall[a],R['t'].get(h['tr']),R['o'].get(h['o']),R['s'].get(h['sire']),R['dam'].get(h['dam']),R['jt'].get((h['j'],h['tr'])),R['jv'].get((h['j'],r['v'])),R['tv'].get((h['tr'],r['v'])),R['ss'].get((h['sire'],surf)),R['j'].fin(h['j']),R['t'].fin(h['tr']),math.log1p(R['j'].n.get(h['j'],0)),
                 R['st'].fin((r['v'],surf,db,third)),R['st2'].fin((r['v'],surf,third)),
                 len(hh),sum(x['won'] for x in hh),sum(x['won']-x['p'] for x in hh)/(1+len(hh))**.5,sum(x['won']-x['p'] for x in hh[-3:]),hh[-1]['fr'] if o else 0,f(hh,3),max([x['fr'] for x in hh[-5:]] or [0]),f(sh,5),len(sh),f(dh,5),sum(x['v']==r['v'] for x in hh),
                 g['lm'] if o else 0,g['lo'] if o else 0,g['late'] if o else 0,math.log1p(D-g['D']) if o else 0,(pz-g['pz']) if o and pz and g['pz'] else 0,(r['dist']-g['dist'])/400 if o else 0,(kg[a]-g['kg']) if o else 0,o and g['j']==h['j'],(jall[a]-R['j'].get(g['j'])) if o else 0,o and g['tr']==h['tr'],o and g['surf']!=surf,
                 ev[a]-ev.mean(),(ev[a]-ev.mean())/(ev.std()+.3),er[a],mv[a]-mm,(mv[a]-mm)/(np.std(mv)+.3),(lm[a]-lm.mean())-(mv[a]-mm),g['beat'] if o else 0,f2(hh,'beat',3),max([x['won']*-x['lm'] for x in hh[-5:]] or [0]),o and g['fav'] and not g['won'],o and g['fin']==2,
                 r['claim'],ulke(r['v']),zz,zz*(lm[a]-lm.mean()),len(hh)>0 and not sh,len(sh),R['tl'].get((h['tr'],lay)),R['ts'].get((h['tr'],surf)),son('j',h['j'],D),son('t',h['tr'],D),(r['claim']>0)-(g['claim']>0) if o else 0,l[1]==2 if len(l)>1 else 0,hr[a]<3 and known[a],R['cu'].get((ulke(r['v']),min(9,int(np.sum(ag>ag[a])))))]+ek(a,h,hh,g,o,r,D,surf,db,third,lm[a]-lm.mean(),n,pz,ev,er,hv,hm,known))
                q=np.zeros((8,len(STEP)+1),'f4')
                for k,x in enumerate(reversed(hh[-8:])):
                    q[k]=[1,math.log1p(D-x['D'])/3-1.3,x['lm']-math.log(1/x['n']),x['won'],x['fr']*2,x['beat'],((x['H']-hm)/10 if x['H'] and known.any() else 0),not(x['H'] and known.any()),x['surf']==surf,x['v']==r['v'],max(-3,min(3,(r['dist']-x['dist'])/400)),x['j']==h['j'],(x['n']-9)/4,max(-2,min(2,(x['pz']-pz))) if pz and x['pz'] else 0,(x['kg']-kg[a])/4,x['late'],x['sf']-.5,k/4-1]
                Sr.append(q)
            fin=[h['fin'] or 99 for h in H]; win=set(r['win']) or {h['no'] for h in H if h['fin']==1}; won=[int(h['no'] in win) for h in H]
            if ok and sum(won)==1 and any(f==1 for f in fin):
                meta['races'].append(r['key']); meta['dates'].append(d); meta['sizes'].append(n); meta['won']+=won; meta['finish']+=fin; meta['no']+=[h['no'] for h in H]; meta['odds']+=[h['odds'] or 0 for h in H]; rows.extend(Xr); seq.extend(Sr); meta['agf']+=ag.tolist(); meta['slot2']+=[h['agf2'] for h in H]
            upd.append((r,H,ag,lm,won,fin,surf,pz,kg,order,db,hs,hm if known.any() else None))
        bek.extend(upd); nd=L[j]['d'] if j<len(L) else None
        if DONUK and nd and per(nd)==per(d): upd=[]
        else: upd=bek[:]; bek.clear()
        for r,H,ag,lm,won,fin,surf,pz,kg,order,db,hs,hm in upd:
            ran=[a for a,f in enumerate(fin) if f<99]; n=len(ran)
            if n<2: continue
            rr=np.argsort(np.argsort([fin[a] for a in ran],kind='stable'),kind='stable')+1
            ex=np.argsort(np.argsort(-ag[ran],kind='stable')); od=np.array([H[a]['odds'] or 0 for a in ran]); iv=np.where(od>1,1/np.maximum(od,1.01),0); iv=iv/iv.sum() if iv.sum()>.5 else ag[ran]
            ns=nscore(n); cur=[elo.get(H[a]['name'],(0.,1.,0)) for a in ran]; D0=date.fromisoformat(r['d']).toordinal(); base=np.average([c[0] for c in cur],weights=[1/(c[1]+.3) for c in cur]); mc=[mk.get(H[a]['name'],np.nan) for a in ran]; mb=np.nanmean(mc) if np.isfinite(mc).any() else 0.
            top=int(np.argmax(ag)); runs[r['key']]=[H[a]['name'] for a in ran]
            for q,a in enumerate(ran):
                h=H[a]; f=int(rr[q]); fr=.5-(f-1)/max(1,n-1); beat=(ex[q]+1-f)/max(1,n-1); p=ag[a]; w=won[a]
                for k,key in (('j',h['j']),('t',h['tr']),('o',h['o']),('s',h['sire']),('dam',h['dam']),('jt',(h['j'],h['tr'])),('jv',(h['j'],r['v'])),('tv',(h['tr'],r['v'])),('ss',(h['sire'],surf)),('st',(r['v'],surf,db,int(3*order[a]/len(H)))),('st2',(r['v'],surf,int(3*order[a]/len(H)))),('tl',(h['tr'],min(3,(h['kgs'] or 999)//30) if h['kgs'] else 4)),('ts',(h['tr'],surf)),('cu',(ulke(r['v']),min(9,int(np.sum(ag>ag[a])))))): R[k].add(key,w,p,beat)
                rec['j'][h['j']].append((D0,w-p,p)); rec['t'][h['tr']].append((D0,w-p,p))
                m,v,dd=cur[q]; v=min(1.,v+.0006*max(0,D0-dd)) if dd else 1.; K=v/(v+.8); obs=ns[f-1]+base; elo[h['name']]=(m+K*(obs-m),v*(1-K),D0)
                o=lm[a]-lm.mean()+mb; mk[h['name']]=o if not np.isfinite(mc[q]) else .6*mc[q]+.4*o
                hist[h['name']].append(dict(D=D0,surf=surf,dist=r['dist'],v=r['v'],n=n,fin=f,fr=fr,won=w,p=p,lm=lm[a],lo=math.log(iv[q]) if iv[q]>0 else lm[a],late=(math.log(iv[q])-math.log(ag[a]/ag[ran].sum())) if iv[q]>0 else 0,beat=beat,H=h['H'],hm=hm,pz=pz,kg=kg[a],j=h['j'],tr=h['tr'],tack=h['tack'],claim=r['claim'],fav=a==top,sf=order[a]/max(1,len(H)-1),rid=r['key'],stk=(r['v'],surf,db,int(3*order[a]/len(H))),sh=float(np.mean([c[0] for z,c in enumerate(cur) if z!=q]))))
        i=j
    X=np.array(rows,float); assert X.shape[1]==len(COLS),(X.shape,len(COLS)); X.tofile(W+'rows.f64'); np.array(seq,'f4').tofile(W+'sequences.f32'); np.save(W+'agf.npy',np.array(meta.pop('agf'))); json.dump(meta,open(W+'meta.json','w')); ST={}; [ST.setdefault(r['d']+'|'+r['v'],[]).append(r['no']) for r in L if r['starts']]; json.dump(ST,open(W+'starts.json','w')); print(len(meta['sizes']),'koşu',X.shape,meta['dates'][0],meta['dates'][-1],'NaN',np.isnan(X).sum(),'ilk koşusu bilinen at',round((X[:,COLS.index('hn')]>0).mean(),3))
def f2(q,k,m): return sum(x[k] for x in q[-m:])/(len(q[-m:])+1) if q else 0.
main()
