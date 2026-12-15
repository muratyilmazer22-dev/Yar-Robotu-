const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const parser = require('../../parser');
const activeTrack = require('../active-track');
const domestic = require('./domesticRaceAnalyzer');
const foreign = require('./foreignRaceAnalyzer');
const intelligence = require('./index');

const bursa = fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'bursa-2026-12-14-excerpt.txt'), 'utf8');
const zia = fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'zia-park-2026-12-14-excerpt.txt'), 'utf8');

function handicapRows() {
  const rows = [];
  for (let number = 1; number <= 13; number += 1) {
    const weight = number === 1 ? '48' : number === 2 ? '60' : String(52 + (number % 5));
    const jockey = number === 1 ? 'X.YILMAZ AP' : `J OCKEY ${number}`;
    const start = number === 1 ? '3' : number === 2 ? '14DS' : String(number);
    rows.push(`${number} | AT ${number} | 4y | ${weight} | ${jockey} | ${70 + number} | 12345 | 30 | 15 | 1.15.10 | 5,00 | %7 | ${start}`);
  }
  return rows;
}

// The 1. koşu row is the real 14/12/2026 Bursa row given for this task (5 - SANDUHAN, 88 HP,
// 1.13.25). The rivals and the other races are a synthetic field so the parser has a table;
// no real result is claimed for them.
const synthetic = [
  'Bursa 14.12.2026 Pazar',
  'Pist Durumu: Islak',
  '1. Koşu 14.00 Şartlı 4, 1400 Kum',
  'N | At İsmi | Yaş | Orijin | Sıklet | Jokey | HP | Son 6 | KGS | s20 | En İyi D. | Gny | AGF | St',
  '5 | SANDUHAN | 4y | TURBO - GÜLŞAH | 58 | E.AKPINAR AP | 88 | 123 | 21 | 17 | 1.13.25 | 2,10 | %35 | 3',
  '2 | DEMİRHAN | 4y | KAIZBERT - MERVE | 57 | M.BAĞ | 74 | 452 | 40 | 12 | 1.15.10 | 4,50 | %18 | 8',
  '4 | KARAAĞAÇ | 4y | GELIBOLU - SEVDA | 56 | A.İNCİ | 70 | 333 | 55 | 10 | 1.16.02 | 6,00 | %12 | 11',
  '[(2)DEMİRHAN,(4)KARAAĞAÇ] eküridir.',
  '',
  '2. Koşu 14.30 Handikap 15, 1300 Kum',
  'N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | KGS | s20 | En İyi D. | Gny | AGF | St',
  ...handicapRows(),
  '',
  '4. Koşu 15.30 Maiden, 3yo, 1200 Kum',
  'N | At İsmi | Yaş | Orijin | Sıklet | Jokey | HP | Son 6 | KGS | s20 | En İyi D. | Gny | AGF | St',
  '7 | GÜMÜŞ KANAT | 3y | UÇANBEY - AYŞE | 57 | A.İNCİ | 62 | 3 | 21 | 18 | 1.14.10 | 3,20 | %22 | 4',
  '9 | KARADENİZ FIRTINASI | 3y | ÖZGÜNHAN - DENİZ | 57 | B.M.MIRIK | 58 | 2 | 45 | 12 | 1.16.40 | 8,00 | %8 | 11',
  '',
  '6. Koşu 16.30 Maiden DHÖW, 3yo, 1600 Kum',
  'N | At İsmi | Yaş | Orijin | Sıklet | Jokey | HP | Son 6 | KGS | s20 | En İyi D. | Gny | AGF | St',
  '3 | TURBO ŞAH | 3y | TURBO - ŞAHİKA | 56 | Ö.F.ÖZEN AP | 55 | 4 | 28 | 17 | 1.44.20 | 5,00 | %15 | 2',
  '8 | AYABAKAN OĞLU | 3y | AYABAKAN - GÜLER | 56 | H.KARATAŞ | 60 | 5 | 60 | 10 | 1.45.00 | 7,00 | %10 | 12'
].join('\n');

const syntheticParsed = parser.parseRacesDetailed(synthetic);
const syntheticByNo = new Map(syntheticParsed.races.map((race) => [race.no, race]));

function raceOf(text, no) {
  return parser.parseRacesDetailed(text).races.find((race) => race.no === no);
}

