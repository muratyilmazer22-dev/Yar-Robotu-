// İki kutu serbest: kutular tek ayaktan bölünmek zorunda değil, örtüşebilir. Aynı kolon sayısında modellenen ihtimal ve gerçekleşen 6/6, 5/6+.
// node ikikutu.js <work> <p.f64> <bütçe> <başlangıç> <bitiş>
const fs=require('fs');const R='/home/user/Yar-Robotu-/lib/';const free=require(R+'free-single'),split=require(R+'split-coupon');const {Worker,isMainThread,parentPort,workerData}=require('worker_threads');const S='/tmp/claude-0/s/113190290051/scratchpad/';
function pools(work,fp,from,to,part,n){const M=JSON.parse(fs.readFileSync(S+work+'/meta.json'));const rd=f=>{const b=fs.readFileSync(f);return new Float64Array(b.buffer,b.byteOffset,b.length/8);};const p=rd(S+fp);const A=fs.readFileSync(S+work+'/agf.npy');const AG=new Float64Array(A.buffer.slice(A.byteOffset+128,A.byteOffset+A.length));const st=[0];M.sizes.forEach(s=>st.push(st.at(-1)+s));const at=new Map(M.races.map((k,i)=>[k,i]));
 const meets=[...new Set(M.races.filter((k,i)=>M.dates[i]>=from&&M.dates[i]<to).map(k=>k.split('|').slice(0,2).join('|')))].filter((_,i)=>i%n===part);const out=[];
 for(const m of meets){const [d,c]=m.split('|');let t;try{t=fs.readFileSync(`${S}raw/${d}_${c}_P.csv`,'utf8');}catch{continue;}let no=0;const starts=new Set();for(const line of t.split('\n')){const r=/^(\d+)\.\s*Ko[sş]u/i.exec(line);if(r)no=+r[1];if(/6'L[Iİ]\s+GANYAN\s+Bu/i.test(line.replace(/[’`´]/g,"'")))starts.add(no);}
  for(const s of starts){const ix=[0,1,2,3,4,5].map(k=>at.get(`${m}|${s+k}`));if(ix.some(x=>x===undefined))continue;out.push({d,legs:ix.map((i,k)=>{const a=st[i],z=st[i+1];const u=[];for(let j=a;j<z;j++)u.push({number:j-a+1,winProbability:p[j],marketProbability:AG[j],won:M.won[j]});u.sort((x,y)=>y.winProbability-x.winProbability);return{no:s+k,ranked:u};})});}}
 return out;}
module.exports={pools};
const prod=a=>a.reduce((x,y)=>x*y,1);
// Her ayakta A=[a0,a1), B=[b0,b1) aralığı; hamle: bir ayağın aralıkları. value = PA+PB-PAB
function climb(cum,limit,start){const g=(i,x)=>x<=0?0:cum[i][Math.min(x,cum[i].length)-1];const W=(i,[f,t])=>g(i,t)-g(i,f);const I=(i,x,y)=>{const f=Math.max(x[0],y[0]),t=Math.min(x[1],y[1]);return t>f?g(i,t)-g(i,f):0;};
 let A=start[0].map(x=>[...x]),B=start[1].map(x=>[...x]);const cost=(A,B)=>prod(A.map(x=>x[1]-x[0]))+prod(B.map(x=>x[1]-x[0]));const val=(A,B)=>prod(A.map((x,i)=>W(i,x)))+prod(B.map((x,i)=>W(i,x)))-prod(A.map((x,i)=>I(i,x,B[i])));
 let v=val(A,B);const opts=i=>{const o=[];const n=Math.min(10,cum[i].length);for(let f=0;f<Math.min(5,n);f++)for(let t=f+1;t<=n;t++)o.push([f,t]);return o;};const O=cum.map((_,i)=>opts(i));
 for(let it=0;it<40;it++){let bv=v+1e-12,bm=null;
  // tek kutuda iki ayak birden (büyüt/küçült) ya da bir ayakta iki kutu birden
  for(const X of [0,1]){const Q=X?B:A,N=X?A:B;const cN=prod(N.map(x=>x[1]-x[0]));const left=limit-cN;const w=Q.map((x,i)=>W(i,x)),s=Q.map(x=>x[1]-x[0]),z=Q.map((x,i)=>I(i,x,N[i]));const PN=prod(N.map((x,i)=>W(i,x)));
   for(let i=0;i<6;i++)for(let j=i+1;j<6;j++){let rs=1,rw=1,rz=1;for(let k=0;k<6;k++)if(k!==i&&k!==j){rs*=s[k];rw*=w[k];rz*=z[k];}
    for(const oi of O[i]){const si=oi[1]-oi[0];if(rs*si>left)continue;const wi=W(i,oi),zi=I(i,oi,N[i]);for(const oj of O[j]){const c=rs*si*(oj[1]-oj[0]);if(c>left)continue;const y=rw*wi*W(j,oj)+PN-rz*zi*I(j,oj,N[j]);if(y>bv){bv=y;bm=[X,i,oi,j,oj];}}}}}
  for(let i=0;i<6;i++){const sa=prod(A.map((x,k)=>k===i?1:x[1]-x[0])),sb=prod(B.map((x,k)=>k===i?1:x[1]-x[0])),wa=prod(A.map((x,k)=>k===i?1:W(k,x))),wb=prod(B.map((x,k)=>k===i?1:W(k,x))),wz=prod(A.map((x,k)=>k===i?1:I(k,x,B[k])));for(const x of O[i]){const ca=sa*(x[1]-x[0]);if(ca>=limit)continue;for(const y of O[i]){if(ca+sb*(y[1]-y[0])>limit)continue;const q=wa*W(i,x)+wb*W(i,y)-wz*I(i,x,y);if(q>bv){bv=q;bm=[2,i,x,i,y];}}}}
  if(!bm)break;const[X,i,oi,j,oj]=bm;if(X===2){A[i]=oi;B[i]=oj;}else{const Q=X?B:A;Q[i]=oi;Q[j]=oj;}v=bv;}
 return{A,B,v,c:cost(A,B)};}
function run(a,part,n){const [work,fp,b,from,to]=a;const out=[];let sv=0,gv=0;for(const pool of pools(work,fp,from,to,part,n)){const q=free.plan(pool.legs,+b,1.25,{fullFill:true,mode:'form'});if(!q.ok)continue;const sp=split.of({...q.plan,picks:q.picks,economy:false},+b);if(!sp)continue;
  const limit=sp.columns;const cum=q.picks.map(p=>p.coverChance);const idx=(no,units)=>{const r=q.picks.find(p=>p.no===no).ranked;const k=units.map(u=>r.indexOf(u));return[Math.min(...k),Math.max(...k)+1];};const st=sp.tickets.map(t=>t.legs.map(l=>idx(l.no,l.units)));
  const starts=[st];const sg=q.picks.map(p=>[0,Math.max(1,p.count)]);starts.push([sg.map((x,i)=>i%2?[0,1]:x),sg.map((x,i)=>i%2?x:[0,1])]);starts.push([sg.map((x,i)=>i<3?[0,1]:x),sg.map((x,i)=>i<3?x:[0,1])]);
  let best=null;for(const s of starts){const r=climb(cum,limit,s);if(!best||r.v>best.v)best=r;}
  const win=q.picks.map(p=>p.ranked.findIndex(u=>u.won||u.members?.some(m=>m.won)));const h=x=>x.filter(([f,t],i)=>win[i]>=f&&win[i]<t).length;sv+=sp.chance;gv+=best.v;out.push([pool.d,Math.max(...st.map(h)),Math.max(h(best.A),h(best.B)),sp.chance,best.v]);}
 return out;}
if(isMainThread&&require.main===module){const a=process.argv.slice(2);Promise.all([0,1,2,3].map(i=>new Promise((y,x)=>{const w=new Worker(__filename,{workerData:{a,i}});w.on('message',y);w.on('error',x);}))).then(r=>{const o=r.flat();const c=(k,L)=>o.filter(x=>x[k]>=L).length;const dz=L=>{const q={};o.forEach(x=>{q[x[0]]=(q[x[0]]||0)+(x[2]>=L)-(x[1]>=L);});const v=Object.values(q);return(v.reduce((a,b)=>a+b,0)/Math.sqrt(v.reduce((a,b)=>a+b*b,0)||1)).toFixed(1);};console.log(a.join(' '),o.length,'altılı | beklenen 6/6',o.reduce((s,x)=>s+x[3],0).toFixed(1)+'→'+o.reduce((s,x)=>s+x[4],0).toFixed(1),'| gerçek 6/6',c(1,6)+'→'+c(2,6),'z',dz(6),'5/6+',c(1,5)+'→'+c(2,5),'z',dz(5));});}
else if(!isMainThread&&Array.isArray(workerData.a)&&workerData.a.length===5)parentPort.postMessage(run(workerData.a,workerData.i,4));
