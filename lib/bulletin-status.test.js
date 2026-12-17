// v301 — canlı doğrulama şeridi: koşu/at sayısı, idman eşleşmesi, yarım kopyalama ve kısmi mod.
const test = require('node:test');
const assert = require('node:assert/strict');
const status = require('./bulletin-status.js');
const parser = require('../parser.js');

function racesFrom(lines) {
  return parser.parseRacesDetailed(lines.join('\n')).races;
}

const HEADER = 'N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | Gny | AGF | St | KGS | s20 | En İyi D.';

test('inspect counts races/horses and flags partial mode for 1–5 races', () => {
  const parsed = { races: racesFrom([
    '1. Koşu 14.00 Maiden , 3 Yaşlı İngilizler, 1400 Kum',
    HEADER,
    '1 | A | 3y d e | 56 | J1 | 60 | 231 | 3.20 | 30 | 2 | 20 | 15 |',
    '2 | B | 3y d e | 56 | J2 | 50 | 456 | 5.10 | 20 | 5 | 25 | 10 |'
  ]) };
  const result = status.inspect({ parsed, bulletinText: '' });
  assert.equal(result.raceCount, 1);
  assert.equal(result.horseCount, 2);
  assert.equal(result.partial, true);
  assert.equal(result.partialLabel, 'Kısmi Program Modu (1 Koşu Analiz Edildi)');
  assert.deepEqual(result.truncations, []);
});

test('inspect does not call a 6-race card partial', () => {
  const lines = [];
  for (let race = 1; race <= 6; race += 1) {
    lines.push(`${race}. Koşu 14.0${race} Handikap , 3 Yaşlı İngilizler, 1400 Kum`);
    lines.push(HEADER);
    lines.push(`1 | AT${race} | 3y d e | 56 | J1 | 60 | 231 | 3.20 | 30 | 2 | 20 | 15 |`);
    lines.push(`2 | BT${race} | 3y d e | 56 | J2 | 50 | 456 | 5.10 | 20 | 5 | 25 | 10 |`);
  }
  const result = status.inspect({ parsed: { races: racesFrom(lines) }, bulletinText: lines.join('\n') });
  assert.equal(result.raceCount, 6);
  assert.equal(result.partial, false);
  assert.equal(result.partialLabel, '');
});

test('a last horse with no AGF/odds in a priced field is flagged as a truncated copy', () => {
  const parsed = { races: racesFrom([
    '1. Koşu 14.00 Maiden , 3 Yaşlı İngilizler, 1400 Kum',
    HEADER,
    '1 | A | 3y d e | 56 | J1 | 60 | 231 | 3.20 | 30 | 2 | 20 | 15 |',
    '2 | B | 3y d e | 56 | J2 | 50 | 456 | 5.10 | 20 | 5 | 25 | 10 |',
    '3 | YARIM | 3y d e | 56 | J3 | 45 | 111 |  |  | 7 | 25 | 10 |'
  ]) };
  const result = status.inspect({ parsed, bulletinText: '' });
  assert.equal(result.truncations.length, 1);
  assert.equal(result.truncations[0].raceNo, 1);
  assert.equal(result.truncations[0].horseNo, 3);
  assert.equal(result.truncations[0].message, '⚠️ Eksik kopyalama tespit edildi: 1. Koşu 3 nolu atın verisi yarım!');
  assert.equal(result.hasTruncation, true);
});

test('a legitimately unpriced card (no AGF anywhere) is not flagged', () => {
  const parsed = { races: racesFrom([
    '1. Koşu 14.00 Maiden , 3 Yaşlı İngilizler, 1400 Kum',
    HEADER,
    '1 | A | 3y d e | 56 | J1 | 60 | 231 |  |  | 2 | 20 | 15 |',
    '2 | B | 3y d e | 56 | J2 | 50 | 456 |  |  | 5 | 25 | 10 |'
  ]) };
  const result = status.inspect({ parsed, bulletinText: '' });
  assert.deepEqual(result.truncations, []);
});

test('a short trailing line is flagged from the raw text as well', () => {
  const text = [
    '1. Koşu 14.00 Maiden , 3 Yaşlı İngilizler, 1400 Kum',
    HEADER,
    '1 | A | 3y d e | 56 | J1 | 60 | 231 | 3.20 | 30 | 2 | 20 | 15 |',
    '2 | B'
  ].join('\n');
  const parsed = { races: racesFrom(text.split('\n').slice(0, 3)) };
  const result = status.inspect({ parsed, bulletinText: text });
  assert.ok(result.truncations.some((entry) => entry.horseNo === 2));
});

test('missing workout races are reported with the exact warning text', () => {
  const parsed = { races: racesFrom([
    '1. Koşu 14.00 Maiden , 3 Yaşlı İngilizler, 1400 Kum',
    HEADER,
    '1 | A | 3y d e | 56 | J1 | 60 | 231 | 3.20 | 30 | 2 | 20 | 15 |'
  ]) };
  const result = status.inspect({
    parsed,
    bulletinText: '',
    workoutText: 'At No | At Adı | 1400m | İdman Tarihi\n1 | A | 1.24.10 | 15.12.2026',
    workoutSummary: { foreign: false, rows: 1, races: 0, horses: 0, matchedRaces: [] }
  });
  assert.equal(result.workout.present, true);
  assert.deepEqual(result.workoutMissing.map((entry) => entry.raceNo), [1]);
  assert.equal(result.workoutMissing[0].message, '⚠️ İdman eksik: 1. koşu bulunamadı');
});

test('a foreign card with workout text is informational, never a warning', () => {
  const parsed = { races: racesFrom([
    '1. Koşu 14.00 Maiden , 3 Yaşlı İngilizler, 1400 Kum',
    HEADER,
    '1 | A | 3y d e | 56 | J1 | 60 | 231 | 3.20 | 30 | 2 | 20 | 15 |'
  ]) };
  const result = status.inspect({
    parsed,
    bulletinText: '',
    workoutText: 'At No | At Adı | 1400m | İdman Tarihi\n1 | A | 1.24.10 | 15.12.2026',
    workoutSummary: { foreign: true, rows: 1, races: 0, horses: 0, matchedRaces: [] }
  });
  assert.equal(result.workout.foreign, true);
  assert.deepEqual(result.workoutMissing, []);
});

test('formatTruncation keeps the requested wording', () => {
  assert.equal(status.formatTruncation({ raceNo: 9, horseNo: 12 }), '⚠️ Eksik kopyalama tespit edildi: 9. Koşu 12 nolu atın verisi yarım!');
  assert.equal(status.formatTruncation({ raceNo: 9, horseNo: null }), '⚠️ Eksik kopyalama tespit edildi: 9. Koşu son atın verisi yarım!');
});

test('a first horse with no market data in a priced field is flagged too', () => {
  const parsed = { races: racesFrom([
    '1. Koşu 14.00 Maiden , 3 Yaşlı İngilizler, 1400 Kum',
    HEADER,
    '1 | YARIM | 3y d e | 56 | J3 | 45 | 111 |  |  | 7 | 25 | 10 |',
    '2 | B | 3y d e | 56 | J2 | 50 | 456 | 5.10 | 20 | 5 | 25 | 10 |'
  ]) };
  const result = status.inspect({ parsed, bulletinText: '' });
  assert.equal(result.truncations.length, 1);
  assert.equal(result.truncations[0].horseNo, 1);
  assert.equal(result.truncations[0].message, '⚠️ Eksik kopyalama tespit edildi: 1. Koşu 1 nolu atın verisi yarım!');
});
