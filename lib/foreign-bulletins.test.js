const test = require('node:test');
const assert = require('node:assert/strict');
const { splitVenueCountry, parseForeignBulletin, bulletinToArchiveRaces } = require('./foreign-bulletins');
const { archiveScopeOf } = require('./archive-normalization');
const { assessRaceQuality } = require('./archive-quality');

// Printed exactly like the stored TJK foreign bulletins: the leading number is the program
// number, the parenthetical after the origin is the finish position.
const MAHONING = [
  'MAHONING VALLEY ABD SONUÇLU BÜLTEN - 08/12/2026',
  '',
  '1. Koşu 20.15 Maiden/Dişi 1200m Kum',
  "2. CODE NAME MAISIE (USA)(1) | 55kg | JEFFERSON SKERRETT | HOPPERTUNITY - CODE NAME TAURUS | Gny: 8,95 | AGF: %8.94(4)  %0(0)",
  "1. DON'TMINDIFIDO (USA)(2) | 56,5kg | ELIJAH GREENIDGE | RUNHAPPY - TRUST IN HOPE | Gny: 3,45 | AGF: %33.07(1)  %0(0)",
  "3. SHE'S A GODDESS (USA)(3) | 56,5kg | JOE STOKES | JIMMY CREED - HERA (URU) | Gny: 9,45 | AGF: %24.55(3)  %0(0)",
  '4. BLONDIENESS (USA)(4) | 56,5kg | ANGEL I. DIAZ | CATALINA CRUISER - BEARSATLANTICMIST | Gny: 43,40 | AGF: %5.19(5)  %0(0)',
  '5. VADORA (USA)(5) | 56,5kg | LUIS ANTONIO GONZALEZ | YOSHIDA (JPN) - AMADORA | Gny: 1,10 | AGF: %27.37(2)  %0(0)',
  '6. MARY MCGEE (USA)(Koşmaz) | 56,5kg | CHARLE OLIVEROS | TOUGH SUNDAY - STASH | AGF: %0.88(6)  %0(0)',
  'GANYAN(2) :8,95 TL, SIRALI İKİLİ(2/1) :20,95 TL',
  '',
  '2. Koşu 20.43 Şartlı 1600m Kum',
  '4. TROPHY HUSBAND (USA)(1) | 56kg | DESHAWN L. PARKER | TWIRLING CANDY - TROPHY WIFE | Gny: 2,00 | AGF: %57.38(1)  %0(0)',
  '1. BISCOTTI (USA)(2) | 56kg | BRANDON TAPARA | BERNARDINI - WITH SUGAR ON TOP | Gny: 2,10 | AGF: %12.54(3)  %0(0)',
  '5. AUDUBON BAY (USA)(3) | 56kg | ANDRES P. ULLOA | AUDIBLE - DREAMIN OF SUMMER | Gny: 2,75 | AGF: %21.46(2)  %0(0)',
  '3. BISTINEAU BOO BELL (USA)(Koşmaz) | 56,5kg | JOE STOKES | TAKEOVER TARGET - MISS LILLY | AGF: %0.67(4)  %0(0)'
].join('\n');

// This meeting is printed without any "N. Koşu" heading: the block restarts with the winner
// of the next race, and the equipment code sits inside the name cell.
const HEADINGLESS = [
  'LINGFIELD BIRLEŞIK KRALLIK SONUÇLU BÜLTEN - 25/08/2026',
  '',
  '3. DANNICK (GB)(1) DB | 60kg | ASHLEY LEWIS | HAVANA GREY (UK) - SEAPERLE (UK) | Gny: 3,55 | AGF: %19.56(3)  %0(0)',
  '4. HAVANA TOUCH (GB)(2) | 60kg | C J WHITELEY | HAVANA GREY (UK) - FLIGHTY CLARETS (IRE) | Gny: 3,75 | AGF: %20.27(2)  %0(0)',
  '1. THAPA VC (IRE)(3) KG | 59,5kg | TOBY MOORE | THE GURKHA (IRE) - MERRITT ISLAND (UK) | Gny: 19,05 | AGF: %9.97(5)  %0(0)',
  '6. AMBIENCE (GB)(Koşmaz) DB | 58kg | D EGAN | FRANKEL (UK) - AURIA (UK) | AGF: %0.09(7)  %0(0)',
  '3. LAZURITE (GB)(1) | 58kg | FINLEY MARSH | BLUE POINT (IRE) - FIG ROLL (UK) | Gny: 1,65 | AGF: %64.11(1)  %0(0)',
  '5. THAI BAHT (GB)(2) | 58kg | CALLUM RODRIGUEZ | BANGKOK (IRE) - MONEY TREE (IRE) | Gny: 6,35 | AGF: %9.49(3)  %0(0)',
  '1. LADY OF LUCCA (IRE)(3) | 58kg | GEORGE WOOD | MINZAAL (IRE) - UPSTAGE (IRE) | Gny: 13,40 | AGF: %1.76(6)  %0(0)'
].join('\n');

