// v351.0 — Öğrenerek kaydırma: yerli/yabancı ayrı FIFO, silmeden önce öğrenme, çift sayım yok.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const rotation = require('../lib/learning-rotation');
const feeder = require('../lib/bulletin-auto-feeder');
const storage = require('../lib/learning-storage');
const engine = require('../lib/learning-engine');
const { learningInputs, archiveRowIdentity } = require('../lib/memory-compact');

const NOW = '2026-12-26T10:00:00.000Z';
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const rotate = (state) => rotation.rotate(state, { engine, inputs: learningInputs, now: NOW });
const day = (index) => new Date(Date.UTC(2026, 10, 1 + index)).toISOString().slice(0, 10);

const HORSES = [
  { number: 1, name: 'BİRİNCİ', score: 80, features: { market: 90, form: 70 } },
  { number: 2, name: 'İKİNCİ', score: 60, features: { market: 60, form: 50 } },
  { number: 3, name: 'ÜÇÜNCÜ', score: 40, features: { market: 30, form: 20 } }
];

// Bir günün bülteni; `result` verilirse 1. koşuyu #1 kazanır.
function addCard(state, index, { foreign = false, result = false, filler = '' } = {}) {
  const date = day(index);
  const city = foreign ? 'Gulfstream Park' : 'İzmir';
  const recorded = feeder.recordBulletin({
    bulletins: state.bulletins, text: `${city} ${date}\n1. Koşu\n${filler}`, date, city, foreign, countryCode: foreign ? 'US' : 'TR',
    analysis: [{ no: 1, type: 'Maiden', surface: 'Kum', runId: `run-${date}`, horses: HORSES }],
    ledger: { entries: [{ runId: `run-${date}`, date, city, raceNo: 1, bots: { maiden: { byHorse: { 1: 2 } } } }], coupons: [] },
    runId: `run-${date}`, now: `${date}T09:00:00.000Z`
  });
  let bulletins = recorded.bulletins;
  const outcome = { date, city, raceNo: 1, winner: 1, winnerName: 'BİRİNCİ', sourceKey: `${date}:${city}:1:run-${date}`, predictionRunId: `run-${date}`, foreign };
  if (result) bulletins = feeder.feedResults({ bulletins, outcomes: [outcome], now: `${date}T20:00:00.000Z` }).bulletins;
  return { state: { ...state, bulletins }, outcome };
}

const dates = (state, foreign) => state.bulletins.filter((row) => row.foreign === foreign).map((row) => row.date).sort();
const domesticRaces = (state) => state.pools.domestic.orchestrator.overall?.samples || 0;

test('pencere geliş sırasına göre kayar: en eski çıkar, yeni bülten sona girer', () => {
  let state = storage.emptyState();
  for (let index = 0; index < rotation.WINDOW_SIZE; index += 1) state = rotate(addCard(state, index).state).state;
  assert.deepEqual(dates(state, false), Array.from({ length: rotation.WINDOW_SIZE }, (_, index) => day(index)));
  const next = rotate(addCard(state, rotation.WINDOW_SIZE).state);
  assert.equal(next.evicted, 1);
  assert.deepEqual(dates(next.state, false), Array.from({ length: rotation.WINDOW_SIZE }, (_, index) => day(index + 1)));
});

test('yerli pencere dolunca yabancı kayıtlara dokunulmaz', () => {
  let state = storage.emptyState();
  for (let index = 0; index < 3; index += 1) state = addCard(state, index, { foreign: true }).state;
  for (let index = 0; index < rotation.WINDOW_SIZE + 4; index += 1) state = rotate(addCard(state, index + 5).state).state;
  assert.equal(dates(state, false).length, rotation.WINDOW_SIZE);
  assert.deepEqual(dates(state, true), [day(0), day(1), day(2)]);
  assert.equal(state.memory.domestic.evicted, 4);
  assert.equal(state.memory.foreign.evicted, 0);
});

