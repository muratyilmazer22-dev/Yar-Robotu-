// v303 — Akıllı Yarış Yorumlayıcı: deterministik, veri uydurmayan Türkçe yorum.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser.js');
const scoring = require('../scoring.js');
const ekuri = require('./ekuri.js');
const protection = require('./coupon-protection.js');
const workout = require('./workout-bulletin.js');
const commentary = require('./race-commentary.js');

const ROOT = path.join(__dirname, '..');
const FIXTURE = fs.readFileSync(path.join(ROOT, 'fixtures/tjk-all-select-v302.txt'), 'utf8');
const RACE_DATE = '2026-12-17';

function domestic() {
  const split = workout.splitWorkout(FIXTURE);
  const races = parser.parseRacesDetailed(split.bulletin).races
    .map((race) => ({ ...race, horses: (race.horses || []).filter((horse) => horse.scratched !== true) }))
    .filter((race) => race.horses.length);
  workout.attachToRaces(races, split.workoutText, { raceDate: RACE_DATE });
  return races;
}
function rankedOf(race) {
  return workout.protectRanking(race, scoring.analyzeBulletinRace(race, []));
}
function couponFor(races, budget = 300) {
  const rankings = races.map((race) => rankedOf(race));
  const legs = races.map((race, index) => protection.buildLeg(race, ekuri.selectionUnits(rankings[index]), { marketFirst: true }));
  const picks = protection.legsToPicks(legs);
  const planned = protection.planCoupon(picks, budget, 1.25, 'auto', {});
  assert.equal(planned.ok, true);
  return { picks, coupon: { picks, columns: planned.plan.columns, total: planned.plan.total } };
}
function synthetic(overrides = {}) {
  return {
    no: 1,
    distance: 1400,
    surface: 'Kum',
    raceTypeCategory: 'Maiden',
    horses: [
      { number: 1, name: 'FAVORI', weight: 60, agf: 40, hp: 60, bestTime: '1.22.10', sire: 'BABA', damSire: 'DEDE', form: '111' },
      { number: 2, name: 'HAFIF', weight: 56.5, agf: 20, hp: 58, bestTime: '', sire: 'BABA2', damSire: 'DEDE2', form: '23' }
    ],
    ...overrides
  };
}

test('v303: domestic stacked bulletin gets a race summary with type, difficulty and workout evidence', () => {
  const races = domestic();
  const maiden = races.find((race) => commentary.isMaidenRace(race));
  assert.ok(maiden, 'the fixture must contain a maiden race');
  const summary = commentary.raceSummary(maiden, rankedOf(maiden));
  assert.equal(summary.typeLabel, 'Maiden');
  assert.match(summary.intro, /Koşu \d+ m/);
  assert.match(summary.intro, /(Net Banko Adaylı Koşu|Dengeli Mücadele|Sürprize Açık Zorlu Ayak)/);
  assert.ok(summary.horses.length >= 4);
  assert.ok(summary.horses.some((horse) => /idman uyumu|idman hız endeksi/.test(horse.comment)), 'workout evidence must reach the commentary');
  assert.doesNotMatch(summary.plainText, /undefined|NaN/);
});

test('v303: coupon commentary covers every leg and every selected horse, with a copyable text', () => {
  const races = domestic();
  const { coupon } = couponFor(races.slice(0, 6));
  const result = commentary.couponCommentary(coupon, races.slice(0, 6));
  assert.equal(result.legs.length, 6);
  assert.match(result.intro, /6 ayaklık kupon/);
  assert.match(result.plainText, /KOŞU & KUPON YORUMU/);
  for (const [index, leg] of result.legs.entries()) {
    assert.equal(leg.legIndex, index + 1);
    assert.ok(leg.horses.length >= Math.max(4, leg.count));
    assert.match(leg.plainText, new RegExp(`^${index + 1}\\. Koşu`));
    assert.ok(leg.horses.slice(0, leg.count).every((horse) => horse.role === 'Banko adayı' || horse.role === 'Kupon seçimi'));
    if (leg.count === 1) assert.match(leg.horses[0].comment, /tek \(banko\)/);
  }
  assert.doesNotMatch(result.plainText, /undefined|NaN/);
});

