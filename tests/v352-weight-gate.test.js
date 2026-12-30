// v352.2 — Öğrenilen ağırlık kör testten geçmeden canlı puana girmez.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const gate = require('../scripts/blind-gate');
const { read, session } = require('./app-harness.js');
const { BASE_WEIGHTS } = require('../scoring');
const { loadBacktestRows } = require('../lib/archive-file');

const row = loadBacktestRows({ scope: 'domestic' }).at(-1);
const learned = Object.fromEntries(Object.keys(BASE_WEIGHTS).map((key, index) => [key, index % 3 ? BASE_WEIGHTS[key] * 4 : 0]));

test('uygulama: cihazda öğrenilmiş genel ve bağlam ağırlığı puanı değiştirmez', async () => {
  const app = session();
  app.sandbox.testRow = row;
  app.sandbox.testLearned = learned;
  const scores = () => app.evaluate(`(() => {
    const race = { no: 1, date: testRow.race_date, city: testRow.city, countryCode: 'TR', surface: testRow.program.surface, type: 'HANDIKAP', raceType: testRow.program.raceType, distance: testRow.program.distance,
      horses: testRow.program.runners.map((runner) => ({ ...runner, number: runner.horseNumber })) };
    return JSON.stringify(scoreRace(race, { detached: true }).map((horse) => [horse.number, horse.score]));
  })()`);
  const before = scores();
  app.evaluate(`state.modelWeights = { ...testLearned }; state.lastGoodModelWeights = { ...testLearned };
    state.contextWeights = Object.fromEntries(['TR', testRow.program.surface + '|HANDIKAP', 'TR|' + testRow.program.surface + '|HANDIKAP'].map((key) => [key, { ...testLearned }]));`);
  assert.equal(scores(), before);
  assert.match(app.evaluate('liveModelNote()'), /sabit temel ağırlıkları kullanıyor\. Bu cihazda öğrenilen ağırlık adaydır/);
  // Aynı ağırlık onaylanınca puan gerçekten değişir: üstteki eşitlik, ağırlığın etkisiz olmasından gelmiyor.
  app.evaluate("window.RaceApprovedWeights = { approved: { approvedAt: '2026-12-27', modelWeights: testLearned, contextWeights: {} } };");
  assert.notEqual(scores(), before);
});

test('uygulamada puanlama öğrenilen ağırlığı hiçbir yoldan okumaz', () => {
  const source = read('script.js');
  assert.equal((source.match(/resolveActiveModel\(/g) || []).length, 1);
  assert.doesNotMatch(source, /(?:weights|modelWeights|contextWeights): state\.(?:lastGoodModelWeights|modelWeights|contextWeights)[,\n}](?![^\n]*baseWeights)/);
  assert.match(read('service-worker.js'), /approved-weights\.js/);
});

const side = (hit6, hit5, singleRate) => ({ hit6, hit5, hit4: 0, singles: 10, singleHits: 5, singleRate, returnRate: 0 });
const report = (now, pools = 300) => ({ races: 1000, budgets: Object.fromEntries(gate.BUDGETS.map((budget) => [budget, { pools, old: side(10, 40, 55), now }])) });

test('karar: tek bir düşüş, eksik ölçüm, az örnek ya da kazançsız eşitlik adayı durdurur', () => {
  const better = report(side(11, 40, 55));
  assert.equal(gate.decide({ domestic: better, foreign: better }).passed, true);
  assert.equal(gate.decide({ domestic: better, foreign: report(side(9, 60, 60)) }).passed, false);
  assert.equal(gate.decide({ domestic: better, foreign: report(side(12, 39, 60)) }).passed, false);
  assert.equal(gate.decide({ domestic: better, foreign: report(side(12, 41, 54.9)) }).passed, false);
  assert.equal(gate.decide({ domestic: better }).passed, false);
  assert.equal(gate.decide({ domestic: better, foreign: report(side(11, 40, 55), 50) }).passed, false);
  assert.equal(gate.decide({ domestic: report(side(10, 40, 55)), foreign: report(side(10, 40, 55)) }).passed, false);
});

test('aday: eğitim günleri dosyadan okunur; ağırlıksız, adaysız ya da günsüz yedek ölçülmez', () => {
  const outcomes = [{ at: '2026-12-26T12:00:00.000Z' }, { date: '2026-12-25' }, { at: '2026-12-24T12:00:00.000Z', retrospective: true }];
  const candidate = gate.candidateFrom({ modelWeights: learned, contextWeights: { a: learned, b: { rating: 1 } }, outcomes });
  assert.deepEqual(candidate.trainedDays, ['2026-12-25', '2026-12-26']);
  assert.deepEqual(Object.keys(candidate.weights.contextWeights), ['a']);
  assert.throws(() => gate.candidateFrom({ outcomes }), /eksiksiz model ağırlığı yok/);
  assert.throws(() => gate.candidateFrom({ modelWeights: BASE_WEIGHTS, outcomes }), /ölçülecek aday yok/);
  assert.throws(() => gate.candidateFrom({ modelWeights: learned }), /sonuç kayıtları yok/);
  assert.throws(() => gate.candidateFrom({ modelWeights: learned, outcomes: [] }), /eğitim günleri okunamadı/);
});

test('ölçüm: eğitim günü çıkarılır; ölçüt ağırlığı olasılık motorunun kurduğu sırayı değiştirmez', () => {
  const { rows } = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'blind', 'domestic-rows.json.gz'))));
  const [from, day] = [...new Set(rows.map((item) => item.race_date))].sort().slice(-2);
  const base = gate.run({ scope: 'domestic', from });
  const without = gate.run({ scope: 'domestic', from, exclude: [day] });
  assert.ok(Object.keys(base.races).some((key) => key.startsWith(day)));
  assert.ok(Object.keys(without.races).length > 0 && !Object.keys(without.races).some((key) => key.startsWith(day)));
  // v364: AGF yayınlanmış koşuda sıra ve kupon kalibre olasılıktan gelir; ağırlıklı ölçüt puanı yalnız destek bilgisidir.
  assert.deepEqual(gate.run({ scope: 'domestic', from, weights: { modelWeights: learned, contextWeights: {} } }).races, base.races);
});

test('onay dosyası yalnız geçen adayla yazılır', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'onay-'));
  const file = path.join(folder, 'approved-weights.js');
  try {
    fs.copyFileSync(path.join(__dirname, '..', 'lib', 'approved-weights.js'), file);
    const original = fs.readFileSync(file, 'utf8');
    const weights = { modelWeights: learned, contextWeights: {} };
    const worse = report(side(9, 40, 55));
    assert.throws(() => gate.writeApproval(weights, { domestic: worse, foreign: worse }, file), /Kör testten geçmedi/);
    assert.equal(fs.readFileSync(file, 'utf8'), original);
    const better = report(side(11, 41, 56));
    gate.writeApproval(weights, { domestic: better, foreign: better }, file);
    assert.deepEqual(require(file).approved.modelWeights, learned);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});
