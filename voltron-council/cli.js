#!/usr/bin/env node
// 360° RÖNTGEN + VOLTRON KÖR YARIŞI → data/voltron-xray.json
//   node voltron-council/cli.js     yaklaşık bir dakika; yabancı röntgen kupon kuralı değişmedikçe dosyadan okunur.
// Yalnız ölçer: puana, kupona, arşive ve onay dosyalarına yazmaz.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const live = require('../scripts/coupon-blind-summary');
const { loadRows, observeAll } = require('../backtest-validator/dataset');
const { itemsOf, SOURCES: LAB } = require('../backtest-validator/cli');
const walk = require('../backtest-validator/walk-forward');
const autopsy = require('../detective-v2/autopsy');
const v1 = require('../lib/intelligence/detective-bot');
const council = require('./council');
const dataset = require('./dataset');
const exam = require('./exam');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'data', 'voltron-xray.json');
const OWN = ['council', 'dataset', 'exam', 'gatekeeper'].map((name) => `voltron-council/${name}.js`);
const shaOf = (files) => { const hash = crypto.createHash('sha256'); for (const file of files) hash.update(file).update(fs.readFileSync(path.join(ROOT, file))); return hash.digest('hex').slice(0, 16); };
const fingerprint = () => crypto.createHash('sha256').update(live.fingerprint() + shaOf([...new Set([...LAB, ...OWN])])).digest('hex').slice(0, 16);
const foreignPrint = () => crypto.createHash('sha256').update(live.fingerprint() + shaOf(OWN)).digest('hex').slice(0, 16);
const spanOf = (pools) => ({ from: pools[0].date, to: pools.at(-1).date, pools: pools.length });

// Röntgen ve düello (duel-cli.js) aynı veriyi, aynı beyin sınavını ve aynı geçmiş kanıtı kullanır.
async function prepare() {
  const { rows } = loadRows();
  const { pools, scored } = await dataset.build('domestic');
  const cards = observeAll(rows, scored);
  const winners = Object.fromEntries(rows.map((row) => [`${row.race_date}|${row.city}|${row.race_no}`, row.results.runners.filter((runner) => Number(runner.finishPosition) === 1).map((runner) => Number(runner.horseNumber))]));
  const items = itemsOf({ cards, truth: winners });
  const solved = await walk.run(items);
  const records = Object.values(cards).map((card) => card.record);
  const evidenceBefore = (day) => council.evidenceOf(autopsy.evaluate(records.filter((record) => record.d < day), v1.winnersIndex(rows.filter((row) => row.race_date < day))));
  const signals = Object.fromEntries(Object.entries(cards).map(([key, { record }]) => {
    const own = {};
    for (const [id, hits] of Object.entries(record.s)) for (const [number] of hits) (own[number] ||= []).push(id);
    return [key, own];
  }));
  // Canlı gölge ekranın kullandığı kanıt: bütün arşiv. Sınavlar bununla DEĞİL, haftalık geçmişle yapılır.
  const evidence = council.evidenceOf(autopsy.evaluate(records, v1.winnersIndex(rows)));
  return { pools, items, solved, evidenceBefore, evidence, signals };
}

async function main() {
  const { pools, solved, evidenceBefore, evidence, signals } = await prepare();
  const contest = exam.race({ pools, budgets: dataset.BUDGETS, folds: solved.folds, evidenceBefore, answers: solved.answers, signals });
  const old = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : null;
  const print = foreignPrint();
  const foreign = old?.foreign?.print === print ? old.foreign : await dataset.build('foreign').then(({ pools: list }) => ({ print, ...spanOf(list), ...exam.xray(list, 300) }));
  const result = {
    fingerprint: fingerprint(), measuredAt: new Date().toISOString(), budget: 300, rule: council.RULE,
    domestic: { ...spanOf(pools), ...exam.xray(pools, 300) }, foreign,
    rescue: exam.rescue(pools.filter((pool) => pool.date >= contest.from), 300, solved.answers), contest, evidence
  };
  fs.writeFileSync(FILE, `${JSON.stringify(result)}\n`);
  report(result);
}

function report({ domestic, foreign, rescue, contest, evidence }) {
  const row = (zone) => `${council.TRAITS[zone.trait]} ${zone.name}: %${zone.rate} (${zone.hits}/${zone.legs}), z ${zone.z}, AGF'ye göre ${zone.surplus}`;
  for (const [name, side] of [['YERLİ', domestic], ['YABANCI', foreign]]) {
    console.log(`\n${name} · ${side.from} – ${side.to} · ${side.pools} altılı · ayak isabeti %${side.map.rate}`);
    console.log(`  GÜÇLÜ  ${side.map.zones.filter((zone) => zone.grade === 'strong').reverse().map(row).join('\n         ')}`);
    console.log(`  ZAYIF  ${side.map.zones.filter((zone) => zone.grade === 'weak').map(row).join('\n         ')}`);
    const { last } = side;
    console.log(`  5/6 kalan ${last.five}: yatan ayak tek ${last.single} · kazanan sıradaki ilk at ${last.next}, ikinci ${last.second}, daha geride ${last.later}`);
    for (const trait of last.traits) console.log(`    ${trait.label}: ${trait.groups.slice(0, 7).map((group) => `${group.name} ${group.dead} (%${group.share}, payı %${group.base}, z ${group.z})`).join(' · ')}`);
  }
  console.log(`\nBEYİN 5/6'da (${contest.from} sonrası): ${rescue.five} kupon · kurtarırdı ${rescue.saved} · tutan ayağı bozardı ${rescue.broken} · tek ayakta yattı ${rescue.single}`);
  console.log(`  ${rescue.types.map((type) => `${type.name}: yatan ${type.dead}, kurtaran ${type.saved}, bozan ${type.broken}`).join(' · ')}`);
  console.log(`Kanıtlı işaretler (bütün arşiv): artı ${evidence.plus.join(', ') || '-'} · risk ${evidence.risk.join(', ') || '-'}`);
  console.log(`\nKÖR YARIŞ ${contest.from} – ${contest.to} · ${contest.pools} altılı · KURAL A bozulan ${contest.nested} · 300 TL kararları ${JSON.stringify(contest.reasons)}`);
  for (const arm of Object.values(contest.arms)) {
    console.log(`  ${arm.label} · ${arm.swaps} takas`);
    for (const { budget, system, council: mine, up, down, broken, p6, p5 } of arm.budgets) console.log(`    ${budget} TL [0..6] ${system.hits.join('·')} → ${mine.hits.join('·')} · ayak ${system.legHits} → ${mine.legHits} · yükselen ${up}, gerileyen ${down} (5+'dan düşen ${broken}) · 6/6 p=${p6.p}, 5/6+ p=${p5.p}`);
  }
  console.log(`KAPI: ${contest.gate.label}`);
  for (const check of contest.gate.checks) console.log(`  ${check.pass ? '✓' : '✗'} ${check.label}${check.detail ? ` (${check.detail})` : ''}`);
}

module.exports = { FILE, fingerprint, prepare };
if (require.main === module) main().catch((error) => { console.error(error); process.exitCode = 1; });
