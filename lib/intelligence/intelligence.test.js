const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const support = require('./support');
const startClass = require('./start-class');
const draw = require('./draw');
const coupling = require('./coupling');
const surprise = require('./surprise');
const intelligence = require('./index');
const archiveScoring = require('../archive-scoring');
const scoring = require('../../scoring');
const parser = require('../../parser');

// Gerçek arşiv: 1.349 koşu / 14.680 at. Hiçbir koşu, derece veya kan hattı uydurulmadı.
const archivePath = path.join(__dirname, '..', '..', 'tmp', 'archive-before-import.json');
const archive = fs.existsSync(archivePath) ? JSON.parse(fs.readFileSync(archivePath, 'utf8')) : [];
const rows = Array.isArray(archive) ? archive : Object.values(archive);
const indexes = rows.length ? archiveScoring.createArchiveIndexes(rows) : null;

function findRow(date, city, no) {
  return rows.find((row) => String(row.race_date || row.raceDate || '') === date && row.city === city && Number(row.race_no ?? row.raceNo) === no);
}
function buildRace(row) {
  const built = archiveScoring.buildScoringRace(row, indexes);
  return { ...built.scoringRace, no: Number(row.race_no ?? row.raceNo), date: built.raceDate };
}
function buildRanked(row) {
  const built = archiveScoring.buildScoringRace(row, indexes);
  return scoring.analyzeRace(built.scoringRace);
}
function analyze(row, options = {}) {
  const race = buildRace(row);
  return intelligence.analyzeRace(race, {
    ranked: buildRanked(row),
    archive: rows,
    pedigreeIndex: indexes.pedigreeIndex,
    hasFormColumn: false,
    date: race.date,
    distance: race.distance,
    surface: race.surface,
    ...options
  });
}

test('support keeps a missing value missing and reads Turkish surnames', () => {
  assert.equal(support.numeric(null), null);
  assert.equal(support.numeric(''), null);
  assert.equal(support.numeric(0), 0);
  assert.equal(support.surname('M.BAĞ'), 'BAG');
  assert.equal(support.surname('RAMAZAN BAĞ'), 'BAG');
  assert.equal(support.surname('Ö.F.ÖZEN APApranti'), 'OZEN');
  assert.equal(support.surname('A.İNCİ'), 'INCI');
  assert.equal(support.surnameDisplay('M.BAĞ'), 'BAĞ');
  assert.equal(support.surnameDisplay('Ö.F.ÖZEN APApranti'), 'ÖZEN');
  assert.equal(support.sameSurname('M.BAĞ', 'RAMAZAN BAĞ'), true);
  assert.equal(support.sameSurname('M.BAĞ', 'A.İNCİ'), false);
  assert.equal(support.ancestorName('GÜMBÜRGÜMBÜR'), 'GUMBURGUMBUR');
  assert.equal(support.ancestorName('AVERY ISLAND (USA)'), 'AVERY ISLAND');
});

test('career starts separate a real debut from an unknown form column', () => {
  assert.deepEqual(startClass.careerStarts('', { hasFormColumn: true }), { starts: 0, capped: false, known: true });
  assert.deepEqual(startClass.careerStarts('', { hasFormColumn: false }), { starts: null, capped: false, known: false });
  assert.deepEqual(startClass.careerStarts(null, { hasFormColumn: true }), { starts: null, capped: false, known: false });
  assert.equal(startClass.careerStarts('3', { hasFormColumn: true }).starts, 1);
  assert.equal(startClass.careerStarts('12', { hasFormColumn: true }).starts, 2);
  assert.equal(startClass.careerStarts('123456', { hasFormColumn: true }).starts, 6);
  assert.equal(startClass.careerStarts('123456', { hasFormColumn: true }).capped, true);
});

