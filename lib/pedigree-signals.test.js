const test = require('node:test');
const assert = require('node:assert/strict');
const signals = require('./pedigree-signals');
const edge = require('./race-edge-protection');
const commentary = require('./race-commentary');

function runner(overrides = {}) {
  return {
    horseNumber: 1,
    name: 'PRIOR ONE',
    sire: 'SIRE X',
    dam: 'MARE LINE',
    damSire: 'DAM SIRE Y',
    handicapPoints: 70,
    ...overrides
  };
}
function row(date, runners, finish) {
  return {
    race_date: date,
    program: { surface: 'Kum', distance: 1200, raceType: 'Handikap', runners },
    results: { runners: runners.map((entry, index) => ({ horseNumber: entry.horseNumber, finishPosition: finish[index] })) }
  };
}

test('Nick and dam stats are leak-safe: only starts before the race date are used', () => {
  const archive = [
    row('2026-01-01', [runner({ horseNumber: 1, name: 'PRIOR ONE' })], [1]),
    row('2026-01-02', [runner({ horseNumber: 2, name: 'PRIOR TWO' })], [2]),
    row('2026-03-01', [runner({ horseNumber: 3, name: 'FUTURE ONE' })], [1])
  ];
  const index = signals.createIndex(archive);
  const target = { number: 9, name: 'TARGET', sire: 'SIRE X', dam: 'MARE LINE', damSire: 'DAM SIRE Y' };
  const context = { surface: 'Kum', distance: 1200 };
  const nick = signals.nickStats(index, target, context, '2026-02-01');
  assert.equal(nick.starts, 2, 'gelecekteki start Nick örneklemine girmemeli');
  assert.equal(nick.horses, 2);
  assert.equal(nick.scope, 'pist-mesafe');
  const dam = signals.damStats(index, target, '2026-02-01');
  assert.equal(dam.starts, 2);
  assert.equal(dam.horses, 2);
  assert.equal(dam.proven, true);
  const future = signals.nickStats(index, target, context, '2026-04-01');
  assert.equal(future.starts, 3, 'cutoff sonrası start yalnız cutoff geçince görünür');
});

test('a horse with no matching nick, dam or sire heat receives no points and no labels', () => {
  const index = signals.createIndex([]);
  const result = signals.signalsFor({ surface: 'Kum', distance: 1200, horses: [] }, { name: 'X', sire: 'UNKNOWN', damSire: 'UNKNOWN2' }, { index, cutoff: '2026-02-01' });
  assert.equal(result.nick, null);
  assert.equal(result.dam, null);
  assert.equal(result.hotSire, null);
  assert.equal(result.points, 0);
  assert.deepEqual(result.labels, []);
});

test('the same-program hot-sire signal is based on real runners only', () => {
  const race = { horses: [{ number: 1, sire: 'SIRE X' }, { number: 2, sire: 'SIRE X' }, { number: 3, sire: 'OTHER' }] };
  const heat = signals.sireHeat(race, race.horses[0]);
  assert.equal(heat.count, 2);
  assert.deepEqual(heat.numbers, [1, 2]);
  assert.equal(signals.sireHeat(race, race.horses[2]), null);
});

test('edge protection applies the bounded pedigree signal without forcing a single', () => {
  const race = { no: 1, countryCode: 'TR', distance: 1200, surface: 'Kum', horses: [{ number: 1, name: 'A' }, { number: 2, name: 'B' }] };
  const list = [
    { number: 1, name: 'A', score: 50, modelShare: 0.5, features: { market: 60, rating: 50, form: 50 }, pedigreeSignals: { points: 3, labels: ['Nick'] } },
    { number: 2, name: 'B', score: 50, modelShare: 0.5, features: { market: 50, rating: 50, form: 50 } }
  ];
  const protectedList = edge.protectRanking(race, list, {});
  assert.equal(protectedList[0].number, 1);
  assert.equal(protectedList[0].edgeProtection.pedigreeSignals.points, 3);
  assert.equal(protectedList[0].noSingle, undefined, 'soy sinyali tek başına noSingle üretmez');
});

