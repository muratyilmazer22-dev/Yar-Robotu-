"""Aynı altılılar, aynı olasılık: sabit tek kupon, tutarı sistemin seçtiği tek kupon, iki kuponlu kart (canlıdaki)."""
import sys; sys.argv=['x']; src=open('/tmp/claude-0/s/113190290051/scratchpad/code/tutarbak.py').read().split("if __name__")[0]; exec(src)
G={(d,f'{c}|{s}'):h for d,c,s,i,h in json.load(open(S+'altili_gercek.json'))}
for ad,O in (('seçim',s),('doğrulama',d)):
    O=[x for x in O if (x[0],x[1]) in G]; top=np.zeros((3,3))
    for b in (100,180,300,600):
        j=B.index(b); k=[100,180,300,600].index(b)*4; a,f=sec(O,j,L[j]); g=np.array([G[x[0],x[1]] for x in O],float); assert (g[:,k]==f[:,0]).mean()>.999,(g[:,k]==f[:,0]).mean()
        r=[((h==6).sum(),(h>=5).sum(),t.mean()) for h,t in ((f[:,0],f[:,1]*1.25),(a[:,0],a[:,1]*1.25),(g[:,k+2],g[:,k+3]))]; top+=np.array(r)
        print(ad,len(O),b,'TL |',' | '.join(f'{n}: {x} · {y} ({t:.0f} TL)' for n,(x,y,t) in zip(('tek','tek oto','iki kupon'),r)))
    print(ad,'toplam',top[:,:2].astype(int).tolist())
