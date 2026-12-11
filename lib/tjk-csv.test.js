const test = require('node:test');
const assert = require('node:assert/strict');
const { parseTjkCsv, parseCsvLink, parseMeetingConditions, cleanHorseName, parseMargin, mergeProgramRunners, mergeProgramData } = require('./tjk-csv');
const { assessRaceQuality } = require('./archive-quality');

const fixture = `Antalya;(8. Yarış Günü);04/12/2026
1. Kosu :   15.00;Handikap 16/DHÖW /H1; 4 Yaşlı Araplar; kg; 2000m; Kum;;;;Rekor Derece :2.20.69
İkramiye;;;;;Yetiştirici Primi;;;;
1.)630.000 TL;2.)252.000 TL;3.)126.000 TL;4.)63.000 TL;5.)31.500 TL;
At No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Derece;Ganyan;Fark
1;UZUNKÖPRÜ KG DB;4y k  a;TURBO;LUSAKA;57;M.S.ÇELİK;HÜSEYİN KÖKLÜ;HAS.ALTUNBAŞ;3;;63;2:26.28;3,80;Boyun
2;AFŞARBEY DB SK;4y k  a;TURBO;İLK KIZ;52 +1.30;HAK.YILDIZ AP;HAKKI GÜLAL;SEV.BEKTAŞ;4;%13.29(3);45;2:26.33;10,35;9,5 Boy
3;MENESSAL KG SK (Koşmaz);3y k  d;GELİBOLU;ÖZ NURAY;54;S.ALTAY AP;FERİDUN POLAT;RAM. KAYA;8;%0.65(11);16;Koşmaz;;
GANYAN(2) :3,80 TL, İKİLİ(2/5) :18,15 TL

2. Kosu :   15.30;Maiden/DHÖW/Dişi; 3 Yaşlı Araplar; 57.00kg; 1300m; Kum;;;;Rekor Derece :1.27.60
At No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Derece;Ganyan;Fark
1;VİÇE HANIM DB SK;3y d  d;PARPALİ;TENDA HANIM;54;R.KETME AP;FATMA NURAY ALTINSOY KAYA;O.BOZYEL;5;%13.29(3);16;1:33.41;4,40;9 Boy
2;MOSKOVALI TANYA KG SK;3y a  d;SERHANTAY;MÜSADENLE;57;M.S.ÇELİK;MAHMUT KARAKEÇİLİ;İ.ÇEÇAN;2;%36.13(1);27;1:34.97;2,75;6 Boy`;

test('parses official TJK CSV fields needed for Turkish race context', () => {
  const races = parseTjkCsv(fixture, {
    sourceUrl: 'https://medya-cdn.tjk.org/raporftp/2026/2026-12-04/CSV/GunlukYarisSonuclari/04.12.2026-Antalya-GunlukYarisSonuclari-TR.csv',
    weather: 'Açık',
    trackConditions: { Kum: 'Normal' }
  });

  assert.equal(races.length, 2);
  const [first, second] = races;
  assert.equal(first.city, 'Antalya');
  assert.equal(first.raceDate, '2026-12-04');
  assert.equal(first.raceNo, 1);
  assert.equal(first.program.raceType, 'Handikap 16/DHÖW /H1');
  assert.equal(first.program.distance, 2000);
  assert.equal(first.program.surface, 'Kum');
  assert.equal(first.program.postTime, '15:00');
  assert.equal(first.program.weather, 'Açık');
  assert.equal(first.program.trackCondition, 'Normal');
  assert.equal(first.program.runners.length, 3);
  assert.deepEqual(first.program.runners[0], {
    horseNumber: 1,
    no: 1,
    name: 'UZUNKÖPRÜ',
    age: 4,
    origin: 'TURBO - LUSAKA',
    sire: 'TURBO',
    dam: 'LUSAKA',
    damSire: '',
    weight: 57,
    jockey: 'M.S.ÇELİK',
    owner: 'HÜSEYİN KÖKLÜ',
    trainer: 'HAS.ALTUNBAŞ',
    startStall: 3,
    agf: null,
    agfRank: null,
    handicapPoints: 63,
    time: '2:26.28',
    odds: 3.8,
    margin: 'Boyun',
    marginLengths: 0.2,
    tack: ['KG', 'DB'],
    scratched: false
  });
  assert.equal(first.program.runners[1].jockey, 'HAK.YILDIZ');
  assert.equal(first.program.runners[1].agf, 13.29);
  assert.equal(first.program.runners[1].agfRank, 3);
  assert.equal(first.program.runners[2].scratched, true);
  assert.deepEqual(first.program.runners[2].tack, ['KG', 'SK']);
  assert.deepEqual(first.results.runners.map((runner) => runner.finishPosition), [1, 2]);
  assert.equal(first.results.runners[0].time, '2:26.28');
  assert.equal(first.results.runners[0].odds, 3.8);
  assert.equal(first.results.runners[1].marginLengths, 9.5);
  assert.equal(assessRaceQuality(first).status, 'complete');

  assert.equal(second.program.distance, 1300);
  assert.equal(second.program.runners[0].trainer, 'O.BOZYEL');
  assert.equal(second.program.runners[0].agfRank, 3);
  assert.equal(second.program.runners[1].agfRank, 1);
  assert.equal(assessRaceQuality(second).status, 'complete');
});

