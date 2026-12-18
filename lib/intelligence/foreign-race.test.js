const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const parser = require('../../parser');
const foreign = require('./foreignRaceAnalyzer');

const text = fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'zia-park-2026-12-14-excerpt.txt'), 'utf8');
const parsed = parser.parseRacesDetailed(text).races;

test('(Koşmaz) runners are removed from the analysis and coupon input', () => {
  const clone = JSON.parse(JSON.stringify(parsed));
  const result = foreign.applyScratches(clone);
  assert.deepEqual(result.removed.map((entry) => entry.name).sort(), [
    'KING ADOLIS (USA)',
    'PALS WILD LIBERTY (USA)',
    'PROCEEDTOTHEFRONT (USA)'
  ]);
  const names = clone.flatMap((race) => race.horses.map((horse) => horse.name));
  assert.equal(names.some((name) => /kosmaz/i.test(name)), false);
});

test('the morning line (1) on KISS FOR LULU is not read as the gate and triggers the TR AGF surprise', () => {
  const kiss = parsed.find((race) => race.no === 2).horses.find((horse) => /KISS FOR LULU/.test(horse.name));
  assert.equal(kiss.programStartNumber, 5);
  assert.equal(kiss.parentheticalHorseNumber, 1);
  assert.equal(foreign.morningLine(kiss), 1);
  const signal = foreign.earlyFavoriteSignal(kiss);
  assert.equal(signal.label, 'YD Erken Favori / TR AGF Sürprizi');
  assert.equal(kiss.agf, 4);
  assert.equal(kiss.handicapPoints, 65);
  assert.ok(foreign.maidenSurpriseSignal({ raceType: 'Maiden' }, kiss, [kiss]));
});

test('HONOR THE GIANTS with 294 days since its last race gets the long-break warning', () => {
  const honor = parsed.find((race) => race.no === 1).horses.find((horse) => /HONOR THE GIANTS/.test(horse.name));
  assert.equal(honor.daysSinceLastRace, 294);
  const signal = foreign.longBreakSignal(honor);
  assert.equal(signal.label, 'Hazırlıksız / Uzun Ara Riski');
  assert.equal(signal.days, 294);
  assert.equal(signal.preventSingle, true);
});

test('claiming races are detected with their real prize amounts', () => {
  const race3 = parsed.find((race) => race.no === 3);
  const race4 = parsed.find((race) => race.no === 4);
  const info3 = foreign.claimingInfo(race3, text);
  const info4 = foreign.claimingInfo(race4, text);
  assert.equal(info3.isClaiming, true);
  assert.equal(info3.avoidSingle, true);
  assert.equal(info3.prize.amount, 17010);
  assert.equal(info3.prize.currency, '$');
  assert.equal(info4.isClaiming, true);
  assert.equal(info4.prize.amount, 19845);
});

test('stacked AGF rows keep both values and map them to the first/second Altılı', () => {
  const pals = parsed.find((race) => race.no === 1).horses.find((horse) => /PALS WILD LIBERTY/.test(horse.name));
  assert.deepEqual(pals.agfValues, [30, 34]);
  assert.equal(foreign.agfForPool(pals, 1), 30);
  assert.equal(foreign.agfForPool(pals, 2), 34);
  const clone = JSON.parse(JSON.stringify(parsed));
  assert.equal(foreign.applyPoolAgf(clone, 1), 1);
  assert.equal(clone.find((race) => race.no === 1).horses.find((horse) => /PALS/.test(horse.name)).agf, 30);
});

test('a stacked AGF line is folded into the previous AGF cell before parsing', () => {
  const merged = foreign.mergeAgfContinuationLines(text);
  assert.equal(merged.split('\n').some((line) => /^%\s*34/.test(line.trim())), false);
  const reparsed = parser.parseRacesDetailed(merged);
  assert.deepEqual(reparsed.warnings, []);
  const pals = reparsed.races.find((race) => race.no === 1).horses.find((horse) => /PALS WILD LIBERTY/.test(horse.name));
  assert.deepEqual(pals.agfValues, [30, 34]);
  assert.equal(pals.agf, 34);
});