test('debut and low-start horses get a real-signal fallback score, never a zero', () => {
  const s20Field = support.fieldValueStats([{ s20: 60 }, { s20: 70 }, { s20: 80 }, { s20: 90 }], 's20');
  const debut = startClass.classify({ name: 'BABA PATRON', form: '', s20: null }, { hasFormColumn: true, marketScore: 55, pedigreeScore: 62, drawScore: 54, s20Field });
  assert.equal(debut.key, 'debut');
  assert.equal(debut.label, 'İlk Start (0 Yarış)');
  assert.equal(debut.fallback.score, 58);
  assert.equal(debut.fallback.components.some((component) => component.key === 's20'), false);
  const low = startClass.classify({ name: 'STEPS OF STEPS', form: '3', s20: 70 }, { hasFormColumn: true, marketScore: 55, pedigreeScore: 62, drawScore: 54, s20Field });
  assert.equal(low.key, 'low');
  assert.equal(low.label, 'Az Yarışlı (1 Start) · Orijin/İdman Ağırlıklı');
  assert.ok(low.fallback.score > 0);
  assert.ok(low.fallback.components.some((component) => component.key === 's20'));
  const empty = startClass.classify({ name: 'VERİSİZ', form: '' }, { hasFormColumn: true });
  assert.equal(empty.fallback.score, null);
  assert.equal(empty.fallback.coverage, 0);
  const unknown = startClass.classify({ name: 'BİLİNMEYEN', form: '' }, { hasFormColumn: false });
  assert.equal(unknown.key, 'unknown');
  assert.equal(unknown.low, false);
});

test('DS start is parsed and a short-race outside draw is penalised', () => {
  assert.deepEqual(draw.parseStart('11DS'), { start: 11, isDisStart: true });
  assert.deepEqual(draw.parseStart('16 DS'), { start: 16, isDisStart: true });
  assert.deepEqual(draw.parseStart(9, ['DS']), { start: 9, isDisStart: true });
  assert.deepEqual(draw.parseStart('9'), { start: 9, isDisStart: false });
  const inside = draw.analyzeDraw({ number: 1, name: 'İÇ', programStartNumber: 2 }, { distance: 1300, fieldSize: 14 });
  const outside = draw.analyzeDraw({ number: 2, name: 'DIŞ', programStartNumber: 12, tack: ['DS'] }, { distance: 1300, fieldSize: 14 });
  assert.ok(inside.score > outside.score);
  assert.match(inside.note, /iç/);
  assert.match(outside.note, /dış/);
  assert.match(outside.note, /DS/);
});

test('T.ÇEKİCİ is reported as a hidden coupling on the real Kocaeli race', { skip: !rows.length }, () => {
  const result = analyze(findRow('2026-11-03', 'Kocaeli', 8));
  const group = result.coupling.find((entry) => entry.type === 'trainer' && entry.label.includes('ÇEKİCİ'));
  assert.ok(group, 'T.ÇEKİCİ gizli ekürisi bulunmalı');
  const names = group.horses.map((horse) => horse.name);
  assert.ok(names.includes('SAĞLAMCAN'));
  assert.ok(names.includes('AVCI OĞLUM'));
});

test('surprise candidates carry real reasons and stay inside the AGF band', { skip: !rows.length }, () => {
  const result = analyze(findRow('2026-11-03', 'Kocaeli', 8));
  assert.ok(result.surprise.length > 0, 'en az bir sürpriz adayı beklenir');
  for (const candidate of result.surprise) {
    assert.ok(candidate.agf === null || (candidate.agf >= 5 && candidate.agf <= 15));
    assert.ok(candidate.reasons.length > 0);
    assert.ok(candidate.strength > 0 && candidate.strength <= 100);
    assert.ok(candidate.coefficient >= 1 && candidate.coefficient <= 1.5);
  }
  const kayalarin = result.surprise.find((candidate) => candidate.name === 'KAYALARIN ŞAHI');
  assert.ok(kayalarin, 'KAYALARIN ŞAHI gerçek gerekçelerle aday olmalı');
  assert.ok(kayalarin.reasons.some((reason) => reason.key === 'coupling'));
});