test('öğrenilmemiş en eski bülten silinmeden hemen önce öğrenilir', () => {
  let state = addCard(storage.emptyState(), 0, { result: true }).state;
  for (let index = 1; index < rotation.WINDOW_SIZE; index += 1) state = addCard(state, index).state;
  state = rotate(state).state;
  assert.equal(domesticRaces(state), 0, 'pencerede dururken kaydırma onu öğrenmez');
  const next = rotate(addCard(state, rotation.WINDOW_SIZE).state);
  assert.equal(next.learned, 1);
  assert.equal(dates(next.state, false).includes(day(0)), false);
  assert.equal(domesticRaces(next.state), 1);
  assert.equal(next.state.pools.domestic.robotScorecards.maiden.overall.samples, 1);
  assert.equal(next.state.pools.foreign.orchestrator.overall?.samples || 0, 0);
  assert.equal(next.state.memory.domestic.learnedAtExit, 1);
});

test('ana yolda öğrenilmiş koşu çıkarken ikinci kez sayılmaz, sonradan da sayılmaz', () => {
  const first = addCard(storage.emptyState(), 0, { result: true });
  const record = first.state.bulletins[0];
  const main = learningInputs({
    predictions: [{ date: record.date, city: record.city, no: 1, type: 'Maiden', surface: 'Kum', runId: `run-${record.date}`, horses: HORSES }],
    outcomes: [first.outcome]
  });
  let state = engine.learnFromArchive({ ...main, previousState: first.state, now: NOW }).state;
  const before = JSON.stringify(state.robotScorecards);
  for (let index = 1; index <= rotation.WINDOW_SIZE; index += 1) state = addCard(state, index).state;
  const next = rotate(state);
  assert.equal(next.evicted, 1);
  assert.equal(next.learned, 0);
  assert.equal(JSON.stringify(next.state.robotScorecards), before);

  // Ters sıra: önce çıkarken öğrenildi, sonra aynı sonuç ana yoldan geldi.
  let late = first.state;
  for (let index = 1; index <= rotation.WINDOW_SIZE; index += 1) late = addCard(late, index).state;
  late = rotate(late).state;
  assert.equal(engine.learnFromArchive({ ...main, previousState: late, now: NOW }).report.processed, 0);
});

test('ayrıntısı bırakılan kayıt da önce öğrenilir ve toplam bulut sınırının altında kalır', () => {
  let state = storage.emptyState();
  const filler = 'uzun satır '.repeat(6000);
  for (let index = 0; index < rotation.WINDOW_SIZE; index += 1) state = addCard(state, index, { result: true, filler: `${index} ${filler}` }).state;
  const next = rotate(state);
  assert.ok(next.learned > 0);
  for (const row of next.state.bulletins) {
    const detailed = row.analysis[0].horses[0].score !== undefined;
    assert.ok(detailed || next.state.processed.some((key) => key.includes(row.date)), `${row.date} öğrenilmeden kırpıldı`);
  }
  assert.ok(Buffer.byteLength(JSON.stringify(next.state)) < storage.MAX_STATE_BYTES);
});

test('öğrenme kaydı sınıra yaklaşınca özet değil ham pencere daralır', () => {
  let state = { ...storage.emptyState(), diagnostics: [{ note: 'x'.repeat(1_150_000) }] };
  for (let index = 0; index < 6; index += 1) state = addCard(state, index, { result: true, filler: 'y'.repeat(60_000 + index) }).state;
  const next = rotate(state);
  assert.ok(Buffer.byteLength(JSON.stringify(next.state)) <= rotation.STATE_BYTES);
  assert.equal(domesticRaces(next.state) > 0, true);
  assert.equal(dates(next.state, false).at(-1), day(5), 'en yeni bülten kalır');
});

const row = (date, city, extra = {}) => ({
  race_date: date, city, race_no: 1, countryCode: 'TR',
  program: { surface: 'Kum', runners: [
    { horseNumber: 1, name: 'BİRİNCİ', jockey: 'A.USTA', agf: 40 }, { horseNumber: 2, name: 'İKİNCİ', jockey: 'B.USTA', agf: 25 }] },
  results: { runners: [{ horseNumber: 1, name: 'BİRİNCİ', finishPosition: 1 }, { horseNumber: 2, name: 'İKİNCİ', finishPosition: 2 }] },
  ...extra
});
const isForeign = (value) => archiveRowIdentity(value).foreign;