test('the morning-line surprise is foreign-only (a domestic start number is not a morning line)', () => {
  const domestic = {
    countryCode: 'TR',
    raceType: 'Maiden',
    horses: [{ horseNumber: 5, name: 'DOMESTIC', parentheticalHorseNumber: 1, programStartNumber: 5, agf: 4, handicapPoints: 65, form: '234' }]
  };
  const result = foreign.analyzeRace(domestic, { text: '1. Koşu Maiden' });
  assert.equal(result.earlyFavorites.length, 0);
  assert.equal(foreign.morningLine(domestic.horses[0]), 1);
});

test('stacked pool AGF maps on every card; a single-AFG domestic card is untouched', () => {
  // v320.0: 8+ koşulu bültende çift AGF satırı yerli kartta da olabilir; havuz eşlemesi
  // artık ülkeye bağlı değil, yalnız iki FARKLI AGF değeri varsa çalışır.
  const domestic = { countryCode: 'TR', horses: [{ agf: 20, agfValues: [10, 20] }] };
  assert.equal(foreign.applyPoolAgf([domestic], 1), 1);
  assert.equal(domestic.horses[0].agf, 10);
  assert.equal(domestic.horses[0].agfPool, 1);
  const single = { countryCode: 'TR', horses: [{ agf: 10, agfValues: [10] }] };
  assert.equal(foreign.applyPoolAgf([single], 1), 0);
  assert.equal(single.horses[0].agf, 10);
});

test('the bulletin summary counts scratched runners, claiming races and signals', () => {
  const summary = foreign.analyzeBulletin(parsed, text);
  assert.equal(summary.scratched.length, 3);
  assert.equal(summary.claimingRaces.length, 2);
  assert.ok(summary.earlyFavorites.some((entry) => /KISS FOR LULU/.test(entry.name)));
  assert.ok(summary.longBreaks.some((entry) => /HONOR THE GIANTS/.test(entry.name)));
});


test('YD ganyan/AGF sapması and morning-line must-include are real signals', () => {
  const race = { no: 2, countryCode: 'US', distance: 1200, raceType: 'Maiden', horses: [
    { horseNumber: 5, name: 'KISS', agf: 4, odds: 5.5, parentheticalHorseNumber: 1, programStartNumber: 5, hp: 65 },
    { horseNumber: 4, name: 'HONOR', agf: 30, odds: 2.2, daysSinceLastRace: 294, s20: null, hp: 70 }
  ] };
  const signal = foreign.oddsAgfDiscrepancySignal(race.horses[0], race);
  assert.ok(signal);
  assert.equal(signal.label, 'Ganyan/AGF Sapması - Gizli Şans');
  assert.equal(foreign.markMorningLine([race]), 1);
  assert.equal(race.horses[0].mustInclude, true);
  assert.equal(race.horses[1].mustInclude, undefined);
});

test('fresh return is positive with s20, negative without it', () => {
  const ready = foreign.longBreakSignal({ daysSinceLastRace: 120, s20: 17, hp: 50 }, [{ hp: 50 }]);
  assert.equal(ready.label, 'Taze / Hazır Dönüş');
  assert.ok(ready.points > 0);
  const risk = foreign.longBreakSignal({ daysSinceLastRace: 120, s20: null, hp: 50 }, [{ hp: 50 }]);
  assert.equal(risk.label, 'Hazırlıksız / Uzun Ara Riski');
  assert.equal(risk.preventSingle, true);
});

test('jump candidate and overbet risk read real bulletin fields', () => {
  const jump = foreign.jumpCandidateSignal({ form: '2', tack: ['KG'], jockey: 'A.YILMAZ AP' }, { distance: 1400 });
  assert.equal(jump.label, 'Gelişim / Sıçrama Adayı');
  assert.match(jump.note, /takı/);
  assert.equal(foreign.jumpCandidateSignal({ form: '123456' }, { distance: 1400 }), null);
  const risk = foreign.overbetRisk({ agf: 35, daysSinceLastRace: 120, s20: null, weight: 61 }, [{ hp: 50 }]);
  assert.equal(risk.risk, 'Yüksek');
  assert.match(risk.label, /Overbet/);
  assert.equal(foreign.overbetRisk({ agf: 10, daysSinceLastRace: 120, s20: null }, []), null);
});

test('maiden + claiming is a double-chaos leg', () => {
  const info = foreign.maidenClaimingInfo({ raceType: 'Maiden Satış Koşusu' });
  assert.equal(info.isMaidenClaiming, true);
  assert.equal(info.avoidSingle, true);
  assert.match(info.label, /MAIDEN SATIŞ/);
});
