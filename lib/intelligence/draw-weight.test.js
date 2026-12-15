const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const parser = require('../../parser');
const drawWeight = require('./drawWeightAnalyzer');

const text = fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'bursa-2026-12-14-excerpt.txt'), 'utf8');
const races = parser.parseRacesDetailed(text).races;
const byNo = new Map(races.map((race) => [race.no, race]));
function horse(result, name) {
  return result.horses.find((entry) => entry.name === name);
}

test('the bulletin weight "52+2.00" is read as 54.0 kg total with 2.00 extra', () => {
  const parsed = drawWeight.parseWeight('52+2.00');
  assert.equal(parsed.base, 52);
  assert.equal(parsed.extra, 2);
  assert.equal(parsed.total, 54);
  const parserShape = drawWeight.parseWeight(52, 2);
  assert.equal(parserShape.base, 52);
  assert.equal(parserShape.extra, 2);
  assert.equal(parserShape.total, 54);
});

test('race 3 (1300 m Handikap 17) separates the inside light horse from the outside heavy pair', () => {
  const result = drawWeight.analyzeRace(byNo.get(3));
  assert.equal(result.raceType.key, 'handicap');
  assert.equal(result.distance, 1300);
  assert.equal(result.distanceFactor, 0.8);
  assert.equal(result.fieldAverage, 57);
  const zeng = horse(result, 'ZENG');
  assert.equal(zeng.total, 54.5);
  assert.equal(zeng.base, 53);
  assert.equal(zeng.extra, 1.5);
  assert.ok(zeng.badges.some((badge) => badge.label === 'Kulvar + Kilo Avantajı'));
  const ilberk = horse(result, 'İLBERK HAN');
  assert.equal(ilberk.total, 54);
  assert.equal(ilberk.badges.length, 0);
  const aydinefesi = horse(result, 'AYDINEFESİ');
  assert.equal(aydinefesi.total, 60);
  assert.equal(aydinefesi.start, 14);
  assert.equal(aydinefesi.isDis, true);
  assert.ok(aydinefesi.badges.some((badge) => badge.label === 'Dış Kulvar + Ağır Sıklet Riski'));
  const ogul = horse(result, 'OĞUL ÇINAR');
  assert.equal(ogul.total, 59.5);
  assert.equal(ogul.start, 13);
  assert.equal(ogul.isDis, true);
  assert.ok(ogul.badges.some((badge) => badge.label === 'Dış Kulvar + Ağır Sıklet Riski'));
  assert.ok(ogul.notes.some((note) => note.includes('13. kulvar dış')));
});

test('race 5 (1900 m Handikap 16) applies the long-distance weight multiplier', () => {
  const result = drawWeight.analyzeRace(byNo.get(5));
  assert.equal(result.distance, 1900);
  assert.equal(result.distanceFactor, 1.35);
  const racing = horse(result, 'RACING RAPTURE');
  const ricardo = horse(result, 'RICARDO');
  const gone = horse(result, 'GONE WITH STORM');
  assert.equal(racing.total, 61);
  assert.equal(ricardo.total, 61);
  assert.equal(gone.total, 54);
  assert.equal(gone.base, 52);
  assert.equal(gone.extra, 2);
  assert.ok(gone.delta > racing.delta, 'the 54 kg horse must gain more than the 61 kg horses');
  assert.ok(racing.delta < 0 && ricardo.delta < 0, '61 kg at 1900 m must carry a penalty');
});

test('race 7 (1400 m Handikap 15) gives the 46 kg horse the advantage over 52+2.00', () => {
  const result = drawWeight.analyzeRace(byNo.get(7));
  const kucuk = horse(result, 'KÜÇÜK HASO');
  const mestan = horse(result, 'MESTAN');
  assert.equal(kucuk.total, 46);
  assert.equal(mestan.total, 54);
  assert.equal(mestan.extra, 2);
  assert.ok(kucuk.delta > mestan.delta);
  assert.ok(kucuk.badges.some((badge) => badge.label === 'Kulvar + Kilo Avantajı'));
  assert.ok(mestan.badges.some((badge) => badge.label === 'Dış Kulvar Cezası'));
});

test('a horse without a weight is not treated as 0 kg', () => {
  const race = { no: 1, distance: 1400, raceType: 'Handikap', horses: [
    { horseNumber: 1, name: 'A', weight: null, programStartNumber: 1 },
    { horseNumber: 2, name: 'B', weight: 55, programStartNumber: 2 }
  ] };
  const result = drawWeight.analyzeRace(race);
  assert.equal(result.fieldAverage, 55);
  assert.equal(result.horses[0].total, null);
  assert.equal(result.horses[0].weightDelta, 0);
});
