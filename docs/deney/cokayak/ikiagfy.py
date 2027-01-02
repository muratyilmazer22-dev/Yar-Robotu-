"""YERLİ: iki altılıya giren koşuda 1. ve 2. AGF. v380 olasılığının üstüne fark (ln AGF2 − ln AGF1)."""
import sys,os,re; os.environ['DOGRULA']='1'; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from ortak import *
S='/tmp/claude-0/s/113190290051/scratchpad/'; d=D(S+'work',np.load(S+'v380.npy')); meet={}
for i,k in enumerate(d.M['races']): a=k.split('|'); meet.setdefault((a[0],a[1]),{})[int(a[2])]=i
A1=np.full(len(d.L),np.nan); A2=A1.copy(); ikinci=np.zeros(d.N)
for (g,c),R in meet.items():
    try: t=open(f'{S}raw/{g}_{c}_P.csv',encoding='utf8',errors='replace').read()
    except OSError: continue
    no=0; rows=[]; st=[]
    def bit():
        if no in R and rows:
            i=R[no]; a,b=d.st[i],d.st[i+1]; v=[re.findall(r'%(\d+(?:\.\d+)?)',x) for x in rows]
            # kalan atlar (Koşmaz olmayanlar) çalışma satırlarıyla aynı sırada
            if len(rows)==b-a and all(len(x)>=2 for x in v): A1[a:b]=[float(x[0]) for x in v]; A2[a:b]=[float(x[1]) for x in v]
    for l in t.split('\n'):
        m=re.match(r'\s*(\d{1,2})\. ?Ko[sş]u',l)
        if m: bit(); no=int(m[1]); rows=[]; continue
        if re.search(r"6'L[Iİ]\s+GANYAN\s+Bu",re.sub("[’`´]","'",l),re.I): st.append(no)
        if re.match(r'\d{1,2};',l) and 'Koşmaz' not in l:
            x=[q for q in l.split(';') if '%' in q]
            if x: rows.append(x[0])
    bit()
    for s in st[1:]:
        for q in range(6):
            if s+q in R: ikinci[R[s+q]]=1
ok=np.array([np.isfinite(A1[a:b]).all() and A1[a:b].sum()>60 and A2[a:b].sum()>60 for a,b in zip(d.st[:-1],d.st[1:])]); print('okunan',np.isfinite(A1).mean().round(3),'iki AGF',ok.mean().round(3)); ag=np.log(d.agf); nrm=lambda A:(lambda v:np.log(v/np.bincount(d.rid,v,d.N)[d.rid]))(np.maximum(np.nan_to_num(A),.05))
l1,l2=nrm(A1),nrm(A2); k=ok[d.rid]; print('temel AGF hangisi: 1 ile fark',np.abs(ag-l1)[k].mean().round(4),'2 ile fark',np.abs(ag-l2)[k].mean().round(4))
np.savez(S+'ikiagf_yerli.npz',l1=l1,l2=l2,ok=ok); d.sel&=ok; d.val&=ok; x=np.where(k,l2-l1,0.); d.test(x,'AGF2−AGF1 (v380 üstüne)'); O=d.L
d.L=l1*0
def S_(cols,n): V=np.column_stack([d.cen(c) for c in cols]); b,se=d.fit(V,d.sel,L=np.zeros(len(O))); print('  ağırlık',n,b.round(2),se.round(2)); return V@b
a=S_([l1],'AGF1'); b=S_([l2],'AGF2'); d.cmp(a,b,'1. AGF → 2. AGF'); d.cmp(a,S_([l1,l2],'ikisi'),'1. AGF → ikisi'); d.cmp(O,S_([O,x],'v380, fark'),'v380 → v380 + fark')
