const test = require('node:test');
const assert = require('node:assert/strict');

const parser = require('../parser');
const scoring = require('../scoring');
const ekuri = require('./ekuri');
const domestic = require('./intelligence/domesticRaceAnalyzer');

const HEADER = 'N\tAt İsmi\tYaş\tOrijin\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6\tKGS\ts20\tEn İyi D.\tGny\tAGF\tEküri';

function bulletin(rows, extraHeader = '') {
  return [
    `1. Koşu 14.00 1400m Kum${extraHeader}`,
    HEADER,
    ...rows
  ].join('\n');
}

test('the sales-race name is cleaned before any DB match', () => {
  const text = bulletin([
    '1\tSIR AT (4) t\t3\tBABA - ANNE\t55+2.00\tA JOKEY\tS SAHIP\tT ANTRENOR\t3\t40\t123\t20\t15\t1.24.00\t5.00\t%12(4)\t',
    '2\tPIER QUEEN\t3\tBABA - ANNE\t54\tB JOKEY\tS SAHIP\tT ANTRENOR\t5\t38\t321\t25\t14\t1.25.00\t6.00\t%8(6)\t'
  ]);
  const race = parser.parseRacesDetailed(text).races[0];
  assert.equal(race.horses[0].name, 'SIR AT');
  assert.equal(race.horses[0].parentheticalHorseNumber, 4);
});

test('the kilo + allowance is added before the weight fit is scored', () => {
  const text = bulletin([
    '1\tALFA\t3\tBABA - ANNE\t55+2.00\tA JOKEY\tS SAHIP\tT ANTRENOR\t3\t40\t123\t20\t15\t1.24.00\t5.00\t%30(1)\t',
    '2\tBRAVO\t3\tBABA - ANNE\t57\tB JOKEY\tS SAHIP\tT ANTRENOR\t4\t38\t321\t25\t14\t1.25.00\t6.00\t%20(2)\t',
    '3\tCHARLIE\t3\tBABA - ANNE\t53\tC JOKEY\tS SAHIP\tT ANTRENOR\t5\t35\t111\t30\t12\t1.26.00\t9.00\t%10(3)\t'
  ]);
  const race = parser.parseRacesDetailed(text).races[0];
  assert.equal(race.horses[0].weight, 55);
  assert.equal(race.horses[0].weightExtra, 2);
  const ranked = scoring.analyzeBulletinRace(race, []);
  const alfa = ranked.find((horse) => horse.name === 'ALFA');
  const bravo = ranked.find((horse) => horse.name === 'BRAVO');
  const charlie = ranked.find((horse) => horse.name === 'CHARLIE');
  assert.equal(Math.round(alfa.features.weightFit * 10) / 10, Math.round(bravo.features.weightFit * 10) / 10);
  assert.ok(alfa.features.weightFit < charlie.features.weightFit);
});

test('a scratched eküri mate cancels the remaining horse coupling advantage', () => {
  const text = bulletin([
    '6\tSO SO X (Koşmaz)\t3\tBABA - ANNE\t53\tC JOKEY\tS SAHIP\tT ANTRENOR\t7\t35\t\t30\t12\t1.26.00\t9.00\t%5(9)\t1',
    '9\tPIER QUEEN\t3\tBABA - ANNE\t54\tB JOKEY\tS SAHIP\tT ANTRENOR\t5\t38\t321\t25\t14\t1.25.00\t6.00\t%8(6)\t1',
    '10\tSILENT DEEP\t2\tBABA - ANNE\t55+2.00\tD JOKEY\tS SAHIP\tT ANTRENOR\t8\t\t\t181\t19\t\t7.00\t%7(10)\t'
  ]);
  const race = parser.parseRacesDetailed(text).races[0];
  assert.equal(race.horses.find((horse) => horse.name === 'SO SO X').scratched, true);
  const ranked = scoring.analyzeBulletinRace(race, []);
  const units = ekuri.selectionUnits(ranked);
  const pier = units.find((unit) => unit.name === 'PIER QUEEN');
  assert.equal(pier.isCoupled, false);
  assert.equal(pier.members.length, 1);
  const intel = domestic.analyzeRace(race, { city: 'Adana' });
  assert.equal(intel.ekuriGroups.length, 0);
});

test('double AGF rows keep both values without shifting the row', () => {
  const text = bulletin([
    '1\tALFA\t3\tBABA - ANNE\t55\tA JOKEY\tS SAHIP\tT ANTRENOR\t3\t40\t123\t20\t15\t1.24.00\t5.00\t%30(1)\t%34(1)\t',
    '2\tBRAVO\t3\tBABA - ANNE\t54\tB JOKEY\tS SAHIP\tT ANTRENOR\t5\t38\t321\t25\t14\t1.25.00\t6.00\t%20(2)\t%18(2)\t',
    '3\tCHARLIE\t3\tBABA - ANNE\t53\tC JOKEY\tS SAHIP\tT ANTRENOR\t7\t35\t111\t30\t12\t1.26.00\t9.00\t%10(3)\t\t'
  ]);
  const parsed = parser.parseRacesDetailed(text);
  assert.equal(parsed.warnings.length, 0);
  const alfa = parsed.races[0].horses[0];
  assert.deepEqual(alfa.agfValues, [30, 34]);
  assert.equal(alfa.agf, 34);
  assert.equal(alfa.agfPrevious, 30);
  assert.equal(alfa.handicapPoints, 40);
  assert.equal(alfa.daysSinceLastRace, 20);
  assert.equal(alfa.s20, 15);
});

test('wet and rainy headings activate the wet-track coefficient', () => {
  const text = bulletin([
    '1\tALFA\t3\tBABA - ANNE\t55\tA JOKEY\tS SAHIP\tT ANTRENOR\t3\t40\t123\t20\t15\t1.24.00\t5.00\t%30(1)\t'
  ], ' Kum: Nemli Hava: YAĞIŞLI');
  const race = parser.parseRacesDetailed(text).races[0];
  assert.equal(race.trackCondition, 'nemli');
  assert.equal(domestic.wetTrack(race), true);
  assert.equal(domestic.analyzeRace(race, { city: 'Adana' }).wetTrack, true);
});

test('combined race types keep DHÖW, sex and sales restrictions', () => {
  const conditional = domestic.raceTypeOf({ raceType: 'ŞARTLI 3/DHÖW/Dişi', title: 'ŞARTLI 3/DHÖW/Dişi' });
  assert.equal(conditional.key, 'conditional');
  assert.match(conditional.label, /Arap/);
  assert.match(conditional.label, /Dişi/);
  assert.ok(conditional.emphasis.includes('Arap'));
  assert.ok(conditional.emphasis.includes('Dişi'));
  const claiming = domestic.raceTypeOf({ raceType: 'SATIŞ 1', title: 'SATIŞ 1' });
  assert.equal(claiming.key, 'claiming');
  assert.match(claiming.label, /Satış 1/);
  assert.equal(claiming.allowSingle, false);
});
