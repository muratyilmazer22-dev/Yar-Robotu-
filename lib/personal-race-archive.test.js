const test = require('node:test');
const assert = require('node:assert/strict');
const { buildArchive, findProgramContext, clearBulletinParseCache } = require('./personal-race-archive');
const raceContext = require('./race-context');
const { parseRaces } = require('../parser');

const parse = (text) => JSON.parse(text);
const program = (overrides = {}) => ({
  id: 'program-1', kind: 'program', status: 'saved', analysisStatus: 'complete',
  date: '2026-11-20', city: 'İstanbul', country: 'Türkiye', countryCode: 'TR', venueConfig: 'A1', savedAt: '2026-11-20T08:00:00.000Z',
  text: JSON.stringify([{ no: 1, distance: 1400, surface: 'Kum', weather: 'Açık', trackCondition: 'Normal', raceType: 'Handikap', horses: [
    { no: 1, name: 'KIR AT', jockey: 'Jokey A', weight: 58, handicapPoints: 70, form: '123456', tack: ['KG', 'DB'] },
    { no: 2, name: 'GÜZEL AT', jockey: 'Jokey B', weight: 56, handicapPoints: 60, form: '234567' }
  ] }]),
  ...overrides
});
const result = (overrides = {}) => ({
  id: 'result-1', kind: 'result', status: 'saved',
  date: '2026-11-20', city: 'Istanbul', savedAt: '2026-11-20T18:00:00.000Z',
  text: JSON.stringify([{ no: 1, horses: [
    { no: 1, name: 'KIR AT', rank: 1 },
    { no: 2, name: 'GUZEL AT', rank: 2, margin: '1/2', marginLengths: 0.5 }
  ] }]),
  ...overrides
});

test('builds personal race history from an exact saved program and result match', () => {
  const rows = buildArchive([program(), result()], parse);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].city, 'İstanbul');
  assert.equal(rows[0].race_date, '2026-11-20');
  assert.equal(rows[0].race_no, 1);
  assert.equal(rows[0].program.distance, 1400);
  assert.equal(rows[0].countryCode, 'TR');
  assert.equal(rows[0].program.countryCode, 'TR');
  assert.equal(rows[0].program.venueConfig, 'A1');
  assert.equal(rows[0].program.surface, 'Kum');
  assert.equal(rows[0].program.runners[0].jockey, 'Jokey A');
  assert.deepEqual(rows[0].program.runners[0].tack, ['KG', 'DB']);
  assert.equal(rows[0].results.runners[0].finishPosition, 1);
  assert.equal(rows[0].results.runners[1].marginLengths, 0.5);
  const index = raceContext.createIndex(rows);
  assert.ok(raceContext.scoreForHorse(index, 'KIR AT', { city: 'İstanbul', jockey: 'Jokey A', distance: 1400, surface: 'Kum' }, '2026-11-21').venueFit > 50);
  assert.equal(raceContext.scoreForHorse(index, 'KIR AT', { city: 'İstanbul', jockey: 'Jokey A', distance: 1400, surface: 'Kum' }, '2026-11-20').venueFit, null);
});

test('falls back to a result-only archive row when the program does not match', () => {
  const cityMismatch = buildArchive([program(), result({ city: 'Ankara' })], parse);
  assert.equal(cityMismatch.length, 1);
  assert.equal(cityMismatch[0].resultOnly, true);
  assert.equal(cityMismatch[0].city, 'Ankara');

  const dateMismatch = buildArchive([program(), result({ date: '2026-11-21' })], parse);
  assert.equal(dateMismatch.length, 1);
  assert.equal(dateMismatch[0].resultOnly, true);
  assert.equal(dateMismatch[0].race_date, '2026-11-21');

  const wrongNumber = result({ text: JSON.stringify([{ no: 1, horses: [{ no: 3, name: 'KIR AT', rank: 1 }, { no: 2, name: 'GUZEL AT', rank: 2 }] }]) });
  const numberFallback = buildArchive([program(), wrongNumber], parse);
  assert.equal(numberFallback.length, 1);
  assert.equal(numberFallback[0].resultOnly, true);

  const wrongName = result({ text: JSON.stringify([{ no: 1, horses: [{ no: 1, name: 'BAŞKA AT', rank: 1 }, { no: 2, name: 'GUZEL AT', rank: 2 }] }]) });
  const nameFallback = buildArchive([program(), wrongName], parse);
  assert.equal(nameFallback.length, 1);
  assert.equal(nameFallback[0].resultOnly, true);
});