test('v303: a 3 kg lighter horse is called out with the sıklet advantage', () => {
  const race = synthetic();
  const ranked = [
    { ...race.horses[0], score: 70, marketShare: 0.4 },
    { ...race.horses[1], score: 65, marketShare: 0.2 }
  ];
  const summary = commentary.raceSummary(race, ranked);
  const lighter = summary.horses.find((horse) => horse.name === 'HAFIF');
  assert.match(lighter.comment, /3\.5 kg hafif/);
  assert.match(lighter.comment, /sıklet avantajıyla dikkat çekiyor/);
});

test('v303: a maiden with no best time uses origin/workout and never invents a time', () => {
  const race = synthetic({ raceTypeCategory: 'Maiden' });
  const ranked = [
    { ...race.horses[1], score: 66, v301: { workout: { fit: 78, delta: 8, profile: 'primary' } } },
    { ...race.horses[0], score: 60 }
  ];
  const summary = commentary.raceSummary(race, ranked);
  const horse = summary.horses[0];
  assert.match(horse.comment, /Baba BABA2/);
  assert.match(horse.comment, /kısrak babası DEDE2/);
  assert.match(horse.comment, /idman uyumu 78\/100/);
  assert.doesNotMatch(horse.comment, /En İyi Derece/);
});

test('v303: a foreign card uses only available market/form evidence and says so', () => {
  const parsed = parser.parseRacesDetailed(fs.readFileSync(path.join(ROOT, 'fixtures/tampa-bay-downs-2026-12-16-sim.txt'), 'utf8'));
  const race = parsed.races[0];
  const summary = commentary.raceSummary(race, scoring.analyzeBulletinRace(race, []), { foreign: true });
  assert.match(summary.plainText, /Yabancı bülten: idman\/HP yoksa yalnız piyasa, jokey ve son yarış verileri kullanıldı/);
  assert.doesNotMatch(summary.plainText, /idman uyumu|idman hız endeksi/);
  assert.doesNotMatch(summary.plainText, /undefined|NaN/);
});

test('v303: eküri and (Koşmaz) are explained at the end of the race comment', () => {
  const race = synthetic({
    horses: [
      { number: 1, name: 'EKURI A', couplingGroup: 'G1', agf: 30, weight: 56 },
      { number: 2, name: 'EKURI B', couplingGroup: 'G1', agf: 20, weight: 56 },
      { number: 3, name: 'CIKAN', scratched: true, agf: 0, weight: 56 }
    ]
  });
  const summary = commentary.raceSummary(race, [
    { ...race.horses[0], score: 70 },
    { ...race.horses[1], score: 60 }
  ]);
  assert.ok(summary.notes.some((note) => /\(Koşmaz\)/.test(note)));
  assert.ok(summary.notes.some((note) => /Eküri/.test(note)));
});

test('v303: commentary is deterministic and fast for nine races', () => {
  const races = domestic();
  const first = races.map((race) => commentary.raceSummary(race, rankedOf(race)).plainText);
  const second = races.map((race) => commentary.raceSummary(race, rankedOf(race)).plainText);
  assert.deepEqual(first, second);
  // En hızlı tur ölçülür: paralel testlerin makineyi meşgul etmesi sonucu değiştirmez.
  const rankings = races.map(rankedOf);
  const passes = Array.from({ length: 10 }, () => {
    const start = performance.now();
    races.forEach((race, index) => commentary.raceSummary(race, rankings[index]));
    return performance.now() - start;
  });
  const fastest = Math.min(...passes);
  assert.ok(fastest < 50, `nine-race commentary must stay fast (fastest pass took ${fastest.toFixed(1)}ms)`);
});