test('the real Bursa card is recognised as domestic and the Zia Park card is not', () => {
  const bursaRace = raceOf(bursa, 3);
  assert.equal(domestic.isDomesticRace(bursaRace, { text: bursa }), true);
  assert.equal(activeTrack.resolve(bursa, { venues: parser.parseBulletinVenues(bursa) }).countryCode, 'TR');
  const ziaRace = raceOf(zia, 2);
  assert.equal(domestic.isDomesticRace(ziaRace, { text: zia }), false);
  assert.equal(domestic.isDomesticRace(ziaRace, { text: zia, countryCode: 'US' }), false);
  assert.equal(domestic.isDomesticRace(null, {}), false);
  assert.equal(domestic.isDomesticRace({ city: 'Gulfstream Park' }, {}), false);
});

test('the race-type matrix maps the real Handikap grades', () => {
  assert.equal(domestic.raceTypeOf(raceOf(bursa, 3)).key, 'handicap');
  assert.equal(domestic.raceTypeOf(raceOf(bursa, 3)).label, 'Handikap 17');
  assert.equal(domestic.raceTypeOf(raceOf(bursa, 7)).label, 'Handikap 15');
  const matrix = [
    ['Grup 1, 2000 Kum', 'group', 'Grup G1'],
    ['G2, 1600 Çim', 'group', 'Grup G2'],
    ['KV-6, 1500 Kum', 'shortVacation', 'KV-6'],
    ['KV-9, 1200 Kum', 'shortVacation', 'KV-9'],
    ['Şartlı 4, 1400 Kum', 'conditional', 'Şartlı 4'],
    ['Handikap 21, 1900 Kum', 'handicap', 'Handikap 21'],
    ['Maiden DHÖW, 1600 Kum', 'maiden', 'Maiden (Arap · DHÖW/DHT)'],
    ['Satış 2, 1400 Kum', 'claiming', 'Satış 2'],
    ['Açık, 1200 Kum', 'open', 'Açık Koşu']
  ];
  for (const [title, key, label] of matrix) {
    const type = domestic.raceTypeOf({ title, raceType: title });
    assert.equal(type.key, key, title);
    assert.equal(type.label, label, title);
  }
  assert.equal(domestic.raceTypeOf({ title: 'Grup 1' }).allowSingle, true);
  assert.equal(domestic.raceTypeOf({ title: 'KV-7' }).allowSingle, true);
  assert.equal(domestic.raceTypeOf({ title: 'Şartlı 3' }).allowSingle, true);
  assert.equal(domestic.raceTypeOf({ title: 'Handikap 15' }).allowSingle, false);
  assert.equal(domestic.raceTypeOf({ title: 'Maiden' }).allowSingle, false);
  assert.equal(domestic.raceTypeOf({ title: 'Satış 1' }).allowSingle, false);
  // The printed grade wins over the bucket the UI adds ("Handikap 16-17").
  assert.equal(domestic.raceTypeOf({ title: 'Handikap 17', raceTypeCategory: 'Handikap 16-17' }).label, 'Handikap 17');
  assert.equal(domestic.raceTypeOf({ title: 'Handikap 15', raceTypeCategory: 'Handikap 13-15' }).label, 'Handikap 15');
  assert.equal(domestic.raceTypeOf({ title: 'Şartlı 4', raceTypeCategory: 'Şartlı 4-5' }).label, 'Şartlı 4');
});

test('Handikap 17 keeps the inside draw, punishes the outside and reads 52+2.00 as 54 kg', () => {
  const result = domestic.analyzeRace(raceOf(bursa, 3), { text: bursa });
  assert.equal(result.isDomestic, true);
  assert.equal(result.raceType.key, 'handicap');
  assert.equal(result.track.key, 'short');
  assert.equal(result.chaos, false);
  const byName = new Map(result.horses.map((horse) => [horse.name, horse]));
  const zeng = byName.get('ZENG');
  assert.equal(zeng.totalWeight, 54.5);
  assert.ok(zeng.signals.some((signal) => signal.type === 'short-inside'));
  const aydinefesi = byName.get('AYDINEFESİ');
  assert.equal(aydinefesi.totalWeight, 60);
  assert.ok(aydinefesi.isDisStart);
  assert.ok(aydinefesi.signals.some((signal) => signal.type === 'short-outside'));
  const ilberk = byName.get('İLBERK HAN');
  assert.equal(ilberk.totalWeight, 54);
  assert.equal(ilberk.baseWeight, 52);
  assert.equal(ilberk.extraWeight, 2);
  assert.ok(ilberk.signals.some((signal) => signal.type === 'extra-weight' && signal.points === 0));
});

test('Handikap 15 gives 46 kg KÜÇÜK HASO the light-weight and inside-draw advantage', () => {
  const result = domestic.analyzeRace(raceOf(bursa, 7), { text: bursa });
  const haso = result.horses.find((horse) => horse.name === 'KÜÇÜK HASO');
  assert.equal(haso.totalWeight, 46);
  assert.ok(haso.signals.some((signal) => signal.type === 'handicap-light'));
  assert.ok(haso.signals.some((signal) => signal.type === 'short-inside'));
  const mestan = result.horses.find((horse) => horse.name === 'MESTAN');
  assert.ok(mestan.signals.some((signal) => signal.type === 'short-outside'));
});

