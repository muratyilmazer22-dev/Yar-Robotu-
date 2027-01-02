"""Gelecek sızıyor mu: 2025-03-01'den sonraki bütün sonuçlar karıştırılır, önceki günlerin satırları aynı kalmalı; aynı günün sonucu da satırı değiştirmemeli."""
import pickle,random,os,subprocess,numpy as np,json,sys
S='/tmp/claude-0/s/113190290051/scratchpad/'; L=pickle.load(open(S+'yab.pkl','rb')); random.seed(1); G='2025-03-01'
L=[r for r in L if r['d']<'2025-03-15']
import copy; B=copy.deepcopy(L)
for r in B:
    if r['d']>=G:
        f=[h['fin'] for h in r['H']]; o=[h['odds'] for h in r['H']]; random.shuffle(f); random.shuffle(o)
        for h,a,b in zip(r['H'],f,o): h['fin']=a; h['odds']=b
        w=[h['no'] for h in r['H'] if h['fin']==1]; r['win']=w
src=open(S+'code/yabsatir.py').read(); out=[]
for nm,q in (('sa',L),('sb',B)):
    os.makedirs(S+nm,exist_ok=True); pickle.dump(q,open(S+nm+'.pkl','wb')); c=src.replace("W=S+'work_y/'",f"W=S+'{nm}/'").replace("S+'yab.pkl'",f"S+'{nm}.pkl'"); exec(compile(c,nm,'exec'),{'__name__':'x'}); M=json.load(open(S+nm+'/meta.json')); X=np.fromfile(S+nm+'/rows.f64').reshape(-1,len(M['columns'])); Q=np.fromfile(S+nm+'/sequences.f32','f4').reshape(len(X),-1); z=np.array(M['sizes']); st=np.r_[0,np.cumsum(z)]; out.append({k:(d,X[st[i]:st[i+1]],Q[st[i]:st[i+1]]) for i,(k,d) in enumerate(zip(M['races'],M['dates']))})
a,b=out; n=bad=0; son=0
for k in a:
    if k not in b: continue
    d=a[k][0]
    if d<=G: n+=1; bad+=not(np.array_equal(a[k][1],b[k][1]) and np.array_equal(a[k][2],b[k][2]))
    else: son+=not np.array_equal(a[k][1],b[k][1])
print('sınanan koşu (o gün dahil)',n,'değişen',bad,'| sonraki günlerde değişen (beklenir)',son)
