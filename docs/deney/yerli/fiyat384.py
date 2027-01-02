import sys; sys.argv=['x']; src=open('/tmp/claude-0/s/113190290051/scratchpad/code/tutarbak.py').read().split("if __name__")[0]
src=src.replace("for j in range(6)","for j in range(len(B))").replace('B=[100,150,180,300,600,1200]','B=[60,80,100,120,150,180,220,260,290]').replace('v=max(300 if b>=300 else 0,int(np.floor(b*s+.5)))','v=min(299,int(np.floor(b*s+.5)))').replace("tutar383_","tutar384_"); exec(src)
print('PRICE',[[round(b/1.25),float(f'{l:.3g}')] for b,l in zip(B,L)]); rap('seçim',s,1.25); rap('doğr',d,1.25)
# doğrulamada harcama eşitlenince (fiyat yine yalnız olasılıktan)
rap('doğr, eşit para',d,1.25,[fiyat(d,j) for j in range(len(B))])
