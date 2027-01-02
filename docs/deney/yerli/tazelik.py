"""AGF'nin tazeliği: iki altılıya giren koşuda ilk AGF (1. altılı kapanışı) ↔ ikinci AGF (2. altılı kapanışı, sonra)."""
exec(open('/tmp/claude-0/s/113190290051/scratchpad/olc.py').read())
import re
R=S+'raw/'; A={}; T={}; P1={}
for f in sorted(os.listdir(R)):
    if not f.endswith('_P.csv'): continue
    k='|'.join(f[:-6].split('_')); no=0; st=[]
    for l in open(R+f,errors='replace'):
        m=re.match(r'^(\d+)\. ?Ko[^:]*:\s*(\d+)\.(\d+)',l)
        if m: no=int(m[1]); T[f'{k}|{no}']=int(m[2])*60+int(m[3]); continue
        if re.search(r"6'L[Iİ] GANYAN Bu",l): st.append(no)
        q=l.split(';')
        if len(q)>10 and q[0].isdigit() and '%' in q[10]: A[f'{k}|{no}',int(q[0])]=[float(x) for x in re.findall(r'%([\d.]+)',q[10])]
    P1[k]=st
E=[json.loads(l) for l in open(S+'work/entries.jsonl')]; EK={e['key']:e for e in E}; E=[EK[k] for k in d.M['races']]; assert all(len(e['horses'])==z for e,z in zip(E,d.sz))
a1=np.full(len(d.agf),np.nan); a2=a1.copy(); i=0
for e in E:
    for h in e['horses']:
        v=A.get((e['key'],h['number']))
        if v and len(v)>1: a1[i],a2[i]=v[0],v[1]
        i+=1
n=np.bincount(d.rid,np.isfinite(a1)&(a1>0)&(a2>0),d.N)==d.sz; gap=np.array([(T.get('|'.join(k.split('|')[:2]+[str(P1[k.rsplit('|',1)[0]][1])]),0)-T.get('|'.join(k.split('|')[:2]+[str(P1[k.rsplit('|',1)[0]][0])]),0)) if len(P1.get(k.rsplit('|',1)[0],[]))>1 else 0 for k in d.M['races']])
print('iki AGF tam koşu',n.sum(),'saat farkı dk ort',gap[n].mean().round(0),'medyan',np.median(gap[n]))
u=n[d.rid]; L1=np.where(u,np.log(np.where(u,a1,1)),0); L2=np.where(u,np.log(np.where(u,a2,1)),0)
d.sel=d.sel&n; d.val=d.val&n; d.cmp(L1,L2,'halk: erken AGF → geç AGF')
B=d.L-np.log(d.agf); d.cmp(B+L1,B+L2,'v380: erken AGF → geç AGF'); np.savez(S+'ikiagf.npz',L1=L1,L2=L2,n=n,gap=gap)
p1=d.p(L1);p2=d.p(L2); print('ort mutlak fark (puan)',100*np.abs(p1-p2)[u].mean(),'favori değişen koşu %',100*(np.bincount(d.rid,(d.rank(L1)==0)&(d.rank(L2)==0),d.N)[n]==0).mean())
for lo,hi in ((0,45),(45,75),(75,105),(105,999)):
    m=n&(gap>lo)&(gap<=hi); 
    if m.sum()>500: d.sel=m; d.val=m; print(lo,hi,end=' '); d.cmp(B+L1,B+L2,'dk aralığı')