test('Şartlı 4 keeps SANDUHAN as a banko candidate on HP and best time', () => {
  const result = domestic.analyzeRace(syntheticByNo.get(1), { text: synthetic });
  assert.equal(result.raceType.key, 'conditional');
  assert.equal(result.track.key, 'short');
  assert.deepEqual(result.bankoCandidates.map((entry) => entry.name), ['SANDUHAN']);
  const sanduhan = result.horses.find((horse) => horse.name === 'SANDUHAN');
  assert.ok(sanduhan.signals.some((signal) => signal.type === 'english-hp'));
  assert.ok(sanduhan.signals.some((signal) => signal.type === 'english-best-time'));
  assert.equal(domestic.parseBestTime('1.13.25'), 73.25);
  assert.equal(domestic.parseBestTime('2:16.31'), 136.31);
});

test('a 13-runner handicap is a chaos/wide leg and the apprentice inside horse is rewarded', () => {
  const result = domestic.analyzeRace(syntheticByNo.get(2), { text: synthetic });
  assert.equal(result.fieldSize, 13);
  assert.equal(result.chaos, true);
  assert.equal(result.coverLeg, true);
  const light = result.horses.find((horse) => horse.name === 'AT 1');
  assert.equal(light.totalWeight, 48);
  assert.equal(light.apprentice, true);
  assert.ok(light.signals.some((signal) => signal.type === 'apprentice-allowance'));
  assert.ok(light.signals.some((signal) => signal.type === 'handicap-light'));
  assert.ok(light.signals.some((signal) => signal.type === 'short-inside'));
  const heavy = result.horses.find((horse) => horse.name === 'AT 2');
  assert.equal(heavy.totalWeight, 60);
  assert.ok(heavy.signals.some((signal) => signal.type === 'short-outside'));
});

test('official eküri lines give collective tactical support', () => {
  const result = domestic.analyzeRace(syntheticByNo.get(1), { text: synthetic });
  assert.equal(result.ekuriGroups.length, 1);
  assert.deepEqual(result.ekuriGroups[0].horses.map((horse) => horse.name), ['DEMİRHAN', 'KARAAĞAÇ']);
  for (const name of ['DEMİRHAN', 'KARAAĞAÇ']) {
    const horse = result.horses.find((entry) => entry.name === name);
    assert.ok(horse.signals.some((signal) => signal.type === 'ekuri-support'));
  }
});

test('Maiden keeps origin and s20 instead of a sales-maiden chaos penalty', () => {
  const result = domestic.analyzeRace(syntheticByNo.get(4), { text: synthetic });
  assert.equal(result.raceType.key, 'maiden');
  assert.equal(result.raceType.chaos, false);
  assert.equal(result.chaos, false);
  const kanat = result.horses.find((horse) => horse.name === 'GÜMÜŞ KANAT');
  assert.ok(kanat.signals.some((signal) => signal.type === 'maiden-s20'));
  assert.ok(kanat.signals.some((signal) => signal.type === 'ideal-rest'));
  assert.ok(kanat.signals.some((signal) => signal.type === 'maiden-origin'));
  assert.equal(kanat.signals.some((signal) => /kaos|satış/i.test(signal.label)), false);
});

test('Arabian races lean on stamina, s20 and proven domestic sire lines', () => {
  const result = domestic.analyzeRace(syntheticByNo.get(6), { text: synthetic });
  assert.equal(result.breed.key, 'arabian');
  assert.equal(result.raceType.label, 'Maiden (Arap · DHÖW/DHT)');
  const turbo = result.horses.find((horse) => horse.name === 'TURBO ŞAH');
  assert.ok(turbo.signals.some((signal) => signal.type === 'arabian-sire'));
  assert.ok(turbo.signals.some((signal) => signal.type === 'arabian-s20'));
  const ayabakan = result.horses.find((horse) => horse.name === 'AYABAKAN OĞLU');
  assert.ok(ayabakan.signals.some((signal) => signal.type === 'arabian-sire'));
});

