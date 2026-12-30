// v364 — olasılık motoru, yarış bilgi tabanı ve Usta Strateji Özeti: gerçek kart, gerçek arşiv, uydurma yok.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const win = require('../lib/win-probability');
const model = require('../lib/win-model');
const knowledge = require('../lib/race-knowledge');
const data = require('../lib/race-knowledge-data');
const chain = require('../lib/live-chain');
const strategy = require('../lib/strategy-summary');
const ladder = require('../lib/value-ladder');
const { unsupported } = require('../lib/strategy-audit');
const { loadBacktestRows } = require('../lib/archive-file');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const rows = loadBacktestRows({ scope: 'domestic' });
const day = rows.at(-1).race_date.slice(0, 10);
const card = rows.filter((row) => row.race_date.slice(0, 10) === day && row.city === rows.at(-1).city).sort((a, b) => a.race_no - b.race_no).slice(0, 6);
const raceOf = (row, date = day) => ({ no: Number(row.race_no), date, city: row.city, countryCode: 'TR', ...row.program, horses: row.program.runners.filter((horse) => !horse.scratched).map((horse) => ({ ...horse, number: Number(horse.horseNumber ?? horse.no), score: 50 })) });
const races = card.map((row) => raceOf(row));
const sum = (list) => list.reduce((total, value) => total + value, 0);

test('olasılıklar her koşuda toplam 1 eder; model puanı ya da sonuç girdiyi değiştirmez', () => {
  assert.equal(races.length, 6);
  for (const race of races) {
    const first = win.predict(race, race.horses, model.domestic);
    assert.ok(Math.abs(sum(first.probabilities) - 1) < 1e-9 && first.probabilities.every((value) => value > 0));
    const noisy = race.horses.map((horse) => ({ ...horse, score: 99, finishPosition: 1, place: 1, rank: 1, time: '1.00.00', modelShare: 0.9 }));
    assert.deepEqual(win.predict(race, noisy, model.domestic).probabilities, first.probabilities);
  }
});

test('AGF yoksa olasılık uydurulmaz: motor null döner, zincir sırayı olduğu gibi bırakır', () => {
  const [race] = races;
  const blank = race.horses.map((horse) => ({ ...horse, agf: null, agfValues: [], odds: null }));
  assert.equal(win.predict(race, blank, model.domestic), null);
  const ranked = chain.applyWinModel(race, blank, model.domestic);
  assert.equal(ranked, blank);
  assert.ok(ranked.every((horse) => horse.winProbability === undefined));
});

test('bilinmeyen dinamik null kalır ve olasılığa katkısı 0dır', () => {
  const horse = { number: 1, name: 'YENİ AT', form: '', weight: null, tack: [], daysSinceLastRace: null };
  const signals = knowledge.signalsOf({ surface: 'Kum', distance: 1400, raceType: 'Maiden' }, horse, null, null);
  for (const key of ['weightDrop', 'classDrop', 'layoff', 'newTack', 'longer', 'ownSurface', 'badLast', 'loneFast']) assert.equal(signals[key], null, key);
  assert.deepEqual(knowledge.layerRow(signals, 0, -1).map(Math.abs), [0, 0, 0, 0]);
});

test('yabancıda favori şişkinliği törpülenir, yerlide AGF olduğu gibi alınır', () => {
  assert.equal(model.domestic.exponent, 1);
  assert.ok(model.foreign.exponent > 0.7 && model.foreign.exponent < 0.95, `üs ${model.foreign.exponent}`);
  const horses = [60, 20, 12, 8].map((agf, index) => ({ number: index + 1, agf }));
  const shares = win.calibratedShares(horses, model.foreign.exponent);
  assert.ok(shares[0] < 0.6 && shares[3] > 0.08);
  assert.ok(Math.abs(sum(shares) - 1) < 1e-9);
});

test('zincir: PUAN, Model % ve sıra aynı kalibre olasılıktan gelir', () => {
  for (const race of races) {
    const ranked = chain.applyWinModel(race, race.horses, model.domestic);
    ranked.forEach((horse, index) => {
      assert.equal(horse.modelShare, horse.winProbability);
      if (index) assert.ok(ranked[index - 1].winProbability >= horse.winProbability && ranked[index - 1].score >= horse.score);
    });
  }
});

// Yayındaki tabandan sonraki günler: arşivin son kartı ileri tarihe taşınır.
const later = (date) => card.map((row) => ({ ...row, race_date: date }));