test('archives a result bulletin without a saved program and keeps the horses trackable', () => {
  const rows = buildArchive([result()], parse);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].resultOnly, true);
  assert.equal(rows[0].program.runners.length, 2);
  assert.equal(rows[0].program.runners[0].jockey, '');
  assert.equal(rows[0].results.runners[0].finishPosition, 1);
  const index = raceContext.createIndex(rows);
  assert.equal(raceContext.findHorseStarts(index, 'KIR AT')[0].place, 1);
  assert.equal(raceContext.findHorseStarts(index, 'GÜZEL AT')[0].place, 2);
});

test('a matched program replaces the result-only row for the same race', () => {
  const rows = buildArchive([result(), program()], parse);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].resultOnly, undefined);
  assert.equal(rows[0].program.distance, 1400);
  assert.equal(rows[0].program.runners[0].jockey, 'Jokey A');
});

test('result-only fallback keeps race metadata when the result text carries it', () => {
  const resultText = [
    '1. Koşu 1400 Kum',
    'N\tAt İsmi\tSıra\tDerece',
    '1\tKIR AT\t1\t1.23.45',
    '2\tGÜZEL AT\t2\t1.24.10'
  ].join('\n');
  const rows = buildArchive([result({ text: resultText })], parseRaces);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].resultOnly, true);
  assert.equal(rows[0].program.distance, 1400);
  assert.equal(rows[0].program.surface, 'Kum');
  assert.equal(rows[0].results.runners[0].finishPosition, 1);
});

test('result-only fallback rejects incomplete or duplicate-name results', () => {
  const noWinner = result({ text: JSON.stringify([{ no: 1, horses: [{ no: 1, name: 'KIR AT', rank: 2 }, { no: 2, name: 'GUZEL AT', rank: 3 }] }]) });
  assert.equal(buildArchive([noWinner], parse).length, 0);
  const duplicateNames = result({ text: JSON.stringify([{ no: 1, horses: [{ no: 1, name: 'KIR AT', rank: 1 }, { no: 2, name: 'KIR AT', rank: 2 }] }]) });
  assert.equal(buildArchive([duplicateNames], parse).length, 0);
});

test('uses unique horse names to repair duplicated result numbers and archives other valid races', () => {
  const resultWithOneMalformedRace = result({ text: JSON.stringify([
    { no: 1, horses: [
      { no: 1, name: 'KIR AT', rank: 1 },
      { no: 1, name: 'GÜZEL AT', rank: 2 }
    ] },
    { no: 2, horses: [
      { no: 1, name: 'KIR AT', rank: 2 },
      { no: 2, name: 'GÜZEL AT', rank: 1 }
    ] }
  ]) });
  const twoRaceProgram = program({ text: JSON.stringify([
    { no: 1, distance: 1400, horses: [
      { no: 1, name: 'KIR AT', jockey: 'Jokey A' },
      { no: 2, name: 'GÜZEL AT', jockey: 'Jokey B' }
    ] },
    { no: 2, distance: 1600, horses: [
      { no: 1, name: 'KIR AT', jockey: 'Jokey C' },
      { no: 2, name: 'GÜZEL AT', jockey: 'Jokey D' }
    ] }
  ]) });
  const rows = buildArchive([twoRaceProgram, resultWithOneMalformedRace], parse);
  assert.equal(rows.length, 2);
  assert.equal(rows.find((row) => row.race_no === 1).results.runners[0].horseNumber, 1);
  assert.equal(rows.find((row) => row.race_no === 1).results.runners[1].horseNumber, 2);
  assert.equal(rows.find((row) => row.race_no === 2).results.runners[1].finishPosition, 1);
});

test('does not consume unanalysed programs or programs saved after the result', () => {
  const unanalysed = buildArchive([program({ analysisStatus: 'parse-failed' }), result()], parse);
  assert.equal(unanalysed.length, 1);
  assert.equal(unanalysed[0].resultOnly, true);
  const lateProgram = buildArchive([program({ savedAt: '2026-11-20T19:00:00.000Z' }), result()], parse);
  assert.equal(lateProgram.length, 1);
  assert.equal(lateProgram[0].resultOnly, true);
});

test('refuses ambiguous matches across dates when no context is provided', () => {
  const otherDay = program({ id: 'program-2', date: '2026-11-21', savedAt: '2026-11-21T08:00:00.000Z' });
  const rows = JSON.parse(result().text);
  assert.equal(findProgramContext(rows, [program(), otherDay], parse), null);
});