test('a wet track adds the wet-lineage coefficient', () => {
  const wet = ['Bursa 14.12.2026 Pazar', 'Pist Durumu: Islak', '1. Koşu 14.00 Şartlı 4, 1400 Kum',
    'N | At İsmi | Yaş | Orijin | Sıklet | Jokey | HP | Son 6 | KGS | s20 | En İyi D. | Gny | AGF | St',
    '1 | TOROK OĞLU | 4y | TOROK - AYLA | 55 | A.İNCİ | 75 | 123 | 20 | 15 | 1.15.00 | 3,00 | %25 | 2',
    '2 | KURU AT | 4y | BEDWULF - SU | 55 | M.BAĞ | 74 | 123 | 20 | 15 | 1.15.20 | 4,00 | %20 | 5'].join('\n');
  const result = domestic.analyzeRace(parser.parseRacesDetailed(wet).races[0], { text: wet });
  assert.equal(result.wetTrack, true);
  const torok = result.horses.find((horse) => horse.name === 'TOROK OĞLU');
  assert.ok(torok.signals.some((signal) => signal.type === 'wet-lineage'));
  const dry = result.horses.find((horse) => horse.name === 'KURU AT');
  assert.equal(dry.signals.some((signal) => signal.type === 'wet-lineage'), false);
});

test('the domestic rules never fire on a foreign card and foreign rules never fire on a domestic card', () => {
  const ziaRace = raceOf(zia, 2);
  const ziaDomestic = domestic.analyzeRace(ziaRace, { text: zia });
  assert.equal(ziaDomestic.isDomestic, false);
  assert.deepEqual(ziaDomestic.horses, []);
  assert.deepEqual(ziaDomestic.bankoCandidates, []);

  const ziaIntel = intelligence.analyzeRace(ziaRace, { text: zia, fieldSize: 1, distance: 1200 });
  assert.equal(ziaIntel.domestic.isDomestic, false);
  assert.ok(ziaIntel.foreign.earlyFavorites.some((entry) => /KISS FOR LULU/.test(entry.name)));
  assert.ok(ziaIntel.foreign.maidenSurprises.some((entry) => /KISS FOR LULU/.test(entry.name)));
  assert.ok(ziaIntel.foreign.claiming.isClaiming === false || ziaIntel.foreign.claiming.isClaiming === true);

  const bursaRace = raceOf(bursa, 3);
  const bursaIntel = intelligence.analyzeRace(bursaRace, { text: bursa });
  assert.equal(bursaIntel.domestic.isDomestic, true);
  assert.ok(bursaIntel.domestic.signals.length > 0);
  for (const entry of bursaIntel.foreign.signals) assert.deepEqual(entry.signals, []);
  assert.equal(bursaIntel.foreign.claiming.isClaiming, false);
  assert.equal(bursaIntel.foreign.scratched.length, 0);

  // A domestic Satış race is not treated as an overseas claiming race.
  const sale = { countryCode: 'TR', raceType: 'Satış 2', title: 'Satış 2', horses: [{ horseNumber: 1, name: 'SATILIK AT', handicapPoints: 70, agf: 20 }] };
  const saleIntel = intelligence.analyzeRace(sale, {});
  assert.equal(saleIntel.foreign.claiming.isClaiming, false);
  assert.equal(saleIntel.domestic.raceType.key, 'claiming');
  assert.equal(saleIntel.domestic.raceType.note.includes('ABD claiming çarpanı uygulanmaz'), true);
});

test('the bulletin summary reports domestic races, chaos legs and banko candidates', () => {
  const races = parser.parseRacesDetailed(synthetic).races;
  const report = domestic.analyzeBulletin(races, { text: synthetic });
  assert.equal(report.domesticRaces, 4);
  assert.deepEqual(report.chaosLegs, [2]);
  assert.deepEqual(report.bankoCandidates.map((entry) => entry.name), ['SANDUHAN']);
  assert.equal(report.ekuriGroups.length, 1);
  assert.ok(report.signals > 0);
  const ziaReport = domestic.analyzeBulletin(parser.parseRacesDetailed(zia).races, { text: zia });
  assert.equal(ziaReport.domesticRaces, 0);
  assert.equal(ziaReport.signals, 0);
});

test('a broken domestic input cannot throw', () => {
  assert.doesNotThrow(() => domestic.analyzeRace(null, {}));
  assert.doesNotThrow(() => domestic.analyzeBulletin([null, undefined, {}], {}));
  const empty = domestic.analyzeRace({ countryCode: 'TR', horses: [{}] }, {});
  assert.equal(empty.isDomestic, true);
  assert.deepEqual(empty.bankoCandidates, []);
  assert.equal(empty.raceType.key, 'open');
});

test('foreign maiden and claiming rules stay available for the YD card itself', () => {
  const races = parser.parseRacesDetailed(zia).races;
  const race2 = races.find((race) => race.no === 2);
  assert.ok(foreign.maidenSurpriseSignal(race2, race2.horses[0], race2.horses));
  const race3 = races.find((race) => race.no === 3);
  assert.equal(foreign.claimingInfo(race3, zia).isClaiming, true);
});