test('extracts the official CSV link and meeting weather/track conditions from TJK HTML', () => {
  const html = `<div>Kum: Normal Hava: Hava açık sıcaklık 16 C Nem %45</div>
    <a href="/raporftp/TJKPDF/2026/2026-12-04/CSV/GunlukYarisSonuclari/04.12.2026-Antalya-GunlukYarisSonuclari-TR.csv">CSV Sonuçlar</a>`;
  assert.equal(
    parseCsvLink(html),
    'https://www.tjk.org/raporftp/TJKPDF/2026/2026-12-04/CSV/GunlukYarisSonuclari/04.12.2026-Antalya-GunlukYarisSonuclari-TR.csv'
  );
  assert.deepEqual(parseMeetingConditions(html), { weather: 'açık', tracks: { Kum: 'Normal' } });
});

test('normalizes horse equipment and margin text', () => {
  assert.equal(cleanHorseName('KEMİK KAPTAN KG K DB GKR'), 'KEMİK KAPTAN');
  assert.equal(cleanHorseName('MENESSAL KG SK (Koşmaz)'), 'MENESSAL');
  assert.equal(parseMargin('Boyun'), 0.2);
  assert.equal(parseMargin('Burun'), 0.1);
  assert.equal(parseMargin('1,5 Boy'), 1.5);
});

test('CSV horse numbers are replaced by the HTML result-page number map', () => {
  const races = parseTjkCsv(fixture, {
    horseNumbers: {
      1: {
        byName: { uzunkopru: 7, afsarbey: 3, menessal: 5 },
        byFinish: { 1: 7, 2: 3 }
      }
    }
  });
  const first = races.find((race) => race.raceNo === 1);
  assert.deepEqual(first.program.runners.map((runner) => runner.horseNumber), [3, 5, 7]);
  assert.deepEqual(first.results.runners.map((runner) => [runner.horseNumber, runner.finishPosition]), [[7, 1], [3, 2]]);
  assert.equal(assessRaceQuality(first).finishOrderNumberingSuspected, false);
});

// The result CSV has no form, KGS, s20, best time or extra kilos; the program CSV does. The
// importer fetches both and merges by program number (name as fallback).
const programCsv = `2. Kosu :   14.30;Handikap 15 /H2; 2 Yaşlı İngilizler; 1400m; Kum;;;;Rekor Derece :1.24.07
At No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Son 6 Yarış;KGS;s20;En İyi D.
1;DRAGON VICTORY SK;2y d e;KLIMT (USA);NO DELUSION (USA);57,5;A.CEYLAN AP;HASAN KARAKEÇİ;N.KAYA;11DS;%6(8);51;114585;59;16;1.30.45
2;NALDÖKEN DB SK;2y d d;EPAULETTE (AUS);FUNDAMENTAL;58,5;O.GÖKÇE;ALİ ARI;HAS.KAYA;6;%11(4);49;162426;16;17;1.29.08
3;ROGER KING KG DB;2y d e;FEARLESS KING (GB);DEMİRCİ GÜZELİ;54,5+2.00;O.YILDIZ;MAHMUT ÖZKAN;H.DEMİRBAŞ;1;%11(5);41;661;11;20;1.30.29`;

test('mergeProgramData fills form, KGS, s20, best time, extra kilos and the St tack', () => {
  const parsed = require('../parser').parseRacesDetailed(programCsv);
  const race = {
    raceNo: 2,
    program: {
      runners: [
        { horseNumber: 1, no: 1, name: 'DRAGON VICTORY', tack: ['SK'] },
        { horseNumber: 2, no: 2, name: 'NALDÖKEN', tack: ['DB', 'SK'] },
        { horseNumber: 3, no: 3, name: 'ROGER KING', tack: [] }
      ]
    }
  };
  const result = mergeProgramData([race], parsed.races);
  assert.equal(result.matched, 3);
  assert.equal(result.racesTouched, 1);
  const [first, second, third] = race.program.runners;
  assert.equal(first.form, '114585');
  assert.equal(first.daysSinceLastRace, 59);
  assert.equal(first.s20, 16);
  assert.equal(first.bestTime, '1.30.45');
  assert.deepEqual(first.tack, ['SK', 'DS']);
  assert.equal(second.form, '162426');
  assert.equal(second.daysSinceLastRace, 16);
  assert.equal(third.weightExtra, 2);
  assert.equal(third.startStall, 1);
  assert.deepEqual(third.tack, ['KG', 'DB']);
});

test('mergeProgramRunners leaves an unmatched horse untouched and never invents data', () => {
  const runners = [{ horseNumber: 9, no: 9, name: 'BİLİNMEYEN AT', tack: [] }];
  const matched = mergeProgramRunners(runners, [{ no: 1, name: 'DRAGON VICTORY', form: '114585', s20: 16 }]);
  assert.equal(matched, 0);
  assert.equal(runners[0].form, undefined);
  assert.equal(runners[0].s20, undefined);
  assert.deepEqual(runners[0].tack, []);
});

test('mergeProgramData matches by name when the program number differs', () => {
  const race = { raceNo: 4, program: { runners: [{ horseNumber: 7, no: 7, name: 'ROGER KING' }] } };
  const { matched } = mergeProgramData([race], [{ no: 4, horses: [{ no: 3, name: 'ROGER KING', form: '661', s20: 20 }] }]);
  assert.equal(matched, 1);
  assert.equal(race.program.runners[0].form, '661');
});

test('the importer fetches the program CSV and merges it', () => {
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'import-tjk-history.js'), 'utf8');
  assert.match(source, /GunlukYarisProgrami/);
  assert.match(source, /attachProgramData\(cityRaces, date, link\.cityId, \{ query, warnings \}\)/);
  assert.match(source, /mergeProgramData\(races, parsed\.races\)/);
  assert.match(source, /loadProgramCsv\(\{ fetchText: getPage, parseCsvLink, query, warnings \}/);
  assert.match(source, /programMatchedRunners/);
});