test('resolves the program date and venue from a result table without a date or venue line', () => {
  const programText = [
    '1. Koşu 14:00 Handikap 1400 Kum',
    'N\tAt İsmi\tJokey\tSiklet\tHP',
    '1\tKIR AT\tJokey A\t58\t72',
    '2\tGÜZEL AT\tJokey B\t56\t55'
  ].join('\n');
  const resultText = [
    '1. Koşu 1400 Kum',
    'N\tAt İsmi\tSıra\tDerece',
    '1\tKIR AT\t1\t1.23.45',
    '2\tGÜZEL AT\t2\t1.24.10'
  ].join('\n');
  const resultRaces = parseRaces(resultText, { resultContext: true });
  const context = findProgramContext(resultRaces, [program({ text: programText })], parseRaces, {
    resultBulletin: { savedAt: '2026-11-20T18:00:00.000Z' }
  });
  assert.ok(context);
  assert.equal(context.date, '2026-11-20');
  assert.equal(context.city, 'İstanbul');
  const rows = buildArchive([
    program({ text: programText }),
    result({ text: resultText, date: context.date, city: context.city })
  ], parseRaces);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].resultOnly, undefined);
  assert.equal(rows[0].race_date, '2026-11-20');
  assert.equal(rows[0].city, 'İstanbul');
});

test('matches real tab-separated program and results parsed by the app parser', () => {
  const programText = [
    '1. Koşu 14:00 Handikap 1400 Kum',
    'N\tAt İsmi\tJokey\tSiklet\tHP\tAGF\tGNY\tForm',
    '1\tKIR AT\tJokey A\t58\t72\t%24\t2,40\t112321',
    '2\tGÜZEL AT\tJokey B\t56\t55\t%10\t5,20\t223451'
  ].join('\n');
  const resultText = [
    '1. Koşu 1400 Kum',
    'N\tAt İsmi\tSıra\tDerece',
    '1\tKIR AT\t1\t1.23.45',
    '2\tGÜZEL AT\t2\t1.24.10'
  ].join('\n');
  const rows = buildArchive([
    program({ text: programText }),
    result({ text: resultText })
  ], parseRaces);

  assert.equal(rows.length, 1);
  assert.equal(rows[0].program.distance, 1400);
  assert.equal(rows[0].program.runners[0].jockey, 'Jokey A');
  assert.equal(rows[0].results.runners[0].finishPosition, 1);
});

test('a result with a date but no venue is archived for horse history', () => {
  const rows = buildArchive([result({ city: '' })], parse);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].city, '');
  assert.equal(rows[0].resultOnly, true);
  assert.equal(rows[0].results.runners[0].finishPosition, 1);
  const index = raceContext.createIndex(rows);
  const score = raceContext.scoreForHorse(index, 'KIR AT', { city: 'İstanbul', jockey: 'Jokey A', distance: 1400, surface: 'Kum' }, '2026-11-21');
  assert.equal(score.historicalStarts, 1);
  assert.equal(score.venueFit, null);
});

test('a saved bulletin is parsed once per revision', () => {
  clearBulletinParseCache();
  let calls = 0;
  const countingParse = (text) => {
    calls += 1;
    return parse(text);
  };
  const bulletins = [program(), result()];
  buildArchive(bulletins, countingParse);
  const firstPass = calls;
  assert.ok(firstPass > 0);
  buildArchive(bulletins, countingParse);
  assert.equal(calls, firstPass, 'an unchanged bulletin must not be parsed again');
  const edited = [{ ...program(), updatedAt: '2026-11-21T09:00:00.000Z' }, result()];
  buildArchive(edited, countingParse);
  assert.equal(calls, firstPass + 1, 'an edited bulletin is parsed again');
  clearBulletinParseCache();
});

test('a shortened program name still matches the full result name', () => {
  const shortenedProgram = program({ text: JSON.stringify([{ no: 1, horses: [
    { no: 1, name: 'KADERİ', jockey: 'Jokey A' },
    { no: 2, name: 'DENİZİM', jockey: 'Jokey B' },
    { no: 3, name: 'YEK', jockey: 'Jokey C' },
    { no: 4, name: 'ON', jockey: 'Jokey D' },
    { no: 5, name: 'BENDEME', jockey: 'Jokey E' },
    { no: 6, name: 'COLEGA', jockey: 'Jokey F' }
  ] }]) });
  const fullResult = result({ text: JSON.stringify([{ no: 1, horses: [
    { no: 6, name: 'COLEGA', rank: 1 },
    { no: 3, name: 'YEK GÜLÜM', rank: 2 },
    { no: 4, name: 'ON GÖZLÜ', rank: 3 },
    { no: 1, name: 'KADERİ GÜZEL', rank: 4 },
    { no: 2, name: 'DENİZİM GÜLÜ', rank: 5 },
    { no: 5, name: 'BENDEME', rank: 6 }
  ] }]) });
  const rows = buildArchive([shortenedProgram, fullResult], parse);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].resultOnly, undefined);
  assert.equal(rows[0].results.runners.find((horse) => horse.horseNumber === 1).name, 'KADERİ GÜZEL');
  assert.equal(rows[0].results.runners.find((horse) => horse.finishPosition === 1).horseNumber, 6);
});

