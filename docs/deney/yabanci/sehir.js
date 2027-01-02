const g=require('./scripts/bg_sehir');const fs=require('fs');const [part,n]=[+process.argv[2],+process.argv[3]];const t0=Date.now();
const keep=(d,c)=>[...`${d}|${c}`].reduce((s,x)=>(s*31+x.charCodeAt(0))>>>0,7)%n===part;
const d=g.foreignPools(g.foreignCards().filter(c=>c.date>=g.EXAM_FROM&&keep(c.date,c.venue)),1);const m=g.measure(d);
const P={};for(const r of d.races)P[r.key]=r.ranked.map(h=>[Number(h.number),+h.winProbability.toFixed(5)]);
fs.writeFileSync(`${__dirname}/sehir_${process.env.SEHIR}_${part}.json`,JSON.stringify({races:m.races,budgets:m.budgets,P}));console.log(process.env.SEHIR,part,d.pools.length,d.races.length,Math.round((Date.now()-t0)/1000),'sn');