const LINGFIELD_CSV = [
  'Lingfield Birleşik Krallık;(0. Yarış Günü);25/08/2026',
  '1. Kosu : APRANTİ KOŞUSU 16.30;Handikap; 4 ve Yukarı İngilizler; kg; 1600m; Sentetik;;;;Rekor Derece :',
  '2. Kosu 17.00;Şartlı/Dişi; 2 Yaşlı İngilizler; kg; 1200m; Sentetik;;;;Rekor Derece :'
].join('\r\n');

test('the venue country comes from the printed suffix, never from a guess', () => {
  assert.deepEqual(splitVenueCountry('MAHONING VALLEY ABD'), { city: 'MAHONING VALLEY', countryCode: 'US', country: 'ABD' });
  assert.deepEqual(splitVenueCountry('LINGFIELD BIRLESIK KRALLIK'), { city: 'LINGFIELD', countryCode: 'GB', country: 'Birleşik Krallık' });
  assert.deepEqual(splitVenueCountry('SHA TIN HONG KONG'), { city: 'SHA TIN', countryCode: 'HK', country: 'Hong Kong' });
  assert.deepEqual(splitVenueCountry('MEYDAN DUBAI'), { city: 'MEYDAN', countryCode: 'AE', country: 'Birleşik Arap Emirlikleri' });
  assert.equal(splitVenueCountry('ISTANBUL'), null, 'a domestic racecourse is not a foreign venue');
  assert.equal(splitVenueCountry(''), null);
});

test('a foreign result bulletin keeps the program number and the finish position apart', () => {
  const parsed = bulletinToArchiveRaces({ hipodrom: 'MAHONING VALLEY ABD', race_date: '2026-12-08', canonical_text: MAHONING });
  assert.equal(parsed.city, 'MAHONING VALLEY (US)');
  assert.equal(parsed.raceDate, '2026-12-08');
  assert.equal(parsed.races.length, 2);

  const first = parsed.races[0];
  assert.equal(first.raceNo, 1);
  assert.equal(first.program.distance, 1200);
  assert.equal(first.program.surface, 'Kum');
  assert.equal(first.program.countryCode, 'US');
  assert.equal(first.program.runners.length, 6);
  assert.equal(first.results.runners.length, 5, 'the scratched runner has no finish position');

  const winner = first.results.runners[0];
  assert.deepEqual(winner, { horseNumber: 2, name: 'CODE NAME MAISIE', finishPosition: 1 });
  const winnerProgram = first.program.runners.find((runner) => runner.horseNumber === 2);
  assert.equal(winnerProgram.name, 'CODE NAME MAISIE');
  assert.equal(winnerProgram.originCountry, 'USA');
  assert.equal(winnerProgram.sire, 'HOPPERTUNITY');
  assert.equal(winnerProgram.dam, 'CODE NAME TAURUS');
  assert.equal(winnerProgram.jockey, 'JEFFERSON SKERRETT');
  assert.equal(winnerProgram.weight, 55);
  assert.equal(winnerProgram.agf, 8.94, 'the first printed AGF is the current one');
  assert.equal(winnerProgram.agfRank, 4);
  assert.equal(winnerProgram.odds, 8.95);
  assert.equal(winnerProgram.scratched, false);

  const scratched = first.program.runners.find((runner) => runner.horseNumber === 6);
  assert.equal(scratched.scratched, true);
  assert.equal(scratched.agf, 0.88, 'a printed "%0" second column must not zero the AGF');

  assert.equal(parsed.races[1].program.distance, 1600);
  for (const race of parsed.races) {
    assert.equal(archiveScopeOf(race), 'foreign');
    assert.equal(assessRaceQuality(race).status, 'complete');
  }
});

