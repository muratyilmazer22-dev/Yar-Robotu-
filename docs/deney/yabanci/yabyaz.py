"""Kupon ölçümü için dosyalar: her model <W>/<ad>.1.f64 (1. altılı AGF'si) ve .2.f64 (2. altılı AGF'si). python yabyaz.py <PRE>"""
import sys,os; PRE=sys.argv[1]; os.environ['PRE']=PRE; sys.path.insert(0,'/tmp/claude-0/s/113190290051/scratchpad/code'); from yabolc import *
d=Y(); s2=np.array(d.M['slot2'],float); s2=np.maximum(s2,.05); s2=s2/np.bincount(d.rid,s2,d.N)[d.rid]; d.agf.tofile(W+'/agf1.f64'); s2.tofile(W+'/agf2.f64'); D2=np.log(s2)-d.LM; P=np.load(S+PRE+'_p.npz'); E=json.load(open(S+PRE+'_e.json'))
for k in P.files: d.p(P[k]).tofile(f'{W}/{k}.1.f64'); d.p(P[k]+E[k]*D2).tofile(f'{W}/{k}.2.f64')
k='hepsi' if 'hepsi' in P.files else P.files[-1]; ek={}; r=P[k]-E[k]*d.LM
for i,q in enumerate(d.M['races']):
    if d.M['dates'][i]>='2026-10-01': v,dd,n=q.split('|')[1],q[:10],q.split('|')[2]; ek[f'{dd}|{v}|{n}']={int(x):round(float(y),5) for x,y in zip(d.M['no'][d.st[i]:d.st[i+1]],r[d.st[i]:d.st[i+1]])}
json.dump({'e':E[k],'ek':ek},open(S+PRE+'_aday.json','w')); print(P.files,len(ek),'koşu dışa yazıldı')