test('bilgi tabanı yalnız önceki günlerden öğrenir (record.date < race.date), hiçbir koşuyu iki kez saymaz', () => {
  const learned = knowledge.learn([...rows, ...later('2027-01-03'), ...later('2027-01-10'), ...later('2027-01-10')], data, win);
  assert.equal(learned.at('domestic', '2027-01-03').races, 0, 'aynı gün');
  assert.equal(learned.at('domestic', '2027-01-04').races, 6);
  assert.equal(learned.at('domestic', '2027-01-10').races, 6, 'aynı gün yine dışarıda');
  assert.equal(learned.at('domestic', '2027-01-11').races, 12, 'tekrar kayıt sayılmaz');
  assert.equal(learned.at('domestic').facts.races, data.domestic.races + 12, 'yayındaki dönem yeniden eklenmez');
  assert.equal(learned.at('foreign').races, 0);
  assert.deepEqual(learned.at('domestic', '2027-01-04').facts.zones.all.length, 7);
  // Atın "önceki koşusu" da koşu gününden önceki kayıttır.
  const name = card[0].program.runners[0].name;
  assert.ok(knowledge.lastStart(learned.starts, name, '2027-01-03').date <= day);
  assert.equal(knowledge.lastStart(learned.starts, name, '2027-01-10').date, '2027-01-03');
});

test('programı olmayan sonuç bilgi tabanına sayılmaz', () => {
  const only = later('2027-01-03').map((row) => ({ ...row, resultOnly: true }));
  assert.equal(knowledge.learn([...rows, ...only], data, win).at('domestic').races, 0);
});

test('bulgu ancak sapması büyükse yön söyler: |z| ≥ 2 eğilim, |z| ≥ 3,7 kanıtlı', () => {
  const facts = { races: 100, zones: { 'surface:Kum': [100, 20, 30, 25, 50, 30, 25] }, signals: { layoff: [100, 11, 10, 9] } };
  const zone = knowledge.zoneFact(facts, 'surface:Kum');
  assert.deepEqual([zone.favourite.level, zone.outside.level], ['eğilim', 'kanıtlı']);
  assert.equal(knowledge.signalFact(facts, 'layoff').level, '');
  assert.equal(knowledge.signalFact(facts, 'newKG'), null);
});

function summaryOf(budget) {
  const picks = races.map((race) => ({ no: race.no, ranked: chain.applyWinModel(race, race.horses, model.domestic) }));
  const planned = ladder.plan(picks, budget, 1.25, { mode: 'form', fullFill: true });
  const coupon = { ...planned.plan, picks: planned.picks };
  const context = { races, facts: data.domestic, proof: JSON.parse(read('data/coupon-blind-summary.json')).domestic.proof };
  return { coupon, context, summary: strategy.forCoupon(coupon, context) };
}

test('Usta Strateji Özeti: 5 boyut yazılır, her sayı ve at adı kaynağından yeniden türetilir', () => {
  for (const budget of [100, 150, 300, 1200]) {
    const { coupon, context, summary } = summaryOf(budget);
    assert.deepEqual(unsupported(summary, coupon, context), [], `${budget} TL`);
    assert.ok(summary.lines.length >= 5);
    assert.ok(summary.lines.every((line) => !/undefined|NaN|null|Infinity/.test(line.text)));
  }
  // Denetçi kör değil: uydurma sayı ve at yakalanır.
  const { coupon, context, summary } = summaryOf(300);
  const fake = { ...summary, lines: [{ key: 'x', title: '', text: '#99 HAYALET AT %97,3 ile 4.321 koşuda kazandı' }] };
  assert.equal(unsupported(fake, coupon, context).length, 3);
});

test('özet eksik bilgiyle susar: AGF yoksa kupon özeti üretilmez', () => {
  const blank = races.map((race) => ({ no: race.no, ranked: race.horses.map((horse) => ({ ...horse, agf: null })) }));
  const planned = ladder.plan(blank, 300, 1.25, { mode: 'form', fullFill: true });
  assert.equal(strategy.forCoupon({ ...planned.plan, picks: planned.picks }, { races }), null);
});

test('ekranda dört sekme var; deney katmanı ne dosyada ne kodda kaldı', () => {
  const html = read('index.html');
  assert.deepEqual([...html.matchAll(/<button[^>]*\srole="tab"[^>]*>([^<]+)</g)].map((match) => match[1].trim()), ['Bülten', 'Kurgu', 'Analiz', 'Sonuç']);
  for (const gone of ['ai-strategist', 'detective-v2', 'voltron-council', 'backtest-validator', 'src/reasoning', '_sandbox_math_test', '_shadow_v2_candidate', 'lib/intelligence/detective-bot.js', 'lib/astra-orchestrator.js', 'lib/local-astra-core.js', 'api/ai-strategist.js', 'api/astra-orchestrator.js']) {
    assert.equal(fs.existsSync(path.join(root, gone)), false, gone);
  }
  for (const file of ['index.html', 'script.js', 'service-worker.js', 'vercel.json', 'api/gateway.js']) assert.doesNotMatch(read(file), /voltron|\bastra|dedektif|detective-|ai lab|ai-strategist|\(FROZEN\)/i, file);
});
