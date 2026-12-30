#!/usr/bin/env node
// Üç kör bülten: motor + Usta Strateji Özeti, sonucu bilmeden. Çıktı: docs/KOR-BULTEN-TESTI.md
//
//   npm run blind:bulletins [-- --seed=364]
//
// Seçim sabit tohumla çekilir: sürprizli yerli altılılardan bir, favorili yerli altılılardan bir, yabancıdan bir.
// Zorluk sınıfı için kazananlara bakılır; kupon ve metin kurulurken BAKILMAZ. Model o haftadan, bilgi tabanı o günden
// önceki sonuçlardan kurulur. Metindeki her sayı ve at adı kaynağıyla karşılaştırılır (lib/strategy-audit.js).
const fs = require('node:fs');
const path = require('node:path');
const gate = require('./blind-gate');
const { loadRaces, buildRows, fitExponent } = require('./win-model/data');
const strategy = require('../lib/strategy-summary');
const { unsupported } = require('../lib/strategy-audit');

const FILE = path.join(__dirname, '..', 'docs', 'KOR-BULTEN-TESTI.md');
const BUDGETS = [150, 300];

// Tohumlu çekiliş: aynı tohum her zaman aynı üç bülteni seçer.
const spin = (seed, size) => {
  const value = (seed * 2654435761) >>> 0;
  return ((value ^ (value >>> 15)) >>> 0) % size;
};
const draw = (list, seed) => list[spin(seed, list.length)];

const numberOf = (horse) => Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
const covers = (unit, winners) => (unit.members?.length ? unit.members : [unit]).some((horse) => winners.includes(numberOf(horse)));
const favouriteWon = (leg, winners) => covers(leg.ranked.reduce((best, horse) => ((horse.marketProbability || 0) > (best.marketProbability || 0) ? horse : best)), winners);

const loaded = {};
async function factsBefore(scope, day) {
  loaded[scope] ||= loadRaces(scope);
  const races = (await loaded[scope]).filter((race) => race.date < day);
  const exponent = scope === 'foreign' ? fitExponent(races.filter((race) => race.date < gate.EXAM_FROM)) : 1;
  const { facts } = buildRows(races, () => 0, exponent);
  return { ...facts, from: races[0].date, to: races.at(-1).date, exponent };
}

async function main() {
  for (const scope of ['domestic', 'foreign']) loaded[scope] = loadRaces(scope);
  const seed = Number(process.argv.find((item) => item.startsWith('--seed='))?.slice(7)) || 364;
  const proof = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'coupon-blind-summary.json'), 'utf8'));
  const usable = (pool) => pool.legs.every((leg) => leg.ranked.every((horse) => horse.winProbability > 0)) && pool.winners().every((list) => list?.length);
  const domestic = gate.domesticPools(gate.domesticData(), gate.EXAM_FROM).pools.filter(usable);
  const cards = gate.foreignCards().filter((card) => card.date >= gate.EXAM_FROM);
  const favourites = (pool) => pool.winners().filter((winners, index) => favouriteWon(pool.legs[index], winners)).length;
  // Çekilen kartta altılı yoksa sıradaki kart.
  const first = spin(seed + 2, cards.length);
  const foreign = [...cards.slice(first), ...cards.slice(0, first)].values().map((card) => gate.foreignPools([card], 1).pools.filter(usable)).find((pools) => pools.length);
  const picked = [
    { scope: 'domestic', kind: 'Yerli, sürprizli (6 ayağın en çok 1 tanesini AGF favorisi kazandı)', pool: draw(domestic.filter((pool) => favourites(pool) <= 1), seed) },
    { scope: 'domestic', kind: 'Yerli, favorili (en az 4 ayağı AGF favorisi kazandı)', pool: draw(domestic.filter((pool) => favourites(pool) >= 4), seed + 1) },
    { scope: 'foreign', kind: 'Yabancı program', pool: draw(foreign, seed) }
  ];
  const lines = ['# Üç kör bülten testi', '', `Üreten: \`npm run blind:bulletins\` · tohum ${seed}. Kupon ve metin kurulurken kazananlar gizliydi; model ve bilgi tabanı yalnız önceki günleri biliyordu.`, ''];
  let faults = 0;
  for (const { scope, kind, pool } of picked) {
    const [date, venue, start] = pool.key.split('|');
    const facts = await factsBefore(scope, date);
    const races = pool.legs.map((leg) => leg.race);
    lines.push(`## ${kind}`, '', `${venue}, ${date.split('-').reverse().join('.')}, ${start}. koşudan başlayan altılı. Bilgi tabanı: ${facts.races.toLocaleString('tr-TR')} koşu, son gün ${facts.to.split('-').reverse().join('.')}.`, '');
    for (const budget of BUDGETS) {
      const planned = gate.couponOf(pool, budget);
      const coupon = { ...planned.plan, picks: planned.picks };
      const context = { races, facts, proof: proof[scope].proof };
      const summary = strategy.forCoupon(coupon, context);
      const wrong = unsupported(summary, coupon, context);
      faults += wrong.length;
      const winners = pool.winners();
      const hits = coupon.picks.map((pick, index) => pick.ranked.slice(0, pick.count).some((unit) => covers(unit, winners[index])));
      lines.push(`### ${budget} TL`, '', ...summary.lines.map((line) => `- **${line.title}:** ${line.text}`), '',
        `**Sonuç açılınca:** ${hits.filter(Boolean).length}/6 ayak tuttu${hits.every(Boolean) ? '' : ` (yatan: ${hits.flatMap((hit, index) => (hit ? [] : [`${index + 1}. ayak, kazanan #${winners[index].join('/#')}, model sırası ${coupon.picks[index].ranked.findIndex((unit) => covers(unit, winners[index])) + 1}`])).join('; ')})`}. Kaynağı bulunamayan sayı ya da at: ${wrong.length}.`, '');
      if (wrong.length) lines.push(`Kaynaksız: ${wrong.join(', ')}`, '');
    }
  }
  fs.writeFileSync(FILE, `${lines.join('\n').trim()}\n`);
  console.log(`${path.basename(FILE)} yazıldı · kaynaksız ifade ${faults}`);
  if (faults) process.exitCode = 1;
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
