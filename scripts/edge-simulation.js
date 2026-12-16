// Kenar koruması simülasyonu: 15.12.2026 Adana, Zia Park ve Club Hipico de Concepcion
// kartlarında isimlendirilmiş atların puan/sıra/kupon durumunu `raceEdgeProtection`
// kapalı ve açıkken karşılaştırır. Üretim yolu (pipeline → coupon-protection) kullanılır.
const fs = require('node:fs');
const path = require('node:path');
const pipeline = require('../lib/pipeline');

const root = path.join(__dirname, '..');
const fixture = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/edge-2026-12-15-mixed.json'), 'utf8'));

const WATCHED = new Set([
  'WAREISTHELUTE', 'NOGAL', 'FINE MUSIC', 'CRISTINA SONADORA', 'SCHNELLER',
  'SILENT DEEP', 'HÜKÜMDAR ATLI', 'ZÜMRÜTCAN', 'SEVDA MEVSİMİ', 'ASIL OĞUL', 'BLUE RANSOM'
]);

function run(card, enabled) {
  const foreign = String(card.countryCode || '').toUpperCase() !== 'TR';
  return pipeline.runAnalysisPipeline(null, {
    races: card.races,
    budget: card.budget,
    unit: card.unit,
    historicalSignals: {},
    foreignContext: foreign,
    maidenProtection: true,
    raceEdgeProtection: enabled
  });
}

function legOf(run, raceNo) {
  return run.legs.find((leg) => Number(leg.race?.no) === Number(raceNo)) || null;
}

function pickOf(run, raceNo) {
  const index = run.legs.findIndex((leg) => Number(leg.race?.no) === Number(raceNo));
  return index >= 0 ? run.picks[index] : null;
}

function couponUnit(pick, horseNumber) {
  const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
  const count = Number(pick?.count) || 0;
  const index = ranked.findIndex((unit) => Number(unit?.number) === Number(horseNumber)
    || (Array.isArray(unit?.members) && unit.members.some((member) => Number(member?.number) === Number(horseNumber))));
  if (index < 0) return { inCoupon: false, index: null };
  return { inCoupon: index < count, index: index + 1 };
}

function rankOf(run, raceNo, horseNumber) {
  const ranking = run.rankings.find((list, index) => Number(run.legs[index]?.race?.no) === Number(raceNo));
  const list = Array.isArray(ranking) ? ranking : [];
  const index = list.findIndex((horse) => Number(horse?.number) === Number(horseNumber));
  return index < 0 ? { rank: null, score: null } : { rank: index + 1, score: list[index].score };
}

function fmt(value, digits = 1) {
  return Number.isFinite(value) ? value.toFixed(digits) : '—';
}

const rows = [];
for (const card of fixture.cards) {
  const before = run(card, false);
  const after = run(card, true);
  for (const race of card.races) {
    for (const horse of race.horses) {
      if (!WATCHED.has(horse.name)) continue;
      const b = rankOf(before, race.no, horse.number);
      const a = rankOf(after, race.no, horse.number);
      const beforePick = pickOf(before, race.no);
      const afterPick = pickOf(after, race.no);
      const beforeCoupon = couponUnit(beforePick, horse.number);
      const afterCoupon = couponUnit(afterPick, horse.number);
      rows.push({
        card: card.key,
        race: race.no,
        number: horse.number,
        name: horse.name,
        agf: horse.agf,
        odds: horse.odds,
        form: horse.form,
        beforeScore: b.score,
        afterScore: a.score,
        beforeRank: b.rank,
        afterRank: a.rank,
        beforeCount: Number(beforePick?.count) || 0,
        afterCount: Number(afterPick?.count) || 0,
        beforeCoupon: beforeCoupon.inCoupon,
        afterCoupon: afterCoupon.inCoupon
      });
    }
  }
}

const header = ['Kart', 'Koşu', '#', 'At', 'AGF', 'Gny', 'Form', 'Puan önce', 'Puan sonra', 'Sıra önce', 'Sıra sonra', 'Ayak önce', 'Ayak sonra', 'Kupon önce', 'Kupon sonra'];
const lines = [header.join(' | '), header.map(() => '---').join(' | ')];
for (const row of rows) {
  lines.push([
    row.card, row.race, row.number, row.name,
    row.agf ?? '—', row.odds ?? '—', row.form || '—',
    fmt(row.beforeScore), fmt(row.afterScore), row.beforeRank ?? '—', row.afterRank ?? '—',
    row.beforeCount, row.afterCount,
    row.beforeCoupon ? 'VAR' : 'yok', row.afterCoupon ? 'VAR' : 'yok'
  ].join(' | '));
}
console.log(lines.join('\n'));

const problems = [];
for (const card of fixture.cards) {
  const runResult = run(card, true);
  if (!runResult.ok) {
    problems.push(`${card.key}: kupon kurulamadı (${runResult.error})`);
    continue;
  }
  if (Math.abs(runResult.plan.columns * card.unit - runResult.plan.total) > 0.011) {
    problems.push(`${card.key}: kolon × birim ≠ tutar`);
  }
  if (runResult.plan.total > card.budget + 1e-9) {
    problems.push(`${card.key}: kupon bütçeyi aşıyor (${runResult.plan.total} > ${card.budget})`);
  }
}

function expectCoupon(cardKey, raceNo, horseNumber, label) {
  const card = fixture.cards.find((entry) => entry.key === cardKey);
  const runResult = run(card, true);
  const pick = pickOf(runResult, raceNo);
  const included = couponUnit(pick, horseNumber).inCoupon;
  if (!included) problems.push(`${label}: ${cardKey} ${raceNo}. koşu #${horseNumber} kuponda değil`);
}

expectCoupon('zia-park-2026-12-14', 5, 6, 'FINE MUSIC (en düşük Gny)');
expectCoupon('club-hipico-2026-12-15', 2, 8, 'CRISTINA SONADORA (en düşük Gny)');
expectCoupon('zia-park-2026-12-14', 1, 9, 'WAREISTHELUTE (birleşik eküri AGF)');
expectCoupon('adana-2026-12-15', 8, 6, 'SEVDA MEVSİMİ (birleşik eküri AGF)');

const heavyCard = fixture.cards.find((entry) => entry.key === 'adana-2026-12-15');
const heavyRun = run(heavyCard, true);
const heavyPick = pickOf(heavyRun, 3);
if ((Number(heavyPick?.count) || 0) < 3) {
  problems.push(`HÜKÜMDAR ATLI freni: 3. koşu ayağı ${heavyPick?.count ?? 0} seçim (en az 3 olmalı)`);
}

console.log('');
if (problems.length) {
  console.log('SORUNLAR:');
  problems.forEach((problem) => console.log(`- ${problem}`));
  process.exit(1);
}
console.log('KENAR SİMÜLASYONU: PASS');
