// Uygulamanın kendisi, gerçek bülten: her bütçede kupon, denetim rozeti, uyarı; 300 TL üstünde KURAL A
const {read,session}=require('/home/user/Yar-Robotu-/tests/app-harness');
(async()=>{for(const [f,a,b] of [['fixtures/izmir-2026-12-27-tjk-program.csv','27/12/2026','03/01/2027']]){const app=session(new Map());await app.boot();await app.analyze(read(f).replace(a,b));let once=null;
for(const budget of [60,100,180,220,300,450,600,1200,2400]){app.byId('butceInput').value=String(budget);app.evaluate(`saveBulletinDraft("program", { text: "", budget: "${budget}" }); renderKurguCoupons()`);
const c=app.json('Object.values(lastCoupons).map((c)=>({e:c.error,t:c.total,n:c.picks&&c.picks.map(p=>p.count).join("-"),g:c.picks&&c.picks.map(p=>p.ranked.slice(0,p.count).map(u=>u.number)),b:c.auditBadge&&c.auditBadge.key,l:c.auditBadge&&c.auditBadge.label,r:(c.guardRepairs||[]).length,d:c.picks&&c.picks.map(p=>p.difficulty&&p.difficulty.label).join(","),s:c.nextStep&&c.nextStep.cost,p:c.sixLegProbability}))');
const h=app.byId('kurguCoupons').innerHTML;const bad=(h.match(/REDDED|RED<|data-budget-fit|undefined|NaN|doğrulanamadı/g)||[]).join();
let dus='';if(budget>=300){if(once)c.forEach((x,i)=>x.g.forEach((l,j)=>{if(once[i].g[j].some(n=>!l.includes(n)))dus+='!'+i+j;}));once=c;}
console.log(budget,c.map(x=>x.e||`${x.n} ${x.t}TL %${(100*x.p).toFixed(2)} ${x.b} sıradaki:${x.s??'-'}`).join(' | '),'uyarı:',bad||'yok','düşen:',dus||'yok');if(budget===180)console.log('   ',c[0].d);}
app.close();}process.exit(0);})();