test('a result table with fewer rows than the program still archives the race', () => {
  const wideProgram = program({ text: JSON.stringify([{ no: 1, horses: [
    { no: 1, name: 'KİNJAL' }, { no: 2, name: 'ATOMIC CAT' }, { no: 3, name: 'GREEN EYED MEMO' },
    { no: 4, name: 'LOVE SEA' }, { no: 5, name: 'WARRIOR LION' }, { no: 6, name: 'HEAD VORKER' }
  ] }]) });
  const partialResult = result({ text: JSON.stringify([{ no: 1, horses: [
    { no: 1, name: 'KİNJAL', rank: 1 },
    { no: 4, name: 'LOVE SEA', rank: 2 },
    { no: 6, name: 'HEAD VORKER', rank: 3 },
    { no: 2, name: 'ATOMIC CAT', rank: 4 }
  ] }]) });
  const rows = buildArchive([wideProgram, partialResult], parse);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].resultOnly, undefined);
  assert.equal(rows[0].program.runners.length, 6);
  assert.equal(rows[0].results.runners.length, 4);
});

test('a result row without a name is identified by its horse number', () => {
  const programText = program({ text: JSON.stringify([{ no: 1, horses: [
    { no: 1, name: 'KIR AT', jockey: 'Jokey A' },
    { no: 2, name: 'GÜZEL AT', jockey: 'Jokey B' },
    { no: 3, name: 'ÜÇÜNCÜ AT', jockey: 'Jokey C' }
  ] }]) });
  const namelessResult = result({ text: JSON.stringify([{ no: 1, horses: [
    { no: 1, rank: 1 }, { no: 2, rank: 2 }, { no: 3, rank: 3 }
  ] }]) });
  const rows = buildArchive([programText, namelessResult], parse);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].resultOnly, undefined);
  assert.equal(rows[0].results.runners[0].name, 'KIR AT');
});

test('a conflicting horse number is not rescued by a matching name', () => {
  const conflict = result({ text: JSON.stringify([{ no: 1, horses: [
    { no: 3, name: 'KIR AT', rank: 1 }, { no: 2, name: 'GUZEL AT', rank: 2 }
  ] }]) });
  const rows = buildArchive([program(), conflict], parse);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].resultOnly, true);
});

test('namesCompatible is symmetric and refuses unrelated names', () => {
  const { namesCompatible } = require('./personal-race-archive');
  assert.equal(namesCompatible('KADERİ', 'KADERİ GÜZEL'), true);
  assert.equal(namesCompatible('KADERİ GÜZEL', 'KADERİ'), true);
  assert.equal(namesCompatible('ON', 'ON GÖZLÜ', { minLength: 2 }), false);
  assert.equal(namesCompatible('ON', 'ONUR', { minLength: 2 }), false);
  assert.equal(namesCompatible('ON', 'ONUR'), false);
  assert.equal(namesCompatible('GÜZEL', 'KADERİ GÜZEL'), true);
  assert.equal(namesCompatible('KARASERHAN', 'VAHİT BEY'), false);
  assert.equal(namesCompatible('SUFLE', ''), false);
});

test('a result saved without a venue is upgraded, not duplicated, when its program arrives', () => {
  const rows = buildArchive([result({ city: '' }), program()], parse);
  assert.equal(rows.length, 1, 'the matched row replaces the result-only copy');
  assert.equal(rows[0].city, 'İstanbul');
  assert.equal(rows[0].programBulletinId, 'program-1');
  assert.equal(rows.filter((row) => row.resultOnly).length, 0);
});

test('a matched race does not suppress another venue that shares the date and race number', () => {
  const otherVenue = result({
    id: 'result-2', city: 'Ankara', country: '', countryCode: '',
    text: JSON.stringify([{ no: 1, horses: [{ no: 1, name: 'BAŞKA AT', rank: 1 }, { no: 2, name: 'DİĞER AT', rank: 2 }] }])
  });
  const rows = buildArchive([program(), result({ city: '' }), otherVenue], parse);
  const matched = rows.filter((row) => row.programBulletinId === 'program-1');
  const resultOnly = rows.filter((row) => row.resultOnly);
  assert.equal(matched.length, 1);
  assert.equal(resultOnly.length, 1);
  assert.equal(resultOnly[0].city, 'Ankara');
});