test('at, jokey ve pist sayaçları yerli/yabancı ayrı işlenir, aynı koşu bir kez sayılır', () => {
  const rows = [row('2026-12-01', 'İzmir'), row('2026-12-02', 'İzmir'), row('2026-12-01', 'Santa Anita', { countryCode: 'US' })];
  const first = rotation.absorb(null, rows, { isForeign });
  assert.equal(first.learned, 3);
  assert.deepEqual(first.memory.domestic.horses['BİRİNCİ'], [2, 2, 2, '2026-12-02']);
  assert.deepEqual(first.memory.domestic.jockeys['B.USTA'], [2, 0, 2, '2026-12-02']);
  assert.deepEqual(first.memory.domestic.tracks['İZMİR|KUM'], [2, 2, 2, '2026-12-02']);
  assert.equal(first.memory.foreign.races, 1);
  const again = rotation.absorb(first.memory, rows, { isForeign });
  assert.equal(again.learned, 0);
  assert.deepEqual(again.memory, first.memory);
});

test('kazananı ya da hipodromu olmayan sonuç özete girmez', () => {
  const noWinner = row('2026-12-01', 'İzmir', { results: { runners: [{ horseNumber: 2, name: 'İKİNCİ', finishPosition: 2 }] } });
  assert.equal(rotation.absorb(null, [noWinner, row('2026-12-01', '')], { isForeign }).learned, 0);
});

test('iki cihazın özeti toplanmaz; eksik koşular ham kayıttan tamamlanır', () => {
  const rows = [row('2026-12-01', 'İzmir'), row('2026-12-02', 'İzmir'), row('2026-12-03', 'Adana')];
  const phone = rotation.absorb(null, rows.slice(0, 2), { isForeign }).memory;
  const desktop = rotation.absorb(null, rows.slice(1), { isForeign }).memory;
  const merged = rotation.absorb(rotation.mergeMemory(phone, desktop), rows, { isForeign }).memory;
  assert.equal(merged.domestic.races, 3);
  assert.equal(merged.domestic.horses['BİRİNCİ'][0], 3);
});

test('özet sınırlı kalır ve depolama katmanı onu kaybetmez', () => {
  const rows = Array.from({ length: rotation.LIMITS.cards + 50 }, (_, index) => row(day(index), 'İzmir'));
  const { memory } = rotation.absorb(null, rows, { isForeign });
  assert.equal(Object.keys(memory.domestic.cards).length, rotation.LIMITS.cards);
  // Sınırın dışına düşen eski gün yeniden gelirse ikinci kez sayılmaz.
  assert.equal(rotation.absorb(memory, rows.slice(0, 50), { isForeign }).learned, 0);
  const stored = storage.importJson(storage.exportJson({ ...storage.emptyState(), memory })).state;
  assert.deepEqual(stored.memory, rotation.normalizeMemory(memory));
});

test('öğrenme motorları arasından geçen durumda bülten sessizce düşmez', () => {
  let state = storage.emptyState();
  for (let index = 0; index < rotation.WINDOW_SIZE + 5; index += 1) state = addCard(state, index, { result: true }).state;
  assert.equal(engine.learnFromArchive({ previousState: state, predictions: [], outcomes: [] }).state.bulletins.length, rotation.WINDOW_SIZE + 5);
});

test('arayüz: modül yüklenir, özet kaydedilen sonuçtan beslenir, puanlama özeti okumaz', () => {
  const script = read('script.js');
  assert.ok(read('index.html').indexOf('/lib/learning-rotation.js') < read('index.html').indexOf('/lib/learning-storage.js'));
  assert.match(read('service-worker.js'), /"\.\/lib\/learning-rotation\.js"/);
  assert.match(script, /RaceLearningRotation\.rotate\(state\.learningState/);
  assert.match(script, /absorbPersonalResults\(personalRows\)/);
  for (const file of ['scoring.js', 'lib/live-chain.js', 'lib/coupon-ladder.js', 'lib/coupon-protection.js']) assert.doesNotMatch(read(file), /LearningRotation|learning-rotation/);
});
