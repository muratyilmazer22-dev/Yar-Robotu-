// Resmî kapı kodu: şimdiki kupon ↔ serbest kupon, aynı sıralama. node olc.js <domestic|foreign> <parça> <n>
const g=require('./scripts/blind-gate');const [scope,part,n]=[process.argv[2],+process.argv[3],+process.argv[4]];const fs=require('fs');const t0=Date.now();
const keep=(d,c)=>[...`${d}|${c}`].reduce((s,x)=>(s*31+x.charCodeAt(0))>>>0,7)%n===part;
const d=scope==='domestic'?g.domesticPools(g.domesticData(),g.EXAM_FROM,keep):g.foreignPools(g.foreignCards().filter(c=>c.date>=g.EXAM_FROM&&keep(c.date,c.venue)),1);
const o={};for(const s of [0,1]){globalThis.SERBEST=!!s;o[s]=g.measure(d).budgets;}
fs.writeFileSync(`${__dirname}/${scope}_${part}.json`,JSON.stringify(o));console.log(scope,part,d.pools.length,'altılı',Math.round((Date.now()-t0)/1000),'sn');
