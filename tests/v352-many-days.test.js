// v352.1 — Çok günlü uçtan uca akış: bülten → puanlama → kurgu → analiz hafızası → sonuç →
// geriye dönük analiz → öğrenme → at veritabanı → yenileme. fixtures/days TJK'nın resmî program
// dosyalarıdır; sonuçlar yerleşik arşivin gerçek kayıtlarıdır.
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, session } = require('./app-harness.js');
const { loadBacktestRows } = require('../lib/archive-file');

const archive = loadBacktestRows({ scope: 'domestic' });
const day = (date, city) => ({ date, city, rows: archive.filter((row) => String(row.race_date).slice(0, 10) === date && row.city === city).sort((a, b) => a.race_no - b.race_no) });
const comma = (value) => (value ? String(value).replace('.', ',') : '');
const HEADER = 'S\tAt İsmi\tYaş\tOrijin(Baba - Anne)\tSıklet\tJokey\tSahip\tAntrenörü\tDerece\tGny\tAGF\tSt\tFark\tHP';
const resultText = (card) => [`${card.city} ${card.date.split('-').reverse().join('.')}`, ...card.rows.flatMap((row) => {
  const program = new Map(row.program.runners.map((runner) => [Number(runner.horseNumber ?? runner.no), runner]));
  return [`${row.race_no}. Koşu 14.00`, row.program.title, HEADER, ...row.results.runners.slice().sort((a, b) => a.finishPosition - b.finishPosition).map((runner) => {
    const number = Number(runner.horseNumber ?? runner.no);
    const horse = program.get(number) || {};
    return [runner.finishPosition, `${runner.name}(${number})`, '', `${horse.sire || ''} - ${horse.dam || ''}`, comma(horse.weight), horse.jockey || '', '', horse.trainer || '', runner.time || '', comma(runner.odds), horse.agf ? `%${comma(horse.agf)}(1)` : '', horse.startStall || '', runner.margin || '', horse.handicapPoints || ''].join('\t');
  })];
})].join('\n');
const settle = async (app) => {
  await new Promise((resolve) => setTimeout(resolve, 40));
  for (let turn = 0; turn < 3000 && app.evaluate('pendingRetryRunning || learningUpdateRunning || learningUpdatePending || window.RaceMemoryFifo.resultQueue(state.bulletins).length > 0'); turn += 1) await new Promise((resolve) => setTimeout(resolve, 5));
};
const totals = (app) => app.json('[state.outcomes.length, state.raceArchive.length, state.learningState.orchestrator.overall.samples, state.predictions.length, state.couponArchiveDomestic.length]');

test('beş gerçek gün: analizli, analizsiz, bekleyen ve sonradan analiz edilen sonuç tek zincirde çalışır', async (t) => {
  const storage = new Map();
  let app = session(storage);
  const errors = [];
  const watch = () => { app.sandbox.console.error = (...parts) => errors.push(parts.map((part) => part?.message || String(part)).join(' ')); };
  t.after(() => app.close());
  watch();
  await app.boot();
  const days = [day('2026-12-02', 'İstanbul'), day('2026-12-05', 'İstanbul'), day('2026-12-09', 'Şanlıurfa'), day('2026-12-13', 'Adana'), day('2026-12-17', 'Antalya')];

  // 1. gün: bülten analiz edildi, sonucu geldi.
  await app.analyze(read('fixtures/days/2026-12-02-istanbul.csv'));
  assert.ok(app.json('state.couponArchiveDomestic.length') > 0, 'kurgu kendiliğinden kaydedilir');
  await app.learn(resultText(days[0]));
  // 2. gün: bülten hiç görülmedi.
  await app.learn(resultText(days[1]));
  // 3. gün: eskiden okunamayıp ham bekleyen sonuç; sayfa yenilenince işlenir.
  app.sandbox.SEED = { id: 'eski', kind: 'result', status: 'saved', text: resultText(days[2]), date: '', city: '', matchingStatus: 'awaiting_prediction_match', savedAt: '2026-12-27T01:00:00.000Z' };
  await app.evaluate('state.bulletins = [...state.bulletins, JSON.parse(JSON.stringify(SEED))]; saveState()');
  app.close();
  app = session(storage);
  watch();
  await app.boot();
  await settle(app);
  // 4. gün: önce sonuç, sonra bülten. 5. gün: yeniden normal akış.
  await app.learn(resultText(days[3]));
  await app.analyze(read('fixtures/days/2026-12-13-adana.csv'));
  await app.analyze(read('fixtures/days/2026-12-17-antalya.csv'));
  await app.learn(resultText(days[4]));
  await settle(app);

  const races = days.reduce((sum, card) => sum + card.rows.length, 0);
  const outcomes = app.json('state.outcomes');
  assert.equal(outcomes.length, races);
  assert.equal(new Set(outcomes.map((item) => `${item.date}|${item.raceNo}`)).size, races, 'koşu ikilenmez');
  for (const card of days) {
    const own = outcomes.filter((item) => item.date === card.date);
    assert.deepEqual(own.map((item) => Boolean(item.retrospective)), own.map(() => ![days[0], days[4]].includes(card)), card.date);
    for (const item of own) {
      const winners = card.rows.find((row) => row.race_no === item.raceNo).results.runners.filter((runner) => runner.finishPosition === 1).map((runner) => Number(runner.horseNumber ?? runner.no));
      assert.ok(winners.includes(Number(item.winner)), `${card.date} ${item.raceNo}. koşu kazananı`);
    }
  }
  assert.deepEqual(totals(app).slice(0, 3), [races, races, races], 'sonuç = at veritabanı = öğrenilen');
  assert.deepEqual(errors, []);
  await app.evaluate('saveState()');
  const before = totals(app);
  app.close();
  app = session(storage);
  await app.boot();
  await settle(app);
  assert.deepEqual(totals(app), before, 'yenileme hiçbir şeyi kaybetmez, yeniden saymaz');
});

test('açılışta eski analiz geri yüklenirken başlatılan yeni analiz iptal olmaz', async (t) => {
  const storage = new Map();
  const first = session(storage);
  await first.boot();
  await first.analyze(read('fixtures/days/2026-12-13-adana.csv'));
  await first.evaluate('saveState()');
  first.close();
  const app = session(storage);
  t.after(app.close);
  await app.boot();
  await app.analyze(read('fixtures/days/2026-12-17-antalya.csv'));
  const record = app.json('state.bulletins.find((item) => item.date === "2026-12-17")');
  assert.equal(record.analysisStatus, 'complete');
  assert.equal(app.json(`state.predictions.filter((item) => item.bulletinRecordId === ${JSON.stringify(record.id)}).length`), 7);
});