test('bulletin summary counts every module without throwing', { skip: !rows.length }, () => {
  const races = [buildRace(findRow('2026-11-30', 'Bursa', 1)), buildRace(findRow('2026-11-03', 'Kocaeli', 8))];
  const report = intelligence.analyzeBulletin(races, { archive: rows, pedigreeIndex: indexes.pedigreeIndex, hasFormColumn: false });
  assert.equal(report.races.length, 2);
  assert.ok(report.summary.hiddenCouplings >= 1);
  assert.ok(report.summary.surprise >= 1);
  assert.ok(report.summary.drawNotes >= 1);
  assert.equal(report.version, '1.0.0');
});

test('a horse without archive ancestors has no lineage note and no zero score', () => {
  const parser = require('../../parser');
  const lines = ['Gulfstream Park 14.12.2026', '1. Race 14.00 Allowance, 3yo, 1600 Dirt', 'N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | Gny | AGF | St'];
  for (let horse = 1; horse <= 4; horse += 1) lines.push(`${horse} | TEST HORSE ${horse} | 3y | ${52 + horse} | J OCKEY ${horse} | ${90 - horse * 5} | 123456 | ${(3 + horse).toFixed(2)} | ${14 - horse} | ${horse}`);
  const parsed = parser.parseRacesDetailed(lines.join('\n'));
  const race = { ...parsed.races[0], no: 1, date: '2026-12-14' };
  const result = intelligence.analyzeRace(race, { ranked: scoring.analyzeRace(race), hasFormColumn: true, date: '2026-12-14', distance: 1600, surface: 'Dirt' });
  assert.ok(result.bloodline.length > 0);
  for (const entry of result.bloodline) {
    assert.equal(entry.combined, null);
    assert.equal(entry.feature, null);
    assert.equal(entry.available, false);
  }
});

test('a broken input cannot throw out of the intelligence layer', () => {
  assert.doesNotThrow(() => intelligence.analyzeRace(null, {}));
  assert.doesNotThrow(() => intelligence.analyzeBulletin([null, undefined, {}], {}));
  const result = intelligence.analyzeRace({ no: 1, horses: [{}] }, { archive: null, pedigreeIndex: null });
  assert.deepEqual(result.surprise, []);
});

test('the draw-weight and foreign modules are part of the guarded intelligence result', () => {
  const bursa = fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'bursa-2026-12-14-excerpt.txt'), 'utf8');
  const bursaRace = parser.parseRacesDetailed(bursa).races.find((race) => race.no === 3);
  const bursaResult = intelligence.analyzeRace(bursaRace, { text: bursa, fieldSize: 4, distance: 1300 });
  assert.ok(bursaResult.drawWeight, 'drawWeight sonucu dönmeli');
  assert.ok(bursaResult.drawWeight.horses.some((horse) => horse.badges.some((badge) => badge.label === 'Kulvar + Kilo Avantajı')));
  assert.ok(bursaResult.drawWeight.horses.some((horse) => horse.badges.some((badge) => badge.label === 'Dış Kulvar + Ağır Sıklet Riski')));

  const zia = fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'zia-park-2026-12-14-excerpt.txt'), 'utf8');
  const ziaRace = parser.parseRacesDetailed(zia).races.find((race) => race.no === 2);
  const ziaResult = intelligence.analyzeRace(ziaRace, { text: zia, fieldSize: 1, distance: 1200 });
  assert.ok(ziaResult.foreign, 'foreign sonucu dönmeli');
  assert.ok(ziaResult.foreign.earlyFavorites.some((entry) => /KISS FOR LULU/.test(entry.name)));
  assert.ok(ziaResult.foreign.maidenSurprises.some((entry) => /KISS FOR LULU/.test(entry.name)));
});

test('sibling and owner-surname signals are active; the removed connections module stays gone', () => {
  const bloodline = require('./bloodline');
  assert.equal(typeof bloodline.siblings, 'function');
  assert.equal(typeof intelligence.siblings, 'function');
  assert.equal(typeof intelligence.modules.connections, 'undefined');
  const race = {
    horses: [
      { number: 1, trainer: 'AHMET YILMAZ', owner: 'ALİ YILMAZ', jockey: 'M.YILMAZ' },
      { number: 2, trainer: 'MEHMET DEMİR', owner: 'VELİ YILMAZ', jockey: 'A.YILMAZ' }
    ]
  };
  const groups = coupling.hiddenCouplings(race);
  assert.equal(groups.some((group) => group.type === 'owner-surname'), true);
  assert.equal(groups.some((group) => group.type === 'jockey-surname'), false);
});

