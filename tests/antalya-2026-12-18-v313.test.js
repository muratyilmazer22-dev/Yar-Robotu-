// v313 — 18.12.2026 Antalya 4. ve 5. Koşu puanlama kalibrasyonu regresyonu.
// Kartlar kullanıcının verdiği gerçek satırlardır (Antalya 4. Koşu 16.00 Handikap 14/DHÖW
// 1500 m Sentetik; 5. Koşu 16.30 Maiden 1300 m Kum) ve İdman tabloları da gerçektir.
// v313 kuralları: maiden olasılık tavanı, ilk start galop ödülü, FORM_SURGE,
// kaçak VETO yumuşatma. Bu dosya, iki atın (4. Koşu #7 AYDIN DAYI, 5. Koşu
// #6 NALÇAKAN PARS) ilk 3 sıraya ve kupon havuzuna girdiğini pinler.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser.js');
const scoring = require('../scoring.js');
const guard = require('../lib/analysis-guard.js');
const couponProtection = require('../lib/coupon-protection.js');
const workoutBulletin = require('../lib/workout-bulletin.js');
const calibration = require('../lib/probability-calibration.js');
const harville = require('../lib/harville.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function loadRace(file) {
  const split = workoutBulletin.splitWorkout(read(file));
  const parsed = parser.parseRacesDetailed(split.bulletin);
  const race = parsed.races[0];
  workoutBulletin.attachToRaces(parsed.races, split.workoutText, { raceDate: '2026-12-18' });
  return { race, parsed };
}

// Canlı zincirde v309 motoru bu kartlar için VETO/FRONT_RUNNER üretir (tarayıcıda ölçüldü).
// Node testi v309 paketini çalıştırmadığı için bayraklar burada açıkça enjekte edilir.
function withV309Flags(ranked, numbers) {
  return ranked.map((horse) => (numbers.includes(Number(horse.number))
    ? { ...horse, v309: { ...(horse.v309 || {}), flags: ['FRONT_RUNNER', 'VETO'] } }
    : horse));
}

function runGuard(race, ranked) {
  return guard.guardRanking(race, ranked, { annotate: false });
}

test('v313 · 4. Koşu #7 AYDIN DAYI: FORM_SURGE + kaçak VETO → ilk 3 ve kupon havuzu', () => {
  const { race } = loadRace('fixtures/antalya-2026-12-18-r4.txt');
  assert.equal(race.type, 'HANDİKAP 14');
  assert.equal(race.distance, 1500);
  assert.equal(race.surface, 'Sentetik');
  const ranked = scoring.analyzeBulletinRace(race, [], {});
  const aydin = ranked.find((horse) => Number(horse.number) === 7);
  assert.ok(aydin, 'AYDIN DAYI (#7) bulunmalı');
  // Kural tek tek doğrulanır: Son 6 "756672" → son koşu 2 (tabela), KGS 12, sprint 14,42 m/s, St 6.
  assert.equal(guard.formSurgeRule({ form: '756672', daysSinceLastRace: 12 }).points, guard.V313.FORM_SURGE_POINTS);
  assert.equal(guard.vetoReliefRule({ distance: 1500, surface: 'Sentetik' }, {
    v309: { flags: ['VETO'] }, workoutDistance: 600, workoutTime: '41.60', startStall: 6
  }).points, guard.V313.VETO_RELIEF_POINTS);

  const result = runGuard(race, withV309Flags(ranked, [1, 4, 7, 14, 15]));
  const order = result.ranked.map((horse) => Number(horse.number));
  assert.ok(order.slice(0, 3).includes(7), `#7 ilk 3 sırada olmalı; sıra: ${order.slice(0, 5).join(',')}`);
  const delta = result.report.v313.deltas.find((entry) => entry.number === 7);
  assert.ok(delta, '#7 için v313 deltası raporlanmalı');
  assert.equal(delta.delta, guard.V313.FORM_SURGE_POINTS + guard.V313.VETO_RELIEF_POINTS);
  assert.ok(delta.labels.includes('FORM_SURGE ivme bonusu'));
  assert.ok(delta.labels.includes('Kaçak VETO yumuşatma'));

  // Kupon havuzu: canlı yol `legsToPicks` ile ayağın model sırasını kullanır; ilk 3 at
  // bütçe elverdiğinde kuponun kapsadığı havuzdur.
  const picks = couponProtection.legsToPicks([{ race, ranked: result.ranked }]);
  const poolNumbers = picks[0].ranked.slice(0, 3).map((unit) => Number(unit.number ?? unit.no));
  assert.ok(poolNumbers.includes(7), `#7 kupon havuzunda olmalı; havuz: ${poolNumbers.join(',')}`);
});

