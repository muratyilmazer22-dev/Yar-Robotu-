// v328.0 — Otomatik ham bülten hafızası ve sonuç eşleme testleri.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const feeder = require('../lib/bulletin-auto-feeder.js');
const storage = require('../lib/learning-storage.js');
const engine = require('../lib/learning-engine.js');
const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const HORSES = [
  { number: 1, name: 'KAZANAN', agf: 40, odds: 2.1, hp: 70, form: '112', kgs: 20, s20: 18, weight: 54, jockey: 'A', trainer: 'T', startStall: 3, timePace: 60, features: { market: 90, form: 70 } },
  { number: 2, name: 'IKINCI', agf: 25, odds: 4.2, hp: 55, form: '234', kgs: 30, s20: 15, weight: 55, jockey: 'B', trainer: 'U', startStall: 5, timePace: 62, features: { market: 40, form: 40 } },
  { number: 3, name: 'UCUNCU', agf: 15, odds: 8.0, hp: 40, form: '567', kgs: 45, s20: 12, weight: 56, jockey: 'C', trainer: 'V', startStall: 7, timePace: 65, features: { market: 20, form: 20 } }
];

const LEDGER = {
  version: 1,
  entries: [{
    runId: 'run-1', date: '2026-12-01', city: 'İzmir', raceNo: 1,
    master: { picks: [1, 2], columns: 2, total: 2.5, single: false },
    bots: { 'form-momentum': { label: 'Form', byHorse: { 1: 2, 2: 1, 3: -1 } }, 'maiden': { label: 'Maiden', byHorse: { 1: 1 } } }
  }],
  coupons: [{ runId: 'run-1', pool: '1-6', columns: 2 }]
};

function record(overrides = {}) {
  return feeder.recordBulletin({
    bulletins: [],
    text: 'İZMİR 01.12.2026\n1. Koşu 14.00 Maiden\n1 | KAZANAN | 54 | 40 | 2,10\n2 | IKINCI | 55 | 25 | 4,20\n3 | UCUNCU | 56 | 15 | 8,00',
    date: '2026-12-01', city: 'İzmir', countryCode: 'TR', foreign: false,
    parsedRaces: [{ no: 1, city: 'İzmir', type: 'Maiden', surface: 'Kum', horses: HORSES }],
    analysis: [{ no: 1, city: 'İzmir', type: 'Maiden', surface: 'Kum', runId: 'run-1', horses: HORSES }],
    ledger: LEDGER, runId: 'run-1', now: '2026-12-01T10:00:00.000Z',
    ...overrides
  });
}

test('v328.0 ham bülten, at metrikleri ve robot kararları tek kayıtta saklanır', () => {
  const result = record();
  assert.equal(result.created, true);
  assert.equal(result.bulletins.length, 1);
  const row = result.bulletins[0];
  assert.match(row.id, /2026-12-01\|izmir\|/);
  assert.equal(row.foreign, false);
  assert.equal(row.races[0].horses[0].agf, 40);
  assert.equal(row.analysis[0].horses[0].timePace, 60);
  assert.equal(row.telemetry.entries[0].bots['form-momentum'].byHorse['1'], 2);
  assert.equal(row.telemetry.coupons[0].columns, 2);
});

test('v328.0 aynı bülten ikinci analizde mükerrer kayıt açmaz, sonuç bağını korur', () => {
  const first = record();
  const linked = feeder.feedResults({
    bulletins: first.bulletins,
    outcomes: [{ date: '2026-12-01', city: 'İzmir', raceNo: 1, winner: 1, winnerName: 'KAZANAN' }],
    now: '2026-12-01T12:00:00.000Z'
  });
  const second = record({ bulletins: linked.bulletins, now: '2026-12-01T13:00:00.000Z' });
  assert.equal(second.created, false);
  assert.equal(second.bulletins.length, 1);
  assert.equal(second.bulletins[0].resultLinked, true);
  assert.equal(second.bulletins[0].result.outcomes[0].winner, 1);
});