test('cross-race full siblings are detected from the same sire and dam', () => {
  const bloodline = require('./bloodline');
  const races = [
    { no: 2, horses: [{ number: 3, name: 'GÖKTÜRK BEY', sire: 'GÜMBÜRGÜMBÜR', dam: 'RENGİN ABLA' }] },
    { no: 7, horses: [{ number: 5, name: 'KOÇİNOĞLU', sire: 'GÜMBÜRGÜMBÜR', dam: 'RENGİN ABLA' }] }
  ];
  const result = bloodline.siblings(races[1], { allRaces: races });
  const horse = result.horses.find((entry) => entry.name === 'KOÇİNOĞLU');
  assert.equal(horse.score, 100);
  assert.deepEqual(horse.fullSiblings.map((sibling) => sibling.name), ['GÖKTÜRK BEY']);
});

test('a dam-line sibling with HP >= 65 or a win proves the dam line', () => {
  const bloodline = require('./bloodline');
  const races = [
    { no: 2, horses: [{ number: 3, name: 'KANITLI KARDES', sire: 'BABA', dam: 'ANNE HATTI', hp: 70 }] },
    { no: 7, horses: [
      { number: 5, name: 'BUGUNKU AT', sire: 'BABA', dam: 'ANNE HATTI', hp: 40, form: '32' },
      { number: 6, name: 'FORM KARDES', sire: 'BABA', dam: 'ANNE HATTI', hp: 40, form: '21' }
    ] }
  ];
  const result = bloodline.siblings(races[1], { allRaces: races });
  const proven = result.horses.find((entry) => entry.name === 'BUGUNKU AT');
  const byForm = result.horses.find((entry) => entry.name === 'FORM KARDES');
  assert.equal(proven.provenDamLine, true);
  assert.deepEqual(proven.provenSiblings.map((sibling) => sibling.name), ['KANITLI KARDES', 'FORM KARDES']);
  assert.equal(byForm.provenDamLine, true);
});

test('the domestic race-type module is part of the guarded intelligence result and stays isolated', () => {
  const bursa = fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'bursa-2026-12-14-excerpt.txt'), 'utf8');
  const bursaRace = parser.parseRacesDetailed(bursa).races.find((race) => race.no === 3);
  const bursaResult = intelligence.analyzeRace(bursaRace, { text: bursa, distance: 1300, surface: 'Kum' });
  assert.equal(bursaResult.domestic.isDomestic, true);
  assert.equal(bursaResult.domestic.raceType.key, 'handicap');
  assert.ok(bursaResult.domestic.signals.length > 0);
  // A domestic card must not receive the overseas claiming/maiden-surprise rules.
  assert.equal(bursaResult.foreign.claiming.isClaiming, false);
  for (const entry of bursaResult.foreign.signals) assert.deepEqual(entry.signals, []);

  const zia = fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'zia-park-2026-12-14-excerpt.txt'), 'utf8');
  const ziaRace = parser.parseRacesDetailed(zia).races.find((race) => race.no === 2);
  const ziaResult = intelligence.analyzeRace(ziaRace, { text: zia, distance: 1200, surface: 'Kum' });
  assert.equal(ziaResult.domestic.isDomestic, false);
  assert.deepEqual(ziaResult.domestic.horses, []);
});

test('intelligence modules stay deterministic and offline', () => {
  const directory = __dirname;
  for (const file of fs.readdirSync(directory).filter((name) => name.endsWith('.js') && !name.endsWith('.test.js'))) {
    const source = fs.readFileSync(path.join(directory, file), 'utf8');
    assert.doesNotMatch(source, /Math\.random/, `${file} rastgelelik içermemeli`);
    assert.doesNotMatch(source, /\bfetch\(|https?:\/\//, `${file} ağ erişimi içermemeli`);
  }
});