test('v313 · 5. Koşu #6 NALÇAKAN PARS: ilk start galop ödülü → ilk 3 ve kupon havuzu', () => {
  const { race } = loadRace('fixtures/antalya-2026-12-18-r5.txt');
  assert.equal(race.type, 'MAIDEN');
  assert.equal(race.distance, 1300);
  assert.equal(race.surface, 'Kum');
  const ranked = scoring.analyzeBulletinRace(race, [], {});
  const nalcakan = ranked.find((horse) => Number(horse.number) === 6);
  assert.ok(nalcakan, 'NALÇAKAN PARS (#6) bulunmalı');
  assert.equal(String(nalcakan.form || '').trim(), '', 'ilk start tayda Son 6 boş olmalı');
  assert.equal(guard.debutGallopRule(nalcakan).points, guard.V313.DEBUT_GALLOP_POINTS);

  const result = runGuard(race, ranked);
  const order = result.ranked.map((horse) => Number(horse.number));
  assert.ok(order.slice(0, 3).includes(6), `#6 ilk 3 sırada olmalı; sıra: ${order.slice(0, 5).join(',')}`);
  const delta = result.report.v313.deltas.find((entry) => entry.number === 6);
  assert.ok(delta && delta.labels.includes('İlk start galop ödülü'));

  const picks = couponProtection.legsToPicks([{ race, ranked: result.ranked }]);
  const poolNumbers = picks[0].ranked.slice(0, 3).map((unit) => Number(unit.number ?? unit.no));
  assert.ok(poolNumbers.includes(6), `#6 kupon havuzunda olmalı; havuz: ${poolNumbers.join(',')}`);
});

test('v313 · maiden "Model %" tavanı <= %45 ve İkili % aynı vektörden (çelişki yok)', () => {
  const { race } = loadRace('fixtures/antalya-2026-12-18-r5.txt');
  const ranked = scoring.analyzeBulletinRace(race, [], {});
  // v309 softmax doyumunu taklit et: lider %93, kalan pay eşit dağıtılmış.
  const saturated = ranked.map((horse, index) => ({
    ...horse,
    theoreticalProbability: index === 0 ? 0.93 : 0.07 / (ranked.length - 1),
    modelShare: index === 0 ? 0.93 : 0.07 / (ranked.length - 1)
  }));
  const result = runGuard(race, saturated);
  const shown = calibration.calibrate(result.ranked.map((horse) => horse.theoreticalProbability));
  assert.ok(Math.max(...shown) <= guard.V313.MAIDEN_CAP + 1e-9,
    `lider Model % ${(Math.max(...shown) * 100).toFixed(1)} tavanı aşmamalı`);
  assert.ok(Math.abs(shown.reduce((sum, value) => sum + value, 0) - 1) < 1e-9);
  // Harville ikincilik olasılığı aynı vektörden türetilir → "İkili %" çelişmez.
  const second = harville.secondPlace(shown);
  assert.ok(second.every((value) => Number.isFinite(value) && value >= 0 && value <= 1));
  const leaderSecond = second[0];
  assert.ok(leaderSecond < shown[0], 'liderin ikincilik olasılığı kendi birincilik olasılığından küçük olmalı');
});

test('v313 · Cranbourne (yabancı kart) etkilenmez: hiçbir kural tetiklenmez, sıra bayt-eşit', () => {
  const text = read('fixtures/cranbourne-2026-12-18-real.txt');
  const race = parser.parseRacesDetailed(text).races[0];
  const ranked = scoring.analyzeBulletinRace(race, [], {});
  const on = guard.guardRanking(race, ranked, { annotate: false, v313: true });
  const off = guard.guardRanking(race, ranked, { annotate: false, v313: false });
  assert.equal(on.report.v313.applied, false, 'Cranbourne kartında v313 kuralı tetiklenmemeli');
  assert.deepEqual(on.ranked.map((horse) => Number(horse.number)), off.ranked.map((horse) => Number(horse.number)));
  assert.deepEqual(on.ranked.map((horse) => horse.modelShare), off.ranked.map((horse) => horse.modelShare));
});