test('a meeting printed without race headings splits on the next winner', () => {
  const parsed = bulletinToArchiveRaces({
    hipodrom: 'LINGFIELD BIRLESIK KRALLIK',
    race_date: '2026-08-25',
    canonical_text: HEADINGLESS,
    raw_csv: LINGFIELD_CSV
  });
  assert.equal(parsed.city, 'LINGFIELD (GB)');
  assert.equal(parsed.races.length, 2);
  assert.deepEqual(parsed.races.map((race) => race.raceNo), [1, 2]);
  assert.deepEqual(parsed.races.map((race) => race.results.runners[0].horseNumber), [3, 3]);
  // The conditions missing from the text come from the CSV header of the same meeting.
  assert.equal(parsed.races[0].program.distance, 1600);
  assert.equal(parsed.races[0].program.surface, 'Sentetik');
  assert.equal(parsed.races[1].program.distance, 1200);
  assert.equal(parsed.races[1].program.postTime, '17:00');

  const first = parsed.races[0];
  const dandick = first.program.runners.find((runner) => runner.horseNumber === 3);
  assert.equal(dandick.name, 'DANNICK', 'the equipment code is not part of the name');
  assert.deepEqual(dandick.tack, ['DB']);
  const thapa = first.program.runners.find((runner) => runner.horseNumber === 1);
  assert.deepEqual(thapa.tack, ['KG']);
  const scratched = first.program.runners.find((runner) => runner.scratched);
  assert.equal(scratched.name, 'AMBIENCE');
  assert.equal(scratched.jockey, 'D EGAN', 'a two-word uppercase jockey name is not a tack code');

  for (const race of parsed.races) {
    assert.equal(archiveScopeOf(race), 'foreign');
    assert.equal(assessRaceQuality(race).status, 'complete');
  }
});

test('an unresolvable venue is reported, never guessed', () => {
  const fromHeader = bulletinToArchiveRaces({ hipodrom: 'NOWHERE CITY XYZ', race_date: '2026-12-08', canonical_text: MAHONING });
  assert.equal(fromHeader.city, 'MAHONING VALLEY (US)', 'the printed header names the venue when the stored column does not');

  const body = MAHONING.split('\n').slice(2).join('\n');
  const unresolved = bulletinToArchiveRaces({ hipodrom: 'NOWHERE CITY XYZ', race_date: '2026-12-08', canonical_text: body });
  assert.equal(unresolved.error, 'venue_unresolved');
  assert.deepEqual(unresolved.races, []);
});

test('the built record carries the TJK source URLs and the country of the meeting', () => {
  const parsed = bulletinToArchiveRaces({
    hipodrom: 'MAHONING VALLEY ABD',
    race_date: '2026-12-08',
    canonical_text: MAHONING,
    source_url: 'https://www.tjk.org/TR/YarisSever/Info/Sehir/GunlukYarisSonuclari?SehirId=106',
    csv_url: 'https://medya-cdn.tjk.org/raporftp/TJKPDF/2026/2026-12-08/CSV/x.csv'
  });
  const [race] = parsed.races;
  assert.equal(race.sourceUrls.tjk, 'https://www.tjk.org/TR/YarisSever/Info/Sehir/GunlukYarisSonuclari?SehirId=106');
  assert.match(race.sourceUrls.csv, /^https:\/\/medya-cdn\.tjk\.org\//);
  assert.equal(race.program.country, 'ABD');
  assert.equal(race.program.countryCode, 'US');
  assert.equal(parseForeignBulletin(MAHONING, { hipodrom: 'MAHONING VALLEY ABD' }).venue.city, 'MAHONING VALLEY');
});