test('commentary prints real Nick, dam and jockey-pair evidence and no invented text', () => {
  const race = { no: 1, distance: 1200, surface: 'Kum', raceType: 'Handikap', horses: [{ number: 1, name: 'A', sire: 'SIRE X', damSire: 'DAM SIRE Y' }] };
  const horse = {
    number: 1,
    name: 'A',
    sire: 'SIRE X',
    damSire: 'DAM SIRE Y',
    agf: 20,
    hp: 50,
    score: 55,
    pedigreeSignals: {
      points: 4,
      nick: { sire: 'SIRE X', damSire: 'DAM SIRE Y', starts: 4, wins: 1, top3: 3, scope: 'pist-mesafe', surface: 'kum', band: 'orta' },
      dam: { dam: 'MARE LINE', starts: 3, wins: 1, top3: 2, proven: true },
      hotSire: { sire: 'SIRE X', count: 2, numbers: [1, 2] }
    },
    jockeyPair: { starts: 3, wins: 1, topThree: 2, firstTime: false }
  };
  const summary = commentary.raceSummary(race, [horse]);
  const text = summary.horses[0].comment;
  assert.match(text, /baba SIRE X × kısrak babası DAM SIRE Y/);
  assert.match(text, /anne hattı MARE LINE/);
  assert.match(text, /geçmiş jokey-at 3 startta 1 galibiyet/);
  assert.match(text, /aynı programda SIRE X aygırının 2 atı var/);
  const blank = commentary.raceSummary({ ...race, horses: [{ number: 1, name: 'B', sire: 'UNKNOWN', damSire: 'UNKNOWN' }] }, [{ number: 1, name: 'B', agf: 20, hp: 50, score: 50 }]);
  assert.doesNotMatch(blank.horses[0].comment, /Soy\/jokey geçmişi/);
});

test('real archive: Nick, dam and same-program sire signals are non-empty and cutoff-safe', () => {
  const fs = require('node:fs');
  const zlib = require('node:zlib');
  const rows = JSON.parse(zlib.gunzipSync(fs.readFileSync(require('node:path').join(__dirname, '..', 'data/archive-domestic.json.gz')))).rows;
  const index = signals.createIndex(rows);
  let nick = 0;
  let dam = 0;
  let heat = 0;
  for (const row of rows) {
    for (const horse of row.program?.runners || []) {
      if (horse.scratched) continue;
      const result = signals.signalsFor({ ...row.program, date: row.race_date, horses: row.program.runners }, horse, { index, cutoff: row.race_date });
      if (result.nick) nick += 1;
      if (result.dam) dam += 1;
      if (result.hotSire) heat += 1;
    }
  }
  assert.ok(nick > 0, 'gerçek arşivde Nick örneklemi bulunmalı');
  assert.ok(dam > 0, 'gerçek arşivde anne hattı örneklemi bulunmalı');
  assert.ok(heat > 0, 'gerçek arşivde sıcak aygır sinyali bulunmalı');
  const first = rows.find((row) => row.program?.runners?.some((horse) => !horse.scratched));
  const horse = first.program.runners.find((entry) => !entry.scratched);
  const before = signals.signalsFor({ ...first.program, date: first.race_date, horses: first.program.runners }, horse, { index, cutoff: '2000-01-01' });
  assert.equal(before.nick, null);
  assert.equal(before.dam, null);
});

test('a proven dam line is not scored twice: maiden-protection owns the +5 bonus', () => {
  const archive = [
    row('2026-01-01', [runner({ horseNumber: 1, name: 'SIBLING ONE', sire: 'SIRE A', dam: 'MARE LINE', damSire: '' })], [1]),
    row('2026-01-02', [runner({ horseNumber: 2, name: 'SIBLING TWO', sire: 'SIRE B', dam: 'MARE LINE', damSire: '' })], [3])
  ];
  const index = signals.createIndex(archive);
  const target = { number: 9, name: 'TARGET', sire: 'SIRE C', dam: 'MARE LINE', damSire: '' };
  const result = signals.signalsFor({ surface: 'Kum', distance: 1200, horses: [target] }, target, { index, cutoff: '2026-02-01' });
  assert.equal(result.dam.proven, true);
  assert.equal(result.points, 0, 'kanıtlanmış anne hattı ikinci kez puanlanmamalı');
  assert.doesNotMatch(result.labels.join(' '), /Anne hattı/);
});

test('foreign races never receive domestic pedigree signals or penalties', () => {
  const archive = [row('2026-01-01', [runner({ horseNumber: 1, name: 'PRIOR ONE' })], [1])];
  const index = signals.createIndex(archive);
  const target = { number: 9, name: 'TARGET', sire: 'SIRE X', dam: 'MARE LINE', damSire: 'DAM SIRE Y' };
  const result = signals.signalsFor({ countryCode: 'US', surface: 'Kum', distance: 1200, horses: [target] }, target, { index, cutoff: '2026-02-01' });
  assert.deepEqual(result, { version: 'v306.0', nick: null, dam: null, hotSire: null, points: 0, labels: [] });
});