test('v328.0 sonuç yalnız tarih/hipodrom ve kazanan at eşleşince bağlanır', () => {
  const first = record();
  const wrongDate = feeder.feedResults({ bulletins: first.bulletins, outcomes: [{ date: '2026-12-02', city: 'İzmir', raceNo: 1, winner: 1 }] });
  const wrongCity = feeder.feedResults({ bulletins: first.bulletins, outcomes: [{ date: '2026-12-01', city: 'Ankara', raceNo: 1, winner: 1 }] });
  const wrongHorse = feeder.feedResults({ bulletins: first.bulletins, outcomes: [{ date: '2026-12-01', city: 'İzmir', raceNo: 1, winner: 99 }] });
  assert.equal(wrongDate.linked, 0);
  assert.equal(wrongCity.linked, 0);
  assert.equal(wrongHorse.linked, 0);
  const correct = feeder.feedResults({ bulletins: first.bulletins, outcomes: [{ date: '2026-12-01', city: 'İzmir', raceNo: 1, winner: 1 }] });
  assert.equal(correct.linked, 1);
  assert.equal(correct.bulletins[0].resultLinked, true);
});

test('v328.0 yerli/yabancı bayrağı ve özet ayrı sayılır', () => {
  const domestic = record();
  const foreign = record({ text: 'GULFSTREAM PARK 01.12.2026\n1. Koşu\n1 | KAZANAN | 54 | 40', city: 'Gulfstream Park', countryCode: 'US', foreign: true });
  const merged = feeder.recordBulletin({
    bulletins: foreign.bulletins,
    text: 'GULFSTREAM PARK 01.12.2026\n1. Koşu\n1 | KAZANAN | 54 | 40',
    date: '2026-12-01', city: 'Gulfstream Park', countryCode: 'US', foreign: true,
    parsedRaces: [], analysis: [], ledger: null, runId: 'run-1', now: '2026-12-01T11:00:00.000Z'
  });
  const summary = feeder.summary([...domestic.bulletins, ...merged.bulletins]);
  assert.equal(summary.total, 2);
  assert.equal(summary.domestic, 1);
  assert.equal(summary.foreign, 1);
});

test('v328.0 ham bülten kayıtları öğrenme durumunda normalize edilir ve birleşir', () => {
  const first = record();
  const normalized = storage.normalizeLearningState({ bulletins: first.bulletins });
  assert.equal(normalized.bulletins.length, 1);
  assert.equal(normalized.bulletins[0].textLength > 0, true);
  const merged = storage.mergeLearningStates(normalized, storage.normalizeLearningState({ bulletins: first.bulletins }));
  assert.equal(merged.bulletins.length, 1);
  const learned = engine.learnFromArchive({ previousState: merged, predictions: [], outcomes: [] });
  assert.equal(learned.state.bulletins.length, 1);
});

test('v351.0 kayıt sınırını besleyici değil öğrenerek kaydırma uygular', () => {
  const rotation = require('../lib/learning-rotation.js');
  const { learningInputs } = require('../lib/memory-compact.js');
  const rows = [];
  for (let index = 0; index < rotation.WINDOW_SIZE + 5; index += 1) {
    rows.push({ id: `b-${index}`, text: 'x', textLength: 1, savedAt: `2026-12-01T00:00:${String(index).padStart(2, '0')}.000Z` });
  }
  const normalized = storage.normalizeLearningState({ bulletins: rows });
  assert.equal(normalized.bulletins.length, rows.length, 'normalize sessizce kayıt düşürmez');
  const { state } = rotation.rotate(normalized, { engine, inputs: learningInputs, now: '2026-12-02T00:00:00.000Z' });
  assert.equal(state.bulletins.length, rotation.WINDOW_SIZE);
  assert.equal(state.bulletins[0].id, `b-${rows.length - 1}`);
});

test('v328.0 otomatik besleyici arayüz ve service worker içinde kablolanmıştır', () => {
  const html = read('index.html');
  const sw = read('service-worker.js');
  const script = read('script.js');
  assert.match(html, /lib\/bulletin-auto-feeder\.js/);
  assert.match(sw, /\.\/lib\/bulletin-auto-feeder\.js/);
  assert.match(script, /function rememberRawBulletinMemory/);
  assert.match(script, /function feedRawBulletinResults/);
  assert.match(script, /rememberRawBulletinMemory\(\{/);
  assert.match(script, /feedRawBulletinResults\(\);/);
});

test('v328.0 otomatik besleyici DOM/ağ/Math.random/duvar saati içermez', () => {
  const source = read('lib/bulletin-auto-feeder.js').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(source, /document\.|fetch\(|XMLHttpRequest|Math\.random|Date\.now|new Date\(/);
});
